// API › Platform › common · helper · used by: all portals
// What it does: Checks a number that includes its country code (+923001234567) and returns it in E.164 form.
import { BadRequestException } from "@nestjs/common";
import { parsePhoneNumberFromString } from "libphonenumber-js";

/** Checks a number that includes its country code (+923001234567) and returns it in E.164 form. */
export function requirePhone(value: string, label = "phone number"): string {
  const phone = parsePhoneNumberFromString(value.trim());
  if (!phone?.isValid()) throw new BadRequestException(`Choose the country and enter a valid ${label}.`);
  return phone.number;
}
