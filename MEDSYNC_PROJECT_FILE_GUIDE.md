# MedSync Billing: project file guide

This guide explains where everything is in the MedSync Billing code and what it does, in simple English.
Use it when you want to change or add a feature and need to know which files to open.

- **Sections 1–11** are written by hand. They explain how each feature works and which files are involved.
- **Sections 12–17** list every file in the project with one line about what it does. They are made
  from the comment at the top of each file by `node scripts/file-guide.mjs`. Run that command after
  adding, moving or renaming files. `node scripts/file-guide.mjs --check` tells you if the guide is
  out of date.

---

## 1. Quick lookup: "I want to change…"

| I want to change… | Start here |
|---|---|
| A portal's left menu (add, rename or move a tab) | `app/_portals/<Portal>/<Portal>Portal.ts`, for example [app/_portals/Biller/BillerPortal.ts](app/_portals/Biller/BillerPortal.ts) |
| Which roles may open a page | `ROUTE_RULES` in [app/lib/navigation.ts](app/lib/navigation.ts) (website) **and** the permission on the API route (see section 4) |
| What a role is allowed to do in the API | [backend/src/access/auth/permissions.ts](backend/src/access/auth/permissions.ts) |
| The look of one page | its page file in `app/_portals/<Portal>/<Tab>/` (section 12 lists the page file of every tab) |
| Buttons, cards, tables, dialogs used everywhere | [app/components/ui/](app/components/ui/) |
| Words shown for statuses (claim, payment, appointment…) | [app/lib/labels.ts](app/lib/labels.ts) |
| Urdu translations | [app/lib/urdu.ts](app/lib/urdu.ts) |
| Money formatting and currency (USD / PKR) | [app/lib/money.ts](app/lib/money.ts) and `formatMoney` users |
| Dates and times in the hospital's time zone | [app/lib/zoned-time.ts](app/lib/zoned-time.ts) |
| How claims are checked before sending | [backend/src/revenue-cycle/billing/claim-scrubber.ts](backend/src/revenue-cycle/billing/claim-scrubber.ts) and [claim-rules.ts](backend/src/revenue-cycle/billing/claim-rules.ts) |
| Claim statuses and what can happen next | [backend/src/revenue-cycle/billing/claim.service.ts](backend/src/revenue-cycle/billing/claim.service.ts) (API) and `CLAIM_STATUS_GUIDE` in [app/lib/labels.ts](app/lib/labels.ts) (website) |
| Posting payments | [backend/src/revenue-cycle/billing/payment.service.ts](backend/src/revenue-cycle/billing/payment.service.ts) |
| Patient statements and balances | [backend/src/revenue-cycle/billing/statement.service.ts](backend/src/revenue-cycle/billing/statement.service.ts) |
| Booking rules for appointments | [backend/src/front-desk/appointments/appointment.service.ts](backend/src/front-desk/appointments/appointment.service.ts) |
| QR code scanning (camera and pictures) | [app/components/QrScanner.tsx](app/components/QrScanner.tsx) |
| MedBot (the AI assistant) | [backend/src/ai-assistant/ai/](backend/src/ai-assistant/ai/) and [app/components/ai/](app/components/ai/) |
| A database table or field | [backend/prisma/schema.prisma](backend/prisma/schema.prisma), then a new migration (section 3) |
| Demo data | [backend/scripts/seed-pakistan-demo.cjs](backend/scripts/seed-pakistan-demo.cjs) |

---

## 2. The big picture

```
Browser
  │  pages, menus, forms (React)
  ▼
Website: Next.js 16, folder app/            deployed on Vercel
  │  every call to /api/v1/... is passed on to the API (MEDSYNC_API_ORIGIN)
  ▼
API: NestJS 11, folder backend/src/          deployed on Railway
  │  controller (route + permission check) → service (the work)
  ▼
Prisma (backend/prisma/schema.prisma)
  ▼
PostgreSQL database
```

**Top-level folders**

| Folder | What is in it |
|---|---|
| [app/](app/) | The website. Public pages, sign-in pages and the five portals. |
| [app/_portals/](app/_portals/) | The real code of every portal page, one folder per portal and one sub-folder per tab. The `_` means Next.js does not turn it into web addresses. |
| [app/dashboard/](app/dashboard/) | One-line route files. Each keeps one web address (like `/dashboard/billing/claims`) and points to its page in `app/_portals`. Also the dashboard frame (`layout.tsx`). |
| [app/components/](app/components/) | Building blocks used by many pages: buttons, cards, dialogs, forms, the QR scanner, MedBot chat. |
| [app/lib/](app/lib/) | Website logic: talking to the API (`*-client.ts`), sign-in state, menus and access rules, labels, money, time zones, translations. |
| [backend/src/](backend/src/) | The API, in 7 areas (section 2 table below). |
| [backend/prisma/](backend/prisma/) | The database design and its migrations. |
| [backend/scripts/](backend/scripts/) | Helper scripts: local database, seeding demo data, creating the Super Admin, email setup. |
| [backend/test/](backend/test/) | Automated tests (`test/` unit tests, `test/db/` database tests). |
| [docs/](docs/) | Deployment notes and the billing gap analysis. |
| [scripts/](scripts/) | `dev.mjs` (start everything locally) and `file-guide.mjs` (rebuild this guide). |

**API areas** (`backend/src/<area>/<module>/`)

| Area | Modules | What it covers |
|---|---|---|
| `access` | accounts, auth, invitations, me, organization, purchases, users | Sign-in, two-step sign-in, sign-up and approval, IDs, hospitals, staff accounts, plans |
| `front-desk` | appointments, frontdesk, providers, scheduling | Booking, check-in, the waiting queue, reminders, kiosks, doctor availability, staff shifts |
| `clinical-care` | clinical, encounters, patient-records, patients | Patient charts, visits and notes, codes, follow-ups, documents, forms, waitlist, letters, vitals |
| `revenue-cycle` | billing, payments-online, sales | Claims, EDI files (837/835), denials, payments, statements, payment plans, reports, point of sale |
| `practice-operations` | business, cases, chat, dashboard, messages, operations, practice, work | Tasks, cases, staff chat, patient messages, dashboards, timesheets, products, custom reports |
| `ai-assistant` | ai | MedBot: questions, record look-ups, actions, emergency checks |
| `platform` | audit, automation, common, contact, health, integrations, mail, notifications, prisma, search, sms | Shared services used by every area |

Inside a module: the **controller** lists the routes and the permission each one needs; the **service**
does the work and talks to the database; the **module** file connects them; **dto** files check the
data sent in a request.

---

## 3. Setup, settings and running locally

| What | Where |
|---|---|
| Start everything (database, API on port 4000, website on port 3000) | `npm run dev` in the project folder ([scripts/dev.mjs](scripts/dev.mjs)) |
| Website settings | `.env.local` (not in Git; example in [.env.example](.env.example)). `MEDSYNC_API_ORIGIN` says where the API is. `NEXT_PUBLIC_DEMO_LOGIN=true` shows demo buttons on sign-in pages. |
| API settings | `backend/.env` (not in Git; example in [backend/.env.example](backend/.env.example)): `DATABASE_URL`, email (`SMTP_*`, `SMTP_USE_FOR`), AI keys. Use `SMTP_USE_FOR=none` locally so no real emails go out. |
| Website security headers, redirects, the `/api/v1` pass-through | [next.config.ts](next.config.ts) |
| Signed-out visitors sent away from portal pages | [proxy.ts](proxy.ts) |
| API start-up (cookies, CORS, validation, rate limits) | [backend/src/main.ts](backend/src/main.ts) and [backend/src/app.module.ts](backend/src/app.module.ts) |
| Change the database | edit [backend/prisma/schema.prisma](backend/prisma/schema.prisma), then `npm run prisma:migrate` in `backend/`. Migrations are applied on deploy with `prisma migrate deploy`. |
| Database rules that run inside PostgreSQL | in the migrations, for example the one-administrator rule, plan limits, the currency lock and automatic IDs |
| Checks on every push | [.github/workflows/checks.yml](.github/workflows/checks.yml) |
| Deployment | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Pushing to `main` deploys the website (Vercel) and API (Railway). |

**Demo data** ([backend/scripts/](backend/scripts/))

| Command (in `backend/`) | What it does |
|---|---|
| `npm run seed:pk-demo -- --hospital <code>` | Preview of the Pakistani demo practice for one sandbox hospital. Add `--apply` to do it. The comment at the top of the script explains every step and every safety check. |
| `npm run seed:demo` | Older: one demo account per portal in the development hospital. |
| `npm run seed:sample` | Older: a small American sample practice. |
| `npm run seed:public-demo` | The public demo hospital whose accounts appear as buttons on the sign-in pages. |
| `npm run seed:ids` | Unused sign-up IDs, to try the sign-up and approval flow. |

---

## 4. Sign-in, accounts and who can see what

**Sign-in.** People sign in on `/portal/<role>/login` with their hospital code, their ID or email,
and their password. Administrators must type both their ID and their email.

| Step | Website | API |
|---|---|---|
| Sign-in form | [app/components/auth/](app/components/auth/), [app/portal/[role]/login/page.tsx](app/portal/[role]/login/page.tsx) | [backend/src/access/auth/auth.controller.ts](backend/src/access/auth/auth.controller.ts) → `login` in [auth.service.ts](backend/src/access/auth/auth.service.ts) |
| Session cookies | — | [auth-cookies.ts](backend/src/access/auth/auth-cookies.ts), [tokens.ts](backend/src/access/auth/tokens.ts) |
| Two-step sign-in (authenticator app) | Settings pages | [two-factor.service.ts](backend/src/access/auth/two-factor.service.ts), [totp.ts](backend/src/access/auth/totp.ts) |
| Sign-in QR codes | [app/qr-login/](app/qr-login/) | [sign-in-qr.service.ts](backend/src/access/auth/sign-in-qr.service.ts) |
| Who is signed in (in the browser) | [app/lib/auth/AuthProvider.tsx](app/lib/auth/AuthProvider.tsx) | `GET /me` in [backend/src/access/me/](backend/src/access/me/) |
| One person in several hospitals | My Hospitals page | [profiles.service.ts](backend/src/access/auth/profiles.service.ts) |
| Sign-up, approval, staff and patient IDs | Patient Sign-ups and User Management pages | [backend/src/access/accounts/](backend/src/access/accounts/) (`enrollment.service.ts`, `panel.service.ts`) |

**Who can see what** is checked in two places. The website check only hides pages; the API check is
the real protection.

1. **Website:** `ROUTE_RULES` in [app/lib/navigation.ts](app/lib/navigation.ts) says which portal may open
   each web address. Other people see "You don't have access to this page". The menu each role sees
   is built by `navigationFor()` in the same file.
2. **API:** every route has `@RequirePermissions(...)`. [permissions.ts](backend/src/access/auth/permissions.ts)
   lists the permissions of each role, [permissions.guard.ts](backend/src/access/auth/permissions.guard.ts)
   checks them, and [access-token.guard.ts](backend/src/access/auth/access-token.guard.ts) checks the
   session. Services add record-level checks too (for example a patient sees only their own records,
   a doctor only their own group sessions, and only the front desk runs the staff waitlist).

---

## 5. The five portals and how to add a tab

| Portal | Menu file | Who uses it |
|---|---|---|
| Admin | [app/_portals/Admin/AdminPortal.ts](app/_portals/Admin/AdminPortal.ts) | Hospital administrator: users, settings, reports, audit |
| Doctor | [app/_portals/Doctor/DoctorPortal.ts](app/_portals/Doctor/DoctorPortal.ts) | Doctors: schedule, charts, notes, coding |
| Biller | [app/_portals/Biller/BillerPortal.ts](app/_portals/Biller/BillerPortal.ts) | Billing specialists: coding, claims, payments, patient bills, reports |
| Receptionist | [app/_portals/Receptionist/ReceptionistPortal.ts](app/_portals/Receptionist/ReceptionistPortal.ts) | Front desk: appointments, check-in, queue, waitlist, insurance |
| Patient | [app/_portals/Patient/PatientPortal.ts](app/_portals/Patient/PatientPortal.ts) | Patients: appointments, health record, bills, messages |

Pages used by more than one portal are in [app/_portals/Shared/](app/_portals/Shared/). The frame around every
portal page (sidebar, top bar, search, notifications) is in [app/_portals/Shell/](app/_portals/Shell/).
Menu items shared by several portals are in [app/_portals/Shared/SharedNavItems.ts](app/_portals/Shared/SharedNavItems.ts).
In the Biller menu, sections marked `billing: true` are the billing work; a solo doctor gets exactly those.

**To add a tab:**
1. Make the page: `app/_portals/<Portal>/<Tab>/<Portal><Tab>Page.tsx`, starting with the two header
   comment lines used by the other pages.
2. Give it a web address: `app/dashboard/<path>/page.tsx` with one line, `export { default } from "@/app/_portals/<Portal>/<Tab>/<Portal><Tab>Page";`.
3. Add it to the portal's menu file (`label`, `href`, `icon`, `status: "ready"`).
4. Add a `ROUTE_RULES` line in [app/lib/navigation.ts](app/lib/navigation.ts) if other roles must not open it.
5. Add the Urdu label in [app/lib/urdu.ts](app/lib/urdu.ts).
6. Run `node scripts/file-guide.mjs` to update this guide.

---

## 6. Appointments, the queue, the waitlist and group sessions

| Feature | Website | API |
|---|---|---|
| Calendar, booking and changes | [app/_portals/Shared/Appointments/](app/_portals/Shared/Appointments/) (`StaffSchedule.tsx`, `BookingDialog.tsx`) | [backend/src/front-desk/appointments/](backend/src/front-desk/appointments/) |
| Doctor availability, time off, staff shifts | Provider Availability, Staff Schedule pages | [backend/src/front-desk/scheduling/](backend/src/front-desk/scheduling/), [backend/src/front-desk/providers/](backend/src/front-desk/providers/) |
| Check-in, waiting queue, kiosks, reminders | Receptionist › Waiting List (Queue), Check-in Kiosks; [app/kiosk/](app/kiosk/), [app/queue/](app/queue/) | [backend/src/front-desk/frontdesk/](backend/src/front-desk/frontdesk/) (`queue.service.ts`, `reminder.service.ts`) |
| Waitlist (front desk only; patients see their own entries) | [Receptionist/Waitlist](app/_portals/Receptionist/Waitlist/), [Patient/Waitlist](app/_portals/Patient/Waitlist/) | [waitlist.service.ts](backend/src/clinical-care/patient-records/waitlist.service.ts) |
| Group sessions (several patients, one time slot) | [app/_portals/Shared/GroupSessions/](app/_portals/Shared/GroupSessions/), [Patient/GroupSessions](app/_portals/Patient/GroupSessions/) | group session routes in [appointment.service.ts](backend/src/front-desk/appointments/appointment.service.ts) (table `GroupSession`; attendees are appointments with `groupSessionId`) |
| Follow-ups the doctor asks for | Follow-ups page | [follow-up.service.ts](backend/src/clinical-care/encounters/follow-up.service.ts) |

All times are stored in UTC and shown in the hospital's time zone (`Organization.timezone`) with the
helpers in [app/lib/zoned-time.ts](app/lib/zoned-time.ts).

---

## 7. Patients, visits and coding

| Feature | Website | API |
|---|---|---|
| Patient list and chart | [app/_portals/Shared/Patients/](app/_portals/Shared/Patients/) | [backend/src/clinical-care/patients/](backend/src/clinical-care/patients/) |
| Visit notes (encounters), signing, amendments | Doctor portal pages | [backend/src/clinical-care/encounters/encounter.service.ts](backend/src/clinical-care/encounters/encounter.service.ts) |
| Diagnosis and procedure codes (ICD-10, CPT) | Medical Coding, ICD-10 Lookup | [code-set.service.ts](backend/src/clinical-care/encounters/code-set.service.ts), [diagnosis-suggestions.service.ts](backend/src/clinical-care/encounters/diagnosis-suggestions.service.ts) |
| Documents, forms, letters, vitals, care plans, labs | chart tabs | [backend/src/clinical-care/patient-records/](backend/src/clinical-care/patient-records/), [backend/src/clinical-care/clinical/](backend/src/clinical-care/clinical/) |

A signed visit is "ready for coding". When the biller codes it, it can become a claim (section 8).

---

## 8. Medical billing and claims

**Path of a claim:** signed visit → coded (Medical Coding / Charge Entry) → claim made →
claim check → biller approves → sent to the insurer (837P file or manual) → insurer's answer →
payment posted (section 9) → any patient share goes on the patient's bill.

| Status | Meaning | Next step |
|---|---|---|
| Draft | Made from a coded visit. Not checked yet. | Run the claim check. |
| Validation failed | The claim check found errors. | Fix the errors and check again. |
| Ready for review | Passed the claim check. | Review and approve it. |
| Approved | Approved, not sent yet. | Send it in a claims file, or record a manual submission. |
| Submitted | Sent to the insurer. | Wait for receipt. |
| Acknowledged | The insurer confirmed receipt. | Wait for the decision. |
| In adjudication | The insurer is deciding. | Wait for payment, or record a denial. |
| Rejected | Refused before processing (data error). | Correct and resubmit. |
| Denied | Processed and refused. | Correct and resubmit, appeal, or close. |
| Partially paid | Part paid; the insurer owes the rest. | Post the rest, or record a denial. |
| Paid | Paid in full. | Nothing more from the insurer. |
| Corrected | Reopened to fix after a rejection or denial. | Check, approve and send again. |
| Closed | Closed with a reason. | No more work. |

| Part | Files |
|---|---|
| Claims list, claim detail, status guide | [app/_portals/Biller/Claims/](app/_portals/Biller/Claims/), text in `CLAIM_STATUS_GUIDE` in [app/lib/labels.ts](app/lib/labels.ts) |
| Making claims and moving them between statuses | [claim.service.ts](backend/src/revenue-cycle/billing/claim.service.ts), [claim-readiness.ts](backend/src/revenue-cycle/billing/claim-readiness.ts) |
| Claim check | [claim-scrubber.ts](backend/src/revenue-cycle/billing/claim-scrubber.ts), [claim-rules.ts](backend/src/revenue-cycle/billing/claim-rules.ts), [billing-rules.ts](backend/src/revenue-cycle/billing/billing-rules.ts) |
| Electronic files: 837P/837I out, 835 and 277 in | [edi-837.ts](backend/src/revenue-cycle/billing/edi-837.ts), [edi-837i.ts](backend/src/revenue-cycle/billing/edi-837i.ts), [edi-835.ts](backend/src/revenue-cycle/billing/edi-835.ts), [edi-inbound.service.ts](backend/src/revenue-cycle/billing/edi-inbound.service.ts), [edi.service.ts](backend/src/revenue-cycle/billing/edi.service.ts) |
| Paper form (CMS-1500) | [cms1500.ts](backend/src/revenue-cycle/billing/cms1500.ts), [claim-form.ts](backend/src/revenue-cycle/billing/claim-form.ts) |
| Denials, appeals, denial insights | [denial.service.ts](backend/src/revenue-cycle/billing/denial.service.ts), [denial-insights.service.ts](backend/src/revenue-cycle/billing/denial-insights.service.ts) |
| Secondary insurance | [cob-lines.ts](backend/src/revenue-cycle/billing/cob-lines.ts), [edi-cob.ts](backend/src/revenue-cycle/billing/edi-cob.ts) |
| Prior authorizations, payer contracts, eligibility | [prior-auth.service.ts](backend/src/revenue-cycle/billing/prior-auth.service.ts), [contract.service.ts](backend/src/revenue-cycle/billing/contract.service.ts), eligibility pages |
| Reports, A/R | [report.service.ts](backend/src/revenue-cycle/billing/report.service.ts), [receivables.service.ts](backend/src/revenue-cycle/billing/receivables.service.ts), [performance-report.service.ts](backend/src/revenue-cycle/billing/performance-report.service.ts) |

---

## 9. Payments, statements and patient bills

**Payments have three steps** (Biller › Payments & Remittances):
1. **Record** the money exactly as received: from an insurer (EOB/ERA) or from a patient. Status: *Not posted*.
2. **Apply** it to the claims it pays, with adjustments and the patient's share.
3. **Post** it. Only posting changes claims and balances. A payment can be posted only when it is applied to at least one claim.

**A patient's balance** on a claim = the patient's share set by the insurer − what the patient paid −
write-offs + refunds. Only posted payments count. The calculation is `claimFinancials` in
[claim-scrubber.ts](backend/src/revenue-cycle/billing/claim-scrubber.ts).

| Part | Website | API |
|---|---|---|
| Payments and remittances | [app/_portals/Biller/Payments/](app/_portals/Biller/Payments/) | [payment.service.ts](backend/src/revenue-cycle/billing/payment.service.ts) |
| Patient invoices: who owes, statements sent, credits and refunds | [app/_portals/Biller/PatientInvoices/](app/_portals/Biller/PatientInvoices/) | [statement.service.ts](backend/src/revenue-cycle/billing/statement.service.ts), [patient-account.service.ts](backend/src/revenue-cycle/billing/patient-account.service.ts) |
| Payment plans (no automatic charging unless the patient agrees) | Payment Plans page | [patient-account.service.ts](backend/src/revenue-cycle/billing/patient-account.service.ts), [autopay.service.ts](backend/src/revenue-cycle/billing/autopay.service.ts) |
| Patient's own bills and statements | [app/_portals/Patient/](app/_portals/Patient/) Billing tabs | statement routes for patients |
| Online card payments (test mode) | Saved Card page | [backend/src/revenue-cycle/payments-online/](backend/src/revenue-cycle/payments-online/) |
| Point of sale, products, packages, gift cards | Point of Sale, Products & Packages | [backend/src/revenue-cycle/sales/](backend/src/revenue-cycle/sales/) |
| Currency | Each hospital charges in USD or PKR (`Organization.currency`). It can't change once money is recorded (a database rule). | [app/lib/money.ts](app/lib/money.ts) |

---

## 10. QR codes

| Use | How it works | Files |
|---|---|---|
| Patient joins with a QR code | Front desk or admin makes a QR code for a patient's chart (Patient QR Code page). The patient scans it on the sign-up page, and the new account is linked to that chart. | [app/_portals/Receptionist/PatientQRCode/](app/_portals/Receptionist/PatientQRCode/), [app/components/auth/SignUpForm.tsx](app/components/auth/SignUpForm.tsx), [enrollment.service.ts](backend/src/access/accounts/enrollment.service.ts) (table `EnrollmentCode`) |
| Join another hospital | My Hospitals page, scan the hospital's QR code | [app/_portals/Shared/Account/MyHospitals/MyHospitalsPage.tsx](app/_portals/Shared/Account/MyHospitals/MyHospitalsPage.tsx) |
| Sign in with a QR code | A signed-in person makes a sign-in QR; opening it signs in on another device | [app/qr-login/](app/qr-login/), [sign-in-qr.service.ts](backend/src/access/auth/sign-in-qr.service.ts) |
| The scanner itself | Camera (back camera, keeps scanning the full frame and the middle) or a picture from the gallery (tries several sizes and centre crops, so small codes in big phone photos are found). Uses the browser's built-in barcode reader when there is one, otherwise the `jsqr` library. Clear messages for blocked, missing or busy cameras and for pages not on HTTPS. | [app/components/QrScanner.tsx](app/components/QrScanner.tsx) |

---

## 11. MedBot (AI), communication and other modules

