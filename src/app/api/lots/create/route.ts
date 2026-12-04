import { NextRequest, NextResponse } from "next/server";
import { withOrg, dbError } from "@/lib/gestion/api";
import { MAX_LOTS_PER_REQUEST, lotNameKey } from "@/lib/gestion/lot-series";

/**
 * New lots in an existing property: the building grows one card, or a whole
 * series of them (`lots`, written in one statement, all or none). The lots
 * belong to the property they are created under, under the caller's own JWT,
 * so a property of another workspace is simply not found.
 */
const KINDS = ["dwelling", "commercial", "office", "parking", "cellar", "other"] as const;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, max: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};

type LotInput = Record<string, unknown>;

/** One lot as the table takes it, or null when it has no name. */
function lotRow(orgId: string, propertyId: string, input: LotInput): Record<string, unknown> | null {
  const label = str(input.label, 60);
  if (!label) return null;
  const bedrooms = num(input.bedrooms, 100);
  return {
    org_id: orgId,
    property_id: propertyId,
    label,
    kind: (KINDS as readonly string[]).includes(String(input.kind)) ? String(input.kind) : "dwelling",
    floor: str(input.floor, 20) || null,
    area_sqm: num(input.areaSqm, 100000),
    rooms: num(input.rooms, 100),
    bedrooms: bedrooms === null ? null : Math.round(bedrooms),
    furnished: input.furnished === true,
  };
}

export async function POST(req: NextRequest) {
  const ctx = await withOrg("write");
  if (ctx instanceof NextResponse) return ctx;
  const { g, org } = ctx;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const propertyId = str(body.propertyId, 64);
  // One lot (the form's own fields) or a series (`lots`): the same rules either way.
  const series = Array.isArray(body.lots);
  const inputs: LotInput[] = series ? (body.lots as unknown[]).filter((l): l is LotInput => l !== null && typeof l === "object") : [body];
  if (!propertyId || inputs.length === 0) return NextResponse.json({ error: "invalid" }, { status: 400 });
  // More than one request may write: said as such, with the limit, and nothing is created.
  if (inputs.length > MAX_LOTS_PER_REQUEST) return NextResponse.json({ error: "too_many_lots", max: MAX_LOTS_PER_REQUEST }, { status: 400 });
  const built = inputs.map((input) => lotRow(org.id, propertyId, input));
  const rows = built.filter((r): r is Record<string, unknown> => r !== null);
  if (rows.length !== built.length) return NextResponse.json({ error: "invalid", field: "label" }, { status: 400 });
  const names = rows.map((r) => lotNameKey(String(r.label)));
  if (new Set(names).size !== names.length) return NextResponse.json({ error: "duplicate_lot" }, { status: 409 });

  const { data: property, error: findErr } = await g.from("properties").select("id").eq("org_id", org.id).eq("id", propertyId).is("archived_at", null).maybeSingle();
  if (findErr) return dbError("property lookup", findErr);
  if (!property) return NextResponse.json({ error: "not_found" }, { status: 404 });
  // Two lots of one property never share a name: the sheet, the rent and the papers tell them apart by it.
  const { data: siblings, error: siblingsErr } = await g.from("units").select("label").eq("org_id", org.id).eq("property_id", propertyId).is("archived_at", null);
  if (siblingsErr) return dbError("lot names lookup", siblingsErr);
  const taken = new Set(((siblings as Array<{ label: string }> | null) ?? []).map((u) => lotNameKey(String(u.label))));
  const clash = names.find((n) => taken.has(n));
  if (clash !== undefined) {
    return NextResponse.json({ error: "duplicate_lot", ...(series ? { label: String(rows[names.indexOf(clash)].label) } : {}) }, { status: 409 });
  }

  // One statement: every lot of the series, or none of them.
  const { data, error } = await g.from("units").insert(rows).select("id");
  if (error || !data || data.length === 0) return dbError("lot insert", error);
  const ids = (data as Array<{ id: string }>).map((r) => String(r.id));
  return NextResponse.json(series ? { ok: true, ids, count: ids.length } : { ok: true, id: ids[0] });
}
