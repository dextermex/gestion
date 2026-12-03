import { parsePhoneNumberFromString } from "libphonenumber-js/min";

/**
 * How an account and its space are named on screen. An account opened with a
 * phone number has no address until it confirms one: where a page used to
 * print the address alone it printed nothing, or the raw digits. One rule
 * for the browser and the server.
 */

const digitsOf = (raw: string | null | undefined): string => String(raw ?? "").replace(/\D/g, "");

/**
 * "+352 621 123 456" from what the account system holds ("352621123456"); the digits with their "+" when they do
 * not parse. Its spaces do not break: a number is never cut in two at the end of a line.
 */
export function readablePhone(raw: string | null | undefined): string {
  const digits = digitsOf(raw);
  if (!digits) return "";
  return (parsePhoneNumberFromString("+" + digits)?.formatInternational() ?? "+" + digits).replace(/ /g, "\u00a0");
}

/** What the account signs in with, as a person reads it: its confirmed address, else its number, else the address it has yet to confirm. */
export function accountContact(input: { email?: string | null; phone?: string | null; pendingEmail?: string | null }): string {
  return String(input.email ?? "").trim() || readablePhone(input.phone) || String(input.pendingEmail ?? "").trim();
}

/** The account named by its person first ("Georges Decker · +352 621 123 456"), by what it signs in with when no name is known. */
export function accountLabel(input: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null; pendingEmail?: string | null }): string {
  const name = [input.firstName, input.lastName].map((part) => String(part ?? "").trim()).filter(Boolean).join(" ");
  const contact = accountContact(input);
  return name && contact ? `${name} · ${contact}` : name || contact;
}

/**
 * The name a space is shown under. A space created before its owner's name
 * was known carries the owner's own phone number as its name (the iPhone app
 * opened it right after the SMS code): shown under the person's name instead,
 * wherever the name is printed or handed on (the rail, the space switch, the
 * invoice's customer). The stored name is not changed here.
 */
export function spaceName(stored: string, ownPhone: string | null | undefined, person: string): string {
  const name = String(stored ?? "");
  const digits = digitsOf(name);
  const numberOnly = digits.length >= 6 && /^[+\d\s().-]+$/.test(name.trim());
  if (!numberOnly || !person.trim()) return name;
  return digits === digitsOf(ownPhone) ? person.trim() : name;
}