| Module | Website | API |
|---|---|---|
| MedBot chat and AI actions | [app/components/ai/](app/components/ai/), AI Chat pages | [backend/src/ai-assistant/ai/](backend/src/ai-assistant/ai/) (`ai.service.ts`, `assistant/`, `emergency.ts`, `prompts.ts`). It reads records only in a sandbox hospital unless a BAA is in place. |
| Staff chat | Chat pages | [backend/src/practice-operations/chat/](backend/src/practice-operations/chat/) |
| Patient messages | Messages pages | [backend/src/practice-operations/messages/](backend/src/practice-operations/messages/) |
| Tasks, My Work, cases | Tasks, My Work, Cases pages | [backend/src/practice-operations/work/](backend/src/practice-operations/work/), [backend/src/practice-operations/cases/](backend/src/practice-operations/cases/) |
| Dashboards (overview pages) | [app/_portals/Shared/components/dashboards/](app/_portals/Shared/components/dashboards/) | [backend/src/practice-operations/dashboard/](backend/src/practice-operations/dashboard/) |
| Timesheets, staff schedule, products, growth | the matching pages | [backend/src/practice-operations/business/](backend/src/practice-operations/business/), [operations/](backend/src/practice-operations/operations/), [practice/](backend/src/practice-operations/practice/) |
| Notifications (bell), email, text messages | top bar | [backend/src/platform/notifications/](backend/src/platform/notifications/), [mail/](backend/src/platform/mail/), [sms/](backend/src/platform/sms/) |
| Automations (reminders, statements, follow-up jobs) | Admin › Automations | [backend/src/platform/automation/](backend/src/platform/automation/) |
| Audit log | Admin › Audit Logs | [backend/src/platform/audit/](backend/src/platform/audit/) |
| Search (Ctrl K) | top bar | [backend/src/platform/search/](backend/src/platform/search/) |
| Integrations (clearinghouse, eligibility) | Admin › Integrations | [backend/src/platform/integrations/](backend/src/platform/integrations/) |

---

<!-- generated:start (made by scripts/file-guide.mjs; edit above this line, not below) -->

## 12. Every portal's menu (tabs)

Read from each portal's main menu file. "Page file" is where the page's code lives. A solo doctor's menu also gets the Biller's billing sections and an Administration section (see [app/lib/navigation.ts](app/lib/navigation.ts)). Every portal also has the Account section: My Hospitals, My Profile and Settings.

### Admin portal: [app/_portals/Admin/AdminPortal.ts](app/_portals/Admin/AdminPortal.ts)

| Section | Tab | Web address | Page file |
|---|---|---|---|
| Workspace | Admin Panel | `/dashboard/admin/panel` | [app/_portals/Admin/Panel/AdminPanelPage.tsx](app/_portals/Admin/Panel/AdminPanelPage.tsx) |
| Workspace | Overview | `/dashboard/admin` | [app/_portals/Admin/Dashboard/AdminDashboardPage.tsx](app/_portals/Admin/Dashboard/AdminDashboardPage.tsx) |
| Workspace | Chat | `/dashboard/chat` | [app/_portals/Shared/TeamChat/TeamChatPage.tsx](app/_portals/Shared/TeamChat/TeamChatPage.tsx) |
| Workspace | Patient QR Code | `/dashboard/patient-qr` | [app/_portals/Receptionist/PatientQRCode/ReceptionistPatientQRCodePage.tsx](app/_portals/Receptionist/PatientQRCode/ReceptionistPatientQRCodePage.tsx) |
| Workspace | My Work | `/dashboard/work` | [app/_portals/Shared/MyWork/MyWorkPage.tsx](app/_portals/Shared/MyWork/MyWorkPage.tsx) |
| Workspace | Tasks | `/dashboard/tasks` | [app/_portals/Shared/Tasks/TasksPage.tsx](app/_portals/Shared/Tasks/TasksPage.tsx) |
| Workspace | Cases | `/dashboard/cases` | [app/_portals/Shared/Cases/CasesPage.tsx](app/_portals/Shared/Cases/CasesPage.tsx) |
| Patients & Scheduling | Patients | `/dashboard/patients` | [app/_portals/Shared/Patients/PatientsPage.tsx](app/_portals/Shared/Patients/PatientsPage.tsx) |
| Patients & Scheduling | Appointments | `/dashboard/appointments` | [app/_portals/Shared/Appointments/AppointmentsPage.tsx](app/_portals/Shared/Appointments/AppointmentsPage.tsx) |
| Patients & Scheduling | Providers | `/dashboard/providers` | [app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx](app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx) |
| Patients & Scheduling | Follow-ups | `/dashboard/follow-ups` | [app/_portals/Shared/FollowUps/FollowUpsPage.tsx](app/_portals/Shared/FollowUps/FollowUpsPage.tsx) |
| Patients & Scheduling | Waiting List (Queue) | `/dashboard/queue` | [app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx](app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx) |
| Patients & Scheduling | Group Sessions | `/dashboard/classes` | [app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx](app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx) |
| Patients & Scheduling | Forms | `/dashboard/forms` | [app/_portals/Shared/Forms/FormsPage.tsx](app/_portals/Shared/Forms/FormsPage.tsx) |
| Patients & Scheduling | Import Patients | `/dashboard/patients/import` | [app/_portals/Shared/Patients/Import/PatientsImportPage.tsx](app/_portals/Shared/Patients/Import/PatientsImportPage.tsx) |
| Patients & Scheduling | Patient Ratings | `/dashboard/reviews` | [app/_portals/Admin/PatientRatings/AdminPatientRatingsPage.tsx](app/_portals/Admin/PatientRatings/AdminPatientRatingsPage.tsx) |
| Staff | Staff Schedule | `/dashboard/staff-schedule` | [app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx](app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx) |
| Staff | Time-off Requests | `/dashboard/admin/time-off` | [app/_portals/Admin/TimeOffRequests/AdminTimeOffRequestsPage.tsx](app/_portals/Admin/TimeOffRequests/AdminTimeOffRequestsPage.tsx) |
| Staff | Staff Timesheets | `/dashboard/admin/timesheets` | [app/_portals/Admin/Timesheets/AdminTimesheetsPage.tsx](app/_portals/Admin/Timesheets/AdminTimesheetsPage.tsx) |
| Staff | My Timesheet | `/dashboard/timesheet` | [app/_portals/Shared/Timesheet/TimesheetPage.tsx](app/_portals/Shared/Timesheet/TimesheetPage.tsx) |
| Reports & Sales | Reports | `/dashboard/admin/reports` | [app/_portals/Admin/Reports/AdminReportsPage.tsx](app/_portals/Admin/Reports/AdminReportsPage.tsx) |
| Reports & Sales | Custom Reports | `/dashboard/custom-reports` | [app/_portals/Shared/CustomReports/CustomReportsPage.tsx](app/_portals/Shared/CustomReports/CustomReportsPage.tsx) |
| Reports & Sales | Practice Growth | `/dashboard/growth` | [app/_portals/Shared/PracticeGrowth/PracticeGrowthPage.tsx](app/_portals/Shared/PracticeGrowth/PracticeGrowthPage.tsx) |
| Reports & Sales | Point of Sale | `/dashboard/sales` | [app/_portals/Shared/PointOfSale/PointOfSalePage.tsx](app/_portals/Shared/PointOfSale/PointOfSalePage.tsx) |
| Reports & Sales | Denial Insights | `/dashboard/billing/denials/insights` | [app/_portals/Biller/Denials/Insights/BillerDenialsInsightsPage.tsx](app/_portals/Biller/Denials/Insights/BillerDenialsInsightsPage.tsx) |
| Reports & Sales | Location Report | `/dashboard/location-report` | [app/_portals/Shared/LocationReport/LocationReportPage.tsx](app/_portals/Shared/LocationReport/LocationReportPage.tsx) |
| Intelligence | AI Chat | `/dashboard/ai-chat` | [app/_portals/Shared/AIChat/AIChatPage.tsx](app/_portals/Shared/AIChat/AIChatPage.tsx) |
| Administration | User Management | `/dashboard/admin/users` | [app/_portals/Admin/UserManagement/AdminUserManagementPage.tsx](app/_portals/Admin/UserManagement/AdminUserManagementPage.tsx) |
| Administration | Hospital Settings | `/dashboard/admin/organization` | [app/_portals/Admin/HospitalSettings/AdminHospitalSettingsPage.tsx](app/_portals/Admin/HospitalSettings/AdminHospitalSettingsPage.tsx) |
| Administration | Login Activity | `/dashboard/admin/login-activity` | [app/_portals/Admin/LoginActivity/AdminLoginActivityPage.tsx](app/_portals/Admin/LoginActivity/AdminLoginActivityPage.tsx) |
| Administration | Locations & Rooms | `/dashboard/admin/locations` | [app/_portals/Admin/LocationsAndRooms/AdminLocationsAndRoomsPage.tsx](app/_portals/Admin/LocationsAndRooms/AdminLocationsAndRoomsPage.tsx) |
| Administration | Scheduling Rules | `/dashboard/admin/scheduling` | [app/_portals/Admin/SchedulingRules/AdminSchedulingRulesPage.tsx](app/_portals/Admin/SchedulingRules/AdminSchedulingRulesPage.tsx) |
| Administration | Check-in Kiosks | `/dashboard/kiosks` | [app/_portals/Receptionist/CheckInKiosks/ReceptionistCheckInKiosksPage.tsx](app/_portals/Receptionist/CheckInKiosks/ReceptionistCheckInKiosksPage.tsx) |
| Administration | Products & Packages | `/dashboard/catalog` | [app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx](app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx) |
| Administration | Audit Logs | `/dashboard/admin/audit-logs` | [app/_portals/Admin/AuditLogs/AdminAuditLogsPage.tsx](app/_portals/Admin/AuditLogs/AdminAuditLogsPage.tsx) |
| Administration | Integrations | `/dashboard/admin/integrations` | [app/_portals/Admin/Integrations/AdminIntegrationsPage.tsx](app/_portals/Admin/Integrations/AdminIntegrationsPage.tsx) |
| Administration | Automations | `/dashboard/admin/automations` | [app/_portals/Admin/Automations/AdminAutomationsPage.tsx](app/_portals/Admin/Automations/AdminAutomationsPage.tsx) |
| Administration | System Monitoring | `/dashboard/admin/system` | [app/_portals/Admin/SystemMonitoring/AdminSystemMonitoringPage.tsx](app/_portals/Admin/SystemMonitoring/AdminSystemMonitoringPage.tsx) |
| Administration | Data Management | `/dashboard/admin/data` | [app/_portals/Admin/DataManagement/AdminDataManagementPage.tsx](app/_portals/Admin/DataManagement/AdminDataManagementPage.tsx) |

### Doctor portal: [app/_portals/Doctor/DoctorPortal.ts](app/_portals/Doctor/DoctorPortal.ts)

| Section | Tab | Web address | Page file |
|---|---|---|---|
| Workspace | Overview | `/dashboard/doctor` | [app/_portals/Doctor/Dashboard/DoctorDashboardPage.tsx](app/_portals/Doctor/Dashboard/DoctorDashboardPage.tsx) |
| Workspace | Chat | `/dashboard/chat` | [app/_portals/Shared/TeamChat/TeamChatPage.tsx](app/_portals/Shared/TeamChat/TeamChatPage.tsx) |
| Workspace | Messages | `/dashboard/messages` | [app/_portals/Shared/Messages/MessagesPage.tsx](app/_portals/Shared/Messages/MessagesPage.tsx) |
| Workspace | My Work | `/dashboard/work` | [app/_portals/Shared/MyWork/MyWorkPage.tsx](app/_portals/Shared/MyWork/MyWorkPage.tsx) |
| Workspace | Tasks | `/dashboard/tasks` | [app/_portals/Shared/Tasks/TasksPage.tsx](app/_portals/Shared/Tasks/TasksPage.tsx) |
| Workspace | Cases | `/dashboard/cases` | [app/_portals/Shared/Cases/CasesPage.tsx](app/_portals/Shared/Cases/CasesPage.tsx) |
| Patients & Visits | Appointments | `/dashboard/appointments` | [app/_portals/Shared/Appointments/AppointmentsPage.tsx](app/_portals/Shared/Appointments/AppointmentsPage.tsx) |
| Patients & Visits | Waiting List (Queue) | `/dashboard/queue` | [app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx](app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx) |
| Patients & Visits | Patients | `/dashboard/patients` | [app/_portals/Shared/Patients/PatientsPage.tsx](app/_portals/Shared/Patients/PatientsPage.tsx) |
| Patients & Visits | Follow-ups | `/dashboard/follow-ups` | [app/_portals/Shared/FollowUps/FollowUpsPage.tsx](app/_portals/Shared/FollowUps/FollowUpsPage.tsx) |
| Patients & Visits | Group Sessions | `/dashboard/classes` | [app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx](app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx) |
| Patients & Visits | Forms | `/dashboard/forms` | [app/_portals/Shared/Forms/FormsPage.tsx](app/_portals/Shared/Forms/FormsPage.tsx) |
| Clinical Notes | Encounters & Notes | `/dashboard/encounters` | [app/_portals/Doctor/Encounters/DoctorEncountersPage.tsx](app/_portals/Doctor/Encounters/DoctorEncountersPage.tsx) |
| Clinical Notes | Note Templates | `/dashboard/note-templates` | [app/_portals/Doctor/NoteTemplates/DoctorNoteTemplatesPage.tsx](app/_portals/Doctor/NoteTemplates/DoctorNoteTemplatesPage.tsx) |
| Clinical Notes | Saved Phrases | `/dashboard/phrases` | [app/_portals/Doctor/SavedPhrases/DoctorSavedPhrasesPage.tsx](app/_portals/Doctor/SavedPhrases/DoctorSavedPhrasesPage.tsx) |
| Revenue Cycle | Coding Review | `/dashboard/coding` | [app/_portals/Biller/Coding/BillerCodingPage.tsx](app/_portals/Biller/Coding/BillerCodingPage.tsx) |
| Reports | Visit Reports | `/dashboard/doctor/reports` | [app/_portals/Doctor/VisitReports/DoctorVisitReportsPage.tsx](app/_portals/Doctor/VisitReports/DoctorVisitReportsPage.tsx) |
| Reports | Practice Growth | `/dashboard/growth` | [app/_portals/Shared/PracticeGrowth/PracticeGrowthPage.tsx](app/_portals/Shared/PracticeGrowth/PracticeGrowthPage.tsx) |
| Reports | Location Report | `/dashboard/location-report` | [app/_portals/Shared/LocationReport/LocationReportPage.tsx](app/_portals/Shared/LocationReport/LocationReportPage.tsx) |
| Staff | My Schedule | `/dashboard/providers` | [app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx](app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx) |
| Staff | Staff Schedule | `/dashboard/staff-schedule` | [app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx](app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx) |
| Staff | Timesheet | `/dashboard/timesheet` | [app/_portals/Shared/Timesheet/TimesheetPage.tsx](app/_portals/Shared/Timesheet/TimesheetPage.tsx) |
| Intelligence | AI Chat | `/dashboard/ai-chat` | [app/_portals/Shared/AIChat/AIChatPage.tsx](app/_portals/Shared/AIChat/AIChatPage.tsx) |

### Biller portal: [app/_portals/Biller/BillerPortal.ts](app/_portals/Biller/BillerPortal.ts)

| Section | Tab | Web address | Page file |
|---|---|---|---|
| Workspace | Overview | `/dashboard/billing` | [app/_portals/Biller/Dashboard/BillerDashboardPage.tsx](app/_portals/Biller/Dashboard/BillerDashboardPage.tsx) |
| Workspace | My Work | `/dashboard/work` | [app/_portals/Shared/MyWork/MyWorkPage.tsx](app/_portals/Shared/MyWork/MyWorkPage.tsx) |
| Workspace | Tasks | `/dashboard/tasks` | [app/_portals/Shared/Tasks/TasksPage.tsx](app/_portals/Shared/Tasks/TasksPage.tsx) |
| Workspace | Cases | `/dashboard/cases` | [app/_portals/Shared/Cases/CasesPage.tsx](app/_portals/Shared/Cases/CasesPage.tsx) |
| Workspace | Patients | `/dashboard/patients` | [app/_portals/Shared/Patients/PatientsPage.tsx](app/_portals/Shared/Patients/PatientsPage.tsx) |
| Workspace | Import Patients | `/dashboard/patients/import` | [app/_portals/Shared/Patients/Import/PatientsImportPage.tsx](app/_portals/Shared/Patients/Import/PatientsImportPage.tsx) |
| Workspace | Messages | `/dashboard/messages` | [app/_portals/Shared/Messages/MessagesPage.tsx](app/_portals/Shared/Messages/MessagesPage.tsx) |
| Workspace | Chat | `/dashboard/chat` | [app/_portals/Shared/TeamChat/TeamChatPage.tsx](app/_portals/Shared/TeamChat/TeamChatPage.tsx) |
| Workspace | Timesheet | `/dashboard/timesheet` | [app/_portals/Shared/Timesheet/TimesheetPage.tsx](app/_portals/Shared/Timesheet/TimesheetPage.tsx) |
| Workspace | Staff Schedule | `/dashboard/staff-schedule` | [app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx](app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx) |
| Coding & Charges | Medical Coding | `/dashboard/coding` | [app/_portals/Biller/Coding/BillerCodingPage.tsx](app/_portals/Biller/Coding/BillerCodingPage.tsx) |
| Coding & Charges | ICD-10 Lookup | `/dashboard/coding/icd10` | [app/_portals/Biller/Coding/Icd10Lookup/BillerCodingIcd10LookupPage.tsx](app/_portals/Biller/Coding/Icd10Lookup/BillerCodingIcd10LookupPage.tsx) |
| Coding & Charges | Charge Entry | `/dashboard/billing/charges` | [app/_portals/Biller/ChargeEntry/BillerChargeEntryPage.tsx](app/_portals/Biller/ChargeEntry/BillerChargeEntryPage.tsx) |
| Coding & Charges | Blank Superbill | `/dashboard/billing/superbill` | [app/_portals/Biller/BlankSuperbill/BillerBlankSuperbillPage.tsx](app/_portals/Biller/BlankSuperbill/BillerBlankSuperbillPage.tsx) |
| Claims & Denials | Claims | `/dashboard/billing/claims` | [app/_portals/Biller/Claims/BillerClaimsPage.tsx](app/_portals/Biller/Claims/BillerClaimsPage.tsx) |
| Claims & Denials | Electronic Claims (837P) | `/dashboard/billing/edi` | [app/_portals/Biller/ElectronicClaims/BillerElectronicClaimsPage.tsx](app/_portals/Biller/ElectronicClaims/BillerElectronicClaimsPage.tsx) |
| Claims & Denials | Prior Authorizations | `/dashboard/billing/prior-auths` | [app/_portals/Biller/PriorAuthorizations/BillerPriorAuthorizationsPage.tsx](app/_portals/Biller/PriorAuthorizations/BillerPriorAuthorizationsPage.tsx) |
| Claims & Denials | Batch Eligibility (270) | `/dashboard/billing/eligibility-batch` | [app/_portals/Biller/BatchEligibility/BillerBatchEligibilityPage.tsx](app/_portals/Biller/BatchEligibility/BillerBatchEligibilityPage.tsx) |
| Claims & Denials | Rejections & Denials | `/dashboard/billing/denials` | [app/_portals/Biller/Denials/BillerDenialsPage.tsx](app/_portals/Biller/Denials/BillerDenialsPage.tsx) |
| Claims & Denials | Claim Rules | `/dashboard/billing/claim-rules` | [app/_portals/Biller/ClaimRules/BillerClaimRulesPage.tsx](app/_portals/Biller/ClaimRules/BillerClaimRulesPage.tsx) |
| Insurance Payments | Payments & Remittances | `/dashboard/billing/payments` | [app/_portals/Biller/Payments/BillerPaymentsPage.tsx](app/_portals/Biller/Payments/BillerPaymentsPage.tsx) |
| Insurance Payments | Clearinghouse Files | `/dashboard/billing/remittances` | [app/_portals/Biller/ClearinghouseFiles/BillerClearinghouseFilesPage.tsx](app/_portals/Biller/ClearinghouseFiles/BillerClearinghouseFilesPage.tsx) |
| Insurance Payments | Reconciliation | `/dashboard/billing/reconciliation` | [app/_portals/Biller/Reconciliation/BillerReconciliationPage.tsx](app/_portals/Biller/Reconciliation/BillerReconciliationPage.tsx) |
| Insurance Payments | Payer Contracts | `/dashboard/billing/contracts` | [app/_portals/Biller/PayerContracts/BillerPayerContractsPage.tsx](app/_portals/Biller/PayerContracts/BillerPayerContractsPage.tsx) |
| Patient Billing | Patient Invoices | `/dashboard/billing/invoices` | [app/_portals/Biller/PatientInvoices/BillerPatientInvoicesPage.tsx](app/_portals/Biller/PatientInvoices/BillerPatientInvoicesPage.tsx) |
| Patient Billing | Payment Plans | `/dashboard/billing/payment-plans` | [app/_portals/Biller/PaymentPlans/BillerPaymentPlansPage.tsx](app/_portals/Biller/PaymentPlans/BillerPaymentPlansPage.tsx) |
| Patient Billing | Point of Sale | `/dashboard/sales` | [app/_portals/Shared/PointOfSale/PointOfSalePage.tsx](app/_portals/Shared/PointOfSale/PointOfSalePage.tsx) |
| Patient Billing | Products & Packages | `/dashboard/catalog` | [app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx](app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx) |
| Reports | Accounts Receivable | `/dashboard/billing/receivables` | [app/_portals/Biller/AccountsReceivable/BillerAccountsReceivablePage.tsx](app/_portals/Biller/AccountsReceivable/BillerAccountsReceivablePage.tsx) |
| Reports | Billing Reports | `/dashboard/billing/reports` | [app/_portals/Biller/Reports/BillerReportsPage.tsx](app/_portals/Biller/Reports/BillerReportsPage.tsx) |
| Reports | Denial Insights | `/dashboard/billing/denials/insights` | [app/_portals/Biller/Denials/Insights/BillerDenialsInsightsPage.tsx](app/_portals/Biller/Denials/Insights/BillerDenialsInsightsPage.tsx) |
| Reports | Custom Reports | `/dashboard/custom-reports` | [app/_portals/Shared/CustomReports/CustomReportsPage.tsx](app/_portals/Shared/CustomReports/CustomReportsPage.tsx) |
| Intelligence | AI Chat | `/dashboard/ai-chat` | [app/_portals/Shared/AIChat/AIChatPage.tsx](app/_portals/Shared/AIChat/AIChatPage.tsx) |

### Receptionist portal: [app/_portals/Receptionist/ReceptionistPortal.ts](app/_portals/Receptionist/ReceptionistPortal.ts)

