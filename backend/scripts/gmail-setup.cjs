/**
 * Lets MedSync send email through the Gmail API (HTTPS), for hosts that block SMTP, such as
 * Railway's Trial and Hobby plans.
 *
 * Before running it, in Google Cloud (https://console.cloud.google.com), signed in as the Gmail
 * account that should send:
 *   1. Make a project, and enable the "Gmail API" for it.
 *   2. Google Auth Platform > Branding: app name and support email. Audience: External, then
 *      "Publish app" (In production). Apps left in Testing lose the permission after 7 days.
 *   3. Clients > Create client > Application type "Desktop app". Download its JSON file.
 *
 * Then run, from backend:
 *
 *   node scripts/gmail-setup.cjs --client "<path to the downloaded JSON>" --sender you@gmail.com --railway
 *
 * Your browser opens Google's permission page; sign in as the sender and allow "Send email on
 * your behalf". Google may say the app isn't verified: it's your own app, so choose
 * Advanced > Go to (app). The script then saves GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET,
 * GMAIL_REFRESH_TOKEN and GMAIL_SENDER in the Railway service "api" (--service to change it).
 * Without --railway it writes them to the file given with --out instead. Nothing secret is
 * ever printed. Remove the downloaded JSON file afterwards.
 */
const { createServer } = require("node:http");
const { randomBytes, createHash } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const { spawn, spawnSync } = require("node:child_process");

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

async function main() {
  const clientFile = option("client");
  const sender = option("sender")?.trim().toLowerCase();
  const toRailway = args.includes("--railway");
  const out = option("out");
  const service = option("service") ?? "api";
  if (!clientFile || !sender) throw new Error("Use: node scripts/gmail-setup.cjs --client <client.json> --sender you@gmail.com (--railway | --out <file>)");
  if (!toRailway && !out) throw new Error("Choose where to save the settings: --railway or --out <file>.");

  const file = JSON.parse(readFileSync(clientFile, "utf8"));
  const client = file.installed ?? file.web;
  if (!client?.client_id || !client?.client_secret) throw new Error("That file isn't an OAuth client JSON from Google Cloud (Desktop app).");

  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(16).toString("hex");
  const { code, redirectUri } = await new Promise((resolve, reject) => {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") return void response.writeHead(404).end();
      const ok = url.searchParams.get("state") === state && url.searchParams.get("code");
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(ok ? "<p>Done. You can close this tab and go back to MedSync.</p>" : "<p>That didn't work. Go back to the terminal.</p>");
      server.close();
      if (ok) resolve({ code: url.searchParams.get("code"), redirectUri: `http://127.0.0.1:${server.address()?.port ?? port}/callback` });
      else reject(new Error(`Google didn't give permission (${url.searchParams.get("error") ?? "state mismatch"}).`));
    });
    let port;
    server.listen(0, "127.0.0.1", () => {
      port = server.address().port;
      const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      auth.search = new URLSearchParams({
        client_id: client.client_id,
        redirect_uri: `http://127.0.0.1:${port}/callback`,
        response_type: "code",
        scope: "https://www.googleapis.com/auth/gmail.send openid email",
        access_type: "offline",
        prompt: "consent",
        login_hint: sender,
        state,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
      }).toString();
      console.log("Opening Google's permission page in your browser. Sign in as", sender, "and allow sending email.");
      const opener = process.platform === "win32" ? ["cmd", ["/c", "start", "", auth.toString()]] : [process.platform === "darwin" ? "open" : "xdg-open", [auth.toString()]];
      spawn(opener[0], opener[1], { stdio: "ignore", detached: true }).unref();
    });
    setTimeout(() => {
      server.close();
      reject(new Error("No answer from Google within 10 minutes. Run the script again."));
    }, 600_000).unref();
  });

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.client_id, client_secret: client.client_secret, code, code_verifier: verifier, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.refresh_token) throw new Error(`Google didn't return a refresh token (${tokens.error ?? response.status}). Run the script again.`);
  const signedInAs = JSON.parse(Buffer.from(String(tokens.id_token ?? "").split(".")[1] ?? "", "base64url").toString("utf8") || "{}").email?.toLowerCase();
  if (signedInAs && signedInAs !== sender) throw new Error(`You allowed it as ${signedInAs}, not ${sender}. Run it again and choose ${sender}.`);

  const settings = { GMAIL_CLIENT_ID: client.client_id, GMAIL_CLIENT_SECRET: client.client_secret, GMAIL_REFRESH_TOKEN: tokens.refresh_token, GMAIL_SENDER: sender };
  if (toRailway) {
    for (const [key, value] of Object.entries(settings)) {
      const run = spawnSync("railway", ["variable", "set", key, "--stdin", "--service", service, "--skip-deploys"], { input: value, encoding: "utf8", shell: process.platform === "win32" });
      if (run.status !== 0) throw new Error(`Couldn't save ${key} in Railway. Is the Railway CLI signed in and this folder linked?`);
      console.log(`Saved ${key} in Railway (value hidden).`);
    }
    console.log(`Now redeploy the "${service}" service so it uses them (railway redeploy --service ${service}).`);
  } else {
    writeFileSync(out, Object.entries(settings).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", { mode: 0o600 });
    console.log(`Saved the four GMAIL_* settings in ${out} (values hidden). Keep that file out of git.`);
  }
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
