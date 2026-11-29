// The `leads` function's own rules, kept pure so they are tested on their
// own (src/lib/__tests__/leads-function.test.ts): who a new landlord is, as
// the sign-up recorded it, and the alert the team reads.

/** Mail services anyone can open an address with: an address there says nothing of where the person works. */
export const FREE_MAIL: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "icloud.com", "me.com", "mac.com", "hotmail.com", "hotmail.fr", "hotmail.de", "hotmail.be",
  "outlook.com", "outlook.fr", "outlook.de", "live.com", "live.fr", "live.be", "msn.com", "yahoo.com", "yahoo.fr", "yahoo.de",
  "aol.com", "gmx.de", "gmx.net", "gmx.lu", "gmx.fr", "web.de", "t-online.de", "proton.me", "protonmail.com", "pm.me",
  "pt.lu", "vo.lu", "internet.lu", "tango.lu", "orange.fr", "free.fr", "wanadoo.fr", "laposte.net", "sfr.fr", "skynet.be", "telenet.be",
]);

export function emailDomain(email: string | null | undefined): string | null {
  const at = (email ?? "").trim().toLowerCase().split("@");
  return at.length === 2 && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(at[1]) ? at[1] : null;
}

/** The organisation's own domain an address is on, or null for a free mail service or no address. */
export function companyDomain(email: string | null | undefined): string | null {
  const domain = emailDomain(email);
  return domain && !FREE_MAIL.has(domain) ? domain : null;
}

export interface Lead {
  name: string;
  email: string;
  phone: string;
  language: string;
  role: string;
  /** The lots answered at sign-up, as a bracket ("2-5", "11+"), when asked. */
  lots: string;
  challenge: string;
  /** Hours a month, as answered. */
  hours: string;
}

type Meta = Record<string, unknown>;
const text = (v: unknown, max = 120): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
const object = (v: unknown): Meta => (v && typeof v === "object" && !Array.isArray(v) ? (v as Meta) : {});

/** The lead, read from the account as the account system holds it. Nothing here is trusted as a permission: it is what the person typed. */
export function leadFrom(user: { email?: string | null; phone?: string | null; user_metadata?: unknown }): Lead {
  const meta = object(user.user_metadata);
  const signup = object(meta.morada_signup);
  const preferences = object(signup.preferences);
  const quiz = object(object(meta.morada_mobile).quiz);
  const phone = text(user.phone, 24).replace(/[^\d+]/g, "");
  return {
    name: `${text(meta.first_name, 60)} ${text(meta.last_name, 60)}`.trim(),
    email: text(user.email, 160),
    phone: phone ? (phone.startsWith("+") ? phone : `+${phone}`) : "",
    language: text(meta.preferred_language, 5),
    role: text(signup.role, 12),
    lots: text(quiz.units, 12) || text(preferences.properties, 12),
    challenge: text(preferences.challenge, 24),
    hours: text(preferences.involvement, 6),
  };
}

/**
 * The alert, in plain text. By default it carries no contact details: the
 * domain, the size and the difficulty are enough to decide whether to call,
 * and the name, address and number stay in the account list. `contact`
 * (the function's own setting) adds them.
 */
export function alertText(lead: Lead, options: { contact: boolean }): string {
  const domain = companyDomain(lead.email);
  const facts = [
    lead.lots ? `Lots: ${lead.lots}` : "",
    lead.challenge ? `Main difficulty: ${lead.challenge}` : "",
    lead.hours ? `Time: ${lead.hours} h a month` : "",
    lead.language ? `Language: ${lead.language}` : "",
  ].filter(Boolean);
  const lines = [
    "New landlord sign-up on Morada Gestion",
    domain ? `Company domain: ${domain}` : lead.email ? "Personal e-mail address" : "No e-mail address yet",
    ...(facts.length ? [facts.join(" · ")] : []),
  ];
  if (options.contact) lines.push("", ...[lead.name, lead.email, lead.phone].filter(Boolean));
  else lines.push("", "Contact details are in the account list.");
  return lines.join("\n");
}
