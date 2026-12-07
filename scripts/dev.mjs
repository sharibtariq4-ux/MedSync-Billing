/**
 * Starts the local database (if it's off), the API and the website together. Sign-in needs
 * all three.
 *
 *   npm run fast             for using MedSync. Pages are built first, so they open quickly.
 *                            It builds again only after the code changes.
 *   npm run dev              for changing the code. Each page is slow the first time.
 *   npm run dev -- -p 3100   chooses the port. It works with fast too.
 *   npm run dev:web          starts only the website.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backend = path.join(root, "backend");
const fast = process.argv.includes("--fast");
const args = process.argv.slice(2).filter((arg) => arg !== "--fast");
const say = (text) => console.log(`[medsync] ${text}`);

/** Port from `-p 3100`, `--port 3100` or `--port=3100`. */
function requestedPort() {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "-p" || args[i] === "--port") return Number(args[i + 1]);
    if (args[i].startsWith("--port=")) return Number(args[i].slice(7));
  }
  return Number(process.env.PORT) || null;
}

function isOpen(port, host) {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(1500, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

/** Something may listen on only one of IPv4 and IPv6. */
const inUse = async (port) => (await isOpen(port, "127.0.0.1")) || (await isOpen(port, "::1"));

function readSetting(name) {
  const line = readFileSync(path.join(backend, ".env"), "utf8").split(/\r?\n/).find((row) => row.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
}

function runNpm(script) {
  // npm is a .cmd file on Windows, which needs a shell. The command has no outside input.
  return spawnSync(`npm run ${script}`, { cwd: backend, stdio: "inherit", shell: true }).status === 0;
}

/** Changes when any of these files is added, removed or edited, or when `extra` changes. */
function fingerprint(base, names, extra = "") {
  const hash = createHash("sha256").update(extra);
  const visit = (file) => {
    if (!existsSync(file)) return;
    const info = statSync(file);
    if (info.isDirectory()) for (const name of readdirSync(file).sort()) visit(path.join(file, name));
    else hash.update(`${path.relative(base, file)}|${info.size}|${info.mtimeMs}\n`);
  };
  for (const name of names) visit(path.join(base, name));
  return hash.digest("hex");
}

/** Builds only when the files differ from the last finished build. */
function buildIfChanged(label, stamp, current, needed, build) {
  if (existsSync(needed) && existsSync(stamp) && readFileSync(stamp, "utf8") === current) {
    say(`The ${label} hasn't changed, so its last build is used.`);
    return true;
  }
  say(`Building the ${label}...`);
  if (!build()) {
    say(`The ${label} couldn't be built. The message above says why.`);
    return false;
  }
  // Saved only after a finished build, so one that stopped halfway is built again.
  writeFileSync(stamp, current);
  return true;
}

if (!existsSync(path.join(backend, ".env"))) {
  say("backend/.env is missing. Follow Setup in backend/README.md first.");
  process.exit(1);
}

let webPort = requestedPort();
if (!webPort) {
  webPort = 3000;
  while (webPort < 3020 && (await inUse(webPort))) webPort += 1;
  if (webPort !== 3000) say(`Port 3000 is in use by another program, so this website will use port ${webPort}.`);
}
const apiPort = Number(readSetting("PORT")) || 4000;

/**
 * The address phones on the same Wi-Fi use to open this website (for QR codes and patient
 * links). localhost only works on this computer. PUBLIC_APP_URL in backend/.env wins.
 */
function wifiAddress() {
  const candidates = Object.values(networkInterfaces()).flat().filter((row) => row && row.family === "IPv4" && !row.internal);
  const privateRange = (ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  return (candidates.find((row) => privateRange(row.address)) ?? candidates[0])?.address ?? null;
}
const publicUrl = process.env.PUBLIC_APP_URL || readSetting("PUBLIC_APP_URL") || (wifiAddress() ? `http://${wifiAddress()}:${webPort}` : undefined);
const apiOrigin = process.env.MEDSYNC_API_ORIGIN ?? `http://127.0.0.1:${apiPort}`;
const nextProgram = fileURLToPath(import.meta.resolve("next/dist/bin/next", pathToFileURL(path.join(root, "package.json")).href));
const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}

function start(name, file, fileArgs, options) {
  const child = spawn(process.execPath, [file, ...fileArgs], { stdio: "inherit", ...options });
  children.push(child);
  child.on("exit", (code) => {
    if (!stopping) say(`The ${name} stopped (code ${code}). Stopping the rest.`);
    stop(code ?? 1);
  });
}

if (fast) {
  // Built before the API starts, so both don't need the PC's memory at once. The API's
  // address is fixed in the build, so a different address also needs a new one.
  const sources = ["app", "public", "proxy.ts", "next.config.ts", "package-lock.json", "tsconfig.json", "postcss.config.mjs", ".env", ".env.local", ".env.production", ".env.production.local"];
  const built = buildIfChanged("website", path.join(root, ".next", "medsync-build.txt"), fingerprint(root, sources, apiOrigin), path.join(root, ".next", "BUILD_ID"), () =>
    spawnSync(process.execPath, [nextProgram, "build"], { cwd: root, stdio: "inherit", env: { ...process.env, MEDSYNC_API_ORIGIN: apiOrigin } }).status === 0);
  if (!built) process.exit(1);
}

if (process.env.MEDSYNC_API_ORIGIN) {
  say(`Using the API at ${process.env.MEDSYNC_API_ORIGIN}.`);
} else {
  // Checked even if an API is already running, because nobody can sign in without it.
  let database;
  try {
    database = new URL(readSetting("DATABASE_URL"));
  } catch {
    say("DATABASE_URL in backend/.env is missing or isn't a valid address.");
    process.exit(1);
  }
  const local = ["localhost", "127.0.0.1"].includes(database.hostname);
  if (local && !(await inUse(Number(database.port || 5432)))) {
    say("Starting the local database...");
    if (!runNpm("db:dev")) {
      say("The local database couldn't start. The message above says why.");
      process.exit(1);
    }
  }
  say("Checking the database...");
  let answered = runNpm("db:check");
  for (let tries = 0; !answered && tries < 4; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    answered = runNpm("db:check");
  }
  if (!answered) {
    say("The database is running but isn't answering, so nobody could sign in.");
    if (local) {
      say("To restart it without losing data, run these two commands in the backend folder, then start MedSync again:");
      say("  npm run db:stop");
      say("  npm run db:dev");
    }
    process.exit(1);
  }
  if (await isOpen(apiPort, "127.0.0.1")) {
    const healthy = await fetch(`${apiOrigin}/api/v1/health`, { signal: AbortSignal.timeout(10_000) }).then((response) => response.ok, () => false);
    if (!healthy) {
      say(`Something is already using port ${apiPort}, but it isn't a working MedSync API. Close it (or the other MedSync window), then try again.`);
      process.exit(1);
    }
    say(`An API is already running on port ${apiPort}, so this will use it. If you changed its code, stop it and start again.`);
  } else {
    const apiSources = ["src", "prisma/schema.prisma", "package-lock.json", "tsconfig.json", "tsconfig.build.json", "nest-cli.json"];
    if (!buildIfChanged("API", path.join(backend, "dist", "medsync-build.txt"), fingerprint(backend, apiSources), path.join(backend, "dist", "main.js"), () => runNpm("build"))) process.exit(1);
    start("API", "dist/main.js", [], {
      cwd: backend,
      // Links in emails and payment pages must open this website's port.
      env: { ...process.env, PORT: String(apiPort), FRONTEND_ORIGIN: `http://localhost:${webPort}`, ...(publicUrl ? { PUBLIC_APP_URL: publicUrl } : {}) },
    });
    const deadline = Date.now() + 120_000;
    while (!stopping && Date.now() < deadline && !(await isOpen(apiPort, "127.0.0.1"))) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!stopping) say(`The API is ready on port ${apiPort}.`);
  }
}

process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());

if (!stopping) {
  say(`Open http://localhost:${webPort}`);
  if (publicUrl) say(`Phones on the same Wi-Fi (patient QR codes and links) open ${publicUrl}`);
  const webArgs = requestedPort() ? args : [...args, "-p", String(webPort)];
  start("website", nextProgram, [fast ? "start" : "dev", ...webArgs], {
    cwd: root,
    env: { ...process.env, MEDSYNC_API_ORIGIN: apiOrigin },
  });
}
