# MedSync Billing API

NestJS + Prisma + PostgreSQL API for the MedSync Billing Next.js app. The browser never calls this server directly: the Next.js app forwards same-origin `/api/v1/*` requests here (see `../next.config.ts`), so session cookies stay first-party and HttpOnly.

This is a development foundation, not a production-ready or HIPAA-compliant deployment. Do not enter real patient data until the API is deployed with appropriate security, operational controls, and contractual review (including BAAs with hosting and AI providers).

## Requirements

- Node.js 22.
- PostgreSQL 15 or newer. On Windows, `npm install` adds a free copy that needs no installer. Elsewhere, use Docker (`docker compose up -d`) or any PostgreSQL server.

## Setup

1. Copy `.env.example` to `.env`. Set `DATABASE_URL`, a random `JWT_ACCESS_SECRET` (32+ characters), a different random `DATA_ENCRYPTION_KEY` (32+ characters) and a one-time `BOOTSTRAP_TOKEN`. Never commit `.env`.
2. `npm install`
3. Start a database: `npm run db:dev` (Windows) or `docker compose up -d`.
4. Apply migrations: `npm run prisma:deploy`. To write a new migration, use `npm run prisma:migrate`, which needs `SHADOW_DATABASE_URL`.
5. Go back to the repo root and run `npm run fast` (or `npm run dev` to change the code). It starts the database, API and website. To start only the API, run `npm run start:dev` here.
6. Open `http://localhost:3000/setup` to create the organization and first administrator with the bootstrap token. Then remove `BOOTSTRAP_TOKEN` from `.env`.

The API prefix is `/api/v1`; the health endpoint is `GET /api/v1/health`.

## Authentication

- **Sessions.** Login issues a 15-minute JWT access cookie (`medsync_access`, `Path=/`) and a 7-day opaque refresh cookie (`medsync_refresh`, `Path=/api/v1/auth`), both `HttpOnly; SameSite=Strict` (`Secure` in production). A secret-free `medsync_session` cookie lets the Next.js proxy route signed-in users. Each device has one `Session` row; only SHA-256 token hashes are stored.
- **Refresh rotation.** `POST /auth/refresh` rotates the refresh token in place. A previous token replayed within 30 seconds (another tab) is refused without side effects; replayed later, it is treated as theft and the session is revoked.
- **Revocation.** Every authenticated request checks the session is live, so logout, deactivation and theft detection take effect immediately.
- **Lockout and rate limits.** 5 failed logins lock an account for 15 minutes. Credential endpoints allow 10 requests/minute per IP; everything else 300/minute.
- **Audit.** Logins (success, failure, lockout), logouts, registrations, invitations and refresh-token reuse are written to `AuditEvent`.

### Account creation

| Who | How |
|---|---|
| First administrator | `POST /auth/register-organization` with `BOOTSTRAP_TOKEN` (the `/setup` page). One-time only. |
| Super Admin | Set `SUPER_ADMIN_EMAIL`, stop the API and run `npm run admin:create`. It asks for a password in the terminal and creates `ADM-0001`. To prepare the account for someone else, add `--no-password` (and the optional `SUPER_ADMIN_*` profile settings described in `scripts/create-super-admin.cjs`). That person then runs `npm run admin:password`. |
| Staff | An administrator creates an ID (`DOC-2001`, `REC-3001`, `BILL-4001`, `ADM-0002`) in the Admin Panel. The person signs up with it (`POST /auth/sign-up`), then waits for approval. Once there's a Super Admin, only they can add doctors or approve doctors and administrators. |
| Patients | Staff add the patient, which creates `PAT-1001`. The patient signs up with that ID. |
| Invitations | `POST /invitations`, accepted at `/invite/<token>`. These people get an ID too. |

IDs are easy to guess, so **an ID proves nothing by itself**. A patient's chart opens only with their private QR code, a verified email that matches the chart, or an administrator's approval. QR codes work once, for 7 days, and have an 8-character code printed under them for typing in. Only their hash is stored, and a new code replaces the patient's earlier ones. The code comes after `#` in the link, so it isn't sent to web servers or saved in their logs.

Sign-in uses an ID or email with a password, or a one-time code sent by email or text. Administrators need both their ID and email.

