/**
 * Loads public CMS code sets into CodeSetEntry, replacing the previous release of
 * each system it is given. Download the files from cms.gov and pass the extracted
 * text files:
 *
 *   npm run codes:import -- --icd10cm "<dir>/icd10cm_order_2027.txt" --icd10cm-version FY2027
 *   npm run codes:import -- --hcpcs "<dir>/HCPC2026_OCT_ANWEB_<date>.txt" --hcpcs-version 2026-10
 *
 * ICD-10-CM: "Code Descriptions in Tabular Order" (icd10cm_order_YYYY.txt), from
 *   https://www.cms.gov/medicare/coding-billing/icd-10-codes
 * HCPCS Level II: the quarterly "Alpha-Numeric HCPCS File" (fixed-width ANWEB .txt), from
 *   https://www.cms.gov/medicare/coding-billing/healthcare-common-procedure-system/quarterly-update
 *
 * CPT is licensed by the AMA and is deliberately not supported here.
 */
const fs = require("node:fs");
const { PrismaClient } = require("@prisma/client");

const BATCH = 5000;

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) throw new Error(`Unexpected argument: ${key}`);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${key}`);
    args[key.slice(2)] = value;
    index += 1;
  }
  return args;
}

function readLines(path) {
  return fs.readFileSync(path, "latin1").split(/\r?\n/).filter((line) => line.trim() !== "");
}

/** Order file columns: 1-5 order number, 7-13 code, 15 billable flag, 17-76 short title, 78+ long title. */
function parseIcd10cm(path, version) {
  const entries = [];
  for (const line of readLines(path)) {
    const code = line.slice(6, 13).trim();
    const flag = line.slice(14, 15);
    const description = line.slice(77).trim() || line.slice(16, 76).trim();
    if (!/^[A-Z][0-9A-Z]{2,6}$/.test(code) || (flag !== "0" && flag !== "1") || !description) {
      throw new Error(`Unrecognized ICD-10-CM line: ${line.slice(0, 40)}… Is this the tabular order file?`);
    }
    entries.push({ system: "ICD10CM", code, description, billable: flag === "1", version, terminated: false });
  }
  return entries;
}

/**
 * ANWEB record layout: 1-5 code, 11 record id (3 = first line of a procedure,
 * 4 = description continuation, 7/8 = modifiers), 12-91 long description,
 * 285-292 termination date (YYYYMMDD, blank when active).
 */
function parseHcpcs(path, version) {
  const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const byCode = new Map();
  for (const line of readLines(path)) {
    const code = line.slice(0, 5);
    const recordId = line.slice(10, 11);
    if (recordId !== "3" && recordId !== "4") continue;
    if (!/^[A-V][0-9]{4}$/.test(code)) continue;
    const text = line.slice(11, 91).trim();
    if (recordId === "3") {
      const termination = line.slice(284, 292).trim();
      byCode.set(code, {
        system: "HCPCS",
        code,
        description: text,
        billable: true,
        version,
        terminated: /^\d{8}$/.test(termination) && termination < today,
      });
    } else if (byCode.has(code)) {
      byCode.get(code).description += ` ${text}`;
    }
  }
  if (byCode.size === 0) throw new Error("No HCPCS codes found. Is this the fixed-width ANWEB .txt file?");
  return [...byCode.values()];
}

async function replaceSystem(prisma, system, entries) {
  await prisma.$transaction(
    async (tx) => {
      await tx.codeSetEntry.deleteMany({ where: { system } });
      for (let start = 0; start < entries.length; start += BATCH) {
        await tx.codeSetEntry.createMany({ data: entries.slice(start, start + BATCH) });
      }
    },
    { timeout: 300_000 },
  );
  const billable = entries.filter((entry) => entry.billable && !entry.terminated).length;
  console.log(`  ${system.padEnd(8)} ${entries.length} codes loaded (${billable} billable) · ${entries[0].version}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.icd10cm && !args.hcpcs) {
    throw new Error("Pass --icd10cm <order file> and/or --hcpcs <ANWEB file>. See the header of this script.");
  }
  if (args.icd10cm && !args["icd10cm-version"]) throw new Error("Pass --icd10cm-version, e.g. FY2027.");
  if (args.hcpcs && !args["hcpcs-version"]) throw new Error("Pass --hcpcs-version, e.g. 2026-10.");

  const prisma = new PrismaClient();
  try {
    if (args.icd10cm) await replaceSystem(prisma, "ICD10CM", parseIcd10cm(args.icd10cm, args["icd10cm-version"]));
    if (args.hcpcs) await replaceSystem(prisma, "HCPCS", parseHcpcs(args.hcpcs, args["hcpcs-version"]));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