| Section | Tab | Web address | Page file |
|---|---|---|---|
| Workspace | Overview | `/dashboard/receptionist` | [app/_portals/Receptionist/Dashboard/ReceptionistDashboardPage.tsx](app/_portals/Receptionist/Dashboard/ReceptionistDashboardPage.tsx) |
| Workspace | Chat | `/dashboard/chat` | [app/_portals/Shared/TeamChat/TeamChatPage.tsx](app/_portals/Shared/TeamChat/TeamChatPage.tsx) |
| Workspace | Messages | `/dashboard/messages` | [app/_portals/Shared/Messages/MessagesPage.tsx](app/_portals/Shared/Messages/MessagesPage.tsx) |
| Workspace | My Work | `/dashboard/work` | [app/_portals/Shared/MyWork/MyWorkPage.tsx](app/_portals/Shared/MyWork/MyWorkPage.tsx) |
| Workspace | Tasks | `/dashboard/tasks` | [app/_portals/Shared/Tasks/TasksPage.tsx](app/_portals/Shared/Tasks/TasksPage.tsx) |
| Workspace | Cases | `/dashboard/cases` | [app/_portals/Shared/Cases/CasesPage.tsx](app/_portals/Shared/Cases/CasesPage.tsx) |
| Front Desk | Appointments | `/dashboard/appointments` | [app/_portals/Shared/Appointments/AppointmentsPage.tsx](app/_portals/Shared/Appointments/AppointmentsPage.tsx) |
| Front Desk | Waiting List (Queue) | `/dashboard/queue` | [app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx](app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx) |
| Front Desk | Waitlist | `/dashboard/waitlist` | [app/_portals/Receptionist/Waitlist/ReceptionistWaitlistPage.tsx](app/_portals/Receptionist/Waitlist/ReceptionistWaitlistPage.tsx) |
| Front Desk | Check-in Kiosks | `/dashboard/kiosks` | [app/_portals/Receptionist/CheckInKiosks/ReceptionistCheckInKiosksPage.tsx](app/_portals/Receptionist/CheckInKiosks/ReceptionistCheckInKiosksPage.tsx) |
| Front Desk | Follow-ups | `/dashboard/follow-ups` | [app/_portals/Shared/FollowUps/FollowUpsPage.tsx](app/_portals/Shared/FollowUps/FollowUpsPage.tsx) |
| Front Desk | Group Sessions | `/dashboard/classes` | [app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx](app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx) |
| Front Desk | Provider Availability | `/dashboard/providers` | [app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx](app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx) |
| Front Desk | Doctors | `/dashboard/doctors` | [app/_portals/Shared/Doctors/DoctorsPage.tsx](app/_portals/Shared/Doctors/DoctorsPage.tsx) |
| Patients | Patients | `/dashboard/patients` | [app/_portals/Shared/Patients/PatientsPage.tsx](app/_portals/Shared/Patients/PatientsPage.tsx) |
| Patients | Patient Sign-ups | `/dashboard/patient-requests` | [app/_portals/Receptionist/PatientSignUps/ReceptionistPatientSignUpsPage.tsx](app/_portals/Receptionist/PatientSignUps/ReceptionistPatientSignUpsPage.tsx) |
| Patients | Patient QR Code | `/dashboard/patient-qr` | [app/_portals/Receptionist/PatientQRCode/ReceptionistPatientQRCodePage.tsx](app/_portals/Receptionist/PatientQRCode/ReceptionistPatientQRCodePage.tsx) |
| Patients | Insurance & Eligibility | `/dashboard/eligibility` | [app/_portals/Receptionist/InsuranceEligibility/ReceptionistInsuranceEligibilityPage.tsx](app/_portals/Receptionist/InsuranceEligibility/ReceptionistInsuranceEligibilityPage.tsx) |
| Patients | Forms | `/dashboard/forms` | [app/_portals/Shared/Forms/FormsPage.tsx](app/_portals/Shared/Forms/FormsPage.tsx) |
| Patients | Import Patients | `/dashboard/patients/import` | [app/_portals/Shared/Patients/Import/PatientsImportPage.tsx](app/_portals/Shared/Patients/Import/PatientsImportPage.tsx) |
| Sales | Point of Sale | `/dashboard/sales` | [app/_portals/Shared/PointOfSale/PointOfSalePage.tsx](app/_portals/Shared/PointOfSale/PointOfSalePage.tsx) |
| Sales | Products & Packages | `/dashboard/catalog` | [app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx](app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx) |
| Staff | Staff Schedule | `/dashboard/staff-schedule` | [app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx](app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx) |
| Staff | Timesheet | `/dashboard/timesheet` | [app/_portals/Shared/Timesheet/TimesheetPage.tsx](app/_portals/Shared/Timesheet/TimesheetPage.tsx) |
| Intelligence | AI Chat | `/dashboard/ai-chat` | [app/_portals/Shared/AIChat/AIChatPage.tsx](app/_portals/Shared/AIChat/AIChatPage.tsx) |

### Patient portal: [app/_portals/Patient/PatientPortal.ts](app/_portals/Patient/PatientPortal.ts)

| Section | Tab | Web address | Page file |
|---|---|---|---|
| My Care | Overview | `/dashboard/patient` | [app/_portals/Patient/Dashboard/PatientDashboardPage.tsx](app/_portals/Patient/Dashboard/PatientDashboardPage.tsx) |
| My Care | Doctors | `/dashboard/doctors` | [app/_portals/Shared/Doctors/DoctorsPage.tsx](app/_portals/Shared/Doctors/DoctorsPage.tsx) |
| My Care | Chat | `/dashboard/chat` | [app/_portals/Shared/TeamChat/TeamChatPage.tsx](app/_portals/Shared/TeamChat/TeamChatPage.tsx) |
| My Care | Appointments | `/dashboard/appointments` | [app/_portals/Shared/Appointments/AppointmentsPage.tsx](app/_portals/Shared/Appointments/AppointmentsPage.tsx) |
| My Care | My Health Record | `/dashboard/patient/health-record` | [app/_portals/Patient/HealthRecord/PatientHealthRecordPage.tsx](app/_portals/Patient/HealthRecord/PatientHealthRecordPage.tsx) |
| My Care | Forms | `/dashboard/patient/forms` | [app/_portals/Patient/Forms/PatientFormsPage.tsx](app/_portals/Patient/Forms/PatientFormsPage.tsx) |
| My Care | Care Plan | `/dashboard/patient/care-plan` | [app/_portals/Patient/CarePlan/PatientCarePlanPage.tsx](app/_portals/Patient/CarePlan/PatientCarePlanPage.tsx) |
| My Care | Rate Visits | `/dashboard/patient/reviews` | [app/_portals/Patient/RateVisits/PatientRateVisitsPage.tsx](app/_portals/Patient/RateVisits/PatientRateVisitsPage.tsx) |
| My Care | Documents | `/dashboard/patient/documents` | [app/_portals/Patient/Documents/PatientDocumentsPage.tsx](app/_portals/Patient/Documents/PatientDocumentsPage.tsx) |
| My Care | Waitlist | `/dashboard/patient/waitlist` | [app/_portals/Patient/Waitlist/PatientWaitlistPage.tsx](app/_portals/Patient/Waitlist/PatientWaitlistPage.tsx) |
| My Care | Group Sessions | `/dashboard/patient/classes` | [app/_portals/Patient/GroupSessions/PatientGroupSessionsPage.tsx](app/_portals/Patient/GroupSessions/PatientGroupSessionsPage.tsx) |
| My Care | Messages | `/dashboard/messages` | [app/_portals/Shared/Messages/MessagesPage.tsx](app/_portals/Shared/Messages/MessagesPage.tsx) |
| Billing | My Bills | `/dashboard/patient/bills` | [app/_portals/Patient/MyBills/PatientMyBillsPage.tsx](app/_portals/Patient/MyBills/PatientMyBillsPage.tsx) |
| Billing | Statements & Payments | `/dashboard/patient/billing` | [app/_portals/Patient/StatementsAndPayments/PatientStatementsAndPaymentsPage.tsx](app/_portals/Patient/StatementsAndPayments/PatientStatementsAndPaymentsPage.tsx) |
| Billing | My Account | `/dashboard/patient/wallet` | [app/_portals/Patient/MyAccount/PatientMyAccountPage.tsx](app/_portals/Patient/MyAccount/PatientMyAccountPage.tsx) |
| Billing | Saved Card & Autopay | `/dashboard/patient/autopay` | [app/_portals/Patient/SavedCardAndAutopay/PatientSavedCardAndAutopayPage.tsx](app/_portals/Patient/SavedCardAndAutopay/PatientSavedCardAndAutopayPage.tsx) |
| Intelligence | AI Chat | `/dashboard/ai-chat` | [app/_portals/Shared/AIChat/AIChatPage.tsx](app/_portals/Shared/AIChat/AIChatPage.tsx) |

## 13. Website portal files (213 files)

Each portal page lives in `app/_portals/<Portal>/<Tab>/`. The web address comes from a one-line route file in `app/dashboard/` (there are 120 of them) that re-exports the page.

### Admin portal (28 files)

| File | Web address | What it does |
|---|---|---|
| [app/_portals/Admin/AdminPortal.ts](app/_portals/Admin/AdminPortal.ts) |  | Sidebar menu of the Administrator portal, grouped into sections. |
| [app/_portals/Admin/AuditLogs/AdminAuditLogsPage.tsx](app/_portals/Admin/AuditLogs/AdminAuditLogsPage.tsx) | `/dashboard/admin/audit-logs` | The "Audit Logs" page. A read-only record of sign-ins, patient lookups and changes in the organization. |
| [app/_portals/Admin/Automations/AdminAutomationsPage.tsx](app/_portals/Admin/Automations/AdminAutomationsPage.tsx) | `/dashboard/admin/automations` | Built-in automations: on/off, run now, and what each run did. |
| [app/_portals/Admin/components/AdminSectionPage.tsx](app/_portals/Admin/components/AdminSectionPage.tsx) |  | A simple page frame (title, description, content) used by several Admin pages. |
| [app/_portals/Admin/Dashboard/AdminDashboardPage.tsx](app/_portals/Admin/Dashboard/AdminDashboardPage.tsx) | `/dashboard/admin` | The Admin home page. It shows the Admin dashboard. |
| [app/_portals/Admin/Dashboard/AdminDashboardView.tsx](app/_portals/Admin/Dashboard/AdminDashboardView.tsx) |  | The Admin dashboard: today's appointments by status, items that need attention and recent activity. |
| [app/_portals/Admin/DataManagement/AdminDataManagementPage.tsx](app/_portals/Admin/DataManagement/AdminDataManagementPage.tsx) | `/dashboard/admin/data` | Organization data exports, duplicate patient review and retention. |
| [app/_portals/Admin/DataManagement/MergeDialog.tsx](app/_portals/Admin/DataManagement/MergeDialog.tsx) |  | Shows what merging two charts would do, then merges them after a clear confirmation. |
| [app/_portals/Admin/HospitalSettings/AdminHospitalSettingsPage.tsx](app/_portals/Admin/HospitalSettings/AdminHospitalSettingsPage.tsx) | `/dashboard/admin/organization` | The "Hospital Settings" page. Organization details, time zone, claim numbering, billing identity and patient portal access. |
| [app/_portals/Admin/Integrations/AccountKeys.tsx](app/_portals/Admin/Integrations/AccountKeys.tsx) |  | Enter, replace or remove the practice's own Stripe or Twilio keys. |
| [app/_portals/Admin/Integrations/AdminIntegrationsPage.tsx](app/_portals/Admin/Integrations/AdminIntegrationsPage.tsx) | `/dashboard/admin/integrations` | Outside services MedSync depends on, as the server actually sees them. |
| [app/_portals/Admin/LocationsAndRooms/AdminLocationsAndRoomsPage.tsx](app/_portals/Admin/LocationsAndRooms/AdminLocationsAndRoomsPage.tsx) | `/dashboard/admin/locations` | Locations, bookable rooms and shared equipment. |
| [app/_portals/Admin/LoginActivity/AdminLoginActivityPage.tsx](app/_portals/Admin/LoginActivity/AdminLoginActivityPage.tsx) | `/dashboard/admin/login-activity` | Every successful sign-in to this hospital, newest first. |
| [app/_portals/Admin/Panel/ActivityTabs.tsx](app/_portals/Admin/Panel/ActivityTabs.tsx) |  | Admin Panel tabs for appointments, chat access control (who can talk to whom) and chats. |
| [app/_portals/Admin/Panel/AdminPanelPage.tsx](app/_portals/Admin/Panel/AdminPanelPage.tsx) | `/dashboard/admin/panel` | The "Admin Panel" page. Tabs for sign-up approvals, staff IDs, patients, doctors, receptionists, billers, appointments, chat access, chats and packages; the Super Admin also sees administrators and purchases. |
| [app/_portals/Admin/Panel/IdsTab.tsx](app/_portals/Admin/Panel/IdsTab.tsx) |  | Every staff ID the hospital made: who it was for, whether it was used, and when it stops working. |
| [app/_portals/Admin/Panel/PackagesTab.tsx](app/_portals/Admin/Panel/PackagesTab.tsx) |  | Tab 8: every account's package, price, expiry date and how much of each limit is left. |
| [app/_portals/Admin/Panel/PeopleTab.tsx](app/_portals/Admin/Panel/PeopleTab.tsx) |  | Patients, doctors, receptionists, billers and hospital administrators. |
| [app/_portals/Admin/Panel/shared.tsx](app/_portals/Admin/Panel/shared.tsx) |  | Helpers shared by the Admin Panel tabs: data loading, search bar, rows, badges and the confirm dialog type. |
| [app/_portals/Admin/Panel/SuperAdminTabs.tsx](app/_portals/Admin/Panel/SuperAdminTabs.tsx) |  | Admin Panel tabs for hospital administrators and plan purchases, plus the plan limits and new hospital dialogs. |
| [app/_portals/Admin/PatientRatings/AdminPatientRatingsPage.tsx](app/_portals/Admin/PatientRatings/AdminPatientRatingsPage.tsx) | `/dashboard/reviews` | Private patient ratings: overall, by provider, and recent comments. |
| [app/_portals/Admin/Reports/AdminReportsPage.tsx](app/_portals/Admin/Reports/AdminReportsPage.tsx) | `/dashboard/admin/reports` | The "Reports" page. Revenue, payer performance and scheduling reports, each exportable to CSV. |
| [app/_portals/Admin/SchedulingRules/AdminSchedulingRulesPage.tsx](app/_portals/Admin/SchedulingRules/AdminSchedulingRulesPage.tsx) | `/dashboard/admin/scheduling` | Booking rules per visit type, add-on treatments, online booking window and idle sign-out. |
| [app/_portals/Admin/SystemMonitoring/AdminSystemMonitoringPage.tsx](app/_portals/Admin/SystemMonitoring/AdminSystemMonitoringPage.tsx) | `/dashboard/admin/system` | Live health of the API, database, sign-in security and integrations. |
| [app/_portals/Admin/TimeOffRequests/AdminTimeOffRequestsPage.tsx](app/_portals/Admin/TimeOffRequests/AdminTimeOffRequestsPage.tsx) | `/dashboard/admin/time-off` | Every staff time-off request in the hospital: approve or reject the pending ones, with a note. |
| [app/_portals/Admin/Timesheets/AdminTimesheetsPage.tsx](app/_portals/Admin/Timesheets/AdminTimesheetsPage.tsx) | `/dashboard/admin/timesheets` | Everyone's hours for a period, with corrections for missed clock-outs. |
| [app/_portals/Admin/UserManagement/AdminUserManagementPage.tsx](app/_portals/Admin/UserManagement/AdminUserManagementPage.tsx) | `/dashboard/admin/users` | The "User Management" page. Invite staff, assign roles, approve access requests and control access. |
| [app/_portals/Admin/UserManagement/StarterKeysCard.tsx](app/_portals/Admin/UserManagement/StarterKeysCard.tsx) |  | One shared key that lets people with a new ID sign in the first time. |

### Biller portal (33 files)

