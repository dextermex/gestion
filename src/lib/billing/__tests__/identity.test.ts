import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Who the workspace is, asked once before its first payment: the rules the
 * form and the route share, and the route's own promise, that it writes the
 * identity's columns and no others, for whoever may edit the settings, even
 * while the workspace is locked (it is asked on the way to subscribing).
 */
/** The page a request says it was sent from: the application's own unless a test names another. */
let sender = "https://app.morada.lu";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "app.morada.lu", "x-forwarded-proto": "https", origin: sender }) }));
vi.mock("@/lib/supabase/server", () => ({ getSession: vi.fn(), authedClient: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ getIdentity: vi.fn() }));
vi.mock("@/lib/billing/gate", () => ({ refuseWhenLocked: vi.fn(async () => null) }));

import { GET, POST } from "@/app/api/espace/identite/route";
import { euVat, identityColumns, identityComplete, identityFromRow, parseIdentity, stripeAddress } from "@/lib/billing/identity";
import { refuseWhenLocked } from "@/lib/billing/gate";
import { authedClient, getSession } from "@/lib/supabase/server";
import { getIdentity } from "@/lib/workspace";

const person = { kind: "natural", name: "Georges Decker", street: "12, rue de la Gare", postalCode: "1611", city: "Luxembourg", country: "LU" };
const company = { kind: "legal", name: "Immo Decker S.à r.l.", street: "4, place de Paris", postalCode: "2314", city: "Luxembourg", country: "lu", vat: "lu 1234.5678" };

describe("the identity a workspace gives before its first payment", () => {
  it("takes a person with a name and a full address, and reads no VAT number for one", () => {
    expect(parseIdentity({ ...person, vat: "LU12345678" })).toEqual({ ...person, vat: "" });
  });

  it("takes a company with its VAT number as typed, checked for its shape, the country in capitals", () => {
    expect(parseIdentity(company)).toEqual({ ...company, country: "LU", vat: "lu 1234.5678" });
    expect(parseIdentity({ ...company, vat: "" })).toMatchObject({ kind: "legal", vat: "" });
  });

  it("names the first field that will not do, so the form can say it on that field", () => {
    expect(parseIdentity(null)).toEqual({ problem: "kind" });
    expect(parseIdentity({ ...person, kind: "family" })).toEqual({ problem: "kind" });
    expect(parseIdentity({ ...person, name: " " })).toEqual({ problem: "name" });
    expect(parseIdentity({ ...person, street: "" })).toEqual({ problem: "street" });
    expect(parseIdentity({ ...person, postalCode: "" })).toEqual({ problem: "postalCode" });
    expect(parseIdentity({ ...person, city: 12 })).toEqual({ problem: "city" });
    expect(parseIdentity({ ...person, country: "1x" })).toEqual({ problem: "country" });
    expect(parseIdentity({ ...company, vat: "not a number" })).toEqual({ problem: "vat" });
  });

  it("keeps what was typed to one line and to the lengths the settings hold", () => {
    const parsed = parseIdentity({ ...person, name: "  Georges\n Decker  ", street: "x".repeat(400), country: "" });
    expect(parsed).toMatchObject({ name: "Georges Decker", country: "LU" });
    expect("problem" in parsed ? 0 : parsed.street.length).toBe(160);
  });

  it("writes a European VAT number the way Stripe takes it, and nothing that cannot be one", () => {
    expect(euVat("lu 1234.5678", "LU")).toBe("LU12345678");
    // Digits alone take the letters of the address's country.
    expect(euVat("12345678", "LU")).toBe("LU12345678");
    expect(euVat("BE 0123.456.789", "LU")).toBe("BE0123456789");
    expect(euVat("123456789", "GR")).toBe("EL123456789");
    expect(euVat("", "LU")).toBeNull();
    expect(euVat("LUABCDEFGH", "LU")).toBeNull();
    // Outside the Union, Stripe's own page asks for the number in the form that country uses.
    expect(euVat("CHE-123.456.789", "CH")).toBeNull();
    expect(euVat("12345678", "CH")).toBeNull();
    expect(euVat("LU1234567890123456", "LU")).toBeNull();
  });
});

