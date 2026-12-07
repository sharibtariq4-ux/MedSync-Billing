# Deploying MedSync: Vercel (website) + Railway (API and PostgreSQL)

The website runs on Vercel. The API and its PostgreSQL database run on Railway. The browser only
talks to the website: Vercel forwards every `/api/v1/...` request to the API (`next.config.ts`,
`MEDSYNC_API_ORIGIN`). Sign-in cookies therefore stay on the website's own domain, HttpOnly and
`Secure`, and the API needs no public CORS setup for browsers.

```
Browser ──https──> Vercel (Next.js) ──/api/v1──> Railway API (NestJS) ──> Railway PostgreSQL
```

Nothing here is live until the steps below are done with your own Vercel and Railway accounts.

## 1. Railway: database

1. Create a Railway project and add **PostgreSQL**.
2. Copy its `DATABASE_URL` (Variables tab). It's used by the API service in step 2.

## 2. Railway: API service

1. Add a service from the GitHub repository.
2. Settings:
   - **Root directory:** `backend`
   - **Config file path:** `/backend/railway.json`. It builds with `npm ci --include=dev && npx prisma generate && npm run build`, runs `npx prisma migrate deploy` before each release, starts `node dist/main.js`, and checks `/api/v1/health`.
   - **Replicas:** 1. Reminders and automations run inside the API every minute. Each notice goes out once even with more replicas, but one is enough.
3. Add a **Volume** mounted at `/data`, for uploaded files.
4. **Variables** (never commit these; set them only in Railway):

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` (turns on secure cookies and HSTS) |
| `HOST` | `0.0.0.0` (Railway must reach the API; the default `127.0.0.1` only works on your PC) |
| `PORT` | Leave unset: Railway provides it |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Railway reference to the database) |
| `JWT_ACCESS_SECRET` | A new random string of 64+ characters |
| `DATA_ENCRYPTION_KEY` | A new random string of 32+ characters. **Keep a safe copy and never change it**, or encrypted files and saved keys can't be read |
| `FRONTEND_ORIGIN` | The website address, for example `https://medsync.vercel.app` |
| `PUBLIC_APP_URL` | The same website address. QR codes and patient links use it |
| `TRUST_PROXY` | `2` (Railway's proxy plus Vercel), so sign-in history and rate limits see the real visitor address. Check a sign-in in Login Activity shows your own IP; adjust if not |
| `UPLOAD_DIR` | `/data/storage` (on the volume) |
| `VIDEO_PROVIDER` | `jitsi` or `daily` (see section 5) |
| `VIDEO_BASE_URL` | Your Jitsi server, if `jitsi` |
| `DAILY_API_KEY` | If `daily` |
| `SMTP_*`, `MAIL_FROM`, `CONTACT_INBOX` | Email, as in `backend/.env.example` |
| `TEST_CHECKOUT` | Leave unset in production (it allows test purchases) |

Other optional settings (Stripe, Twilio, AI) are described in `backend/.env.example`.

5. Deploy. In **Settings → Networking**, generate a public domain, for example
   `https://medsync-api.up.railway.app`. Check `https://<that domain>/api/v1/health` returns 200.

### First-time data

From your PC, with the Railway database's **public** connection string (Postgres → Connect), run
these once in `backend`, after `npm install` and `npm run build`. Put the string in a temporary env file outside the project, never in git:

```
node --env-file=<path-to-temp-env> scripts/create-super-admin.cjs
node --env-file=<path-to-temp-env> scripts/import-code-sets.cjs --icd10cm "<dir>/icd10cm_order_2027.txt" --icd10cm-version FY2027 --hcpcs "<dir>/HCPC2026_OCT_ANWEB_<date>.txt" --hcpcs-version 2026-10
```

The ICD-10-CM and HCPCS files are free downloads from cms.gov (see the top of
`scripts/import-code-sets.cjs`). Without them, ICD-10 search and the diagnosis suggestions return nothing.

## 3. Vercel: website

1. Import the same GitHub repository. Framework: **Next.js**. Root directory: the repository root.
2. Environment variable (Production and Preview):
   - `MEDSYNC_API_ORIGIN` = the Railway API domain, for example `https://medsync-api.up.railway.app`
3. Deploy, then set `FRONTEND_ORIGIN` and `PUBLIC_APP_URL` on Railway to the final Vercel address
   (or your own domain) and redeploy the API.

## 4. Check after deploying

- Sign in to each portal. Cookies should show `Secure` and `HttpOnly` (browser developer tools).
- Patient QR Code → "Waiting-list QR code": no "localhost" warning. Scan it with a phone on mobile data and join the queue.
- Online Meetings → schedule one 20 minutes ahead and join it from two devices.
- Upload a document, restart the API service, and open it again (the volume keeps it).

## 5. Video calls: free tiers and limits

| Provider | Cost | Notes |
| --- | --- | --- |
| **Jitsi, `meet.jit.si`** | Free | A public test server. It may ask the first person to sign in, and it isn't meant for production or health data. Fine for trying the feature. |
| **Jitsi, your own server** | Server cost only | Set `VIDEO_BASE_URL`. Full control of where calls go. |
| **8x8 JaaS** (hosted Jitsi) | Free developer tier, then paid by monthly active users | https://jitsi.org/jaas/ |
| **Daily** | 10,000 participant-minutes free each month, then about $0.004 per participant-minute | Private rooms created per meeting; set `VIDEO_PROVIDER=daily` and `DAILY_API_KEY`. https://www.daily.co/pricing/video-sdk/ |

Health data on video calls in the US needs a provider that signs a BAA (Daily and 8x8 offer them on paid plans).

## 6. What stays on your side

- A HIPAA-ready setup needs BAAs with every service that stores or carries patient data (hosting, database, email, video). Vercel and Railway offer these only on certain plans; check before using real patient data.
- Backups: turn on Railway's PostgreSQL backups, and keep `DATA_ENCRYPTION_KEY` somewhere safe outside Railway.
- Claims aren't sent to payers automatically. MedSync creates 837P/837I files; a clearinghouse contract and its connection details are needed to send them.