| File | Web address | What it does |
|---|---|---|
| [app/_portals/Biller/AccountsReceivable/BillerAccountsReceivablePage.tsx](app/_portals/Biller/AccountsReceivable/BillerAccountsReceivablePage.tsx) | `/dashboard/billing/receivables` | Insurance A/R aged from submission, plus what patients owe after insurance. |
| [app/_portals/Biller/BatchEligibility/BillerBatchEligibilityPage.tsx](app/_portals/Biller/BatchEligibility/BillerBatchEligibilityPage.tsx) | `/dashboard/billing/eligibility-batch` | Batch eligibility: one 270 file asks every payer about the patients coming in, the clearinghouse returns a 271 that updates each policy (Clearinghouse files page). |
| [app/_portals/Biller/BillerPortal.ts](app/_portals/Biller/BillerPortal.ts) |  | Sidebar menu of the Billing specialist portal, grouped into sections. |
| [app/_portals/Biller/BlankSuperbill/BillerBlankSuperbillPage.tsx](app/_portals/Biller/BlankSuperbill/BillerBlankSuperbillPage.tsx) | `/dashboard/billing/superbill` | A blank superbill (encounter form) built from the fee schedule: printed and ticked during the visit, then entered as charges. |
| [app/_portals/Biller/ChargeEntry/BillerChargeEntryPage.tsx](app/_portals/Biller/ChargeEntry/BillerChargeEntryPage.tsx) | `/dashboard/billing/charges` | Coded encounters waiting for a claim. |
| [app/_portals/Biller/ClaimRules/BillerClaimRulesPage.tsx](app/_portals/Biller/ClaimRules/BillerClaimRulesPage.tsx) | `/dashboard/billing/claim-rules` | Custom claim edits: the practice's own rules (by payer and service code), checked with the built-in scrubber every time a claim is validated. |
| [app/_portals/Biller/Claims/BillerClaimsPage.tsx](app/_portals/Biller/Claims/BillerClaimsPage.tsx) | `/dashboard/billing/claims` | The "Claims" page. Every insurance claim, from preparation to payment. |
| [app/_portals/Biller/Claims/ClaimAssignee.tsx](app/_portals/Biller/Claims/ClaimAssignee.tsx) |  | Who is working this claim; it shows in their "My work" list. |
| [app/_portals/Biller/Claims/Detail/BillerClaimsDetailPage.tsx](app/_portals/Biller/Claims/Detail/BillerClaimsDetailPage.tsx) | `/dashboard/billing/claims/[id]` | One insurance claim: details, claim check, service lines, status actions and history. |
| [app/_portals/Biller/Claims/Detail/ClaimExtras.tsx](app/_portals/Biller/Claims/Detail/ClaimExtras.tsx) |  | Extra claim cards: claim form and payers (coordination of benefits) and attachments. |
| [app/_portals/Biller/Claims/Detail/Cms1500/BillerClaimsCms1500Page.tsx](app/_portals/Biller/Claims/Detail/Cms1500/BillerClaimsCms1500Page.tsx) | `/dashboard/billing/claims/[id]/cms1500` | The printable CMS-1500 (professional) claim form for one claim, with a check of required boxes. |
| [app/_portals/Biller/Claims/Detail/InstitutionalCard.tsx](app/_portals/Biller/Claims/Detail/InstitutionalCard.tsx) |  | Which claim form the claim is billed on. |
| [app/_portals/Biller/Claims/Detail/Ub04/BillerClaimsUb04Page.tsx](app/_portals/Biller/Claims/Detail/Ub04/BillerClaimsUb04Page.tsx) | `/dashboard/billing/claims/[id]/ub04` | The printable UB-04 (institutional) claim form for one claim. |
| [app/_portals/Biller/Claims/Readiness.tsx](app/_portals/Biller/Claims/Readiness.tsx) |  | The claim readiness score: a badge for lists and a checklist card for the claim page. |
| [app/_portals/Biller/ClearinghouseFiles/BillerClearinghouseFilesPage.tsx](app/_portals/Biller/ClearinghouseFiles/BillerClearinghouseFilesPage.tsx) | `/dashboard/billing/remittances` | Electronic remittance advice (ERA / X12 835): import the file from the clearinghouse, review how each claim matches, then post payments, adjustments and denials in one step. |
| [app/_portals/Biller/Coding/BillerCodingPage.tsx](app/_portals/Biller/Coding/BillerCodingPage.tsx) | `/dashboard/coding` | Billing: the coding work queue for signed encounters. |
| [app/_portals/Biller/Coding/Icd10Lookup/BillerCodingIcd10LookupPage.tsx](app/_portals/Biller/Coding/Icd10Lookup/BillerCodingIcd10LookupPage.tsx) | `/dashboard/coding/icd10` | Look up ICD-10-CM diagnosis codes (and HCPCS Level II) in the official code files loaded into MedSync, then add a code to a visit. |
| [app/_portals/Biller/Dashboard/BillerDashboardPage.tsx](app/_portals/Biller/Dashboard/BillerDashboardPage.tsx) | `/dashboard/billing` | The Biller home page. It shows the Biller dashboard. |
| [app/_portals/Biller/Dashboard/BillerDashboardView.tsx](app/_portals/Biller/Dashboard/BillerDashboardView.tsx) |  | The billing work queue: every count comes from the organization's records. |
| [app/_portals/Biller/Denials/BillerDenialsPage.tsx](app/_portals/Biller/Denials/BillerDenialsPage.tsx) | `/dashboard/billing/denials` | Denials recorded from payer responses, with their appeal workflow. |
| [app/_portals/Biller/Denials/Insights/BillerDenialsInsightsPage.tsx](app/_portals/Biller/Denials/Insights/BillerDenialsInsightsPage.tsx) | `/dashboard/billing/denials/insights` | Where denials come from, what they cost, and how appeals go. |
| [app/_portals/Biller/Denials/Insights/InsightsCharts.tsx](app/_portals/Biller/Denials/Insights/InsightsCharts.tsx) |  | The charts on the denial insights page: the denial trend and denials by category. |
| [app/_portals/Biller/ElectronicClaims/BillerElectronicClaimsPage.tsx](app/_portals/Biller/ElectronicClaims/BillerElectronicClaimsPage.tsx) | `/dashboard/billing/edi` | Electronic claims: approved claims are written into an ANSI X12 837P file that is uploaded to the clearinghouse (for example Office Ally's Service Center or SFTP). |
| [app/_portals/Biller/PatientInvoices/BillerPatientInvoicesPage.tsx](app/_portals/Biller/PatientInvoices/BillerPatientInvoicesPage.tsx) | `/dashboard/billing/invoices` | What patients owe after insurance, the statements sent to them, and refunds of credits. |
| [app/_portals/Biller/PayerContracts/BillerPayerContractsPage.tsx](app/_portals/Biller/PayerContracts/BillerPayerContractsPage.tsx) | `/dashboard/billing/contracts` | Payer contracts: what each payer agreed to allow per service. |
| [app/_portals/Biller/PaymentPlans/BillerPaymentPlansPage.tsx](app/_portals/Biller/PaymentPlans/BillerPaymentPlansPage.tsx) | `/dashboard/billing/payment-plans` | Every patient payment plan, with who's behind. |
| [app/_portals/Biller/Payments/BillerPaymentsPage.tsx](app/_portals/Biller/Payments/BillerPaymentsPage.tsx) | `/dashboard/billing/payments` | The "Payments & Remittances" page. Record payer remittances (EOB/ERA) and patient payments, apply them to claims, then post. |
| [app/_portals/Biller/Payments/Detail/BillerPaymentsDetailPage.tsx](app/_portals/Biller/Payments/Detail/BillerPaymentsDetailPage.tsx) | `/dashboard/billing/payments/[id]` | One payment: the claims it was applied to, its summary, actions and any unapplied money. |
| [app/_portals/Biller/PriorAuthorizations/BillerPriorAuthorizationsPage.tsx](app/_portals/Biller/PriorAuthorizations/BillerPriorAuthorizationsPage.tsx) | `/dashboard/billing/prior-auths` | Prior authorizations: request, track the payer's decision, and watch dates and visits. |
| [app/_portals/Biller/Reconciliation/BillerReconciliationPage.tsx](app/_portals/Biller/Reconciliation/BillerReconciliationPage.tsx) | `/dashboard/billing/reconciliation` | Match what was posted against what reached the bank. |
| [app/_portals/Biller/Reconciliation/ReconcileDialog.tsx](app/_portals/Biller/Reconciliation/ReconcileDialog.tsx) |  | Marks a posted payment as matched to a bank deposit. |
| [app/_portals/Biller/Reports/BillerReportsPage.tsx](app/_portals/Biller/Reports/BillerReportsPage.tsx) | `/dashboard/billing/reports` | The "Billing Reports" page. Revenue, payer performance and receivables for a period, calculated from your claims and posted payments. |
| [app/_portals/Biller/Statements/Detail/BillerStatementsDetailPage.tsx](app/_portals/Biller/Statements/Detail/BillerStatementsDetailPage.tsx) | `/dashboard/billing/statements/[id]` | One patient statement as staff see it, with print and void. |

### Doctor portal (17 files)

| File | Web address | What it does |
|---|---|---|
| [app/_portals/Doctor/Dashboard/DoctorDashboardPage.tsx](app/_portals/Doctor/Dashboard/DoctorDashboardPage.tsx) | `/dashboard/doctor` | The Doctor home page. It shows the Doctor dashboard. |
| [app/_portals/Doctor/Dashboard/DoctorDashboardView.tsx](app/_portals/Doctor/Dashboard/DoctorDashboardView.tsx) |  | The Doctor dashboard: next patient, waiting room, provider profile and notes waiting to be signed. |
| [app/_portals/Doctor/DoctorPortal.ts](app/_portals/Doctor/DoctorPortal.ts) |  | Sidebar menu of the Doctor portal, grouped into sections. |
| [app/_portals/Doctor/Encounters/CodeSearch.tsx](app/_portals/Doctor/Encounters/CodeSearch.tsx) |  | Type-ahead search over the loaded CMS code sets (ICD-10-CM or HCPCS), by code or by words in the description. |
| [app/_portals/Doctor/Encounters/CodesEditor.tsx](app/_portals/Doctor/Encounters/CodesEditor.tsx) |  | The diagnosis (ICD-10) and procedure (CPT/HCPCS) editors on an encounter. |
| [app/_portals/Doctor/Encounters/Detail/DoctorEncountersDetailPage.tsx](app/_portals/Doctor/Encounters/Detail/DoctorEncountersDetailPage.tsx) | `/dashboard/encounters/[id]` | One encounter (visit): patient summary, clinical note, codes and signing. |
| [app/_portals/Doctor/Encounters/Detail/Superbill/DoctorEncountersSuperbillPage.tsx](app/_portals/Doctor/Encounters/Detail/Superbill/DoctorEncountersSuperbillPage.tsx) | `/dashboard/encounters/[id]/superbill` | The printable superbill for one encounter. |
| [app/_portals/Doctor/Encounters/DiagnosisSuggestions.tsx](app/_portals/Doctor/Encounters/DiagnosisSuggestions.tsx) |  | Codes worth considering, from the patient's problem list and earlier visits. |
| [app/_portals/Doctor/Encounters/DoctorEncountersPage.tsx](app/_portals/Doctor/Encounters/DoctorEncountersPage.tsx) | `/dashboard/encounters` | The "Encounters & Notes" page. Document visits, add diagnoses and services, and sign. |
| [app/_portals/Doctor/Encounters/EncounterTable.tsx](app/_portals/Doctor/Encounters/EncounterTable.tsx) |  | Encounter list shared by the doctor's encounters page and the billing coding queue. |
| [app/_portals/Doctor/Encounters/NoteTools.tsx](app/_portals/Doctor/Encounters/NoteTools.tsx) |  | Note-writing helpers: saved phrases with ;shortcuts and copying a previous note. |
| [app/_portals/Doctor/Encounters/ScribeButton.tsx](app/_portals/Doctor/Encounters/ScribeButton.tsx) |  | AI scribe: dictate or paste what happened in the visit, get a structured draft note back, review it, then insert it into the draft. |
| [app/_portals/Doctor/Encounters/VitalsCard.tsx](app/_portals/Doctor/Encounters/VitalsCard.tsx) |  | Vital signs for this visit. |
| [app/_portals/Doctor/Letters/Detail/DoctorLettersDetailPage.tsx](app/_portals/Doctor/Letters/Detail/DoctorLettersDetailPage.tsx) | `/dashboard/letters/[id]` | Staff print view of a patient letter. |
| [app/_portals/Doctor/NoteTemplates/DoctorNoteTemplatesPage.tsx](app/_portals/Doctor/NoteTemplates/DoctorNoteTemplatesPage.tsx) | `/dashboard/note-templates` | Reusable SOAP text, inserted into a visit note with "Insert template". |
| [app/_portals/Doctor/SavedPhrases/DoctorSavedPhrasesPage.tsx](app/_portals/Doctor/SavedPhrases/DoctorSavedPhrasesPage.tsx) | `/dashboard/phrases` | Saved phrases: type ;shortcut in a visit note to insert the text. |
| [app/_portals/Doctor/VisitReports/DoctorVisitReportsPage.tsx](app/_portals/Doctor/VisitReports/DoctorVisitReportsPage.tsx) | `/dashboard/doctor/reports` | The "Visit Reports" page. No-shows, cancellations and waiting times on your own schedule. |

### Receptionist portal (9 files)

| File | Web address | What it does |
|---|---|---|
| [app/_portals/Receptionist/CheckInKiosks/ReceptionistCheckInKiosksPage.tsx](app/_portals/Receptionist/CheckInKiosks/ReceptionistCheckInKiosksPage.tsx) | `/dashboard/kiosks` | Set up waiting-room tablets where patients check themselves in. |
| [app/_portals/Receptionist/Dashboard/ReceptionistDashboardPage.tsx](app/_portals/Receptionist/Dashboard/ReceptionistDashboardPage.tsx) | `/dashboard/receptionist` | The Receptionist home page. It shows the Receptionist dashboard. |
| [app/_portals/Receptionist/Dashboard/ReceptionistDashboardView.tsx](app/_portals/Receptionist/Dashboard/ReceptionistDashboardView.tsx) |  | The Receptionist dashboard: today's schedule, missing information, new online registrations, insurance checks and follow-ups to book. |
| [app/_portals/Receptionist/InsuranceEligibility/ReceptionistInsuranceEligibilityPage.tsx](app/_portals/Receptionist/InsuranceEligibility/ReceptionistInsuranceEligibilityPage.tsx) | `/dashboard/eligibility` | Coverage verification, recorded by staff from the payer's portal or phone line. |
| [app/_portals/Receptionist/PatientQRCode/ReceptionistPatientQRCodePage.tsx](app/_portals/Receptionist/PatientQRCode/ReceptionistPatientQRCodePage.tsx) | `/dashboard/patient-qr` | The "Generate Patient QR Code" page. The patient scans it to join this hospital with the right doctor and appointment. |
| [app/_portals/Receptionist/PatientSignUps/ReceptionistPatientSignUpsPage.tsx](app/_portals/Receptionist/PatientSignUps/ReceptionistPatientSignUpsPage.tsx) | `/dashboard/patient-requests` | Patients who signed up without a QR code wait here for the front desk or an administrator. |
| [app/_portals/Receptionist/ReceptionistPortal.ts](app/_portals/Receptionist/ReceptionistPortal.ts) |  | Sidebar menu of the Receptionist (front desk) portal, grouped into sections. |
| [app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx](app/_portals/Receptionist/WaitingQueue/ReceptionistWaitingQueuePage.tsx) | `/dashboard/queue` | Today's waiting room: who's waiting, in order, for each doctor. |
| [app/_portals/Receptionist/Waitlist/ReceptionistWaitlistPage.tsx](app/_portals/Receptionist/Waitlist/ReceptionistWaitlistPage.tsx) | `/dashboard/waitlist` | Patients waiting for an earlier appointment, longest-waiting first. |

### Patient portal (20 files)

| File | Web address | What it does |
|---|---|---|
| [app/_portals/Patient/CarePlan/PatientCarePlanPage.tsx](app/_portals/Patient/CarePlan/PatientCarePlanPage.tsx) | `/dashboard/patient/care-plan` | The treatment plans the practice shared: goals and progress. |
| [app/_portals/Patient/Dashboard/PatientDashboardPage.tsx](app/_portals/Patient/Dashboard/PatientDashboardPage.tsx) | `/dashboard/patient` | The Patient home page. It shows the Patient dashboard. |
| [app/_portals/Patient/Dashboard/PatientDashboardView.tsx](app/_portals/Patient/Dashboard/PatientDashboardView.tsx) |  | The Patient dashboard: next visit, profile checklist, insurance and a link to the patient's record. |
| [app/_portals/Patient/Documents/PatientDocumentsPage.tsx](app/_portals/Patient/Documents/PatientDocumentsPage.tsx) | `/dashboard/patient/documents` | Documents the practice shared, and the patient's own uploads (insurance card, ID, referral). |
| [app/_portals/Patient/Forms/Detail/PatientFormsDetailPage.tsx](app/_portals/Patient/Forms/Detail/PatientFormsDetailPage.tsx) | `/dashboard/patient/forms/[id]` | One form the practice sent to the patient: fill it in and send it, or see the answers already sent. |
| [app/_portals/Patient/Forms/PatientFormsPage.tsx](app/_portals/Patient/Forms/PatientFormsPage.tsx) | `/dashboard/patient/forms` | The patient's forms: what the practice asked them to fill in, and what they've completed. |
| [app/_portals/Patient/GroupSessions/PatientGroupSessionsPage.tsx](app/_portals/Patient/GroupSessions/PatientGroupSessionsPage.tsx) | `/dashboard/patient/classes` | Group sessions the clinic runs (classes, group visits): see them and book a place. |
| [app/_portals/Patient/HealthRecord/PatientHealthRecordPage.tsx](app/_portals/Patient/HealthRecord/PatientHealthRecordPage.tsx) | `/dashboard/patient/health-record` | The patient's own health record: what's on file, shared results, contact details and a download. |
| [app/_portals/Patient/Letters/Detail/PatientLettersDetailPage.tsx](app/_portals/Patient/Letters/Detail/PatientLettersDetailPage.tsx) | `/dashboard/patient/letters/[id]` | A letter the care team shared with the patient. |
| [app/_portals/Patient/MyAccount/PatientMyAccountPage.tsx](app/_portals/Patient/MyAccount/PatientMyAccountPage.tsx) | `/dashboard/patient/wallet` | Patient portal: my packages, membership, credit, gift cards, purchases and receipts for insurance. |
| [app/_portals/Patient/MyBills/PatientMyBillsPage.tsx](app/_portals/Patient/MyBills/PatientMyBillsPage.tsx) | `/dashboard/patient/bills` | Every bill in one place: front desk invoices and fees, visits billed to insurance, and statements. |
| [app/_portals/Patient/PatientPortal.ts](app/_portals/Patient/PatientPortal.ts) |  | Sidebar menu of the Patient portal, grouped into sections. |
| [app/_portals/Patient/RateVisits/PatientRateVisitsPage.tsx](app/_portals/Patient/RateVisits/PatientRateVisitsPage.tsx) | `/dashboard/patient/reviews` | Patients rate completed visits: 1–5 stars and an optional comment. |
| [app/_portals/Patient/Receipts/Detail/PatientReceiptsDetailPage.tsx](app/_portals/Patient/Receipts/Detail/PatientReceiptsDetailPage.tsx) | `/dashboard/patient/receipts/[encounterId]` | Patient portal: a receipt for one visit, to send to insurance or an HSA/FSA. |
| [app/_portals/Patient/Sales/Detail/PatientSalesDetailPage.tsx](app/_portals/Patient/Sales/Detail/PatientSalesDetailPage.tsx) | `/dashboard/patient/sales/[id]` | Patient portal: the receipt for one of my desk purchases. |
| [app/_portals/Patient/SavedCardAndAutopay/PatientSavedCardAndAutopayPage.tsx](app/_portals/Patient/SavedCardAndAutopay/PatientSavedCardAndAutopayPage.tsx) | `/dashboard/patient/autopay` | The patient's saved card, and what it pays automatically. |
| [app/_portals/Patient/StatementsAndPayments/PatientStatementsAndPaymentsPage.tsx](app/_portals/Patient/StatementsAndPayments/PatientStatementsAndPaymentsPage.tsx) | `/dashboard/patient/billing` | The patient's own bills: what they owe after insurance, statements, and payments. |
| [app/_portals/Patient/StatementsAndPayments/PayOnline.tsx](app/_portals/Patient/StatementsAndPayments/PayOnline.tsx) |  | Pay the balance (or part of it) by card on the payment processor's secure page. |
| [app/_portals/Patient/StatementsAndPayments/Statements/Detail/PatientStatementDetailPage.tsx](app/_portals/Patient/StatementsAndPayments/Statements/Detail/PatientStatementDetailPage.tsx) | `/dashboard/patient/billing/statements/[id]` | One statement as the patient sees it, ready to print. |
| [app/_portals/Patient/Waitlist/PatientWaitlistPage.tsx](app/_portals/Patient/Waitlist/PatientWaitlistPage.tsx) | `/dashboard/patient/waitlist` | Patient portal: shows the patient's waitlist entries and their status. |

### Shared by several portals (95 files)

| File | Web address | What it does |
|---|---|---|
| [app/_portals/Shared/Account/MyHospitals/MyHospitalsPage.tsx](app/_portals/Shared/Account/MyHospitals/MyHospitalsPage.tsx) | `/dashboard/hospitals` | The hospitals this person uses, and joining another one by email, code or QR. |
| [app/_portals/Shared/Account/Profile/AvatarUploader.tsx](app/_portals/Shared/Account/Profile/AvatarUploader.tsx) |  | Upload, change or remove the profile picture. |
| [app/_portals/Shared/Account/Profile/MyDetailsCard.tsx](app/_portals/Shared/Account/Profile/MyDetailsCard.tsx) |  | The person's ID and the details they gave at sign-up. |
| [app/_portals/Shared/Account/Profile/ProfilePage.tsx](app/_portals/Shared/Account/Profile/ProfilePage.tsx) | `/dashboard/profile` | The "My Profile" page. Your personal details and how you appear across MedSync. |
| [app/_portals/Shared/Account/Settings/Account/SettingsAccountPage.tsx](app/_portals/Shared/Account/Settings/Account/SettingsAccountPage.tsx) | `/dashboard/settings/account` | The "Account" settings page. Sign-in identity, date and time display, and sign out. |
| [app/_portals/Shared/Account/Settings/Ai/SettingsAiPage.tsx](app/_portals/Shared/Account/Settings/Ai/SettingsAiPage.tsx) | `/dashboard/settings/ai` | The AI settings page. MedBot status, who in the organization can use it, and the user's conversation history. |
| [app/_portals/Shared/Account/Settings/Appearance/SettingsAppearancePage.tsx](app/_portals/Shared/Account/Settings/Appearance/SettingsAppearancePage.tsx) | `/dashboard/settings/appearance` | The Appearance settings page. Visual theme, light or dark mode and accent color. |
| [app/_portals/Shared/Account/Settings/Billing/DenialReasonCodes.tsx](app/_portals/Shared/Account/Settings/Billing/DenialReasonCodes.tsx) |  | How denial reason codes map to categories. |
| [app/_portals/Shared/Account/Settings/Billing/SettingsBillingPage.tsx](app/_portals/Shared/Account/Settings/Billing/SettingsBillingPage.tsx) | `/dashboard/settings/billing` | Payers the practice bills and its standard charges (fee schedule). |
| [app/_portals/Shared/Account/Settings/Calendar/SettingsCalendarPage.tsx](app/_portals/Shared/Account/Settings/Calendar/SettingsCalendarPage.tsx) | `/dashboard/settings/calendar` | A private iCal link so visits show up in Google Calendar, Apple Calendar or Outlook. |
| [app/_portals/Shared/Account/Settings/Notifications/SettingsNotificationsPage.tsx](app/_portals/Shared/Account/Settings/Notifications/SettingsNotificationsPage.tsx) | `/dashboard/settings/notifications` | The Notifications settings page. Choose which notifications reach the user and where. |
| [app/_portals/Shared/Account/Settings/Security/SettingsSecurityPage.tsx](app/_portals/Shared/Account/Settings/Security/SettingsSecurityPage.tsx) | `/dashboard/settings/security` | The Security settings page. Change password and sign out other devices. |
| [app/_portals/Shared/Account/Settings/Security/TwoFactorCard.tsx](app/_portals/Shared/Account/Settings/Security/TwoFactorCard.tsx) |  | Two-step sign-in with an authenticator app, plus recovery codes. |
| [app/_portals/Shared/AIChat/AIChatPage.tsx](app/_portals/Shared/AIChat/AIChatPage.tsx) | `/dashboard/ai-chat` | The "MedBot" page. Chat with the AI assistant; it uses only what the user's role can open, and changes run only after the user confirms. |
| [app/_portals/Shared/Appointments/AppointmentDetails.tsx](app/_portals/Shared/Appointments/AppointmentDetails.tsx) |  | The appointment details dialog and its status buttons (check in, no-show, cancel and so on). |
| [app/_portals/Shared/Appointments/AppointmentsPage.tsx](app/_portals/Shared/Appointments/AppointmentsPage.tsx) | `/dashboard/appointments` | Patients manage their own visits; staff and doctors work the schedule. |
| [app/_portals/Shared/Appointments/BookingDialog.tsx](app/_portals/Shared/Appointments/BookingDialog.tsx) |  | Book (or reschedule) an appointment from real availability. |
| [app/_portals/Shared/Appointments/PackagePanel.tsx](app/_portals/Shared/Appointments/PackagePanel.tsx) |  | Shows which package or membership covers this visit, and lets staff apply or undo one. |
| [app/_portals/Shared/Appointments/PatientAppointments.tsx](app/_portals/Shared/Appointments/PatientAppointments.tsx) |  | The "My appointments" page. |
| [app/_portals/Shared/Appointments/ScheduleColumns.tsx](app/_portals/Shared/Appointments/ScheduleColumns.tsx) |  | One day with a column per provider. |
| [app/_portals/Shared/Appointments/StaffSchedule.tsx](app/_portals/Shared/Appointments/StaffSchedule.tsx) |  | The staff calendar: day and week schedule, booking and drag-to-reschedule. |
| [app/_portals/Shared/Cases/CasesPage.tsx](app/_portals/Shared/Cases/CasesPage.tsx) | `/dashboard/cases` | The "Cases" page. Multi-step work for a patient such as care management, appeals and grievances. |
| [app/_portals/Shared/Cases/Detail/CasesDetailPage.tsx](app/_portals/Shared/Cases/Detail/CasesDetailPage.tsx) | `/dashboard/cases/[id]` | One case: its steps, notes and history, details and closing. |
| [app/_portals/Shared/Cases/parts.tsx](app/_portals/Shared/Cases/parts.tsx) |  | Case status and priority labels, the new case dialog and the case workflows dialog. |
| [app/_portals/Shared/components/ApprovalsList.tsx](app/_portals/Shared/components/ApprovalsList.tsx) |  | Sign-ups waiting for an answer. |
| [app/_portals/Shared/components/dashboards/shared.tsx](app/_portals/Shared/components/dashboards/shared.tsx) |  | Building blocks for every portal dashboard: summary loading, stat tiles, "View all" links and today's schedule. |
| [app/_portals/Shared/components/dashboards/SignUpsCard.tsx](app/_portals/Shared/components/dashboards/SignUpsCard.tsx) |  | Admin home: who is waiting, who is active, the newest sign-ups and the everyday buttons. |
| [app/_portals/Shared/components/ExchangeRateCard.tsx](app/_portals/Shared/components/ExchangeRateCard.tsx) |  | The rupee and dollar rate used to show both currencies. |
| [app/_portals/Shared/components/LoadOlder.tsx](app/_portals/Shared/components/LoadOlder.tsx) |  | Loads the next page of a history list. |
| [app/_portals/Shared/components/PatientExportButtons.tsx](app/_portals/Shared/components/PatientExportButtons.tsx) |  | Downloads the patient list as CSV or Excel. |
| [app/_portals/Shared/components/PersonDetailsDialog.tsx](app/_portals/Shared/components/PersonDetailsDialog.tsx) |  | Everything from a person's sign-up form, with the answers an administrator (or, for patients, a receptionist) can give: approve, reject with a reason, ask for changes, or help them sign in. |
| [app/_portals/Shared/components/QueueLinkCard.tsx](app/_portals/Shared/components/QueueLinkCard.tsx) |  | The waiting-list link and QR code, with the patient ID and instructions, ready to hand over. |
| [app/_portals/Shared/components/reports/OperationsReportView.tsx](app/_portals/Shared/components/reports/OperationsReportView.tsx) |  | No-shows, cancellations and waiting times, for the practice or a clinician's own schedule. |
| [app/_portals/Shared/components/reports/PayerScorecardView.tsx](app/_portals/Shared/components/reports/PayerScorecardView.tsx) |  | How each payer handles the practice's claims: acceptance, denials, speed and what's still owed. |
| [app/_portals/Shared/components/reports/ReportPeriod.tsx](app/_portals/Shared/components/reports/ReportPeriod.tsx) |  | The report period picker (30 days, 90 days, year to date or custom) and the rate cell used in reports. |
| [app/_portals/Shared/components/reports/ReportsHub.tsx](app/_portals/Shared/components/reports/ReportsHub.tsx) |  | Every report the signed-in person may run, one tab each. |
| [app/_portals/Shared/components/RevenueReportView.tsx](app/_portals/Shared/components/RevenueReportView.tsx) |  | Revenue cycle report from the organization's records, with the definition behind each figure. |
| [app/_portals/Shared/components/ShareIdButtons.tsx](app/_portals/Shared/components/ShareIdButtons.tsx) |  | "Send by Email" (from MedSync's email, replies go to the hospital) and "Send by WhatsApp" (opens WhatsApp with the message ready, to send from the hospital's number). |
| [app/_portals/Shared/components/StatementDocument.tsx](app/_portals/Shared/components/StatementDocument.tsx) |  | A patient statement as it was issued (the snapshot), laid out to print on one page. |
| [app/_portals/Shared/components/TodayQueueCard.tsx](app/_portals/Shared/components/TodayQueueCard.tsx) |  | The patient's place in today's waiting room, if they're in it. |
| [app/_portals/Shared/components/WorkspaceOverview.tsx](app/_portals/Shared/components/WorkspaceOverview.tsx) |  | Role landing page: a personal welcome plus the modules this role can use. |
| [app/_portals/Shared/components/WorkspacePage.tsx](app/_portals/Shared/components/WorkspacePage.tsx) |  | The standard page header (title, description, actions) and page frame used across all portals. |
| [app/_portals/Shared/CustomReports/CustomReportsPage.tsx](app/_portals/Shared/CustomReports/CustomReportsPage.tsx) | `/dashboard/custom-reports` | The "Custom reports" page. Choose what to show, then save the report or download it as a spreadsheet (CSV). |
| [app/_portals/Shared/Doctors/DoctorsPage.tsx](app/_portals/Shared/Doctors/DoctorsPage.tsx) | `/dashboard/doctors` | Every doctor in the hospital that's open now. |
| [app/_portals/Shared/FollowUps/FollowUpsPage.tsx](app/_portals/Shared/FollowUps/FollowUpsPage.tsx) | `/dashboard/follow-ups` | Return visits clinicians asked for. |
| [app/_portals/Shared/Forms/FormsPage.tsx](app/_portals/Shared/Forms/FormsPage.tsx) | `/dashboard/forms` | Intake, consent and questionnaire forms: build them, choose when they go out, track what's outstanding. |
| [app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx](app/_portals/Shared/GroupSessions/GroupSessionsPage.tsx) | `/dashboard/classes` | Group sessions (classes and group visits): schedule one, fill its places, cancel it. |
| [app/_portals/Shared/LocationReport/LocationReportPage.tsx](app/_portals/Shared/LocationReport/LocationReportPage.tsx) | `/dashboard/location-report` | Visits, no-shows, patients seen and charges broken down by clinic location. |
| [app/_portals/Shared/Messages/categories.ts](app/_portals/Shared/Messages/categories.ts) |  | Message categories: their labels and which staff roles handle each one. |
| [app/_portals/Shared/Messages/Detail/MessagesDetailPage.tsx](app/_portals/Shared/Messages/Detail/MessagesDetailPage.tsx) | `/dashboard/messages/[id]` | One message conversation between a patient and the care team, with replies. |
| [app/_portals/Shared/Messages/MessagesPage.tsx](app/_portals/Shared/Messages/MessagesPage.tsx) | `/dashboard/messages` | Secure conversations between patients and the practice. |
| [app/_portals/Shared/MyWork/MyWorkPage.tsx](app/_portals/Shared/MyWork/MyWorkPage.tsx) | `/dashboard/work` | Everything that needs doing in the user's workspace, most urgent first. |
| [app/_portals/Shared/Patients/Detail/Care/PatientsCarePage.tsx](app/_portals/Shared/Patients/Detail/Care/PatientsCarePage.tsx) | `/dashboard/patients/[id]/care` | The "Care plan" page. Treatment plans with goals, how often the patient is seen and progress so far, and scored questionnaires over time. |
| [app/_portals/Shared/Patients/Detail/Chart/PatientsChartPage.tsx](app/_portals/Shared/Patients/Detail/Chart/PatientsChartPage.tsx) | `/dashboard/patients/[id]/chart` | One page with what billing needs to code and bill a patient's visits: details, problems, medications, allergies, every encounter (signed notes, diagnoses, procedures) and claims. |
| [app/_portals/Shared/Patients/Detail/Disclosures/PatientsDisclosuresPage.tsx](app/_portals/Shared/Patients/Detail/Disclosures/PatientsDisclosuresPage.tsx) | `/dashboard/patients/[id]/disclosures` | The "Disclosures" page. When and why this patient's information was shared outside the practice. |
| [app/_portals/Shared/Patients/Detail/Documents/PatientsDocumentsPage.tsx](app/_portals/Shared/Patients/Detail/Documents/PatientsDocumentsPage.tsx) | `/dashboard/patients/[id]/documents` | The "Documents" page of a patient record. Upload, view and organize the patient's files. |
| [app/_portals/Shared/Patients/Detail/FamilyCard.tsx](app/_portals/Shared/Patients/Detail/FamilyCard.tsx) |  | Family members linked to this patient. |
| [app/_portals/Shared/Patients/Detail/Forms/PatientsFormsPage.tsx](app/_portals/Shared/Patients/Detail/Forms/PatientsFormsPage.tsx) | `/dashboard/patients/[id]/forms` | The "Forms" page. Intake, consent and questionnaires. |
| [app/_portals/Shared/Patients/Detail/Ledger/AccountPanel.tsx](app/_portals/Shared/Patients/Detail/Ledger/AccountPanel.tsx) |  | Patient side of the account: balance, payment plan, write-offs and collections. |
| [app/_portals/Shared/Patients/Detail/Ledger/PatientsLedgerPage.tsx](app/_portals/Shared/Patients/Detail/Ledger/PatientsLedgerPage.tsx) | `/dashboard/patients/[id]/ledger` | A patient's financial ledger: charges, payments, adjustments and account balance. |
| [app/_portals/Shared/Patients/Detail/Letters/PatientsLettersPage.tsx](app/_portals/Shared/Patients/Detail/Letters/PatientsLettersPage.tsx) | `/dashboard/patients/[id]/letters` | Letters written for this patient: work notes, referrals, medical necessity, and more. |
| [app/_portals/Shared/Patients/Detail/PatientsDetailPage.tsx](app/_portals/Shared/Patients/Detail/PatientsDetailPage.tsx) | `/dashboard/patients/[id]` | One patient's record: contact, insurance, medical history, emergency contact and related cards. |
| [app/_portals/Shared/Patients/Detail/PatientTasksCard.tsx](app/_portals/Shared/Patients/Detail/PatientTasksCard.tsx) |  | Staff tasks about this patient: open ones first, then recently finished. |
| [app/_portals/Shared/Patients/Detail/Photos/PatientsPhotosPage.tsx](app/_portals/Shared/Patients/Detail/Photos/PatientsPhotosPage.tsx) | `/dashboard/patients/[id]/photos` | Progress photos over time, with a side-by-side comparison of any two. |
| [app/_portals/Shared/Patients/Detail/Print/PatientsPrintPage.tsx](app/_portals/Shared/Patients/Detail/Print/PatientsPrintPage.tsx) | `/dashboard/patients/[id]/print` | Patient details on the hospital's letterhead, to print or save as PDF (the browser's "Save as PDF"). |
| [app/_portals/Shared/Patients/Detail/Record/PatientsRecordPage.tsx](app/_portals/Shared/Patients/Detail/Record/PatientsRecordPage.tsx) | `/dashboard/patients/[id]/record` | The "Health record" page. Allergies, medications, problems, immunizations and labs. |
| [app/_portals/Shared/Patients/Detail/RecordExtras.tsx](app/_portals/Shared/Patients/Detail/RecordExtras.tsx) |  | Extra cards on the patient record: appointments and the patient portal invitation button. |
| [app/_portals/Shared/Patients/Detail/SendUpdateButton.tsx](app/_portals/Shared/Patients/Detail/SendUpdateButton.tsx) |  | An important update to the patient, shown in their portal notifications (read/unread). |
| [app/_portals/Shared/Patients/Detail/SignInHelp.tsx](app/_portals/Shared/Patients/Detail/SignInHelp.tsx) |  | Front desk and admins: a password link or unlock for the patient's login, and a new QR code. |
| [app/_portals/Shared/Patients/Detail/VisitHistoryCard.tsx](app/_portals/Shared/Patients/Detail/VisitHistoryCard.tsx) |  | Visit history on a chart. |
| [app/_portals/Shared/Patients/Detail/VitalsTrendCard.tsx](app/_portals/Shared/Patients/Detail/VitalsTrendCard.tsx) |  | Vital signs over time on the patient's record (clinicians). |
| [app/_portals/Shared/Patients/Detail/Wallet/PatientsWalletPage.tsx](app/_portals/Shared/Patients/Detail/Wallet/PatientsWalletPage.tsx) | `/dashboard/patients/[id]/wallet` | A patient's packages and account: packages, membership, account credit, gift cards and desk sales. |
| [app/_portals/Shared/Patients/Import/PatientsImportPage.tsx](app/_portals/Shared/Patients/Import/PatientsImportPage.tsx) | `/dashboard/patients/import` | Bring patients over from another system: upload its CSV export, check the preview, then import. |
| [app/_portals/Shared/Patients/patients-client.tsx](app/_portals/Shared/Patients/patients-client.tsx) |  | The "Patients" page. Patient demographics, insurance, and authorized medical information. |
| [app/_portals/Shared/Patients/PatientsPage.tsx](app/_portals/Shared/Patients/PatientsPage.tsx) | `/dashboard/patients` | The patient list. It loads the patients screen in the browser only. |
| [app/_portals/Shared/PointOfSale/Checkout.tsx](app/_portals/Shared/PointOfSale/Checkout.tsx) |  | Ring up a sale: products, packages, memberships, gift cards and other items, paid one or more ways. |
| [app/_portals/Shared/PointOfSale/Detail/PointOfSaleDetailPage.tsx](app/_portals/Shared/PointOfSale/Detail/PointOfSaleDetailPage.tsx) | `/dashboard/sales/[id]` | One desk sale (receipt): take payment, print or void. |
| [app/_portals/Shared/PointOfSale/PointOfSalePage.tsx](app/_portals/Shared/PointOfSale/PointOfSalePage.tsx) | `/dashboard/sales` | Point of sale: check out, past sales, and the daily takings report. |
| [app/_portals/Shared/PointOfSale/status.ts](app/_portals/Shared/PointOfSale/status.ts) |  | Labels and colors for desk sale statuses. |
| [app/_portals/Shared/PracticeGrowth/CommissionsTab.tsx](app/_portals/Shared/PracticeGrowth/CommissionsTab.tsx) |  | Pay plans and the commission payout report. |
| [app/_portals/Shared/PracticeGrowth/PracticeGrowthPage.tsx](app/_portals/Shared/PracticeGrowth/PracticeGrowthPage.tsx) | `/dashboard/growth` | Where patients come from, whether they come back, and what staff earned. |
| [app/_portals/Shared/PracticeGrowth/ReferralTab.tsx](app/_portals/Shared/PracticeGrowth/ReferralTab.tsx) |  | New patients in the period by how they heard about the practice. |
| [app/_portals/Shared/PracticeGrowth/RetentionTab.tsx](app/_portals/Shared/PracticeGrowth/RetentionTab.tsx) |  | Do new patients come back? |
| [app/_portals/Shared/PracticeGrowth/shared.tsx](app/_portals/Shared/PracticeGrowth/shared.tsx) |  | Small helpers for the practice growth pages: a stat tile and CSV download. |
| [app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx](app/_portals/Shared/ProductsAndPackages/ProductsAndPackagesPage.tsx) | `/dashboard/catalog` | What the practice sells at the desk, stock levels, gift cards and accepted payment methods. |
| [app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx](app/_portals/Shared/ProviderSchedules/ProviderSchedulesPage.tsx) | `/dashboard/providers` | The providers page: each doctor's profile and working hours. Doctors see only their own schedule. |
| [app/_portals/Shared/ProviderSchedules/ScheduleDialog.tsx](app/_portals/Shared/ProviderSchedules/ScheduleDialog.tsx) |  | The dialog to edit a provider's weekly working hours and availability tags. |
| [app/_portals/Shared/Receipts/Detail/ReceiptsDetailPage.tsx](app/_portals/Shared/Receipts/Detail/ReceiptsDetailPage.tsx) | `/dashboard/receipts/[encounterId]` | Staff: print a visit receipt the patient can send to their insurer. |
| [app/_portals/Shared/SharedNavItems.ts](app/_portals/Shared/SharedNavItems.ts) |  | App/_portals/Biller/BillerPortal.ts) builds its menu from these and from its own items. |
| [app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx](app/_portals/Shared/StaffSchedule/StaffSchedulePage.tsx) | `/dashboard/staff-schedule` | Staff rota by week, time-off requests, and (for managers) shift planning and approvals. |
| [app/_portals/Shared/Tasks/TaskParts.tsx](app/_portals/Shared/Tasks/TaskParts.tsx) |  | A staff task row and the new or edit task dialog. |
| [app/_portals/Shared/Tasks/TasksPage.tsx](app/_portals/Shared/Tasks/TasksPage.tsx) | `/dashboard/tasks` | Tasks staff give each other (or themselves), optionally about a patient. |
| [app/_portals/Shared/TeamChat/TeamChatPage.tsx](app/_portals/Shared/TeamChat/TeamChatPage.tsx) | `/dashboard/chat` | The "Chat" page. Each chat belongs to one hospital. |
| [app/_portals/Shared/Timesheet/TimesheetPage.tsx](app/_portals/Shared/Timesheet/TimesheetPage.tsx) | `/dashboard/timesheet` | Clock in and out; recent shifts and hours. |
| [app/_portals/Shared/WorkspaceHome/WorkspaceHomeRedirectPage.tsx](app/_portals/Shared/WorkspaceHome/WorkspaceHomeRedirectPage.tsx) | `/dashboard` | Sends each signed-in user to their own portal's home page. |