### Admin approvals (Stage 13)

**Staff flow.** Admin creates an ID → gives it with the hospital code or email → the person signs up → status *Pending* → the Admin approves → the person logs in.

1. **Create ID.** Admin Panel → Doctors / Receptionists / Billers → *Create ID* (`POST /panel/ids`). Expected names, phone and a note are optional. The ID works for the hospital's *New staff IDs work for (days)* setting (14 days unless changed in Hospital Settings), or the days typed in. The result can be copied or shared by WhatsApp or email, with the sign-up link.
2. **Sign up.** The server checks that the ID exists, belongs to the hospital typed in, matches the form's role ("That is a Doctor ID. Use the Doctor sign-up form."), is unused and is unexpired. The password must be at least 12 characters and match the confirmation. The ID is marked *Used* in the same transaction, so it can't be used twice. A name or phone that doesn't match what the Admin expected is flagged, not refused.
3. **Answer.** Admin Panel → *Pending approvals* (tabs: All, Doctors, Billers, Receptionists, Patients; a red number shows how many are waiting). *View details* shows every field. The CNIC is masked (`35202-*****-1`); *Reveal* is for administrators only and writes `CNIC_REVEALED` to the audit log. The answers are:
   - **Approve.**
   - **Reject.** A reason is required. The person sees it when they log in.
   - **Ask for changes.** The person's next login returns `CHANGES_REQUESTED` with a 30-minute pass. They edit the same form at `/resubmit` and send it again, and it goes back to *Pending*.
4. **Log in.** Only *Active* accounts open. Others see "waiting for Admin approval", the rejection reason, or "suspended".

IDs are listed under Admin Panel → *Staff IDs* as Unused, Used, Expired or Revoked. Only unused IDs can be revoked.

**Patient flow.** Staff create a patient (or *Create Patient ID* on the Patient QR page; name and phone are optional), then generate a QR code: single use, 7 days, printable, and replaced by a new one. A patient who signs up with the QR is *Active* at once. Without it, they're *Pending* until a receptionist or administrator approves them on *Patient Sign-ups*.

**Managing people.** Each role tab has search, status filters (Pending, Active, Suspended, Rejected), speciality (doctors), shift (receptionists) and paging. The actions are:
- Edit (doctors: fee and timetable).
- Suspend or reactivate (this signs them out).
- Send a 30-minute single-use password link by email or text, or copy it.
- Unlock after 5 wrong passwords.
- Force logout.
- Delete: a soft delete that keeps the records.

Administrators never see or set passwords.

**Notifications.** In-app for administrators (and receptionists for patient sign-ups). There is also an optional email to administrators: Hospital Settings → *Email administrators about each new sign-up*. The person gets an email (and a text when Twilio is set up) on approval, rejection or a request for changes.

| Route | Who |
|---|---|
| `GET /panel/summary`, `/panel/approvals`, `/panel/ids`, `/panel/people/:id/details` | Admin (`users.manage`) |
| `POST /panel/people/:id/{approve,reject,request-changes,reveal-cnic,reset-link,unlock,logout}`, `DELETE /panel/people/:id` | Admin |
| `GET /patient-access/requests`, `/patient-access/people/:id`, `/patient-access/charts/:id/account` | Receptionist or Admin (`patients.invite`), patients of their own hospital only |
| `POST /patient-access/people/:id/{approve,reject,request-changes,reset-link,unlock}`, `POST /patient-access/ids` | Receptionist or Admin, patients only. The CNIC stays masked, with no reveal. |
| `POST /auth/sign-up/resubmit/details`, `POST /auth/sign-up/resubmit` | The person, with the pass from their login |
| `POST /organization/join-code` | Admin: a new hospital code (the old one stops working) |

Sample data: `npm run seed:ids` adds 3 unused IDs for each staff role and 2 empty patient charts to the development hospital, and prints them with the hospital code. Use `-- --reset` to revoke the unused sample IDs and make new ones.

### One person, several hospitals

Each person has one main `User` row, which holds the password and two-step sign-in. They also have one extra `User` row for each other hospital, linked by `primaryUserId`. Each row belongs to one organization, so the usual organization checks keep hospitals separate. `POST /auth/switch-hospital` opens the row for another hospital in a new session.

