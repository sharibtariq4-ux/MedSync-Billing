// API › Revenue cycle › billing · helper · used by: Biller and Admin; Patient (bills, statements, autopay)
// What it does: Runs the practice's own claim rules on a claim.
import type { ClaimIssue } from "./claim-scrubber";

/** Rule types an organization can define. `value` means something different for each. */
export const CLAIM_RULE_TYPES = {
  REQUIRE_MODIFIER: "Service must carry a modifier (value: the modifier, e.g. 25)",
  REQUIRE_PRIOR_AUTH: "Service needs a prior authorization number on the claim",
  MAX_UNITS: "Service can't exceed a number of units (value: the maximum)",
  REQUIRE_DIAGNOSIS: "Service must be linked to a diagnosis starting with (value: e.g. Z00 or M54)",
  BLOCK_CODE_PAIR: "Service can't be billed with another code on the same claim (value: the other code)",
  MIN_CHARGE: "Service charge must be at least (value: amount)",
} as const;

export type ClaimRuleType = keyof typeof CLAIM_RULE_TYPES;

export type RuleInput = {
  id: string;
  name: string;
  ruleType: string;
  payerId: string | null;
  serviceCode: string | null;
  value: string | null;
  severity: string;
  message: string | null;
};

export type RuleClaim = {
  payerId: string | null;
  priorAuthNumber: string | null;
  lines: Array<{ lineNumber: number; serviceCode: string; modifiers: string[]; units: { toString(): string }; chargeAmount: { toString(): string }; diagnosisCodes: string[] }>;
};

/** Checks a claim against the organization's own rules. */
export function applyClaimRules(claim: RuleClaim, rules: RuleInput[]): ClaimIssue[] {
  const issues: ClaimIssue[] = [];
  for (const rule of rules) {
    if (rule.payerId && rule.payerId !== claim.payerId) continue;
    const code = rule.serviceCode?.trim().toUpperCase() || null;
    const lines = claim.lines.filter((line) => !code || line.serviceCode.toUpperCase() === code);
    if (!lines.length) continue;
    const level: ClaimIssue["level"] = rule.severity === "warning" ? "warning" : "error";
    const value = rule.value?.trim() ?? "";
    const report = (line: RuleClaim["lines"][number] | null, fallback: string) =>
      issues.push({
        level,
        field: `rule.${rule.id}`,
        message: `${rule.name}: ${rule.message?.trim() || fallback}${line ? ` (line ${line.lineNumber}, ${line.serviceCode})` : ""}`,
      });

    switch (rule.ruleType as ClaimRuleType) {
      case "REQUIRE_MODIFIER":
        for (const line of lines) {
          if (!line.modifiers.map((modifier) => modifier.toUpperCase()).includes(value.toUpperCase())) report(line, `add modifier ${value}`);
        }
        break;
      case "REQUIRE_PRIOR_AUTH":
        if (!claim.priorAuthNumber?.trim()) report(null, `a prior authorization number is required${code ? ` for ${code}` : ""}`);
        break;
      case "MAX_UNITS":
        for (const line of lines) {
          if (Number(line.units.toString()) > Number(value)) report(line, `no more than ${value} units`);
        }
        break;
      case "REQUIRE_DIAGNOSIS": {
        const prefix = value.replace(/\./g, "").toUpperCase();
        for (const line of lines) {
          if (!line.diagnosisCodes.some((diagnosis) => diagnosis.replace(/\./g, "").toUpperCase().startsWith(prefix))) {
            report(line, `link a diagnosis starting with ${value}`);
          }
        }
        break;
      }
      case "BLOCK_CODE_PAIR": {
        const other = value.toUpperCase();
        if (claim.lines.some((line) => line.serviceCode.toUpperCase() === other)) report(lines[0], `can't be billed together with ${other}`);
        break;
      }
      case "MIN_CHARGE":
        for (const line of lines) {
          if (Number(line.chargeAmount.toString()) < Number(value)) report(line, `charge at least ${Number(value).toFixed(2)}`);
        }
        break;
      default:
        break;
    }
  }
  return issues;
}