### Dashboard frame (all portals) (11 files)

| File | Web address | What it does |
|---|---|---|
| [app/_portals/Shell/AppShell.tsx](app/_portals/Shell/AppShell.tsx) |  | The persistent frame for every /dashboard route: sidebar, header and access check. |
| [app/_portals/Shell/GlobalSearch.tsx](app/_portals/Shell/GlobalSearch.tsx) |  | The search box in the top bar: finds pages from the menu and records the user may open. |
| [app/_portals/Shell/HelpMenu.tsx](app/_portals/Shell/HelpMenu.tsx) |  | The help menu in the top bar. |
| [app/_portals/Shell/HospitalSwitcher.tsx](app/_portals/Shell/HospitalSwitcher.tsx) |  | Shows which hospital is open. |
| [app/_portals/Shell/IdleSignOut.tsx](app/_portals/Shell/IdleSignOut.tsx) |  | Signs the user out after the organization's inactivity limit, with a one-minute warning. |
| [app/_portals/Shell/MoneyToggle.tsx](app/_portals/Shell/MoneyToggle.tsx) |  | Shows amounts in both currencies, or only in the hospital's own. |
| [app/_portals/Shell/NotificationsMenu.tsx](app/_portals/Shell/NotificationsMenu.tsx) |  | The notifications bell in the top bar: unread count, list and mark as read. |
| [app/_portals/Shell/PlanNotice.tsx](app/_portals/Shell/PlanNotice.tsx) |  | How long the free trial lasts, and what stops when a trial or plan ends. |
| [app/_portals/Shell/ProfileMenu.tsx](app/_portals/Shell/ProfileMenu.tsx) |  | The profile menu in the top bar: the user's name, settings links and sign out. |
| [app/_portals/Shell/Sidebar.tsx](app/_portals/Shell/Sidebar.tsx) |  | The left menu: the user's organization and the menu sections of their portal. |
| [app/_portals/Shell/Topbar.tsx](app/_portals/Shell/Topbar.tsx) |  | The top bar: search, help, notifications and the profile menu. |

## 14. Website building blocks: app/components and app/lib (88 files)

| File | What it does |
|---|---|
| [app/components/ai/AskMedBot.tsx](app/components/ai/AskMedBot.tsx) | A button that opens AI Chat with a question about the current record, ready to review and send. |
| [app/components/ai/ReplyText.tsx](app/components/ai/ReplyText.tsx) | Shows MedBot's reply text with simple formatting. |
| [app/components/auth/AuthTabs.tsx](app/components/auth/AuthTabs.tsx) | The Sign in / Sign up tabs on the portal sign-in pages. |
| [app/components/auth/LoginForm.tsx](app/components/auth/LoginForm.tsx) | The sign-in form, including the two-step sign-in code step. |
| [app/components/auth/registration.tsx](app/components/auth/registration.tsx) | Shared sign-up pieces: email and password rules, the terms checkbox and error messages. |
| [app/components/auth/SignInQrPanel.tsx](app/components/auth/SignInQrPanel.tsx) | Signing in by scanning a sign-in QR code. |
| [app/components/auth/SignUpForm.tsx](app/components/auth/SignUpForm.tsx) | The sign-up form (with an ID, a QR code or as a new patient), and re-sending a sign-up that needs changes. |
| [app/components/auth/SignUpIntro.tsx](app/components/auth/SignUpIntro.tsx) | The short explanation above the sign-up form. |
| [app/components/AuthLayout.tsx](app/components/AuthLayout.tsx) | The two-column frame of the sign-in and sign-up pages. |
| [app/components/billing/CardRefunds.tsx](app/components/billing/CardRefunds.tsx) | Refunds of card payments made online. |
| [app/components/billing/ReceiptLoader.tsx](app/components/billing/ReceiptLoader.tsx) | Loads a visit receipt and shows it ready to print. |
| [app/components/billing/SaleReceipt.tsx](app/components/billing/SaleReceipt.tsx) | A printable receipt for a desk sale. |
| [app/components/billing/SuperbillDocument.tsx](app/components/billing/SuperbillDocument.tsx) | The printable superbill document. |
| [app/components/clinical/HealthItems.tsx](app/components/clinical/HealthItems.tsx) | Lists and edits allergies, medications, problems and immunizations on the health record. |
| [app/components/clinical/LabOrders.tsx](app/components/clinical/LabOrders.tsx) | Lab orders and their results on the health record. |
| [app/components/clinical/LetterPrint.tsx](app/components/clinical/LetterPrint.tsx) | A printable patient letter. |
| [app/components/companions/AnimeCompanion.tsx](app/components/companions/AnimeCompanion.tsx) | The character drawn for one of the visual themes. |
| [app/components/companions/Companion.tsx](app/components/companions/Companion.tsx) | Shows the active theme's decorative character, or nothing when the theme has none. |
| [app/components/companions/RobotCompanion.tsx](app/components/companions/RobotCompanion.tsx) | The robot character drawn for one of the visual themes. |
| [app/components/CredentialsCard.tsx](app/components/CredentialsCard.tsx) | Shows a new administrator's sign-in details once, right after a hospital is made. |
| [app/components/effects/NavigationProgress.tsx](app/components/effects/NavigationProgress.tsx) | The thin loading bar at the top of the page while moving between pages. |
| [app/components/effects/SparkleLayer.tsx](app/components/effects/SparkleLayer.tsx) | Small visual effects for some themes after a button press or a confirmed success. |
| [app/components/ErrorMessage.tsx](app/components/ErrorMessage.tsx) | A short error line under a form. |
| [app/components/forms/FormRenderer.tsx](app/components/forms/FormRenderer.tsx) | Fills in an intake, consent or questionnaire form, and shows completed answers. |
| [app/components/landing/blocks.tsx](app/components/landing/blocks.tsx) | Building blocks of the public pages: hero, section headings, feature cards and links. |
| [app/components/landing/BrandLockup.tsx](app/components/landing/BrandLockup.tsx) | The MedSync logo with its name, used on the public website. |
| [app/components/landing/ContactForm.tsx](app/components/landing/ContactForm.tsx) | The contact form on the public website. |
| [app/components/landing/content.ts](app/components/landing/content.ts) | The text of the public website: feature groups, roles and AI features. |
| [app/components/landing/DemoRequestForm.tsx](app/components/landing/DemoRequestForm.tsx) | The demo request form on the public website. |
| [app/components/landing/LandingNav.tsx](app/components/landing/LandingNav.tsx) | The top menu of the public website. |
| [app/components/landing/MarketingShell.tsx](app/components/landing/MarketingShell.tsx) | The frame (menu and footer) around every public website page. |
| [app/components/landing/MessageButton.tsx](app/components/landing/MessageButton.tsx) | The floating question button on every public page. |
| [app/components/landing/PackagePrice.tsx](app/components/landing/PackagePrice.tsx) | Shows a plan's price in rupees or dollars on the pricing page. |
| [app/components/landing/site.ts](app/components/landing/site.ts) | The public website's menus, footer columns and currency setting. |
| [app/components/landing/SiteFooter.tsx](app/components/landing/SiteFooter.tsx) | The footer of the public website. |
| [app/components/landing/SocialIcon.tsx](app/components/landing/SocialIcon.tsx) | Social media icons for the footer. |
| [app/components/MedBotOrb.tsx](app/components/MedBotOrb.tsx) | MedBot's luminous teal-blue identity, used wherever the AI assistant appears. |
| [app/components/MedSyncMark.tsx](app/components/MedSyncMark.tsx) | The MedSync logo mark. |
| [app/components/QrScanner.tsx](app/components/QrScanner.tsx) | Reads a QR code from the camera or from a photo (used for sign-up and joining a hospital). |
| [app/components/ThemeSync.tsx](app/components/ThemeSync.tsx) | Applies the user's theme, light or dark mode and motion setting to the page. |
| [app/components/ui/Alert.tsx](app/components/ui/Alert.tsx) | A coloured message box (info, success, warning or error). |
| [app/components/ui/Avatar.tsx](app/components/ui/Avatar.tsx) | A person's picture or initials. |
| [app/components/ui/Button.tsx](app/components/ui/Button.tsx) | The standard button in all its styles and sizes. |
| [app/components/ui/Card.tsx](app/components/ui/Card.tsx) | The standard card with a title, description and actions. |
| [app/components/ui/CodeInput.tsx](app/components/ui/CodeInput.tsx) | A box for typing a 6-digit code. |
| [app/components/ui/Dialog.tsx](app/components/ui/Dialog.tsx) | The standard pop-up dialog. |
| [app/components/ui/EmptyState.tsx](app/components/ui/EmptyState.tsx) | The message shown when a list has nothing in it. |
| [app/components/ui/PhoneField.tsx](app/components/ui/PhoneField.tsx) | A phone number field with country code and checking. |
| [app/components/ui/SegmentedTabs.tsx](app/components/ui/SegmentedTabs.tsx) | A row of tabs that switches between views on one page. |
| [app/components/ui/Spinner.tsx](app/components/ui/Spinner.tsx) | The loading spinner. |
| [app/components/ui/StatusBadge.tsx](app/components/ui/StatusBadge.tsx) | A small coloured status label (paid, denied, overdue and so on). |
| [app/components/ui/TextField.tsx](app/components/ui/TextField.tsx) | The standard text field with label, hint and error. |
| [app/components/ui/Toggle.tsx](app/components/ui/Toggle.tsx) | An on/off switch. |
| [app/lib/accounts-client.ts](app/lib/accounts-client.ts) | Talks to the API about hospitals, sign-up with IDs, the Admin Panel, team chat and access requests. |
| [app/lib/api-client.ts](app/lib/api-client.ts) | The main connection to the API: signs requests, handles errors, and holds most data types and calls. |
| [app/lib/auth/AuthProvider.tsx](app/lib/auth/AuthProvider.tsx) | Keeps the signed-in user and their permissions available to every page (useAuth). |
| [app/lib/billing-edi-client.ts](app/lib/billing-edi-client.ts) | Talks to the API about electronic claims, remittances, prior authorizations, contracts and other billing tools. |
| [app/lib/business-client.ts](app/lib/business-client.ts) | Talks to the API about staff tasks, commissions, referral sources and retention. |
| [app/lib/cases-client.ts](app/lib/cases-client.ts) | Talks to the API about cases, case workflows and custom reports. |
| [app/lib/clinical-client.ts](app/lib/clinical-client.ts) | Talks to the API about saved phrases and family profiles. |
| [app/lib/clipboard.ts](app/lib/clipboard.ts) | Copies text, resolving to whether it worked. |
| [app/lib/csv.ts](app/lib/csv.ts) | Makes and downloads CSV files from tables. |
| [app/lib/demo-accounts.ts](app/lib/demo-accounts.ts) | The public demo hospital's shared sign-in accounts, shown on sign-in pages only when demo login is turned on. |
| [app/lib/effects.ts](app/lib/effects.ts) | Signals that drive the visual effects of some themes. |
| [app/lib/frontdesk-client.ts](app/lib/frontdesk-client.ts) | Talks to the API about the waiting-room queue, reminders and patient updates. |
| [app/lib/health-client.ts](app/lib/health-client.ts) | Talks to the API about the structured health record and lab orders, and warns about unsafe combinations. |
| [app/lib/hooks/useDismiss.ts](app/lib/hooks/useDismiss.ts) | Closes a menu when the user clicks outside it or presses Escape. |
| [app/lib/hooks/usePreferences.ts](app/lib/hooks/usePreferences.ts) | Loads and saves the user's own preferences. |
| [app/lib/hooks/useSaveState.ts](app/lib/hooks/useSaveState.ts) | Tracks saving, saved and error states for a form. |
| [app/lib/labels.ts](app/lib/labels.ts) | Display labels and date formatting shared by many pages. |
| [app/lib/language.tsx](app/lib/language.tsx) | English and Urdu text, and the language switch. |
| [app/lib/letters-vitals-client.ts](app/lib/letters-vitals-client.ts) | Talks to the API about vital signs and patient letters. |
| [app/lib/money.ts](app/lib/money.ts) | Money on screen. Each hospital charges in one currency (USD or PKR). |
| [app/lib/navigation.ts](app/lib/navigation.ts) | Builds each portal's left menu from the portal menu files and decides which pages a role may open. |
| [app/lib/page-translate.tsx](app/lib/page-translate.tsx) | Extra page languages using the browser's built-in translator. |
| [app/lib/planned-modules.ts](app/lib/planned-modules.ts) | Modules shown in the menu before they are built, each with an honest "planned" page. |
| [app/lib/portals.ts](app/lib/portals.ts) | The five portals: their names and sign-in and sign-up addresses. |
| [app/lib/practice-client.ts](app/lib/practice-client.ts) | Talks to the API about locations, rooms, equipment, templates, timesheets and staff schedules. |
| [app/lib/records-client.ts](app/lib/records-client.ts) | Talks to the API about patient documents, forms, photos and the waitlist. |
| [app/lib/roles.ts](app/lib/roles.ts) | The user roles, their labels and each role's home page. |
| [app/lib/sales-client.ts](app/lib/sales-client.ts) | Talks to the API about products, packages, memberships, gift cards and desk sales. |
| [app/lib/scheduling-client.ts](app/lib/scheduling-client.ts) | Talks to the API about booking rules, kiosks and calendar links. |
| [app/lib/sign-in-qr-client.ts](app/lib/sign-in-qr-client.ts) | Talks to the API about sign-in QR codes. |
| [app/lib/theme.ts](app/lib/theme.ts) | Applies light or dark mode, density and motion, and remembers them on the device. |
| [app/lib/themes.ts](app/lib/themes.ts) | The list of visual themes, motion settings and accent colours. |
| [app/lib/urdu.ts](app/lib/urdu.ts) | English text used in the app, and its Urdu translation. |
| [app/lib/xlsx.ts](app/lib/xlsx.ts) | A small Excel (.xlsx) writer and reader for patient export and import, with no extra package. |
| [app/lib/zoned-time.ts](app/lib/zoned-time.ts) | Wall-clock helpers for an IANA time zone (Intl only). |