- `AuthenticatedUser.id` is the profile in the current hospital. `accountId` is the person. Use `accountId` for passwords, two-step sign-in and sessions.
- Look people up for sign-in with `loginEmail` or `loginId` (`ProfilesService.findMain`). `email` isn't unique.
- An audit event can only name someone from its own organization. When the Super Admin works on another hospital, use `ProfilesService.actorIn`.
- `accessOffBy` records who turned access off. A hospital can't undo the Super Admin's decision.

### Packages and limits

`Organization.accountType` is the package: `SOLO_DOCTOR`, `HOSPITAL` or `BILLING_AGENCY` (`PLATFORM` is the Super Admin's own workspace). `PackagePlan` has the prices and limits, and `Subscription` has the agreed price and expiry date. Renewing doesn't take a payment.

**Free trials:** a new account gets 7 days (`Subscription.trial`). Renewing or changing its package ends the trial. A new patient login gets 30 days (`User.planUntil` on the main profile, set by a database trigger), and only the Super Admin can extend it. When a trial or plan ends, the AI assistant stops, and for an account, nobody new can be added. **Records, appointments, bills and emergency guidance must always keep working.** The rules are in `src/common/plan.ts`.

**Database triggers** (in the Stage 9a migration) create IDs, hospital codes and appointment IDs, and enforce the staff and monthly patient limits. They apply to every way of adding people, including imports and scripts. Their `MEDSYNC_LIMIT` errors become "Upgrade Package" messages in `PackageLimitFilter`. Prisma's schema doesn't include these triggers, so keep them in any new baseline migration.

Billing agencies: `ProfilesService.syncAgency` gives each active biller a profile in every connected account. These profiles don't count toward that account's biller limit.

**Plans (Stage 15):** the packages are now called Single Doctor, Clinic, Hospital and Billing Agency. Each `PackagePlan` also lists its `portals` (who can sign in) and `features` (`EMAIL_SHARING`, `WHATSAPP_SHARING`, `QR_CODES`, `LOGIN_ACTIVITY`). The Super Admin edits them in Admin Panel → Packages. The prices are placeholders. The Super Admin can also give one account its own limits (`Subscription.maxDoctors`, `maxReceptionists`, `maxBillers`, `maxPatientsPerMonth`): empty uses the plan's number, `0` turns that role and its portal off. The database function `medsync_limit()` reads the account's own number first, so the triggers enforce it too. The server refuses a portal or feature the plan doesn't include (`PORTAL_NOT_IN_PLAN`, `FEATURE_LOCKED`), and the website shows it locked with "Upgrade your plan" (`src/common/entitlements.ts`).

### Hospital sign-in, notices and the Super Admin (Stage 15)

**Super Admin sign-in.** The owner of MedSync is the only Super Admin. On the first start, the API makes them from `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` in `backend/.env` (12+ characters), if there isn't a Super Admin yet. Remove the password from `.env` after that. `npm run admin:create` does the same from the command line. Sign in on the Admin portal with that email and password, and leave "Hospital code" empty (or type a hospital's code to open that hospital).

**"Your hospital" on every portal.** The sign-in form asks for the hospital's email or code. The server checks that the hospital exists ("We couldn't find that hospital. Check the email or code with the hospital."), that the person belongs to it, that their role matches the portal, that the account is active, and that the plan includes the portal. Administrators must type the hospital **code**; the email isn't enough. Hospital administrators change the hospital's name, email, code and WhatsApp number in Admin → Hospital Settings. A new code means everyone must use the new one.

**Where sign-in emails go.** Every successful sign-in (password, one-time code, starter key or two-step) adds one row to `LoginEvent` and sends one email to the **hospital email** (`Organization.hospitalEmail`), in the background, with the person's name, role, ID, time and device. `LoginEvent.emailedAt` is claimed before sending, so it is never sent twice. Reloading a page isn't a sign-in. Administrators see the list in Admin → Login Activity (newest first, filter by role and date, with a red number for new ones). Emails use the SMTP settings (`SMTP_*`). The Super Admin's own workspace gets no notices.

