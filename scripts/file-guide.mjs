// Rebuilds the file-by-file part of MEDSYNC_PROJECT_FILE_GUIDE.md from the header comment at the top of
// each file and from each portal's menu file. Only the text between the two "generated" markers changes;
// everything written by hand above them stays.
//
//   node scripts/file-guide.mjs          rewrite the generated part
//   node scripts/file-guide.mjs --check  exit 1 if the guide is out of date (nothing written)
//
// A new file needs a header comment (two lines: where it belongs, then "// What it does: ...")
// or, for files outside app/_portals, app/components, app/lib and backend/src, a line in OTHER below.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const GUIDE = join(repo, "MEDSYNC_PROJECT_FILE_GUIDE.md");
const START = "<!-- generated:start (made by scripts/file-guide.mjs; edit above this line, not below) -->";
const END = "<!-- generated:end -->";

const files = execFileSync("git", ["-C", repo, "ls-files"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const read = (f) => readFileSync(join(repo, f), "utf8").replace(/\r\n/g, "\n");
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const firstSentence = (s) => { const t = s.replace(/\s+/g, " ").trim(); const m = t.match(/^(.{20,260}?[.!?])(\s|$)/); return m ? m[1] : t.slice(0, 260); };

/** Where a file belongs and what it does, from its header comment. */
function headerOf(f) {
  const lines = read(f).split("\n");
  const m = (lines[1] ?? "").match(/^\/\/ (?:Page|Part of this tab|What it does): (.*)$/);
  if (m) return { where: lines[0].replace(/^\/\/ /, ""), what: cap(m[1]) };
  const rest = lines.slice(lines[0].startsWith("// ") ? 1 : 0).join("\n");
  const doc = rest.match(/^\s*\/\*\*?([\s\S]*?)\*\//) ?? rest.match(/^((?:\/\/.*\n)+)/);
  return { where: lines[0].replace(/^\/\/ /, ""), what: cap(doc ? firstSentence(doc[1].replace(/^\s*(\*|\/\/) ?/gm, " ")) : "") };
}
/** First sentence of a script's or test's opening comment. */
function introOf(f) {
  const m = read(f).match(/^(?:#!.*\n)?\s*(?:\/\*\*?([\s\S]*?)\*\/|((?:\/\/.*\n)+))/);
  return m ? cap(firstSentence((m[1] ?? m[2]).replace(/^\s*(\*|\/\/) ?/gm, " ")).replace(/^Stage \d+[a-z]? (against the real database: |helpers: )/i, "")) : "";
}

/* ---------- Files without a header comment ---------- */
const PUBLIC = {
  "app/page.tsx": "The public home page (landing page).",
  "app/layout.tsx": "The root layout for every page: fonts, theme, language and page progress bar.",
  "app/globals.css": "Global styles and the brand's colour tokens.",
  "app/styles/themes.css": "Styles for the optional visual themes.",
  "app/styles/themes-4b.css": "More styles for the optional visual themes.",
  "app/favicon.ico": "The browser tab icon.",
  "app/error.tsx": "The friendly error page when a public page fails.",
  "app/global-error.tsx": "The last-resort error page when the whole app fails.",
  "app/loading.tsx": "The loading screen between public pages.",
  "app/not-found.tsx": "The \"page not found\" page.",
  "app/about/page.tsx": "About MedSync: purpose, vision, values and team.",
  "app/ask/page.tsx": "Ask the MedSync team a question; the reply comes by email.",
  "app/contact/page.tsx": "Contact page for questions, demos and partnerships.",
  "app/demo/page.tsx": "Book a guided demo.",
  "app/features/page.tsx": "The full list of features, grouped by area and role.",
  "app/learn/page.tsx": "Getting-started guides for every role and common questions.",
  "app/security/page.tsx": "How MedSync protects accounts and data.",
  "app/pricing/page.tsx": "Plans for solo doctors, small practices, hospitals and billing agencies.",
  "app/pricing/PricingInteractive.tsx": "The interactive part of the pricing page (currency and plan choice).",
  "app/checkout/page.tsx": "Buy a plan and get the hospital code and administrator sign-in.",
  "app/checkout/CheckoutForm.tsx": "The test checkout form: no card is charged; the purchase is saved as TEST.",
  "app/first-aid/page.tsx": "The general first-aid and minor-illness guide.",
  "app/first-aid/FirstAidGuide.tsx": "Shows and searches the first-aid topics.",
  "app/portals/page.tsx": "Choose a portal to sign in to (Admin, Doctor, Biller, Receptionist, Patient).",
  "app/portal/[role]/login/page.tsx": "The sign-in page of one portal.",
  "app/portal/[role]/register/page.tsx": "The sign-up page of one portal.",
  "app/portal/[role]/portal-page.tsx": "The shared frame of the portal sign-in and sign-up pages.",
  "app/login/page.tsx": "Old sign-in address; sends people to the portal chooser.",
  "app/join/page.tsx": "Join a hospital: choose how to sign up.",
  "app/join/JoinChoices.tsx": "The sign-up choices on the join page.",
  "app/invite/[token]/page.tsx": "Accept an invitation link and create the account.",
  "app/setup/page.tsx": "One-time creation of the organization and its first administrator.",
  "app/set-password/page.tsx": "Choose your own password after a first sign-in.",
  "app/set-password/SetPasswordForm.tsx": "The form to choose your own password.",
  "app/forgot-password/page.tsx": "Ask for a password reset.",
  "app/forgot-password/ForgotPasswordForm.tsx": "The form to ask for a password reset.",
  "app/reset-password/page.tsx": "Set a new password from a reset link.",
  "app/reset-password/ResetPasswordForm.tsx": "The form to set a new password.",
  "app/verify-email/page.tsx": "Confirm an email address with a code.",
  "app/verify-email/VerifyEmailForm.tsx": "The form to enter the email code.",
  "app/resubmit/page.tsx": "Fix and resend a sign-up that the administrator sent back.",
  "app/resubmit/ResubmitView.tsx": "The view to fix and resend a sign-up.",
  "app/qr-login/page.tsx": "Sign in by opening a sign-in QR code link.",
  "app/qr-login/QrLoginForm.tsx": "Completes a QR code sign-in.",
  "app/kiosk/page.tsx": "Self check-in on a tablet in the waiting room.",
  "app/queue/page.tsx": "A patient's live place in the waiting-room queue, opened from a link.",
};
const DASH_FRAME = {
  "app/dashboard/layout.tsx": "Wraps every portal page in the dashboard frame (sign-in check, sidebar, top bar).",
  "app/dashboard/error.tsx": "The error page inside the portals.",
  "app/dashboard/loading.tsx": "The loading screen inside the portals.",
  "app/dashboard/settings/layout.tsx": "The tabs shared by all settings pages.",
  "app/dashboard/roadmap/[module]/page.tsx": "A \"planned\" page for a menu item that is not built yet.",
  "app/dashboard/roadmap/[module]/PlannedModuleView.tsx": "What a planned module will do and where to go today.",
};
const OTHER = {
  ".env.example": "Example website settings (no real values).",
  ".github/workflows/checks.yml": "GitHub checks on each push: website lint and build, API tests, database tests and a security audit of packages.",
  ".gitignore": "Files Git must never store (secrets, builds, uploads).",
  ".vscode/settings.json": "Editor settings for the project.",
  "AGENTS.md": "Notes for coding assistants about this Next.js version.",
  "MEDSYNC_PROJECT_FILE_GUIDE.md": "This guide.",
  "README.md": "How to install, run and deploy the project.",
  "eslint.config.mjs": "Code style rules for the website.",
  "next.config.ts": "Next.js settings: security headers, redirects, rewrites and experimental options.",
  "package.json": "Website packages and commands.",
  "package-lock.json": "Exact package versions for the website.",
  "proxy.ts": "Sends signed-out visitors away from portal pages (real access checks happen in the API).",
  "tsconfig.json": "TypeScript settings for the website.",
  "scripts/dev.mjs": "Starts the local database, the API and the website together (npm run dev).",
  "scripts/file-guide.mjs": "Rebuilds the file tables of this guide from the files' header comments.",
  "docs/DEPLOYMENT.md": "How the website (Vercel) and API (Railway) are deployed.",
  "docs/BILLING-GAP-ANALYSIS.md": "What the billing features cover and what is still missing.",
  "public/file.svg": "Default Next.js icon (static file).", "public/globe.svg": "Default Next.js icon (static file).",
  "public/next.svg": "Default Next.js logo (static file).", "public/vercel.svg": "Default Vercel logo (static file).", "public/window.svg": "Default Next.js icon (static file).",
  "backend/.env.example": "Example API settings (no real values).",
  "backend/README.md": "How the API is organized and run.",
  "backend/docker-compose.yml": "Runs PostgreSQL in Docker for local work.",
  "backend/docker/init.sql": "First-run SQL for the Docker database.",
  "backend/nest-cli.json": "NestJS build settings.",
  "backend/package.json": "API packages and commands (build, test, seed, migrate).",
  "backend/package-lock.json": "Exact package versions for the API.",
  "backend/railway.json": "Railway deployment settings for the API.",
  "backend/tsconfig.json": "TypeScript settings for the API.",
  "backend/tsconfig.build.json": "TypeScript settings for the API build.",
  "backend/prisma/schema.prisma": "The database design: every table, field and link (Prisma schema).",
  "backend/prisma/migrations/migration_lock.toml": "Tells Prisma the database is PostgreSQL.",
  "backend/scripts/knowledge/drugs.json": "Saved public medicine information for MedBot.",
  "backend/scripts/knowledge/labs.json": "Saved public lab test information for MedBot.",
  "backend/scripts/knowledge/who.json": "Saved public WHO health information for MedBot.",
};

/* ---------- Collect ---------- */
const PORTALS = ["Admin", "Biller", "Doctor", "Receptionist", "Patient", "Shared", "Shell"];
const PORTAL_TITLE = { Admin: "Admin portal", Biller: "Biller portal", Doctor: "Doctor portal", Patient: "Patient portal", Receptionist: "Receptionist portal", Shared: "Shared by several portals", Shell: "Dashboard frame (all portals)" };
const portalRows = Object.fromEntries(PORTALS.map((p) => [p, []]));
const pageByRoute = new Map();
const apiRows = {};
const sharedWeb = [];
let routeStubs = 0;
const rest = { public: [], dash: [], db: [], tests: [], scripts: [], config: [] };
const unknown = [];
let migrations = 0;

for (const f of files) {
  if (f.startsWith("app/_portals/")) {
    const p = f.split("/")[2];
    const h = headerOf(f);
    const route = (h.where.match(/ · route (\S+)/) ?? [])[1] ?? "";
    if (!portalRows[p]) { unknown.push(f); continue; }
    portalRows[p].push({ file: f, route, what: h.what });
    if (route && /Page\.tsx$/.test(f) && !pageByRoute.has(route)) pageByRoute.set(route, f);
  } else if (f.startsWith("app/dashboard/")) {
    if (DASH_FRAME[f]) rest.dash.push({ file: f, what: DASH_FRAME[f] });
    else routeStubs++;
  } else if (f.startsWith("app/components/") || f.startsWith("app/lib/")) {
    sharedWeb.push({ file: f, what: headerOf(f).what });
  } else if (f.startsWith("backend/src/")) {
    const parts = f.split("/");
    const h = headerOf(f);
    if (parts.length < 5) { (apiRows["(root)"] ??= {})["(root)"] ??= []; apiRows["(root)"]["(root)"].push({ file: f, kind: "start-up", what: h.what || h.where.replace(/^API › [^.]*\. /, ""), users: "" }); continue; }
    const [, , area, module] = parts;
    (apiRows[area] ??= {})[module] ??= [];
    apiRows[area][module].push({ file: f, kind: (h.where.match(/ · ([^·]+) · used by/) ?? [])[1] ?? "", what: h.what, users: (h.where.match(/used by: (.*)$/) ?? [])[1] ?? "" });
  } else if (/^backend\/prisma\/migrations\/.*migration\.sql$/.test(f)) migrations++;
  else if (f.startsWith("backend/test/")) rest.tests.push({ file: f, what: introOf(f) + (f.includes("/db/") ? " (runs against a real test database)" : "") });
  else if (f.startsWith("backend/scripts/") && f.endsWith(".cjs")) rest.scripts.push({ file: f, what: introOf(f) });
  else if (PUBLIC[f]) rest.public.push({ file: f, what: PUBLIC[f] });
  else if (OTHER[f]) (f.startsWith("backend/prisma") || f.includes("knowledge/") ? rest.db : rest.config).push({ file: f, what: OTHER[f] });
  else unknown.push(f);
}
if (unknown.length) {
  console.error("These files have no description. Give them a header comment, or add them to OTHER in scripts/file-guide.mjs:\n  " + unknown.join("\n  "));
  process.exit(1);
}

/* ---------- Portal menus, read from each portal's main file ---------- */
const shared = {};
for (const m of read("app/_portals/Shared/SharedNavItems.ts").matchAll(/export const ([A-Z0-9_]+): NavItem = \{ label: "([^"]+)", href: "([^"]+)"/g)) shared[m[1]] = { label: m[2], href: m[3] };
function menuOf(file) {
  const text = read(file).split("\n").filter((line) => !line.trim().startsWith("//") && !line.startsWith("import")).join("\n");
  const sections = [];
  for (const m of text.matchAll(/title:\s*"([^"]+)"|\{\s*label:\s*"([^"]+)",\s*href:\s*"([^"]+)"|\b([A-Z][A-Z0-9_]{2,})\b/g)) {
    if (m[1]) sections.push({ title: m[1], items: [] });
    else if (m[2] && sections.length) sections.at(-1).items.push({ label: m[2], href: m[3] });
    else if (m[4] && shared[m[4]] && sections.length) sections.at(-1).items.push(shared[m[4]]);
  }
  return sections;
}
const MENU_FILES = { Admin: "app/_portals/Admin/AdminPortal.ts", Doctor: "app/_portals/Doctor/DoctorPortal.ts", Biller: "app/_portals/Biller/BillerPortal.ts", Receptionist: "app/_portals/Receptionist/ReceptionistPortal.ts", Patient: "app/_portals/Patient/PatientPortal.ts" };

/* ---------- Markdown ---------- */
const AREA_TITLE = { platform: "Platform (shared services)", access: "Access (sign-in, accounts, users)", "front-desk": "Front desk (appointments and scheduling)", "clinical-care": "Clinical care (patients and visits)", "revenue-cycle": "Revenue cycle (billing and payments)", "practice-operations": "Practice operations", "ai-assistant": "AI assistant (MedBot)", "(root)": "API start-up" };
const AREA_ORDER = ["(root)", "access", "front-desk", "clinical-care", "revenue-cycle", "practice-operations", "ai-assistant", "platform"];
const link = (f) => `[${f}](${encodeURI(f).replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
const portalTotal = Object.values(portalRows).reduce((a, r) => a + r.length, 0);
const apiTotal = Object.values(apiRows).reduce((a, m) => a + Object.values(m).reduce((b, r) => b + r.length, 0), 0);

const out = [];
out.push(`## 12. Every portal's menu (tabs)`, "", `Read from each portal's main menu file. "Page file" is where the page's code lives. A solo doctor's menu also gets the Biller's billing sections and an Administration section (see [app/lib/navigation.ts](app/lib/navigation.ts)). Every portal also has the Account section: My Hospitals, My Profile and Settings.`, "");
for (const [portal, file] of Object.entries(MENU_FILES)) {
  out.push(`### ${portal} portal: ${link(file)}`, "");
  out.push(table(["Section", "Tab", "Web address", "Page file"], menuOf(file).flatMap((s) => s.items.map((i) => [s.title, i.label, `\`${i.href}\``, pageByRoute.has(i.href) ? link(pageByRoute.get(i.href)) : "(see app/dashboard" + i.href.replace("/dashboard", "") + ")"]))), "");
}

out.push(`## 13. Website portal files (${portalTotal} files)`, "", `Each portal page lives in \`app/_portals/<Portal>/<Tab>/\`. The web address comes from a one-line route file in \`app/dashboard/\` (there are ${routeStubs} of them) that re-exports the page.`, "");
for (const p of PORTALS) {
  const rows = portalRows[p].sort((a, b) => a.file.localeCompare(b.file));
  out.push(`### ${PORTAL_TITLE[p]} (${rows.length} files)`, "", table(["File", "Web address", "What it does"], rows.map((r) => [link(r.file), r.route ? `\`${r.route}\`` : "", r.what])), "");
}
out.push(`## 14. Website building blocks: app/components and app/lib (${sharedWeb.length} files)`, "", table(["File", "What it does"], sharedWeb.sort((a, b) => a.file.localeCompare(b.file)).map((r) => [link(r.file), r.what])), "");
out.push(`## 15. Public pages, sign-in pages and the dashboard frame (${rest.public.length + rest.dash.length} files)`, "", table(["File", "What it does"], [...rest.public, ...rest.dash].map((r) => [link(r.file), r.what])), "");
out.push(`## 16. API files (${apiTotal} files)`, "", "Kinds: **controller** = web routes and their permission checks; **service** = the work and the database queries; **module** = wires them together; **dto** = checks request data; **helper** = shared logic.", "");
for (const area of AREA_ORDER) {
  const mods = apiRows[area];
  if (!mods) continue;
  out.push(`### ${AREA_TITLE[area]}${area === "(root)" ? "" : ` · \`backend/src/${area}\``}`, "");
  for (const [mod, rows] of Object.entries(mods).sort()) {
    if (area !== "(root)") out.push(`**${mod}** module · used by: ${rows[0].users || "—"}`, "");
    out.push(table(["File", "Kind", "What it does"], rows.sort((a, b) => a.file.localeCompare(b.file)).map((r) => [link(r.file), r.kind, r.what])), "");
  }
}
out.push(`## 17. Database, tests, scripts and settings`, "");
out.push(`### Database`, "", `Plus **${migrations} migrations** in [backend/prisma/migrations](backend/prisma/migrations): each one changes the database one step, in date order, and they are applied on deploy.`, "", table(["File", "What it does"], rest.db.map((r) => [link(r.file), r.what])), "");
out.push(`### Automated tests (${rest.tests.length} files)`, "", "Run `npm test` (unit) and `npm run test:db` (database) in `backend/`.", "", table(["File", "What it checks"], rest.tests.map((r) => [link(r.file), r.what])), "");
out.push(`### Helper scripts (${rest.scripts.length} files)`, "", table(["File", "What it does"], rest.scripts.map((r) => [link(r.file), r.what])), "");
out.push(`### Settings, documents and static files (${rest.config.length} files)`, "", table(["File", "What it does"], rest.config.map((r) => [link(r.file), r.what])), "");
out.push(`_${files.length} files in Git: ${portalTotal} portal files, ${routeStubs} route files, ${rest.dash.length} dashboard frame files, ${sharedWeb.length} building blocks, ${rest.public.length} public pages, ${apiTotal} API files, ${migrations} migrations, ${rest.db.length} database files, ${rest.tests.length} tests, ${rest.scripts.length} scripts, ${rest.config.length} settings and documents._`);

const generated = `${START}\n\n${out.join("\n")}\n\n${END}`;
const guide = read("MEDSYNC_PROJECT_FILE_GUIDE.md");
const from = guide.indexOf(START);
const to = guide.indexOf(END);
if (from < 0 || to < 0) { console.error(`The guide needs the two markers:\n${START}\n${END}`); process.exit(1); }
const next = guide.slice(0, from) + generated + guide.slice(to + END.length);
if (process.argv.includes("--check")) {
  if (next !== guide) { console.error("MEDSYNC_PROJECT_FILE_GUIDE.md is out of date: run node scripts/file-guide.mjs"); process.exit(1); }
  console.log("The guide is up to date.");
} else {
  writeFileSync(GUIDE, next);
  console.log(`Guide updated: ${files.length} files.`);
}