## 15. Public pages, sign-in pages and the dashboard frame (52 files)

| File | What it does |
|---|---|
| [app/about/page.tsx](app/about/page.tsx) | About MedSync: purpose, vision, values and team. |
| [app/ask/page.tsx](app/ask/page.tsx) | Ask the MedSync team a question; the reply comes by email. |
| [app/checkout/CheckoutForm.tsx](app/checkout/CheckoutForm.tsx) | The test checkout form: no card is charged; the purchase is saved as TEST. |
| [app/checkout/page.tsx](app/checkout/page.tsx) | Buy a plan and get the hospital code and administrator sign-in. |
| [app/contact/page.tsx](app/contact/page.tsx) | Contact page for questions, demos and partnerships. |
| [app/demo/page.tsx](app/demo/page.tsx) | Book a guided demo. |
| [app/error.tsx](app/error.tsx) | The friendly error page when a public page fails. |
| [app/favicon.ico](app/favicon.ico) | The browser tab icon. |
| [app/features/page.tsx](app/features/page.tsx) | The full list of features, grouped by area and role. |
| [app/first-aid/FirstAidGuide.tsx](app/first-aid/FirstAidGuide.tsx) | Shows and searches the first-aid topics. |
| [app/first-aid/page.tsx](app/first-aid/page.tsx) | The general first-aid and minor-illness guide. |
| [app/forgot-password/ForgotPasswordForm.tsx](app/forgot-password/ForgotPasswordForm.tsx) | The form to ask for a password reset. |
| [app/forgot-password/page.tsx](app/forgot-password/page.tsx) | Ask for a password reset. |
| [app/global-error.tsx](app/global-error.tsx) | The last-resort error page when the whole app fails. |
| [app/globals.css](app/globals.css) | Global styles and the brand's colour tokens. |
| [app/invite/[token]/page.tsx](app/invite/%5Btoken%5D/page.tsx) | Accept an invitation link and create the account. |
| [app/join/JoinChoices.tsx](app/join/JoinChoices.tsx) | The sign-up choices on the join page. |
| [app/join/page.tsx](app/join/page.tsx) | Join a hospital: choose how to sign up. |
| [app/kiosk/page.tsx](app/kiosk/page.tsx) | Self check-in on a tablet in the waiting room. |
| [app/layout.tsx](app/layout.tsx) | The root layout for every page: fonts, theme, language and page progress bar. |
| [app/learn/page.tsx](app/learn/page.tsx) | Getting-started guides for every role and common questions. |
| [app/loading.tsx](app/loading.tsx) | The loading screen between public pages. |
| [app/login/page.tsx](app/login/page.tsx) | Old sign-in address; sends people to the portal chooser. |
| [app/not-found.tsx](app/not-found.tsx) | The "page not found" page. |
| [app/page.tsx](app/page.tsx) | The public home page (landing page). |
| [app/portal/[role]/login/page.tsx](app/portal/%5Brole%5D/login/page.tsx) | The sign-in page of one portal. |
| [app/portal/[role]/portal-page.tsx](app/portal/%5Brole%5D/portal-page.tsx) | The shared frame of the portal sign-in and sign-up pages. |
| [app/portal/[role]/register/page.tsx](app/portal/%5Brole%5D/register/page.tsx) | The sign-up page of one portal. |
| [app/portals/page.tsx](app/portals/page.tsx) | Choose a portal to sign in to (Admin, Doctor, Biller, Receptionist, Patient). |
| [app/pricing/PricingInteractive.tsx](app/pricing/PricingInteractive.tsx) | The interactive part of the pricing page (currency and plan choice). |
| [app/pricing/page.tsx](app/pricing/page.tsx) | Plans for solo doctors, small practices, hospitals and billing agencies. |
| [app/qr-login/QrLoginForm.tsx](app/qr-login/QrLoginForm.tsx) | Completes a QR code sign-in. |
| [app/qr-login/page.tsx](app/qr-login/page.tsx) | Sign in by opening a sign-in QR code link. |
| [app/queue/page.tsx](app/queue/page.tsx) | A patient's live place in the waiting-room queue, opened from a link. |
| [app/reset-password/ResetPasswordForm.tsx](app/reset-password/ResetPasswordForm.tsx) | The form to set a new password. |
| [app/reset-password/page.tsx](app/reset-password/page.tsx) | Set a new password from a reset link. |
| [app/resubmit/ResubmitView.tsx](app/resubmit/ResubmitView.tsx) | The view to fix and resend a sign-up. |
| [app/resubmit/page.tsx](app/resubmit/page.tsx) | Fix and resend a sign-up that the administrator sent back. |
| [app/security/page.tsx](app/security/page.tsx) | How MedSync protects accounts and data. |
| [app/set-password/SetPasswordForm.tsx](app/set-password/SetPasswordForm.tsx) | The form to choose your own password. |
| [app/set-password/page.tsx](app/set-password/page.tsx) | Choose your own password after a first sign-in. |
| [app/setup/page.tsx](app/setup/page.tsx) | One-time creation of the organization and its first administrator. |
| [app/styles/themes-4b.css](app/styles/themes-4b.css) | More styles for the optional visual themes. |
| [app/styles/themes.css](app/styles/themes.css) | Styles for the optional visual themes. |
| [app/verify-email/VerifyEmailForm.tsx](app/verify-email/VerifyEmailForm.tsx) | The form to enter the email code. |
| [app/verify-email/page.tsx](app/verify-email/page.tsx) | Confirm an email address with a code. |
| [app/dashboard/error.tsx](app/dashboard/error.tsx) | The error page inside the portals. |
| [app/dashboard/layout.tsx](app/dashboard/layout.tsx) | Wraps every portal page in the dashboard frame (sign-in check, sidebar, top bar). |
| [app/dashboard/loading.tsx](app/dashboard/loading.tsx) | The loading screen inside the portals. |
| [app/dashboard/roadmap/[module]/PlannedModuleView.tsx](app/dashboard/roadmap/%5Bmodule%5D/PlannedModuleView.tsx) | What a planned module will do and where to go today. |
| [app/dashboard/roadmap/[module]/page.tsx](app/dashboard/roadmap/%5Bmodule%5D/page.tsx) | A "planned" page for a menu item that is not built yet. |
| [app/dashboard/settings/layout.tsx](app/dashboard/settings/layout.tsx) | The tabs shared by all settings pages. |

## 16. API files (243 files)

Kinds: **controller** = web routes and their permission checks; **service** = the work and the database queries; **module** = wires them together; **dto** = checks request data; **helper** = shared logic.

### API start-up

| File | Kind | What it does |
|---|---|---|
| [backend/src/app.module.ts](backend/src/app.module.ts) | start-up | Joins every area (platform, access, front desk, clinical care, revenue cycle, practice operations, AI assistant), and adds the rate limiter and demo-hospital safety to every request. |
| [backend/src/main.ts](backend/src/main.ts) | start-up | Starts the MedSync API: security headers, CORS, input checking, the /api/v1 prefix and the port. |

### Access (sign-in, accounts, users) · `backend/src/access`

**accounts** module · used by: Admin panel, sign-up and all portals