**Test purchase.** Set `TEST_CHECKOUT=on` in `backend/.env` and restart the API. On the website, open Pricing → **Buy**, choose a plan and enter the hospital's name, email and phone. No card is taken: the purchase is saved with status `TEST` (`Purchase` table). MedSync then makes the hospital (with its own code), its administrator (an Admin ID; a single doctor is their own administrator on the Doctor portal) and a random temporary password. They are shown once on the success screen and emailed to the hospital email. Only a hash of the password is kept, and it stops working after 72 hours. The Super Admin gets a notification and sees the purchase in Admin Panel → Purchases and the administrator in Admin Panel → Admins, where they can suspend or delete them or make a new temporary password. On the first sign-in (hospital code + email + temporary password) the administrator chooses their own password and confirms the hospital's name, email and code. The Super Admin can also make a hospital and its administrator directly (Admin Panel → Admins → **New hospital + admin**), choosing how many doctors, receptionists, billers and new patients each month it may have. Real payments: write a class that implements `PaymentProvider` (`src/purchases/payment-provider.ts`) and provide it for `PAYMENT_PROVIDER` instead of `TestPaymentProvider`. Checkout is limited to 3 tries per 10 minutes for each network address.

**Sending IDs.** "Send by Email" sends the ID, the hospital's name and code, and the sign-up link from MedSync's email, with replies going to the hospital email. "Send by WhatsApp" opens WhatsApp with the same message ready, to send from the hospital's own number. Each send is in the audit log.

**WhatsApp Business API.** All WhatsApp messages go through `sendWhatsApp()` in `src/common/whatsapp.ts`. Today it returns a `wa.me` link. To send automatically, change that one function to call the WhatsApp Business (Cloud) API with your token and phone number ID, and return `{ mode: "sent" }`. The website already handles both answers.

**Audit log entries:** `PURCHASE_COMPLETED`, `ACCOUNT_CREATED`, `ADMIN_CREATED`, `ADMIN_TEMP_PASSWORD_RESET`, `HOSPITAL_EMAIL_CHANGED`, `HOSPITAL_CODE_CHANGED`, `PACKAGE_PLAN_CHANGED`, `PLAN_LIMITS_CHANGED`, `LOGIN_NOTICE_SENT`, `ID_SENT_BY_EMAIL` and `ID_SENT_BY_WHATSAPP`.

**Seeding a hospital's email and WhatsApp number:** put `SEED_HOSPITAL_EMAIL` and `SEED_HOSPITAL_WHATSAPP` in `backend/.env` (never in the code) and run `npm run seed:hospital`.

### Currency

Each hospital charges in **one** currency, `Organization.currency` (USD or PKR). Every saved amount is in that currency. With an exchange rate (`pkrPerUsd`), the website also shows amounts in the other currency as an estimate (≈). The estimate is never charged, and a statement keeps the rate from the day it was issued.

- **Rate:** it updates every day from ExchangeRate-API. That's free, needs no account, and sends no hospital or patient data. The update never changes a rate an administrator typed (`MANUAL`) or turned off (`OFF`). Their terms need the credit link on every page that uses the rate, and don't allow sharing the rate data itself.
- **Locked currency:** a database trigger blocks a change once fees, prices, bills or payments exist. Otherwise $100 would become PKR 100.
- **Card payments** (Stripe) run in the hospital's currency. A payment in any other currency is never recorded.
- **CMS-1500, UB-04 and 837 files** are only for USD hospitals, because US payers read every amount as dollars.
- In code, use `src/common/currency.ts` (API) and `app/lib/money.ts` (website). Don't write a currency symbol by hand.

### AI assistant

MedBot's chat uses the **built-in assistant** by default (`src/ai/assistant/`). It isn't a large language model: it matches questions it knows in English, Roman Urdu and Urdu, and mostly replies in English. It costs nothing and doesn't send chats or records outside this server.

| File | What it does |
|---|---|
| `ai.service.ts` | Limits, history and emergencies, then the built-in assistant or Claude |
| `emergency.ts` | Checked first on every patient message, before plan, role and message limits |
| `assistant/language.ts` | Reads spelling mistakes, Urdu words, dates and times |
| `assistant/assistant.service.ts` | Chooses the answer and runs tasks that take several messages |
| `ai-tools.service.ts` | Every lookup. Both assistants use these, and each call checks the person's role and permissions. |
| `assistant/actions.service.ts` | Changes. Only the person who asked can confirm, once, within 10 minutes. Access is checked again, and the usual service makes the change. |
| `assistant/knowledge.service.ts` | Searches saved health articles in memory, and quotes them without rewording |