describe("the identity as the settings row keeps it", () => {
  it("writes the identity's own columns only, the whole street on one line, the signatory of a person on a new row", () => {
    const parsed = parseIdentity(person);
    if ("problem" in parsed) throw new Error("the person is valid");
    expect(identityColumns(parsed, true)).toEqual({
      legal_name: "Georges Decker", signatory_name: "Georges Decker", address_street: "12, rue de la Gare", address_number: "",
      postal_code: "1611", city: "Luxembourg", country: "LU", lessor_kind: "natural",
    });
    // An existing row keeps the signatory it has; a company's signatory is a person the settings name.
    expect(identityColumns(parsed, false)).not.toHaveProperty("signatory_name");
    const firm = parseIdentity(company);
    if ("problem" in firm) throw new Error("the company is valid");
    expect(identityColumns(firm, true)).not.toHaveProperty("signatory_name");
    // Never the bank account, the contact, the language or the contract details.
    for (const column of ["iban", "bic", "holder_name", "email", "phone", "document_lang", "lessor_rcs_number", "lessor_birth_date"]) expect(identityColumns(parsed, true)).not.toHaveProperty(column);
  });

  it("reads the row back for the form, the number joined to its street as the documents print them", () => {
    expect(identityFromRow({ legal_name: "Georges Decker", address_street: "rue de la Gare", address_number: "12", postal_code: "1611", city: "Luxembourg", country: "LU", lessor_kind: "natural" }))
      .toEqual({ kind: "natural", name: "Georges Decker", street: "12, rue de la Gare", postalCode: "1611", city: "Luxembourg", country: "LU", vat: "" });
    expect(identityFromRow(null)).toBeNull();
    expect(identityFromRow({ lessor_kind: "" })).toMatchObject({ kind: "natural", name: "", country: "LU" });
  });

  it("is complete only with a kind chosen, a name and a full address: then nothing is asked again before a payment", () => {
    const row = { legal_name: "Georges Decker", address_street: "12, rue de la Gare", address_number: "", postal_code: "1611", city: "Luxembourg", country: "LU", lessor_kind: "natural" };
    expect(identityComplete(row)).toBe(true);
    expect(identityComplete({ ...row, lessor_kind: "" })).toBe(false);
    expect(identityComplete({ ...row, legal_name: "" })).toBe(false);
    expect(identityComplete({ ...row, address_street: "" })).toBe(false);
    expect(identityComplete({ ...row, address_street: "", address_number: "12" })).toBe(false);
    expect(identityComplete({ ...row, city: "" })).toBe(false);
    expect(identityComplete(null)).toBe(false);
  });

  it("hands Stripe the address in its own words", () => {
    expect(stripeAddress({ street: "12, rue de la Gare", postalCode: "1611", city: "Luxembourg", country: "LU" })).toEqual({ line1: "12, rue de la Gare", postal_code: "1611", city: "Luxembourg", country: "LU" });
  });
});

