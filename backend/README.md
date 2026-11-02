# MedSync Billing API

NestJS + Prisma + PostgreSQL API for the MedSync Billing Next.js app. The browser never calls this server directly: the Next.js app forwards same-origin `/api/v1/*` requests here (see `../next.config.ts`), so session cookies stay first-party and HttpOnly.

This is a development foundation, not a production-ready or HIPAA-compliant deployment. Do not enter real patient data until the API is deployed with appropriate security, operational controls, and contractual review (including BAAs with hosting and AI providers).

## Requirements

- Node.js 20 or newer.
- PostgreSQL 15 or newer — via Docker (`docker compose up -d`) or Prisma's local dev server (`npm run db:dev`, no install needed).

## Setup

1. Copy `.env.example` to `.env`. Set `DATABASE_URL`, a random `JWT_ACCESS_SECRET` (32+ characters) and a one-time `BOOTSTRAP_TOKEN`. Never commit `.env`.
2. `npm install`
3. Start a database: `docker compose up -d` or `npm run db:dev`.
4. Apply migrations: `npm run prisma:migrate` (development; needs `SHADOW_DATABASE_URL`) or `npm run prisma:deploy` (other environments).
5. `npm run start:dev` (or `npm run build && npm start`).
6. In the repo root, run the Next.js app and open `http://localhost:3000/setup` to create the organization and first administrator with the bootstrap token. Then remove `BOOTSTRAP_TOKEN` from `.env`.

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
| Patients | Self-registration: `POST /auth/register-patient`. The practice code (organization slug) is optional when `DEFAULT_PRACTICE_CODE` is set. Always creates a new chart; it never links to an existing one by name or birth date. The account opens after email verification. |
| Staff (self sign-up) | `POST /auth/register-staff` with a requested staff role. After email verification the account is `PENDING_APPROVAL` until an administrator approves it (`PATCH /users/:id` with `status: ACTIVE`) and can confirm or change the role. |
| Existing patients | Portal invitation from staff, linked to their existing chart. |
| Staff | Invitation from an administrator: `POST /invitations`, accepted at `/invite/<token>`. |

Roles are assigned only by the server: request bodies are whitelisted, so a `role` field on registration is rejected. A staff sign-up only *requests* a role; it grants nothing until an administrator approves it.

### Email verification and password reset

Both need email delivery through [Resend](https://resend.com): set `RESEND_API_KEY` and `MAIL_FROM` (an address on a domain verified in Resend). Without them, sign-up, resend and forgot-password return `503` with a clear message; nothing is reported as sent.

- **Verification codes**: 6 digits from `crypto.randomInt`, stored only as an HMAC keyed with the server secret, valid 10 minutes, 5 wrong attempts lock the code, a new code can be requested after 60 seconds and replaces the old one. Sign-up starts no session; `POST /auth/verify-email` does (or reports `pendingApproval` for staff).
- **Login**: after the password is proven, unverified accounts get `403 EMAIL_NOT_VERIFIED` (and a fresh code), pending staff `403 PENDING_APPROVAL`, and a login through another role's portal `403 WRONG_PORTAL`.
- **Password reset**: single-use link, valid 30 minutes, stored as a SHA-256 hash; completing it revokes every session. Forgot-password and resend answer identically whether or not the email exists.
- Accounts created before this existed were marked verified by the migration.

Invitations are valid for 7 days and single-use. No email provider is configured yet, so the API returns the one-time link (`acceptPath`) to the inviter to deliver securely; it cannot be retrieved again.

## Authorization

`src/auth/permissions.ts` maps each role to fine-grained permissions (e.g. `claims.submit`, `clinical.read`). Use `@UseGuards(AccessTokenGuard, PermissionsGuard)` with `@RequirePermissions(...)` on new endpoints. `GET /auth/me` returns the resolved permission list for the UI, but every endpoint enforces permissions itself. Administrators do not receive clinical-record access by default.

All queries are scoped by `organizationId`; composite foreign keys keep related records in the same tenant.

## Endpoints

| Method | Path | Access |
|---|---|---|
| POST | `/auth/login`, `/auth/register-patient`, `/auth/accept-invitation`, `/auth/register-organization` | Public (rate-limited) |
| GET | `/auth/invitations/:token` | Public preview of a pending invitation |
| GET | `/auth/registration-options` | Public; whether a practice code must be typed and whether email delivery is configured (never the code itself) |
| POST | `/auth/register-staff`, `/auth/verify-email` | Public (rate-limited) |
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

## Not yet implemented

MFA, email delivery of notifications, and the clinical/RCM module APIs, all planned in later stages. Profile pictures are stored on local disk under `UPLOAD_DIR`; use encrypted object storage in production. No payer, clearinghouse, payment, messaging or AI provider is configured.

## Scheduling rules

- Working hours and date exceptions are wall-clock times in the organization's time zone (`src/common/zoned-time.ts`, DST-safe).
- A booking must fit inside the provider's working windows; staff can override deliberately (`overrideWorkingHours`, audited), patients cannot.
- Provider and patient double-booking is rejected inside a serializable transaction, so concurrent requests can't take the same slot.
- Status flow: Scheduled → Confirmed → Checked in (day of visit only) → In progress → Completed; Cancelled (reason required) and No-show (only after start) are terminal.
