# MedSync Billing

Practice management, medical records and medical billing, with a patient portal.

- **Website:** Next.js, in this folder.
- **API:** NestJS, Prisma and PostgreSQL, in [backend/](backend/README.md). The browser calls `/api/v1/*` on the website, which forwards it to the API.

It isn't ready for real patient data until it's hosted securely, backed up and reviewed, with signed BAAs. See **Before real patients** below.

## Run it on your computer

You need Node.js 22.

1. Set up the API first: follow **Setup** in [backend/README.md](backend/README.md).
2. In this folder, run `npm install`, then **`npm run fast`**. It starts the local database, the API (port 4000) and the website. The first start takes a few minutes because it builds everything. After that, it builds again only when the code changes.
3. Open the address it shows, usually http://localhost:3000.

To create the Super Admin, set `SUPER_ADMIN_EMAIL` in `backend/.env`, stop the website and API, then run `npm run admin:create` in `backend/`. For the AI assistant's health answers, run `npm run knowledge:import` there too, and again every few weeks.

**Languages:** English and Urdu use MedSync's own wording. The language menu also offers about 38 more through the browser's built-in translator, in Chrome 138+ or Edge on a computer. Chrome says it runs on the computer after a one-time download, so page text doesn't go to a translation company. Other browsers and phones show only English and Urdu. Amounts, IDs, phone numbers and typed text are never translated. To keep something in English, add `translate="no"`.

**Changing the code?** Use `npm run dev` instead. Website changes show right away, but each page is slow the first time you open it. Run it again after changing API code. `npm run dev:web` starts only the website.

If sign-in says the API isn't running, stop the website with Ctrl+C and start it again.

If the API runs somewhere else, set `MEDSYNC_API_ORIGIN` before building the website.

## Demo data (development only)

In `backend/`, `npm run seed:demo` adds one demo account for each role, and `npm run seed:sample` adds a sample practice. The sign-in pages show the demo accounts only when the website is built with `NEXT_PUBLIC_DEMO_LOGIN=true`. Never turn that on, or add demo accounts, for real use.

## Check your changes

| Command | Where | What it checks |
|---|---|---|
| `npm run lint` | this folder | Website and API code style |
| `npm run build` | this folder | The website's types and production build |
| `npm test` | `backend/` | Billing files, sign-in rules, encryption, emails, and how the assistant reads emergencies and questions |
| `npm run test:db` | `backend/` | The assistant in all 5 roles, trials, both currencies, packages, sign-up, chat, payments, autopay, cases, custom reports and patient records, on the development database. It creates its own temporary practices and deletes them. Never run it on a production database. |

Once the project is on GitHub, `.github/workflows/checks.yml` runs all of these on every push.

## Before real patients

- Hosting with a BAA, HTTPS and a managed PostgreSQL database
- Automatic backups of the database **and** the `UPLOAD_DIR` folder, with a tested restore
- `DATA_ENCRYPTION_KEY` set, with a separate safe copy
- Error monitoring, and virus scanning for uploaded files
- Accounts for email, card payments and texts (plus Claude, if you turn it on), tested and with BAAs where needed
- A clinician's review of the assistant's emergency rules and health answers, and emergency numbers checked for every country you serve
- 837P and 837I test files accepted by your clearinghouse
- A video server covered by a BAA
- Terms, a privacy policy and a Notice of Privacy Practices written by a lawyer, plus a HIPAA risk assessment
