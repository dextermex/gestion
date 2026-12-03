/**
 * Who the workspace is, asked once before its first payment: a person or a
 * company, the name the invoices carry and the address. Kept on the
 * workspace's settings row (`gestion.workspace_settings`, the lessor's
 * identity every document reads) and written on its Stripe customer, so
 * Stripe's payment page opens with it instead of asking.
 *
 * Pure: the route, the funnel's form and the tests read the same rules.
 */

export type IdentityKind = "natural" | "legal";

export interface BillingIdentity {
  kind: IdentityKind;
  /** The person's full name, or the company's. */
  name: string;
  /** Street and number, on one line, as the person writes it. */
  street: string;
  postalCode: string;
  city: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** A VAT number, given by a company that has one; never stored here (Stripe holds it). */
  vat: string;
}

export type IdentityField = "kind" | "name" | "street" | "postalCode" | "city" | "country" | "vat";

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The member states whose VAT numbers Stripe takes as `eu_vat`; Greece writes its own as EL. */
const EU = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"] as const;
const vatPrefix = (country: string): string | null => ((EU as readonly string[]).includes(country) ? (country === "GR" ? "EL" : country) : null);

/**
 * A European VAT number as Stripe takes it ("LU12345678"), from what was
 * typed: spaces, dots and dashes dropped, the country's letters added when
 * only the digits were given. Null when it cannot be one; an empty value is
 * no number at all (most private landlords have none).
 */
export function euVat(raw: string, country: string): string | null {
  const value = raw.toUpperCase().replace(/[\s.\-]/g, "");
  if (value === "") return null;
  const prefixed = /^[A-Z]{2}/.test(value) ? value : (vatPrefix(country) ?? "") + value;
  const prefix = prefixed.slice(0, 2);
  if (!(EU as readonly string[]).includes(prefix === "EL" ? "GR" : prefix)) return null;
  return /^[A-Z]{2}[A-Z0-9]{2,12}$/.test(prefixed) && /\d/.test(prefixed.slice(2)) ? prefixed : null;
}

/** What the form sent, checked: the identity, or the first field that will not do. */
export function parseIdentity(body: Record<string, unknown> | null | undefined): BillingIdentity | { problem: IdentityField } {
  const b = body ?? {};
  if (b.kind !== "natural" && b.kind !== "legal") return { problem: "kind" };
  const name = text(b.name, 160);
  if (name.length < 2) return { problem: "name" };
  const street = text(b.street, 160);
  if (street.length < 3) return { problem: "street" };
  const postalCode = text(b.postalCode, 12);
  if (postalCode.length < 2) return { problem: "postalCode" };
  const city = text(b.city, 80);
  if (city.length < 2) return { problem: "city" };
  const country = text(b.country, 2).toUpperCase() || "LU";
  if (!/^[A-Z]{2}$/.test(country)) return { problem: "country" };
  // A person lets in their own name: no VAT number is read for one, whatever was sent.
  const vat = b.kind === "legal" ? text(b.vat, 24) : "";
  if (vat !== "" && euVat(vat, country) === null) return { problem: "vat" };
  return { kind: b.kind, name, street, postalCode, city, country, vat };
}

/** The settings columns this identity is kept in, and only those: a save never touches the bank account, the contact or the contract details. */
export const IDENTITY_COLUMNS = "legal_name,signatory_name,address_street,address_number,postal_code,city,country,lessor_kind" as const;

export interface IdentityRow {
  legal_name?: string | null;
  signatory_name?: string | null;
  address_street?: string | null;
  address_number?: string | null;
  postal_code?: string | null;
  city?: string | null;
  country?: string | null;
  lessor_kind?: string | null;
}

/** The identity as the settings row holds it, for the form to open with; the number joins its street, as the documents print them. */
export function identityFromRow(row: IdentityRow | null | undefined): BillingIdentity | null {
  if (!row) return null;
  const street = [row.address_number, row.address_street].map((part) => String(part ?? "").trim()).filter(Boolean).join(", ");
  return {
    kind: row.lessor_kind === "legal" ? "legal" : "natural",
    name: String(row.legal_name ?? "").trim(),
    street,
    postalCode: String(row.postal_code ?? "").trim(),
    city: String(row.city ?? "").trim(),
    country: String(row.country ?? "").trim().toUpperCase() || "LU",
    vat: "",
  };
}

/** Whether the row says who the workspace is: a kind chosen, a name and a full address. Then nothing is asked again before a payment. */
export function identityComplete(row: IdentityRow | null | undefined): boolean {
  if (!row || (row.lessor_kind !== "natural" && row.lessor_kind !== "legal")) return false;
  const identity = identityFromRow(row);
  return !!identity && identity.name.length >= 2 && identity.street.length >= 3 && identity.postalCode.length >= 2 && identity.city.length >= 2;
}

/**
 * The columns a save writes. The street takes the whole line and the number
 * column is emptied, so the documents never print the number twice. The
 * signatory of a person letting in their own name is that person, set when
 * the row is new and left alone afterwards.
 */
export function identityColumns(identity: BillingIdentity, fresh: boolean): Record<string, string> {
  return {
    legal_name: identity.name,
    address_street: identity.street,
    address_number: "",
    postal_code: identity.postalCode,
    city: identity.city,
    country: identity.country,
    lessor_kind: identity.kind,
    ...(fresh && identity.kind === "natural" ? { signatory_name: identity.name } : {}),
  };
}

/** The address as Stripe's customer holds it. */
export function stripeAddress(identity: Pick<BillingIdentity, "street" | "postalCode" | "city" | "country">): { line1: string; postal_code: string; city: string; country: string } {
  return { line1: identity.street, postal_code: identity.postalCode, city: identity.city, country: identity.country };
}