- The role and hospital come only from the signed-in session, never from a message.
- It can check a claim, but never approves or submits one. A qualified biller does that.
- It never gives diagnoses, prescriptions or doses, or tells anyone to stop or change a medicine.
- Audit events (`AI_*`) record the lookup or kind of change, never message text.

**Health information:** `npm run knowledge:import` saves MedlinePlus topics and lab tests and FDA drug labels (without dose sections), plus NIH and WHO links. The script lists each source's reuse rules. Never save WHO text, or MedlinePlus's licensed A.D.A.M., ASHP or Natural Medicines content.

**First-aid guide** (`src/ai/assistant/first-aid.ts`): 25 first-aid topics and 25 common minor illnesses from the practice's own chatbot data, word for word. `npm run knowledge:import -- firstaid` saves them for MedBot's search without using the internet. A practical question, such as "my son has a nosebleed, what should I do?", gets the whole topic: what to do, what not to do, and when to call emergency services or see a doctor. It also gets the local emergency number. "What is…" questions still get the MedlinePlus article. In an emergency, the patient sees the emergency numbers first, then the matching "while you wait for help" steps. These come straight from the file, so they never wait for the database. They are never shown for self-harm, or for CPR or choking in babies. The public `/first-aid` page (`GET /api/v1/first-aid`) shows the whole guide, and answers link to it.