const ORG = { id: "0b7e3c1a-4d55-4f0e-9a41-2f5d8c6b7a10", name: "+352621492315", kind: "owner", role: "owner" };
type Row = Record<string, unknown>;
let permissions: Set<string>;
let stored: Row | null;
let failing: string | null;
let writes: Array<{ op: "insert" | "update"; values: Row; filters: Row }>;
function gestion() {
  const from = (table: string) => {
    const call = { op: "select" as "select" | "insert" | "update", values: {} as Row, filters: {} as Row };
    const run = () => {
      if (failing === call.op) return { data: null, error: { code: "57014", message: "timeout" } };
      if (call.op === "select") return { data: stored ? [stored] : [], error: null };
      writes.push({ op: call.op, values: call.values, filters: call.filters });
      stored = { ...(stored ?? {}), ...call.values };
      return { data: [{ org_id: ORG.id }], error: null };
    };
    const q = {
      select: () => q,
      insert: (values: Row) => ((call.op = "insert"), (call.values = values), q),
      update: (values: Row) => ((call.op = "update"), (call.values = values), q),
      eq: (k: string, v: unknown) => ((call.filters[k] = v), q),
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
    };
    expect(table).toBe("workspace_settings");
    return q;
  };
  const rpc = async (fn: string, args: Row) => (fn === "can" ? { data: permissions.has(String(args.p_perm)), error: null } : { data: true, error: null });
  return { from, rpc };
}
const post = (body: unknown) => new NextRequest("https://app.morada.lu/api/espace/identite", { method: "POST", headers: { origin: sender, "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  permissions = new Set(["gestion.settings.edit"]);
  sender = "https://app.morada.lu";
  stored = null;
  failing = null;
  writes = [];
  vi.mocked(getSession).mockResolvedValue({ userId: "user-1", email: "", contact: "+352 621 492 315", accessToken: "token" });
  vi.mocked(getIdentity).mockResolvedValue({ userId: "user-1", email: "", contact: "+352 621 492 315", displayName: "Georges Decker", workspaces: [ORG], active: ORG });
  vi.mocked(authedClient).mockReturnValue({ schema: () => gestion() } as never);
});

describe("POST /api/espace/identite", () => {
  it("creates the settings row with the identity alone, every other column left to the table's defaults", async () => {
    const response = await POST(post(person));
    expect(await response.json()).toEqual({ ok: true });
    expect(writes).toHaveLength(1);
    expect(writes[0].op).toBe("insert");
    expect(Object.keys(writes[0].values).sort()).toEqual(["address_number", "address_street", "city", "country", "legal_name", "lessor_kind", "org_id", "postal_code", "signatory_name", "updated_at", "updated_by"]);
    expect(writes[0].values).toMatchObject({ org_id: ORG.id, legal_name: "Georges Decker", lessor_kind: "natural", updated_by: "user-1" });
  });

  it("changes the identity of a row that exists and nothing else on it: the bank account and the contact stay", async () => {
    stored = { org_id: ORG.id, legal_name: "", iban: "LU280019400644750000", holder_name: "G. Decker", email: "g@example.lu", signatory_name: "G. Decker", address_number: "12", address_street: "rue de la Gare" };
    expect((await POST(post(company))).status).toBe(200);
    expect(writes[0].op).toBe("update");
    expect(writes[0].filters).toEqual({ org_id: ORG.id });
    expect(Object.keys(writes[0].values).sort()).toEqual(["address_number", "address_street", "city", "country", "legal_name", "lessor_kind", "postal_code", "updated_at", "updated_by"]);
    expect(stored).toMatchObject({ iban: "LU280019400644750000", holder_name: "G. Decker", email: "g@example.lu", signatory_name: "G. Decker", legal_name: "Immo Decker S.à r.l.", lessor_kind: "legal", address_number: "", address_street: "4, place de Paris" });
  });

  it("is open to a workspace that has not subscribed yet: it is asked on the way to subscribing", async () => {
    // A write to a locked workspace is refused (402); this route never asks that question.
    vi.mocked(refuseWhenLocked).mockResolvedValue(new Response(null, { status: 402 }) as never);
    expect((await POST(post(person))).status).toBe(200);
    expect(refuseWhenLocked).not.toHaveBeenCalled();
  });

  it("refuses a role that may not edit the settings, another origin, a signed-out caller and a form that will not do, writing nothing", async () => {
    permissions = new Set();
    expect((await POST(post(person))).status).toBe(403);
    permissions = new Set(["gestion.settings.edit"]);
    sender = "https://evil.test";
    expect((await POST(post(person))).status).toBe(403);
    sender = "https://app.morada.lu";
    const invalid = await POST(post({ ...person, postalCode: "" }));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: "invalid", problem: "postalCode" });
    vi.mocked(getIdentity).mockResolvedValue(null);
    vi.mocked(getSession).mockResolvedValue(null);
    expect([401, 403]).toContain((await POST(post(person))).status);
    expect(writes).toEqual([]);
  });

  it("says a save the database refused, instead of an ok over nothing", async () => {
    failing = "insert";
    expect((await POST(post(person))).status).toBeGreaterThanOrEqual(500);
  });
});

describe("GET /api/espace/identite", () => {
  it("answers what the settings hold and whether it is enough, for the form to open with", async () => {
    expect(await (await GET()).json()).toEqual({ identity: null, complete: false });
    stored = { legal_name: "Georges Decker", address_street: "rue de la Gare", address_number: "12", postal_code: "1611", city: "Luxembourg", country: "LU", lessor_kind: "" };
    expect(await (await GET()).json()).toEqual({ identity: { kind: "natural", name: "Georges Decker", street: "12, rue de la Gare", postalCode: "1611", city: "Luxembourg", country: "LU", vat: "" }, complete: false });
    stored = { ...stored, lessor_kind: "natural" };
    expect(await (await GET()).json()).toMatchObject({ complete: true });
  });
});
