/**
 * Runs MedSync's local PostgreSQL on Windows. It's free, needs no installer, and only this PC
 * can connect to it. The data is kept outside the project, in %LOCALAPPDATA%\medsync-postgres.
 *   npm run db:dev      start it (and make it, the first time)
 *   npm run db:stop     stop it
 * The port, name and password come from DATABASE_URL in backend/.env. For a database
 * anywhere else, such as a hosting company's, this script does nothing.
 */
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const home = process.env.MEDSYNC_POSTGRES_HOME || path.join(process.env.LOCALAPPDATA || os.homedir(), "medsync-postgres");
const data = path.join(home, "data");
const logs = path.join(data, "log");

function settings() {
  let url;
  try {
    url = new URL(process.env.DATABASE_URL);
  } catch {
    throw new Error("DATABASE_URL is missing or isn't valid in backend/.env.");
  }
  const local = process.platform === "win32" && url.hostname === "127.0.0.1" && url.port === "5544";
  return { local, port: url.port, user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) };
}

function programs() {
  const entry = path.join(__dirname, "../node_modules/@embedded-postgres/windows-x64/native/bin");
  if (!fs.existsSync(path.join(entry, "postgres.exe"))) throw new Error("PostgreSQL isn't installed. Run npm install in the backend folder.");
  return entry;
}

/** Runs one PostgreSQL program. It gets none of MedSync's settings or passwords. */
function run(program, args, { keepOutput = true } = {}) {
  const bin = programs();
  const system = path.join(process.env.SystemRoot, "System32");
  // pg_ctl.exe starts PostgreSQL through cmd.exe, and often crashes if ComSpec isn't set.
  const env = { SystemRoot: process.env.SystemRoot, ComSpec: path.join(system, "cmd.exe"), PATH: `${bin};${system}`, TEMP: os.tmpdir(), TMP: os.tmpdir() };
  return new Promise((resolve, reject) => {
    // Detached, so closing the terminal or pressing Ctrl+C doesn't stop the database.
    const child = spawn(path.join(bin, program), args, { env, windowsHide: true, detached: true, stdio: keepOutput ? ["ignore", "ignore", "pipe"] : "ignore" });
    let problem = "";
    child.stderr?.on("data", (text) => (problem += text));
    child.on("error", reject);
    child.on("exit", (code) => resolve({ code, problem: problem.trim().slice(-500) }));
  });
}

function answers(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port: Number(port) });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(1500, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

const isRunning = async () => fs.existsSync(path.join(data, "PG_VERSION")) && (await run("pg_ctl.exe", ["-D", data, "status"], { keepOutput: false })).code === 0;

async function create({ user, password }) {
  // A half-made or unknown folder is never overwritten.
  if (fs.existsSync(data) && fs.readdirSync(data).length) throw new Error(`${data} has files, but isn't a finished database. Nothing was changed.`);
  fs.mkdirSync(home, { recursive: true });
  const passwordFile = path.join(home, `.new-${randomBytes(8).toString("hex")}`);
  fs.writeFileSync(passwordFile, password, { mode: 0o600, flag: "wx" });
  try {
    console.log("Making the local database. This takes about 20 seconds, the first time only.");
    const { code, problem } = await run("initdb.exe", [
      "-D", data, "-U", user, "-A", "scram-sha-256", `--pwfile=${passwordFile}`, "-E", "UTF8",
      // Upper and lower case match for names in every language.
      "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8",
    ]);
    if (code !== 0) throw new Error(`The database couldn't be made. ${problem}`);
  } finally {
    fs.rmSync(passwordFile, { force: true });
  }
}

async function start(config) {
  if (!fs.existsSync(path.join(data, "PG_VERSION"))) await create(config);
  if (await isRunning()) return console.log("The local database is already running.");
  if (await answers(config.port)) throw new Error(`Another program is using port ${config.port}. Close it, then try again.`);
  const options = [
    `-p ${config.port}`,
    "-c listen_addresses=127.0.0.1",
    "-c max_connections=40",
    "-c shared_buffers=96MB",
    "-c timezone=UTC",
    "-c log_timezone=UTC",
    // One log file for each weekday, replaced a week later, so the logs can't keep growing.
    "-c logging_collector=on",
    "-c log_directory=log",
    "-c log_filename=postgres-%a.log",
    "-c log_rotation_age=1d",
    "-c log_rotation_size=0",
    "-c log_truncate_on_rotation=on",
    // Failed queries can contain patient details, so their text is never logged.
    "-c log_min_error_statement=panic",
    "-c log_error_verbosity=terse",
    "-c log_parameter_max_length=0",
    "-c log_parameter_max_length_on_error=0",
  ].join(" ");
  // Starting right after a stop sometimes fails before anything is logged. Trying again works.
  let code = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (attempt > 1) {
      console.log(`Trying again (code ${code}).`);
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    ({ code } = await run("pg_ctl.exe", ["-D", data, "-w", "-t", "60", "-o", options, "start"], { keepOutput: false }));
    // Never started twice: this checks first in case it's running after all.
    if (code === 0 || (await isRunning())) return console.log("The local database is running.");
  }
  throw new Error(`The local database didn't start (code ${code}). The newest file in ${logs} may say why.`);
}

async function stop() {
  if (!(await isRunning())) return console.log("The local database isn't running.");
  const { code } = await run("pg_ctl.exe", ["-D", data, "-w", "-m", "fast", "stop"], { keepOutput: false });
  if (code !== 0) throw new Error("The local database didn't stop.");
  console.log("The local database has stopped. Its data is kept.");
}

async function main() {
  const command = process.argv[2];
  const config = settings();
  if (!config.local) return console.log("DATABASE_URL isn't MedSync's local Windows database, so there's nothing to start or stop.");
  if (command === "start") return start(config);
  if (command === "stop") return stop();
  throw new Error("Use start or stop.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