**Starter keys** (`/starter-keys`, User Management): a hospital's administrator makes a shared key (up to 5 can work at once; only a bcrypt hash is kept, so it's shown once). Anyone with an unused ID from that hospital (a staff ID from the Admin Panel, or a patient chart's `PAT-` number) can sign in once with their ID and the key. Administrator IDs also need their email. The account opens with `mustChangePassword`, and `AccessTokenGuard` refuses every route except `/auth/me` and `/auth/first-password` until the person chooses their own password (and an email, if the ID had none). After that, the key no longer opens the account. Anyone holding the key can claim any unused ID, so share it only with the people given IDs, and turn it off when it isn't needed.

**Live official sources** (`src/ai/assistant/sources/`): each health answer is also checked with MedlinePlus, openFDA, DailyMed and PubMed, which are free and need no account. Only the matched article's title is sent, such as "Asthma", never a question, name or record. Answers are cached for a day in `KnowledgeCache`. Each source has its own request limit and a 5-second timeout, and one that keeps failing is skipped for 5 minutes. Answers never wait more than 4 seconds: a slow result is saved for next time. Fresh text replaces the saved copy, and the reply says which one was used. PubMed gives only titles and links for professionals, because abstracts can be copyrighted. WHO and the American Heart Association have no API for these pages, so they're only linked. `npm run knowledge:check` tests every source with real requests. Optional settings are `LIVE_HEALTH_SOURCES=off`, `OPENFDA_API_KEY`, `NCBI_API_KEY` and `NCBI_EMAIL`.

**Claude summaries** (`AI_HEALTH_SUMMARY=claude`, off by default): Claude rewrites the official text in simple words. It gets only that text, as search results. A summary is thrown away if it has no citation, cites anything else, includes a link, a dose or a change to a medicine, or is cut short. The quoted text is shown instead. It sends the patient's question to Anthropic, so it follows the same key and BAA rules as Claude chat.

**Claude is optional.** Chat uses it only with `AI_ENGINE=claude`, so a saved key alone never does. Chat then also needs a key, and a demo organization or a signed BAA. Claude can answer more kinds of questions, but it costs money, sends chats and records to Anthropic, and can't make changes. The AI scribe always needs Claude.

### Chat

`src/chat/chat-rules.ts` has the rules: which roles can chat, and when an appointment chat is open. Each room belongs to one appointment **or** is one role-to-role conversation (`CONV-000001`), and the database enforces this. Doctor-patient chat needs a confirmed visit with its fee paid or cancelled, and locks 24 hours after the visit ends. Clinical messages on the older Messages page follow the same rule. Administrators can turn chats on or off but can't read other people's messages.

If a doctor has a consultation fee, booking a visit creates it as a desk sale. **Leave the fee blank or set it to 0 when the visit is billed to insurance**, so the patient isn't charged twice.

### Email verification and password reset

Both need email delivery through [Resend](https://resend.com): set `RESEND_API_KEY` and `MAIL_FROM` (an address on a domain verified in Resend). Without them, resending a code and forgot-password return `503` with a clear message. Sign-up still works, but the email isn't verified: an administrator's approval or a private QR code is used instead.

- **Verification codes**: 6 digits from `crypto.randomInt`, stored only as an HMAC keyed with the server secret, valid 10 minutes, 5 wrong attempts lock the code, a new code can be requested after 60 seconds and replaces the old one. Sign-up starts no session; `POST /auth/verify-email` does (or reports `pendingApproval` for staff).
- **Login**: after the password is proven, unverified accounts get `403 EMAIL_NOT_VERIFIED` (and a fresh code), pending staff `403 PENDING_APPROVAL`, and a login through another role's portal `403 WRONG_PORTAL`.
- **Password reset**: single-use link, valid 30 minutes, stored as a SHA-256 hash; completing it revokes every session. Forgot-password and resend answer identically whether or not the email exists.
- Accounts created before this existed were marked verified by the migration.

Invitations are valid for 7 days and single-use. They're emailed when email is set up. The one-time link (`acceptPath`) is also returned to the inviter in case the email doesn't arrive; it can't be retrieved again.

### Two-step sign-in

Staff and patients can use an authenticator app, with recovery codes. When an organization requires it, `AccessTokenGuard` refuses every signed-in route to staff who haven't turned it on, except routes marked `@AllowWithoutTwoFactor()` (their account and setup).

## Authorization

`src/auth/permissions.ts` maps each role to fine-grained permissions (e.g. `claims.submit`, `clinical.read`). Use `@UseGuards(AccessTokenGuard, PermissionsGuard)` with `@RequirePermissions(...)` on new endpoints. `GET /auth/me` returns the resolved permission list for the UI, but every endpoint enforces permissions itself. Administrators do not receive clinical-record access by default.

All queries are scoped by `organizationId`; composite foreign keys keep related records in the same tenant.

## Endpoints

| Method | Path | Access |
|---|---|---|
| POST | `/auth/login`, `/auth/sign-up`, `/auth/qr-preview`, `/auth/code/login`, `/auth/code/reset`, `/auth/accept-invitation`, `/auth/register-organization` | Public (rate-limited) |
| POST | `/auth/code/request` | Public; 5 requests per 10 minutes per IP |
| POST | `/auth/switch-hospital` | Signed in; hospitals where the person has access |
| GET | `/auth/invitations/:token` | Public preview of a pending invitation |
| GET | `/auth/registration-options` | Public; whether email delivery is configured |
| POST | `/auth/verify-email` | Public (rate-limited) |
| GET/POST | `/hospitals`, `/hospitals/join` | Own hospitals; patients and doctors can join more |
| GET | `/doctors` | Signed in; doctors in the current hospital |
| POST | `/enrollment-codes` | `patients.invite` |
| GET/POST | `/chats/...` | Only the two people in each chat |
| Various | `/panel/...` | `users.manage` (own hospital only); the Super Admin can use every account |
| POST | `/auth/resend-verification`, `/auth/forgot-password` | Public; 5 requests per 10 minutes per IP |
| POST | `/auth/reset-password` | Public (rate-limited); single-use token |
| POST | `/contact` | Public website contact form; stored in `ContactMessage` and forwarded to `CONTACT_INBOX` when email is configured; 5 requests per 10 minutes per IP |
| POST | `/auth/refresh`, `/auth/logout` | Refresh cookie |
| GET | `/auth/me` | Signed in |
| GET/POST/DELETE | `/invitations` | `patients.invite`; staff roles also need `users.manage` |
| GET | `/patients`, `/patients/:id` | All roles; patients see only their own chart |
| POST/PATCH | `/patients` | Admin, receptionist |
| GET/PATCH | `/me/profile` | Signed in; role-specific sections (patients: own contact details; doctors: own provider record). Email, role, legal name and DOB are not self-editable |
| POST/DELETE | `/me/avatar` | Signed in; JPEG/PNG/WebP ≤ 2 MB, decoded and re-encoded to 512px WebP (metadata stripped) |
| GET | `/users/:id/avatar` | Same organization; patient pictures only to the patient and staff with `patients.read` |
| POST | `/me/password` | Signed in; revokes all other sessions |
| GET/DELETE | `/me/sessions`, `/me/sessions/:id`, POST `/me/sessions/revoke-others` | Own sessions only |
| GET/PATCH | `/me/preferences` | Signed in; theme, density, sidebar, time zone, notification channels |
| GET | `/notifications`, `/notifications/unread-count`; PATCH `/notifications/:id/read`; POST `/notifications/read-all` | Own notifications only |
| GET | `/search?q=` | Signed in; results limited by permission, patient searches audited |
| GET/PATCH | `/organization` | `organization.manage` |
| GET | `/providers`, `/providers/:id` | `providers.read` |
| GET | `/providers/bookable`, `/providers/:id/availability?date=` | Signed in; names, specialty and free slots only |
| POST/PATCH | `/providers`, `/providers/:id` | `providers.manage`; NPI check digit validated; license change resets verification |
| PUT | `/providers/:id/schedule` | `providers.manage`, or a doctor's own linked record |
| PUT | `/providers/:id/user`, `/providers/:id/license-verification` | `providers.manage`; verification is an audited administrator attestation |
| GET/POST | `/appointments` | Staff: organization; doctors: own schedule; patients: own chart (portal booking, never outside working hours) |
| PATCH | `/appointments/:id` | Reschedule (staff, or doctors on their own schedule); resets confirmation |
| POST | `/appointments/:id/status` | Role-checked transitions; patients may cancel online until 24 h before |
| GET/PATCH | `/users`, `/users/:id` | `users.manage`; can't change own role/status, demote the last admin, or convert patient accounts; changes revoke sessions |
| GET | `/audit-events` | `audit.read`; cursor-paginated, filter by action/date |
| GET | `/dashboard/summary` | Signed in; role-specific figures computed from live records |

The table covers the core endpoints. Each feature's other endpoints are in its controller under `src/`.

## Stored files and keys

With `DATA_ENCRYPTION_KEY` set, uploaded files are encrypted (AES-256-GCM) before they're written to `UPLOAD_DIR`. Files saved before it was set stay unencrypted, but still open. Saving a practice's Stripe or Twilio keys requires it. **Keep a separate safe copy, and don't change it:** without the original key, that data can't be read. Uploads are checked by type, but not scanned for viruses.

## Online payments and texts

Each practice can add its own Stripe and Twilio keys in Administration > Integrations, which also shows the webhook address to enter in each account. A practice without its own keys uses the server's `STRIPE_` and `TWILIO_` keys only if it's the only active organization, or it's named in `INTEGRATIONS_ORGANIZATION`.

- A Stripe account can only record payments for its own practice.
- Each payment, refund and chargeback is saved once, whatever order Stripe's events arrive in. If one can't be saved, the webhook returns an error so Stripe sends it again.
- Refunds and chargebacks come first from money that wasn't applied, then visits with a credit, then other visits (which puts the amount back on the patient's balance), then the desk sale. A failed refund or a won chargeback is undone.

## Website questions (Nodemailer)

Messages from the public site are saved first, then emailed to `CONTACT_INBOX`. If email fails, they're retried every 10 minutes for 7 days. For Gmail, set `SMTP_USER` and an app password in `SMTP_PASS`, then run `npm run mail:test`. SMTP sends only these messages unless `SMTP_USE_FOR=all`. Use that only with a mail provider that has signed a BAA.

## Waiting list, meetings and patient tools (Stage 16)

- **Waiting list (`src/frontdesk/queue.service.ts`).** Today's queue, one line per doctor plus an "any doctor" line. Staff add patients, call the next one, reorder, mark served, remove or put back. Patients join from a link or QR code (personal for one day, or the hospital's poster link). They confirm their last name, date of birth and patient ID; a personal link closes after 8 wrong tries. Joining twice never adds them twice (advisory lock per patient and day). A wait estimate appears only after 3 visits that day have been finished (median minutes per patient). Patients get notices when they join, when they're next, and when they're called.
- **QR links** use `PUBLIC_APP_URL`. `npm run fast` sets it to this computer's Wi-Fi address while testing. A link that only works on this computer is flagged (`phoneReady: false`) and the page warns before anyone prints it. Phones on the same Wi-Fi also need Windows Firewall to allow port 3000.
- **Online meetings (`meeting.service.ts`, `video-provider.ts`).** The front desk books audio or video meetings between a patient and a doctor (no clashes with the doctor's appointments or meetings), or starts a call now. Both get a notice with the link, and a reminder 15 minutes before. The room opens 15 minutes before the start. `VIDEO_PROVIDER=jitsi` (default) or `daily`; see `.env.example`.
- **Reminders (`reminder.service.ts`)** run every minute: "Your appointment is about to begin. Please get ready." 15 minutes before a visit (or, for a patient in the queue, a queue notice), and meeting reminders. Each is sent once (`AutomationMarker`). `AUTOMATIONS_SCHEDULER=off` turns them off.
- **Updates to patients**: admins, receptionists and doctors send an important update that appears in the patient's portal notifications. The audit log records that it was sent, not what it said.
- **Time off**: the admin sees every request with the employee, role, dates and reason, and approves or rejects it with a note. The employee is told the decision and the note.
- **Patients**: export (CSV or Excel, columns by role, never national ID numbers), import from CSV or Excel (billers too), a printable details page, and a medical chart for doctors and billers (signed notes only; every view audited).
- **CMS-1500**: boxes that exist only on the paper form (10a-d, 11a-b, 14-16, 18-20, 22, 24A "to", 24C, 27, 31 date, 32) are saved with the claim (`Claim.paperForm`) while it can still be edited. The page lists required NUCC boxes that are still empty.
- **Diagnosis suggestions**: codes from the active problem list and earlier visits, checked against the loaded ICD-10-CM set, with words the note mentions. Nothing is added by itself; a person adds and saves the codes.

## Saved cards and autopay

Stripe keeps the card. Patients turn autopay on themselves, for each plan or membership, and it covers only what falls due afterwards. Each try has its own key. If Stripe doesn't answer, nothing else is charged for that patient until MedSync has found out what happened. Each practice's Stripe webhook must also send `payment_intent.succeeded`.

## Dates

A claim's `serviceDate` is the visit's date in the practice's time zone, stored at noon UTC (`calendarDay`). Never save the visit's exact time there: 837 files use the UTC date, which can already be the next day for evening visits. Claims created before this was fixed keep their old value.

## Paged lists

History lists use `pageAfter` (`src/common/paging.ts`), and their filters must include `NOT: { id: after }`. Work lists and totals have no limit.

## Tests

- `npm test`: rules that don't need a database.
- `npm run test:db`: the assistant in all 5 roles, trials, currencies, packages, IDs, sign-up, several hospitals, agencies, chat, payments, refunds, autopay, cases, custom reports, paging, chart merging, health records and labs, the waiting list, meetings, time off, patient export and the medical chart on the development database. It creates its own temporary practices and deletes them.

Stop the API before running database tests or scripts.

### Local database (Windows)

`npm run db:dev` starts it and `npm run db:stop` stops it (`scripts/local-db.cjs`). Neither deletes data. Only this PC can connect, on port 5544. The data is in `%LOCALAPPDATA%\medsync-postgres`. Stop the database before copying that folder for a backup. If it doesn't start, look at the newest file in its `data\log` folder.

## Not built

- E-prescribing, lab connections (staff enter orders and results), fax, and direct clearinghouse or real-time eligibility connections
- Full drug-interaction checks, which need a licensed drug database. The app only warns about matching names and a few related drug groups.
- Virus scanning, and cloud storage for uploaded files

## Scheduling rules

- Working hours and date exceptions are wall-clock times in the organization's time zone (`src/common/zoned-time.ts`, DST-safe).
- A booking must fit inside the provider's working windows; staff can override deliberately (`overrideWorkingHours`, audited), patients cannot.
- Provider and patient double-booking is rejected inside a serializable transaction, so concurrent requests can't take the same slot.
- Status flow: Scheduled → Confirmed → Checked in (day of visit only) → In progress → Completed; Cancelled (reason required) and No-show (only after start) are terminal.