| File | Kind | What it does |
|---|---|---|
| [backend/src/access/accounts/access-help.service.ts](backend/src/access/accounts/access-help.service.ts) | business logic (service) | The approval queue, sign-up details, and helping people sign in. |
| [backend/src/access/accounts/accounts.module.ts](backend/src/access/accounts/accounts.module.ts) | module wiring | Connects the accounts module's parts and holds its HTTP routes under /api/v1/auth, /api/v1, /api/v1/panel, /api/v1/patient-access, /api/v1/starter-keys. |
| [backend/src/access/accounts/directory.service.ts](backend/src/access/accounts/directory.service.ts) | business logic (service) | The current hospital's doctors, and the signed-in person's own details. |
| [backend/src/access/accounts/dto/accounts.dto.ts](backend/src/access/accounts/dto/accounts.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the accounts routes; bad input is rejected before it reaches a service. |
| [backend/src/access/accounts/enrollment.service.ts](backend/src/access/accounts/enrollment.service.ts) | business logic (service) | Sign-up with an ID an administrator created, joining another hospital, and approvals. |
| [backend/src/access/accounts/hospital-tools.ts](backend/src/access/accounts/hospital-tools.ts) | helper | Hospital tools for administrators: login activity, and sharing staff IDs by email or WhatsApp (routes, service and request shapes in one file). |
| [backend/src/access/accounts/panel.service.ts](backend/src/access/accounts/panel.service.ts) | business logic (service) | The Admin Panel. A hospital's administrator works only in their own hospital; the Super Admin works in every account. |
| [backend/src/access/accounts/provisioning.service.ts](backend/src/access/accounts/provisioning.service.ts) | business logic (service) | Makes a hospital (or clinic, or single-doctor practice) with its package and its first administrator, who signs in with a temporary password and chooses their own. |
| [backend/src/access/accounts/sign-in-code.service.ts](backend/src/access/accounts/sign-in-code.service.ts) | business logic (service) | 6-digit codes by email or text: to sign in without a password, or to choose a new one. |
| [backend/src/access/accounts/starter-keys.service.ts](backend/src/access/accounts/starter-keys.service.ts) | business logic (service) | A hospital's starter keys: one shared key that lets people with a new ID sign in the first time. |
| [backend/src/access/accounts/super-admin.ts](backend/src/access/accounts/super-admin.ts) | helper | The Super Admin's tools: make a hospital with its administrator, change plan limits and list purchases (routes, service and request shapes in one file). |

**auth** module · used by: all portals (sign-in)

| File | Kind | What it does |
|---|---|---|
| [backend/src/access/auth/access-token.guard.ts](backend/src/access/auth/access-token.guard.ts) | access check (guard) | Checks the sign-in token (cookie or header) on protected routes, loads the signed-in user, and enforces two-step sign-in, first-password and demo-hospital rules. |
| [backend/src/access/auth/allow-before-password-change.decorator.ts](backend/src/access/auth/allow-before-password-change.decorator.ts) | decorator | Marks a route that a user may call before choosing their own password (after a starter key or temporary password). |
| [backend/src/access/auth/allow-without-two-factor.decorator.ts](backend/src/access/auth/allow-without-two-factor.decorator.ts) | decorator | Marks a route that staff may call before they have turned on two-step sign-in. |
| [backend/src/access/auth/auth-cookies.ts](backend/src/access/auth/auth-cookies.ts) | helper | The sign-in cookies (access, refresh and session hint): their names, reading and writing them. |
| [backend/src/access/auth/auth.controller.ts](backend/src/access/auth/auth.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/auth. Each route checks sign-in and permissions, then calls the service. |
| [backend/src/access/auth/auth.module.ts](backend/src/access/auth/auth.module.ts) | module wiring | Connects the auth module's parts. |
| [backend/src/access/auth/auth.service.ts](backend/src/access/auth/auth.service.ts) | business logic (service) | Sign-in, sign-out and session refresh: checks passwords, issues tokens and rotates refresh sessions. |
| [backend/src/access/auth/auth.types.ts](backend/src/access/auth/auth.types.ts) | helper | Types for the signed-in user and the access token. |
| [backend/src/access/auth/current-user.decorator.ts](backend/src/access/auth/current-user.decorator.ts) | decorator | Gives a route the signed-in user (@CurrentUser). |
| [backend/src/access/auth/dto/accept-invitation.dto.ts](backend/src/access/auth/dto/accept-invitation.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/dto/email-verification.dto.ts](backend/src/access/auth/dto/email-verification.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/dto/first-password.dto.ts](backend/src/access/auth/dto/first-password.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/dto/login.dto.ts](backend/src/access/auth/dto/login.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/dto/register-organization.dto.ts](backend/src/access/auth/dto/register-organization.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/dto/reset-password.dto.ts](backend/src/access/auth/dto/reset-password.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/dto/switch-hospital.dto.ts](backend/src/access/auth/dto/switch-hospital.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/dto/two-factor.dto.ts](backend/src/access/auth/dto/two-factor.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the auth routes; bad input is rejected before it reaches a service. |
| [backend/src/access/auth/login-notice.service.ts](backend/src/access/auth/login-notice.service.ts) | business logic (service) | One successful sign-in = one Login activity entry, one email to the hospital's email, and one notice to the Super Admin (the owner of MedSync). |
| [backend/src/access/auth/permissions.decorator.ts](backend/src/access/auth/permissions.decorator.ts) | decorator | Marks the permissions a route needs (@RequirePermissions). |
| [backend/src/access/auth/permissions.guard.ts](backend/src/access/auth/permissions.guard.ts) | access check (guard) | Blocks a request unless the user's role has every permission the route needs. |
| [backend/src/access/auth/permissions.ts](backend/src/access/auth/permissions.ts) | helper | The list of permissions and which role has which: the main role-based access table for the API. |
| [backend/src/access/auth/profiles.service.ts](backend/src/access/auth/profiles.service.ts) | business logic (service) | One person has one sign-in and a separate profile (User row) in each hospital. |
| [backend/src/access/auth/roles.decorator.ts](backend/src/access/auth/roles.decorator.ts) | decorator | Marks the roles allowed to call a route (@Roles). |
| [backend/src/access/auth/roles.guard.ts](backend/src/access/auth/roles.guard.ts) | access check (guard) | Blocks a request unless the user's role is one of the route's allowed roles. |
| [backend/src/access/auth/sign-in-qr.controller.ts](backend/src/access/auth/sign-in-qr.controller.ts) | HTTP routes (controller) | Making, listing and revoking sign-in QR codes: for yourself, or (administrators) your hospital's people. |
| [backend/src/access/auth/sign-in-qr.service.ts](backend/src/access/auth/sign-in-qr.service.ts) | business logic (service) | Sign-in QR codes for every portal. |
| [backend/src/access/auth/starter-key.ts](backend/src/access/auth/starter-key.ts) | helper | Helpers for the first sign-in with a hospital's starter key, before the person has an email or password of their own. |
| [backend/src/access/auth/super-admin-bootstrap.ts](backend/src/access/auth/super-admin-bootstrap.ts) | helper | On first start, makes the Super Admin (the owner of MedSync) from the environment settings. |
| [backend/src/access/auth/tokens.ts](backend/src/access/auth/tokens.ts) | helper | Opaque, URL-safe random token for refresh sessions and invitations. |
| [backend/src/access/auth/totp.ts](backend/src/access/auth/totp.ts) | helper | Authenticator app codes (TOTP): secrets, codes and checking them. |
| [backend/src/access/auth/two-factor.controller.ts](backend/src/access/auth/two-factor.controller.ts) | HTTP routes (controller) | The signed-in user's own two-step sign-in settings. |
| [backend/src/access/auth/two-factor.service.ts](backend/src/access/auth/two-factor.service.ts) | business logic (service) | Two-step sign-in with an authenticator app (TOTP). |
| [backend/src/access/auth/verification.service.ts](backend/src/access/auth/verification.service.ts) | business logic (service) | One-time email codes and password reset links. |

**invitations** module · used by: Admin and Receptionist

| File | Kind | What it does |
|---|---|---|
| [backend/src/access/invitations/dto/create-invitation.dto.ts](backend/src/access/invitations/dto/create-invitation.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the invitations routes; bad input is rejected before it reaches a service. |
| [backend/src/access/invitations/invitation.controller.ts](backend/src/access/invitations/invitation.controller.ts) | HTTP routes (controller) | Access requires patients.invite (admins and receptionists). |
| [backend/src/access/invitations/invitation.module.ts](backend/src/access/invitations/invitation.module.ts) | module wiring | Connects the invitations module's parts. |
| [backend/src/access/invitations/invitation.service.ts](backend/src/access/invitations/invitation.service.ts) | business logic (service) | Invitations: create a one-time link for staff or a patient, check it and accept it. |

**me** module · used by: all portals (own profile and settings)

| File | Kind | What it does |
|---|---|---|
| [backend/src/access/me/avatar.storage.ts](backend/src/access/me/avatar.storage.ts) | helper | Stores and serves profile pictures. |
| [backend/src/access/me/dto/change-password.dto.ts](backend/src/access/me/dto/change-password.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the me routes; bad input is rejected before it reaches a service. |
| [backend/src/access/me/dto/update-preferences.dto.ts](backend/src/access/me/dto/update-preferences.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the me routes; bad input is rejected before it reaches a service. |
| [backend/src/access/me/dto/update-profile.dto.ts](backend/src/access/me/dto/update-profile.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the me routes; bad input is rejected before it reaches a service. |
| [backend/src/access/me/me.controller.ts](backend/src/access/me/me.controller.ts) | HTTP routes (controller) | The signed-in user's own account. |
| [backend/src/access/me/me.module.ts](backend/src/access/me/me.module.ts) | module wiring | Connects the me module's parts. |
| [backend/src/access/me/me.service.ts](backend/src/access/me/me.service.ts) | business logic (service) | The signed-in user's own profile, preferences, sessions and password. |
| [backend/src/access/me/preferences.ts](backend/src/access/me/preferences.ts) | helper | User preferences live in User.preferences (JSON). |

**organization** module · used by: Admin › Hospital Settings

| File | Kind | What it does |
|---|---|---|
| [backend/src/access/organization/dto/update-organization.dto.ts](backend/src/access/organization/dto/update-organization.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the organization routes; bad input is rejected before it reaches a service. |
| [backend/src/access/organization/exchange-rate.service.ts](backend/src/access/organization/exchange-rate.service.ts) | business logic (service) | How many rupees a dollar is worth, so amounts can also be shown in the other currency. |
| [backend/src/access/organization/organization.controller.ts](backend/src/access/organization/organization.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/organization. Each route checks sign-in and permissions, then calls the service. |
| [backend/src/access/organization/organization.module.ts](backend/src/access/organization/organization.module.ts) | module wiring | Connects the organization module's parts and holds its HTTP routes under /api/v1/package-prices. |
| [backend/src/access/organization/organization.service.ts](backend/src/access/organization/organization.service.ts) | business logic (service) | Reads and updates the hospital's settings: details, time zone, claim numbering, billing identity and portal access. |

**purchases** module · used by: public pricing page and Admin panel

| File | Kind | What it does |
|---|---|---|
| [backend/src/access/purchases/payment-provider.ts](backend/src/access/purchases/payment-provider.ts) | helper | The interface for charging a plan purchase, and the test provider that never moves real money. |
| [backend/src/access/purchases/purchase.module.ts](backend/src/access/purchases/purchase.module.ts) | module wiring | Connects the purchases module's parts and holds its HTTP routes under /api/v1/purchases. |

**users** module · used by: Admin › User Management

| File | Kind | What it does |
|---|---|---|
| [backend/src/access/users/dto/update-user.dto.ts](backend/src/access/users/dto/update-user.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the users routes; bad input is rejected before it reaches a service. |
| [backend/src/access/users/user.controller.ts](backend/src/access/users/user.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/users. Each route checks sign-in and permissions, then calls the service. |
| [backend/src/access/users/user.module.ts](backend/src/access/users/user.module.ts) | module wiring | Connects the users module's parts. |
| [backend/src/access/users/user.service.ts](backend/src/access/users/user.service.ts) | business logic (service) | Staff accounts in a hospital: list, change role, turn access on or off. |

### Front desk (appointments and scheduling) · `backend/src/front-desk`

**appointments** module · used by: Receptionist, Doctor, Patient and Admin

| File | Kind | What it does |
|---|---|---|
| [backend/src/front-desk/appointments/appointment.controller.ts](backend/src/front-desk/appointments/appointment.controller.ts) | HTTP routes (controller) | Staff with appointments.* act organization-wide; doctors are scoped to their own provider record and patients to their own chart (enforced in the service). |
| [backend/src/front-desk/appointments/appointment.module.ts](backend/src/front-desk/appointments/appointment.module.ts) | module wiring | Connects the appointments module's parts. |
| [backend/src/front-desk/appointments/appointment.service.ts](backend/src/front-desk/appointments/appointment.service.ts) | business logic (service) | Appointments: book, reschedule, check in, cancel and mark no-show, with clash and working-hours checks. |
| [backend/src/front-desk/appointments/dto/appointment.dto.ts](backend/src/front-desk/appointments/dto/appointment.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the appointments routes; bad input is rejected before it reaches a service. |
| [backend/src/front-desk/appointments/visit-types.ts](backend/src/front-desk/appointments/visit-types.ts) | helper | Visit types and their booking rules, plus add-on treatments. |

**frontdesk** module · used by: Receptionist (waiting queue, waitlist, reminders)

| File | Kind | What it does |
|---|---|---|
| [backend/src/front-desk/frontdesk/frontdesk.module.ts](backend/src/front-desk/frontdesk/frontdesk.module.ts) | module wiring | Connects the frontdesk module's parts and holds its HTTP routes under /api/v1, /api/v1/queue/public. |
| [backend/src/front-desk/frontdesk/patient-update.service.ts](backend/src/front-desk/frontdesk/patient-update.service.ts) | business logic (service) | An important update from a doctor or the front desk, shown in the patient's notifications. |
| [backend/src/front-desk/frontdesk/queue.service.ts](backend/src/front-desk/frontdesk/queue.service.ts) | business logic (service) | The waiting-room queue for today. |
| [backend/src/front-desk/frontdesk/reminder.service.ts](backend/src/front-desk/frontdesk/reminder.service.ts) | business logic (service) | Every minute: "Your appointment is about to begin" for visits starting in the next 15 minutes. |

**providers** module · used by: Receptionist, Doctor and Admin

| File | Kind | What it does |
|---|---|---|
| [backend/src/front-desk/providers/dto/provider.dto.ts](backend/src/front-desk/providers/dto/provider.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the providers routes; bad input is rejected before it reaches a service. |
| [backend/src/front-desk/providers/provider.controller.ts](backend/src/front-desk/providers/provider.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/providers. Each route checks sign-in and permissions, then calls the service. |
| [backend/src/front-desk/providers/provider.module.ts](backend/src/front-desk/providers/provider.module.ts) | module wiring | Connects the providers module's parts. |
| [backend/src/front-desk/providers/provider.service.ts](backend/src/front-desk/providers/provider.service.ts) | business logic (service) | Providers (doctors and clinicians): profiles, working hours and open slots. |
| [backend/src/front-desk/providers/schedule.ts](backend/src/front-desk/providers/schedule.ts) | helper | Weekly working hours, date overrides and availability tags, and reading them safely. |

**scheduling** module · used by: Receptionist, Doctor and Admin

| File | Kind | What it does |
|---|---|---|
| [backend/src/front-desk/scheduling/scheduling.controller.ts](backend/src/front-desk/scheduling/scheduling.controller.ts) | HTTP routes (controller) | Scheduling rules, kiosks and calendar links (signed-in). |
| [backend/src/front-desk/scheduling/scheduling.module.ts](backend/src/front-desk/scheduling/scheduling.module.ts) | module wiring | Connects the scheduling module's parts. |
| [backend/src/front-desk/scheduling/scheduling.service.ts](backend/src/front-desk/scheduling/scheduling.service.ts) | business logic (service) | Booking rules per visit type, add-on treatments, online booking window and idle sign-out; self check-in kiosks; private calendar feeds. |

### Clinical care (patients and visits) · `backend/src/clinical-care`

**clinical** module · used by: Doctor and Patient (health record)

| File | Kind | What it does |
|---|---|---|
| [backend/src/clinical-care/clinical/clinical.controller.ts](backend/src/clinical-care/clinical/clinical.controller.ts) | HTTP routes (controller) | Saved phrases, family profiles, vitals and patient letters. |
| [backend/src/clinical-care/clinical/clinical.module.ts](backend/src/clinical-care/clinical/clinical.module.ts) | module wiring | Connects the clinical module's parts. |
| [backend/src/clinical-care/clinical/family.service.ts](backend/src/clinical-care/clinical/family.service.ts) | business logic (service) | Family profiles: a guardian (a patient, usually a parent) linked to family members. |
| [backend/src/clinical-care/clinical/fhir.ts](backend/src/clinical-care/clinical/fhir.ts) | helper | The patient's record as a FHIR R4 collection, the standard format for sharing health records. |
| [backend/src/clinical-care/clinical/health-record.controller.ts](backend/src/clinical-care/clinical/health-record.controller.ts) | HTTP routes (controller) | Structured health record, lab orders, record downloads and disclosures. |
| [backend/src/clinical-care/clinical/health-record.service.ts](backend/src/clinical-care/clinical/health-record.service.ts) | business logic (service) | The structured health record: allergies, medications, problems and immunizations, lab orders with results, and downloads of the whole record. |
| [backend/src/clinical-care/clinical/letters.service.ts](backend/src/clinical-care/clinical/letters.service.ts) | business logic (service) | Letters for patients from templates: smart fields are filled from the record, blanks (***) must be completed, and the letter is kept on the patient's record and printed on letterhead. |
| [backend/src/clinical-care/clinical/medication-checks.ts](backend/src/clinical-care/clinical/medication-checks.ts) | helper | Simple safety prompts when a medication or allergy is added: the same name, or a well-known related group (for example amoxicillin with a penicillin allergy). |
| [backend/src/clinical-care/clinical/phrases.service.ts](backend/src/clinical-care/clinical/phrases.service.ts) | business logic (service) | Saved phrases (text snippets) for notes. |
| [backend/src/clinical-care/clinical/vitals.service.ts](backend/src/clinical-care/clinical/vitals.service.ts) | business logic (service) | Structured vital signs: one set per visit, shown on the encounter and as a trend on the patient's record. |

**encounters** module · used by: Doctor and Biller

| File | Kind | What it does |
|---|---|---|
| [backend/src/clinical-care/encounters/code-format.ts](backend/src/clinical-care/encounters/code-format.ts) | helper | Code formats. ICD-10-CM and HCPCS are also checked against the loaded CMS code sets; CPT is AMA-licensed, so it is only checked for shape and its description comes from the practice. |
| [backend/src/clinical-care/encounters/code-set.service.ts](backend/src/clinical-care/encounters/code-set.service.ts) | business logic (service) | Read-only access to the CMS code sets loaded by scripts/import-code-sets.cjs. |
| [backend/src/clinical-care/encounters/diagnosis-suggestions.service.ts](backend/src/clinical-care/encounters/diagnosis-suggestions.service.ts) | business logic (service) | ICD-10 codes worth considering for a visit, taken only from what is already recorded for the patient: their documented problem list and codes on earlier visits, each checked against the official CMS code set. |
| [backend/src/clinical-care/encounters/dto/encounter.dto.ts](backend/src/clinical-care/encounters/dto/encounter.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the encounters routes; bad input is rejected before it reaches a service. |
| [backend/src/clinical-care/encounters/encounter.controller.ts](backend/src/clinical-care/encounters/encounter.controller.ts) | HTTP routes (controller) | Doctors document their own encounters; billing reads signed ones and works the coding queue. |
| [backend/src/clinical-care/encounters/encounter.module.ts](backend/src/clinical-care/encounters/encounter.module.ts) | module wiring | Connects the encounters module's parts. |
| [backend/src/clinical-care/encounters/encounter.service.ts](backend/src/clinical-care/encounters/encounter.service.ts) | business logic (service) | Encounters (visits): create, write and sign the note, add codes, and hand signed visits to billing. |
| [backend/src/clinical-care/encounters/follow-up.service.ts](backend/src/clinical-care/encounters/follow-up.service.ts) | business logic (service) | Return visits a clinician asks for. |

**patient-records** module · used by: Receptionist, Doctor and Patient

| File | Kind | What it does |
|---|---|---|
| [backend/src/clinical-care/patient-records/documents.service.ts](backend/src/clinical-care/patient-records/documents.service.ts) | business logic (service) | Files on the patient's record. |
| [backend/src/clinical-care/patient-records/dto.ts](backend/src/clinical-care/patient-records/dto.ts) | helper | The checked shapes of request bodies for documents, forms and the waitlist. |
| [backend/src/clinical-care/patient-records/forms.service.ts](backend/src/clinical-care/patient-records/forms.service.ts) | business logic (service) | Intake, consent and questionnaire forms: templates, sending (by hand or when a visit is booked), completion by the patient in the portal or by staff at the desk, and signatures. |
| [backend/src/clinical-care/patient-records/patient-records.controller.ts](backend/src/clinical-care/patient-records/patient-records.controller.ts) | HTTP routes (controller) | Staff: patient documents, forms and the waitlist. |
| [backend/src/clinical-care/patient-records/patient-records.module.ts](backend/src/clinical-care/patient-records/patient-records.module.ts) | module wiring | Connects the patient-records module's parts. |
| [backend/src/clinical-care/patient-records/waitlist.service.ts](backend/src/clinical-care/patient-records/waitlist.service.ts) | business logic (service) | Patients waiting for an earlier or specific appointment. |

**patients** module · used by: Receptionist, Doctor, Biller and Admin; Patient (own record)

| File | Kind | What it does |
|---|---|---|
| [backend/src/clinical-care/patients/dto/create-patient.dto.ts](backend/src/clinical-care/patients/dto/create-patient.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the patients routes; bad input is rejected before it reaches a service. |
| [backend/src/clinical-care/patients/dto/update-patient.dto.ts](backend/src/clinical-care/patients/dto/update-patient.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the patients routes; bad input is rejected before it reaches a service. |
| [backend/src/clinical-care/patients/patient-chart.service.ts](backend/src/clinical-care/patients/patient-chart.service.ts) | business logic (service) | Patient export for staff, and the medical chart billers and doctors use to code visits and prepare claims. |
| [backend/src/clinical-care/patients/patient-merge.service.ts](backend/src/clinical-care/patients/patient-merge.service.ts) | business logic (service) | Merges a duplicate chart into the one being kept. |
| [backend/src/clinical-care/patients/patient.controller.ts](backend/src/clinical-care/patients/patient.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/patients. Each route checks sign-in and permissions, then calls the service. |
| [backend/src/clinical-care/patients/patient.module.ts](backend/src/clinical-care/patients/patient.module.ts) | module wiring | Connects the patients module's parts. |
| [backend/src/clinical-care/patients/patient.service.ts](backend/src/clinical-care/patients/patient.service.ts) | business logic (service) | Patient records: register, search, update and read, scoped to what each role may see. |

### Revenue cycle (billing and payments) · `backend/src/revenue-cycle`

**billing** module · used by: Biller and Admin; Patient (bills, statements, autopay)

| File | Kind | What it does |
|---|---|---|
| [backend/src/revenue-cycle/billing/autopay.service.ts](backend/src/revenue-cycle/billing/autopay.service.ts) | business logic (service) | Autopay for payment plans and membership dues. |
| [backend/src/revenue-cycle/billing/billing-config.service.ts](backend/src/revenue-cycle/billing/billing-config.service.ts) | business logic (service) | Organization billing setup: the payers it bills and its standard charges. |
| [backend/src/revenue-cycle/billing/billing-edi.controller.ts](backend/src/revenue-cycle/billing/billing-edi.controller.ts) | HTTP routes (controller) | Electronic claims (837P), remittance import (835), claim forms (CMS-1500), secondary claims, prior authorizations, attachments, custom claim rules, patient ledger and superbills. |
| [backend/src/revenue-cycle/billing/billing-ops.controller.ts](backend/src/revenue-cycle/billing/billing-ops.controller.ts) | HTTP routes (controller) | Clearinghouse responses (999/277/271), batch eligibility (270) and claim status (276) requests, patient write-offs and collections, payment plans, payer contract rates and underpayments. |
| [backend/src/revenue-cycle/billing/billing-rules.ts](backend/src/revenue-cycle/billing/billing-rules.ts) | helper | Money arithmetic and the billing rules shared by claims, payments and statements. |
| [backend/src/revenue-cycle/billing/billing-tools.service.ts](backend/src/revenue-cycle/billing/billing-tools.service.ts) | business logic (service) | Billing tools: custom claim rules, the patient ledger, superbills and visit receipts. |
| [backend/src/revenue-cycle/billing/billing.controller.ts](backend/src/revenue-cycle/billing/billing.controller.ts) | HTTP routes (controller) | Payers and fee schedule: billing maintains them; administrators may too. |
| [backend/src/revenue-cycle/billing/billing.module.ts](backend/src/revenue-cycle/billing/billing.module.ts) | module wiring | Connects the billing module's parts. |
| [backend/src/revenue-cycle/billing/claim-attachment.service.ts](backend/src/revenue-cycle/billing/claim-attachment.service.ts) | business logic (service) | Supporting documents for a claim, on private local disk under UPLOAD_DIR and served only through authenticated routes. |
| [backend/src/revenue-cycle/billing/claim-form.ts](backend/src/revenue-cycle/billing/claim-form.ts) | helper | Gathers everything a claim form needs (patient, insured, payer, provider, lines) in one place. |
| [backend/src/revenue-cycle/billing/claim-readiness.ts](backend/src/revenue-cycle/billing/claim-readiness.ts) | helper | The claim readiness score: a checklist score before submission, not a prediction of payment. |
| [backend/src/revenue-cycle/billing/claim-rules.ts](backend/src/revenue-cycle/billing/claim-rules.ts) | helper | Runs the practice's own claim rules on a claim. |
| [backend/src/revenue-cycle/billing/claim-scrubber.ts](backend/src/revenue-cycle/billing/claim-scrubber.ts) | helper | The built-in claim check (scrubber): finds missing or wrong data before a claim is sent. |
| [backend/src/revenue-cycle/billing/claim.service.ts](backend/src/revenue-cycle/billing/claim.service.ts) | business logic (service) | Insurance claims: create from a visit, validate, approve, submit, and track status to payment. |
| [backend/src/revenue-cycle/billing/cms1500.ts](backend/src/revenue-cycle/billing/cms1500.ts) | helper | The CMS-1500 paper claim form: cleans the boxes and lists any that are missing. |
| [backend/src/revenue-cycle/billing/cob-lines.ts](backend/src/revenue-cycle/billing/cob-lines.ts) | helper | Line-by-line results from earlier payers, used on secondary claims. |
| [backend/src/revenue-cycle/billing/contract.service.ts](backend/src/revenue-cycle/billing/contract.service.ts) | business logic (service) | Payer contracts: the expected allowed amount per service, used to spot underpayments. |
| [backend/src/revenue-cycle/billing/denial-insights.service.ts](backend/src/revenue-cycle/billing/denial-insights.service.ts) | business logic (service) | Denial intelligence: categories for every denial, the organization's reason-code mapping, the denial analysis, and the patterns that warn on new claims. |
| [backend/src/revenue-cycle/billing/denial-reasons.ts](backend/src/revenue-cycle/billing/denial-reasons.ts) | helper | Built-in denial reason codes and their categories. |
| [backend/src/revenue-cycle/billing/denial.service.ts](backend/src/revenue-cycle/billing/denial.service.ts) | business logic (service) | Denials recorded from payer responses, worked through appeal to a resolution. |
| [backend/src/revenue-cycle/billing/dto/billing.dto.ts](backend/src/revenue-cycle/billing/dto/billing.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the billing routes; bad input is rejected before it reaches a service. |
| [backend/src/revenue-cycle/billing/dto/edi.dto.ts](backend/src/revenue-cycle/billing/dto/edi.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the billing routes; bad input is rejected before it reaches a service. |
| [backend/src/revenue-cycle/billing/edi-835.ts](backend/src/revenue-cycle/billing/edi-835.ts) | helper | Parses an ANSI X12 5010 835 (health care claim payment/advice) file: the electronic remittance advice (ERA) payers and clearinghouses such as Office Ally send back. |
| [backend/src/revenue-cycle/billing/edi-837.ts](backend/src/revenue-cycle/billing/edi-837.ts) | helper | Writes professional electronic claims (ANSI X12 837P). |
| [backend/src/revenue-cycle/billing/edi-837i.ts](backend/src/revenue-cycle/billing/edi-837i.ts) | helper | Checks and writes institutional electronic claims (ANSI X12 837I). |
| [backend/src/revenue-cycle/billing/edi-cob.ts](backend/src/revenue-cycle/billing/edi-cob.ts) | helper | The other-payer parts of an electronic claim (coordination of benefits). |
| [backend/src/revenue-cycle/billing/edi-inbound.service.ts](backend/src/revenue-cycle/billing/edi-inbound.service.ts) | business logic (service) | Clearinghouse round trip beyond claims and remittances: reads 999, 277/277CA and 271 files, and writes 270 eligibility and 276 claim status request files. |
| [backend/src/revenue-cycle/billing/edi-inbound.ts](backend/src/revenue-cycle/billing/edi-inbound.ts) | helper | Parsers for clearinghouse response files other than the 835: 999 implementation acknowledgment (was our 837/270/276 file accepted?) 277 claim status (277CA claim acknowledgment, or a response to a 276 inquiry) 271 eligibility and benefits response (answer to a |
| [backend/src/revenue-cycle/billing/edi-requests.ts](backend/src/revenue-cycle/billing/edi-requests.ts) | helper | Writes eligibility (270) and claim status (276) request files. |
| [backend/src/revenue-cycle/billing/edi.service.ts](backend/src/revenue-cycle/billing/edi.service.ts) | business logic (service) | Electronic claim batches: build the 837 file, record what was sent, and the clearinghouse settings. |
| [backend/src/revenue-cycle/billing/institutional.ts](backend/src/revenue-cycle/billing/institutional.ts) | helper | Codes and checks for institutional (UB-04) claims. |
| [backend/src/revenue-cycle/billing/patient-account.service.ts](backend/src/revenue-cycle/billing/patient-account.service.ts) | business logic (service) | The patient side of the account: write-offs and adjustments, collections, and payment plans. |
| [backend/src/revenue-cycle/billing/payment.service.ts](backend/src/revenue-cycle/billing/payment.service.ts) | business logic (service) | Payments are recorded as RECEIVED, allocated to claims, then POSTED. |
| [backend/src/revenue-cycle/billing/performance-report.service.ts](backend/src/revenue-cycle/billing/performance-report.service.ts) | business logic (service) | Payer performance and practice operations, computed from what MedSync has recorded. |
| [backend/src/revenue-cycle/billing/prior-auth.service.ts](backend/src/revenue-cycle/billing/prior-auth.service.ts) | business logic (service) | Prior authorizations: requested, tracked to a decision, and matched to claims by patient, date and service. |
| [backend/src/revenue-cycle/billing/receivables.service.ts](backend/src/revenue-cycle/billing/receivables.service.ts) | business logic (service) | Accounts receivable: unpaid insurance and patient balances grouped by age. |
| [backend/src/revenue-cycle/billing/report.service.ts](backend/src/revenue-cycle/billing/report.service.ts) | business logic (service) | Revenue cycle figures for a period, computed from claims, posted payments, denials and refunds. |
| [backend/src/revenue-cycle/billing/statement.service.ts](backend/src/revenue-cycle/billing/statement.service.ts) | business logic (service) | What patients owe after insurance: statements (snapshots that were sent), refunds of credits, and the patient portal's view of the patient's own bills and visits. |

**payments-online** module · used by: Patient (pay online) and Biller

| File | Kind | What it does |
|---|---|---|
| [backend/src/revenue-cycle/payments-online/online-payment.service.ts](backend/src/revenue-cycle/payments-online/online-payment.service.ts) | business logic (service) | Patients pay online by card: what they owe after insurance, or a desk sale, dues or fee. |
| [backend/src/revenue-cycle/payments-online/saved-card.service.ts](backend/src/revenue-cycle/payments-online/saved-card.service.ts) | business logic (service) | Cards patients save for autopay. |
| [backend/src/revenue-cycle/payments-online/stripe.service.ts](backend/src/revenue-cycle/payments-online/stripe.service.ts) | business logic (service) | Talks to Stripe for card payments, saved cards and refunds. |

**sales** module · used by: Receptionist, Biller and Patient

| File | Kind | What it does |
|---|---|---|
| [backend/src/revenue-cycle/sales/gift-cards.ts](backend/src/revenue-cycle/sales/gift-cards.ts) | helper | Gift card codes, using and restoring gift card balances, and desk payment methods. |
| [backend/src/revenue-cycle/sales/sales.controller.ts](backend/src/revenue-cycle/sales/sales.controller.ts) | HTTP routes (controller) | Point of sale, products and stock, packages, memberships, gift cards, account credit. |
| [backend/src/revenue-cycle/sales/sales.module.ts](backend/src/revenue-cycle/sales/sales.module.ts) | module wiring | Connects the sales module's parts. |
| [backend/src/revenue-cycle/sales/sales.service.ts](backend/src/revenue-cycle/sales/sales.service.ts) | business logic (service) | Point of sale: products and stock, packages and memberships, gift cards, account credits and desk sales. |

### Practice operations · `backend/src/practice-operations`

**business** module · used by: Admin and staff (practice growth, tasks)

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/business/business.controller.ts](backend/src/practice-operations/business/business.controller.ts) | HTTP routes (controller) | Staff tasks, commissions, referral sources and retention. |
| [backend/src/practice-operations/business/business.module.ts](backend/src/practice-operations/business/business.module.ts) | module wiring | Connects the business module's parts. |
| [backend/src/practice-operations/business/compensation.service.ts](backend/src/practice-operations/business/compensation.service.ts) | business logic (service) | Commissions: each staff member's pay plan, and what it earns in a period. |
| [backend/src/practice-operations/business/growth.service.ts](backend/src/practice-operations/business/growth.service.ts) | business logic (service) | Practice growth: where new patients come from (referral sources) and whether patients come back (retention, and a recall list of lapsed patients). |
| [backend/src/practice-operations/business/tasks.service.ts](backend/src/practice-operations/business/tasks.service.ts) | business logic (service) | Staff tasks: a to-do one team member gives another (or themselves), optionally about a patient. |

**cases** module · used by: Doctor, Receptionist, Biller and Admin

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/cases/cases.controller.ts](backend/src/practice-operations/cases/cases.controller.ts) | HTTP routes (controller) | Cases and their workflows. |
| [backend/src/practice-operations/cases/cases.service.ts](backend/src/practice-operations/cases/cases.service.ts) | business logic (service) | Cases worked for patients, with steps copied from the practice's own workflows. |
| [backend/src/practice-operations/cases/custom-reports.service.ts](backend/src/practice-operations/cases/custom-reports.service.ts) | business logic (service) | Custom reports for administrators and billing. |

**chat** module · used by: all portals (team chat)

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/chat/chat-rules.ts](backend/src/practice-operations/chat/chat-rules.ts) | helper | Who may chat with whom (by role and by visit), and chat opening hours. |
| [backend/src/practice-operations/chat/chat.module.ts](backend/src/practice-operations/chat/chat.module.ts) | module wiring | Connects the chat module's parts and holds its HTTP routes under /api/v1/chats. |
| [backend/src/practice-operations/chat/chat.service.ts](backend/src/practice-operations/chat/chat.service.ts) | business logic (service) | Chats between two people inside one hospital. |

**dashboard** module · used by: all portals (home dashboards)

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/dashboard/dashboard.module.ts](backend/src/practice-operations/dashboard/dashboard.module.ts) | module wiring | Connects the dashboard module's parts and holds its HTTP routes under /api/v1/dashboard. |

**messages** module · used by: Patient and staff (secure messages)

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/messages/dto/message.dto.ts](backend/src/practice-operations/messages/dto/message.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the messages routes; bad input is rejected before it reaches a service. |
| [backend/src/practice-operations/messages/message.module.ts](backend/src/practice-operations/messages/message.module.ts) | module wiring | Connects the messages module's parts and holds its HTTP routes under /api/v1/messages. |
| [backend/src/practice-operations/messages/message.service.ts](backend/src/practice-operations/messages/message.service.ts) | business logic (service) | Secure messages between patients and the care team: threads, replies and read status. |

**operations** module · used by: Admin and staff (time clock, time off, rooms)

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/operations/data.service.ts](backend/src/practice-operations/operations/data.service.ts) | business logic (service) | Organization data exports and data-quality review. |
| [backend/src/practice-operations/operations/dto/operations.dto.ts](backend/src/practice-operations/operations/dto/operations.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the operations routes; bad input is rejected before it reaches a service. |
| [backend/src/practice-operations/operations/eligibility.service.ts](backend/src/practice-operations/operations/eligibility.service.ts) | business logic (service) | Insurance verification recorded by staff from the payer's portal or phone line. |
| [backend/src/practice-operations/operations/operations.module.ts](backend/src/practice-operations/operations/operations.module.ts) | module wiring | Connects the operations module's parts and holds its HTTP routes under /api/v1/eligibility, /api/v1. |
| [backend/src/practice-operations/operations/platform.service.ts](backend/src/practice-operations/operations/platform.service.ts) | business logic (service) | What the platform is connected to, and how it's running. |

**practice** module · used by: all staff portals

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/practice/care.service.ts](backend/src/practice-operations/practice/care.service.ts) | business logic (service) | Treatment plans (goals, how often, how many visits, progress) and patient ratings of completed visits. |
| [backend/src/practice-operations/practice/operations.service.ts](backend/src/practice-operations/practice/operations.service.ts) | business logic (service) | Staff timesheets (clock in/out, breaks, manager edits) and importing patients from another system's CSV export. |
| [backend/src/practice-operations/practice/practice.controller.ts](backend/src/practice-operations/practice/practice.controller.ts) | HTTP routes (controller) | Locations, rooms and equipment, note templates, treatment plans, reviews, timesheets, patient import. |
| [backend/src/practice-operations/practice/practice.module.ts](backend/src/practice-operations/practice/practice.module.ts) | module wiring | Connects the practice module's parts. |
| [backend/src/practice-operations/practice/resources.service.ts](backend/src/practice-operations/practice/resources.service.ts) | business logic (service) | Practice set-up: locations, bookable rooms and shared equipment, and reusable visit-note templates. |
| [backend/src/practice-operations/practice/staffing.service.ts](backend/src/practice-operations/practice/staffing.service.ts) | business logic (service) | Staff rota (scheduled shifts), time-off requests and approvals, and visit figures broken down by location. |

**work** module · used by: all staff portals (My Work)

| File | Kind | What it does |
|---|---|---|
| [backend/src/practice-operations/work/work.module.ts](backend/src/practice-operations/work/work.module.ts) | module wiring | Connects the work module's parts and holds its HTTP routes under /api/v1/work. |

### AI assistant (MedBot) · `backend/src/ai-assistant`

**ai** module · used by: all portals (MedBot)

| File | Kind | What it does |
|---|---|---|
| [backend/src/ai-assistant/ai/ai-settings.ts](backend/src/ai-assistant/ai/ai-settings.ts) | helper | MedBot settings: who may use it, and why it may be unavailable. |
| [backend/src/ai-assistant/ai/ai-tools.service.ts](backend/src/ai-assistant/ai/ai-tools.service.ts) | business logic (service) | The look-ups MedBot may run, each limited to what the user's role can open. |
| [backend/src/ai-assistant/ai/ai.module.ts](backend/src/ai-assistant/ai/ai.module.ts) | module wiring | Connects the ai module's parts and holds its HTTP routes under /api/v1/ai, /api/v1/first-aid. |
| [backend/src/ai-assistant/ai/ai.service.ts](backend/src/ai-assistant/ai/ai.service.ts) | business logic (service) | MedBot conversations: stores messages and streams the assistant's answers. |
| [backend/src/ai-assistant/ai/assistant/actions.service.ts](backend/src/ai-assistant/ai/assistant/actions.service.ts) | business logic (service) | Changes MedBot prepares (such as booking), which run only after the user confirms them. |
| [backend/src/ai-assistant/ai/assistant/assistant.service.ts](backend/src/ai-assistant/ai/assistant/assistant.service.ts) | business logic (service) | MedBot's built-in assistant. |
| [backend/src/ai-assistant/ai/assistant/first-aid.ts](backend/src/ai-assistant/ai/assistant/first-aid.ts) | helper | MedSync's first-aid and minor-illness guide for MedBot: 25 first-aid topics (FA-001 to FA-025) and 25 common minor illnesses (MI-001 to MI-025), from the practice's own chatbot data files ("Medical_Chatbot_Data_Part1_First_Aid" and "Part2_Minor_Illnesses"). |
| [backend/src/ai-assistant/ai/assistant/knowledge.service.ts](backend/src/ai-assistant/ai/assistant/knowledge.service.ts) | business logic (service) | Searches the saved health information in memory, so questions never leave this server. |
| [backend/src/ai-assistant/ai/assistant/language.ts](backend/src/ai-assistant/ai/assistant/language.ts) | helper | Reads dates, times and periods from plain language and tolerates small typos. |
| [backend/src/ai-assistant/ai/assistant/records.service.ts](backend/src/ai-assistant/ai/assistant/records.service.ts) | business logic (service) | Lookups MedBot needs that no page already had. |
| [backend/src/ai-assistant/ai/assistant/sources/health-summary.service.ts](backend/src/ai-assistant/ai/assistant/sources/health-summary.service.ts) | business logic (service) | Optional plain-language summaries by Claude (AI_HEALTH_SUMMARY=claude). |
| [backend/src/ai-assistant/ai/assistant/sources/medical-sources.service.ts](backend/src/ai-assistant/ai/assistant/sources/medical-sources.service.ts) | business logic (service) | Looks up trusted public health sources for MedBot's health answers. |
| [backend/src/ai-assistant/ai/assistant/sources/medical-text.ts](backend/src/ai-assistant/ai/assistant/sources/medical-text.ts) | helper | Turns official health pages and drug labels into safe plain text. |
| [backend/src/ai-assistant/ai/emergency.ts](backend/src/ai-assistant/ai/emergency.ts) | helper | Wording that may describe a medical or mental-health emergency, in English, Roman Urdu and Urdu. |
| [backend/src/ai-assistant/ai/prompts.ts](backend/src/ai-assistant/ai/prompts.ts) | helper | The instructions given to the AI model: a fixed part and a part built from the user's context. |

### Platform (shared services) · `backend/src/platform`

**audit** module · used by: all portals (Admin reads it in Audit Logs)

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/audit/audit.controller.ts](backend/src/platform/audit/audit.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/audit-events. Each route checks sign-in and permissions, then calls the service. |

**automation** module · used by: Admin › Automations

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/automation/automation.module.ts](backend/src/platform/automation/automation.module.ts) | module wiring | Connects the automation module's parts and holds its HTTP routes under /api/v1/automations. |
| [backend/src/platform/automation/automation.service.ts](backend/src/platform/automation/automation.service.ts) | business logic (service) | Runs the built-in automations. |
| [backend/src/platform/automation/automations.ts](backend/src/platform/automation/automations.ts) | helper | MedSync's built-in automations. |

**common** module · used by: all portals

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/common/audit.ts](backend/src/platform/common/audit.ts) | helper | Records a security-relevant action. |
| [backend/src/platform/common/currency.ts](backend/src/platform/common/currency.ts) | helper | Rupees and dollars: which currency a hospital uses and how amounts are written. |
| [backend/src/platform/common/demo-mode.ts](backend/src/platform/common/demo-mode.ts) | helper | Demo hospital safety: its shared accounts cannot change how they sign in, and nothing done in it sends an email or text. |
| [backend/src/platform/common/encryption.ts](backend/src/platform/common/encryption.ts) | helper | Encrypts and decrypts stored data (profile pictures, documents and practice keys). |
| [backend/src/platform/common/entitlements.ts](backend/src/platform/common/entitlements.ts) | helper | Which features and portals each plan includes. |
| [backend/src/platform/common/file-storage.ts](backend/src/platform/common/file-storage.ts) | helper | Private file storage for uploads: checks the real file type and keeps safe file names. |
| [backend/src/platform/common/national-id.ts](backend/src/platform/common/national-id.ts) | helper | CNIC and other ID card numbers are only ever stored encrypted. |
| [backend/src/platform/common/package-limit.filter.ts](backend/src/platform/common/package-limit.filter.ts) | error filter | Package limits are database rules, so every way of adding people gives the same clear message. |
| [backend/src/platform/common/paging.ts](backend/src/platform/common/paging.ts) | helper | Page-by-page lists (cursor paging) for long tables. |
| [backend/src/platform/common/phone.ts](backend/src/platform/common/phone.ts) | helper | Checks a number that includes its country code (+923001234567) and returns it in E.164 form. |
| [backend/src/platform/common/plan.ts](backend/src/platform/common/plan.ts) | helper | A hospital's plan and trial: whether it is active and what to say when it has ended. |
| [backend/src/platform/common/public-url.ts](backend/src/platform/common/public-url.ts) | helper | The website address a patient's phone opens (links in QR codes and waiting-list links). |
| [backend/src/platform/common/whatsapp.ts](backend/src/platform/common/whatsapp.ts) | helper | The one place MedSync sends WhatsApp messages. |
| [backend/src/platform/common/zoned-time.ts](backend/src/platform/common/zoned-time.ts) | helper | Wall-clock helpers for an IANA time zone, built on Intl only. |

**contact** module · used by: public website (contact form)

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/contact/contact.controller.ts](backend/src/platform/contact/contact.controller.ts) | HTTP routes (controller) | Questions, contact messages and demo requests from the public website. |
| [backend/src/platform/contact/contact.module.ts](backend/src/platform/contact/contact.module.ts) | module wiring | Connects the contact module's parts. |
| [backend/src/platform/contact/contact.service.ts](backend/src/platform/contact/contact.service.ts) | business logic (service) | Questions from the public website. |
| [backend/src/platform/contact/dto/create-contact-message.dto.ts](backend/src/platform/contact/dto/create-contact-message.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the contact routes; bad input is rejected before it reaches a service. |

**health** module · used by: monitoring and Admin › System Monitoring

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/health/health.controller.ts](backend/src/platform/health/health.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/health. Each route checks sign-in and permissions, then calls the service. |

**integrations** module · used by: Admin

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/integrations/integrations.module.ts](backend/src/platform/integrations/integrations.module.ts) | module wiring | Connects the integrations module's parts and holds its HTTP routes under /api/v1/online-payments, /api/v1/integrations/keys, /api/v1/portal/payments, /api/v1/webhooks. |
| [backend/src/platform/integrations/practice-credentials.service.ts](backend/src/platform/integrations/practice-credentials.service.ts) | business logic (service) | Each practice's own Stripe and Twilio keys, stored encrypted. |

**mail** module · used by: all portals (outgoing email)

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/mail/mail.module.ts](backend/src/platform/mail/mail.module.ts) | module wiring | Connects the mail module's parts. |
| [backend/src/platform/mail/mail.service.ts](backend/src/platform/mail/mail.service.ts) | business logic (service) | Email through Resend (RESEND_API_KEY and MAIL_FROM), or through a personal mailbox: the Gmail API over HTTPS (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN), or an SMTP account such as Gmail with Nodemailer (SMTP_USER and SMTP_P |

**notifications** module · used by: all portals

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/notifications/dto/list-notifications.dto.ts](backend/src/platform/notifications/dto/list-notifications.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the notifications routes; bad input is rejected before it reaches a service. |
| [backend/src/platform/notifications/notification-core.module.ts](backend/src/platform/notifications/notification-core.module.ts) | module wiring | Connects the notifications module's parts. |
| [backend/src/platform/notifications/notification.controller.ts](backend/src/platform/notifications/notification.controller.ts) | HTTP routes (controller) | Every signed-in user can read and dismiss only their own notifications. |
| [backend/src/platform/notifications/notification.module.ts](backend/src/platform/notifications/notification.module.ts) | module wiring | Connects the notifications module's parts. |
| [backend/src/platform/notifications/notification.service.ts](backend/src/platform/notifications/notification.service.ts) | business logic (service) | Creates notifications and sends them by email or text when the user's preferences allow. |

**prisma** module · used by: all portals

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/prisma/prisma.module.ts](backend/src/platform/prisma/prisma.module.ts) | module wiring | Connects the prisma module's parts. |
| [backend/src/platform/prisma/prisma.service.ts](backend/src/platform/prisma/prisma.service.ts) | business logic (service) | The database connection (Prisma) shared by every module. |

**search** module · used by: staff portals (top bar search)

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/search/dto/search-query.dto.ts](backend/src/platform/search/dto/search-query.dto.ts) | request shapes (DTO) | The checked shapes of request bodies for the search routes; bad input is rejected before it reaches a service. |
| [backend/src/platform/search/search.controller.ts](backend/src/platform/search/search.controller.ts) | HTTP routes (controller) | HTTP routes under /api/v1/search. Each route checks sign-in and permissions, then calls the service. |
| [backend/src/platform/search/search.module.ts](backend/src/platform/search/search.module.ts) | module wiring | Connects the search module's parts. |
| [backend/src/platform/search/search.service.ts](backend/src/platform/search/search.service.ts) | business logic (service) | Global header search. |

**sms** module · used by: all portals (outgoing text messages)

| File | Kind | What it does |
|---|---|---|
| [backend/src/platform/sms/sms.service.ts](backend/src/platform/sms/sms.service.ts) | business logic (service) | Text messages through Twilio's REST API (https://www.twilio.com/docs/messaging/api). |

## 17. Database, tests, scripts and settings

### Database

Plus **45 migrations** in [backend/prisma/migrations](backend/prisma/migrations): each one changes the database one step, in date order, and they are applied on deploy.

| File | What it does |
|---|---|
| [backend/prisma/migrations/migration_lock.toml](backend/prisma/migrations/migration_lock.toml) | Tells Prisma the database is PostgreSQL. |
| [backend/prisma/schema.prisma](backend/prisma/schema.prisma) | The database design: every table, field and link (Prisma schema). |
| [backend/scripts/knowledge/drugs.json](backend/scripts/knowledge/drugs.json) | Saved public medicine information for MedBot. |
| [backend/scripts/knowledge/labs.json](backend/scripts/knowledge/labs.json) | Saved public lab test information for MedBot. |
| [backend/scripts/knowledge/who.json](backend/scripts/knowledge/who.json) | Saved public WHO health information for MedBot. |

### Automated tests (26 files)

Run `npm test` (unit) and `npm run test:db` (database) in `backend/`.

| File | What it checks |
|---|---|
| [backend/test/admin-approvals.test.cjs](backend/test/admin-approvals.test.cjs) | Why an ID can't be used, what doesn't match the expected person, and the CNIC mask. |
| [backend/test/assistant-language.test.cjs](backend/test/assistant-language.test.cjs) |  |
| [backend/test/chat-rules.test.cjs](backend/test/chat-rules.test.cjs) |  |
| [backend/test/contact-email.test.cjs](backend/test/contact-email.test.cjs) |  |
| [backend/test/db/accounts-chat.db.cjs](backend/test/db/accounts-chat.db.cjs) | Packages, IDs, sign-up, several hospitals, agencies and chat against the real database. (runs against a real test database) |
| [backend/test/db/admin-approvals.db.cjs](backend/test/db/admin-approvals.db.cjs) | Staff IDs with expiry and checks, sign-up -> Pending -> approve / reject with a reason / ask for changes -> resubmit, masked CNIC with an audited reveal, sign-in help (reset link, unlock, force logout, soft delete), receptio (runs against a real test database) |
| [backend/test/db/assistant.db.cjs](backend/test/db/assistant.db.cjs) | The assistant through the real services and database: every role, confirmed changes, two organizations kept apart, emergencies and trials. (runs against a real test database) |
| [backend/test/db/autopay.db.cjs](backend/test/db/autopay.db.cjs) | Saved cards and autopay against the real database, with a stand-in for Stripe. (runs against a real test database) |
| [backend/test/db/cases-reports.db.cjs](backend/test/db/cases-reports.db.cjs) | Cases, custom reports, return-visit reminders and claim service dates against the real database. (runs against a real test database) |
| [backend/test/db/currency.db.cjs](backend/test/db/currency.db.cjs) | Rupees and dollars against the real database. (runs against a real test database) |
| [backend/test/db/hospital-login.db.cjs](backend/test/db/hospital-login.db.cjs) | "Your hospital" on every sign-in, one sign-in notice per login, per-account limits, the test checkout (hospital + administrator + temporary password), the administrator's first sign-in, and sending IDs only from your own hos (runs against a real test database) |
| [backend/test/db/online-payments.db.cjs](backend/test/db/online-payments.db.cjs) | Online payments against the real database, with a stand-in for Stripe. (runs against a real test database) |
| [backend/test/db/patient-records.db.cjs](backend/test/db/patient-records.db.cjs) | Merging charts, the health record, labs, ratings and care plans against the real database. (runs against a real test database) |
| [backend/test/db/queue-frontdesk.db.cjs](backend/test/db/queue-frontdesk.db.cjs) | The waiting-room queue (staff and self-join by link, no duplicates, wrong details refused, positions, call next, reorder), updates to patients, time-off decisions with a note, the patient export by role and the medical chart. (runs against a real test database) |
| [backend/test/db/roles-plans.db.cjs](backend/test/db/roles-plans.db.cjs) | One administrator per account, only the Super Admin can add or appoint one, accounts can't reach each other, the Solo and Small Practice limits, the usage counts ("Doctors: 2/5") and deleting an account without losing its re (runs against a real test database) |
| [backend/test/db/sign-in-qr.db.cjs](backend/test/db/sign-in-qr.db.cjs) | Sign-in QR codes against the real database, for all five portals: made by the person or their hospital's administrator, single use, short-lived, revocable, and bound to one hospital and role. (runs against a real test database) |
| [backend/test/db/starter-keys.db.cjs](backend/test/db/starter-keys.db.cjs) | Starter keys against the real database: an administrator makes a key, someone with a new ID signs in once with it, must choose their own password, and the key stops working for them. (runs against a real test database) |
| [backend/test/demo-mode.test.cjs](backend/test/demo-mode.test.cjs) |  |
| [backend/test/encryption-and-email.test.cjs](backend/test/encryption-and-email.test.cjs) |  |
| [backend/test/first-aid.test.cjs](backend/test/first-aid.test.cjs) |  |
| [backend/test/inpatient-claims.test.cjs](backend/test/inpatient-claims.test.cjs) |  |
| [backend/test/mail-gmail-api.test.cjs](backend/test/mail-gmail-api.test.cjs) |  |
| [backend/test/medical-sources.test.cjs](backend/test/medical-sources.test.cjs) | The live medical sources' rules, with pretend sources (no network): caching, failures, deadlines, privacy and the checks on Claude summaries. |
| [backend/test/online-payment-retry.test.cjs](backend/test/online-payment-retry.test.cjs) |  |
| [backend/test/secondary-claims.test.cjs](backend/test/secondary-claims.test.cjs) |  |
| [backend/test/two-factor-guard.test.cjs](backend/test/two-factor-guard.test.cjs) |  |

### Helper scripts (14 files)

| File | What it does |
|---|---|
| [backend/scripts/check-db.cjs](backend/scripts/check-db.cjs) | Used by `npm run dev`: checks with a real query that the database can answer. |
| [backend/scripts/check-health-sources.cjs](backend/scripts/check-health-sources.cjs) | Checks that each live health source answers with real data. |
| [backend/scripts/create-super-admin.cjs](backend/scripts/create-super-admin.cjs) | The Super Admin (ADM-0001) manages every account, package and portal. |
| [backend/scripts/gmail-setup.cjs](backend/scripts/gmail-setup.cjs) | Lets MedSync send email through the Gmail API (HTTPS), for hosts that block SMTP, such as Railway's Trial and Hobby plans. |
| [backend/scripts/import-code-sets.cjs](backend/scripts/import-code-sets.cjs) | Loads public CMS code sets into CodeSetEntry, replacing the previous release of each system it is given. |
| [backend/scripts/import-knowledge.cjs](backend/scripts/import-knowledge.cjs) | Saves free, official health information for MedBot, so answers are fast and patients' questions never leave this server. |
| [backend/scripts/local-db.cjs](backend/scripts/local-db.cjs) | Runs MedSync's local PostgreSQL on Windows. |
| [backend/scripts/seed-demo.cjs](backend/scripts/seed-demo.cjs) | Creates (or resets) one ready-to-use demo account per portal in the development organization named by DEFAULT_PRACTICE_CODE, so every workspace can be tried without email verification or administrator approval. |
| [backend/scripts/seed-hospital.cjs](backend/scripts/seed-hospital.cjs) | Gives one hospital its email and WhatsApp number, read from backend/.env so they never sit in the code: SEED_HOSPITAL_EMAIL=... |
| [backend/scripts/seed-ids.cjs](backend/scripts/seed-ids.cjs) | Adds a few unused sign-up IDs to the development hospital, so the whole flow can be tried: Admin gives an ID -> the person signs up -> the Admin approves -> the person logs in. |
| [backend/scripts/seed-pakistan-demo.cjs](backend/scripts/seed-pakistan-demo.cjs) | Fills one sandbox hospital with a fictional Pakistani practice, so every portal has something believable to show: three doctors, two front desk staff, two billers, an administrator, thirteen patients with insurance, past visits with signed notes, claims at eve |
| [backend/scripts/seed-public-demo.cjs](backend/scripts/seed-public-demo.cjs) | Makes (or resets) the public demo hospital: a fictional hospital whose doctor, front desk, biller and patient accounts appear as one-click buttons on the sign-in pages. |
| [backend/scripts/seed-sample.cjs](backend/scripts/seed-sample.cjs) | Adds a small, realistic sample practice to the development organization so the workspaces have something believable to show: six patients with insurance, past visits with vitals and signed notes, claims at different stages (paid, in process, denied, waiting fo |
| [backend/scripts/test-mail.cjs](backend/scripts/test-mail.cjs) | Sends one test email to CONTACT_INBOX, the same way website questions are sent. |

### Settings, documents and static files (32 files)

| File | What it does |
|---|---|
| [.env.example](.env.example) | Example website settings (no real values). |
| [.github/workflows/checks.yml](.github/workflows/checks.yml) | GitHub checks on each push: website lint and build, API tests, database tests and a security audit of packages. |
| [.gitignore](.gitignore) | Files Git must never store (secrets, builds, uploads). |
| [.vscode/settings.json](.vscode/settings.json) | Editor settings for the project. |
| [AGENTS.md](AGENTS.md) | Notes for coding assistants about this Next.js version. |
| [MEDSYNC_PROJECT_FILE_GUIDE.md](MEDSYNC_PROJECT_FILE_GUIDE.md) | This guide. |
| [README.md](README.md) | How to install, run and deploy the project. |
| [backend/.env.example](backend/.env.example) | Example API settings (no real values). |
| [backend/README.md](backend/README.md) | How the API is organized and run. |
| [backend/docker-compose.yml](backend/docker-compose.yml) | Runs PostgreSQL in Docker for local work. |
| [backend/docker/init.sql](backend/docker/init.sql) | First-run SQL for the Docker database. |
| [backend/nest-cli.json](backend/nest-cli.json) | NestJS build settings. |
| [backend/package-lock.json](backend/package-lock.json) | Exact package versions for the API. |
| [backend/package.json](backend/package.json) | API packages and commands (build, test, seed, migrate). |
| [backend/railway.json](backend/railway.json) | Railway deployment settings for the API. |
| [backend/tsconfig.build.json](backend/tsconfig.build.json) | TypeScript settings for the API build. |
| [backend/tsconfig.json](backend/tsconfig.json) | TypeScript settings for the API. |
| [docs/BILLING-GAP-ANALYSIS.md](docs/BILLING-GAP-ANALYSIS.md) | What the billing features cover and what is still missing. |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | How the website (Vercel) and API (Railway) are deployed. |
| [eslint.config.mjs](eslint.config.mjs) | Code style rules for the website. |
| [next.config.ts](next.config.ts) | Next.js settings: security headers, redirects, rewrites and experimental options. |
| [package-lock.json](package-lock.json) | Exact package versions for the website. |
| [package.json](package.json) | Website packages and commands. |
| [proxy.ts](proxy.ts) | Sends signed-out visitors away from portal pages (real access checks happen in the API). |
| [public/file.svg](public/file.svg) | Default Next.js icon (static file). |
| [public/globe.svg](public/globe.svg) | Default Next.js icon (static file). |
| [public/next.svg](public/next.svg) | Default Next.js logo (static file). |
| [public/vercel.svg](public/vercel.svg) | Default Vercel logo (static file). |
| [public/window.svg](public/window.svg) | Default Next.js icon (static file). |
| [scripts/dev.mjs](scripts/dev.mjs) | Starts the local database, the API and the website together (npm run dev). |
| [scripts/file-guide.mjs](scripts/file-guide.mjs) | Rebuilds the file tables of this guide from the files' header comments. |
| [tsconfig.json](tsconfig.json) | TypeScript settings for the website. |

_838 files in Git: 213 portal files, 120 route files, 6 dashboard frame files, 88 building blocks, 46 public pages, 243 API files, 45 migrations, 5 database files, 26 tests, 14 scripts, 32 settings and documents._

<!-- generated:end -->
