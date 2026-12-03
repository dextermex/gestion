import { beforeEach, describe, expect, it } from "vitest";
import { documentsOf, documentsOfProperty } from "@/lib/documents/of-property";
import * as fr from "@/lib/demo/data";
import * as lu from "@/lib/demo/data-lu";
import type { DemoData } from "@/lib/demo";
import type { OrgContext } from "@/lib/gestion/api";
import { FakeDb } from "./helpers/fake-postgrest";
import { ORG, ctxFor, hydrate, isoToday, letTo, seedProperty } from "./helpers/tenancy";

/**
 * A property's pieces are those of the property, its lots, their tenancies
 * and their interventions, by the record each hangs off. Its Documents tab,
 * the lease's and the register narrowed to it read the same rule, and a real
 * account's register reads exactly those pieces from the base.
 */
type Doc = DemoData["DOCUMENTS"][number];
const doc = (id: string, relatedType: string, relatedId: string, createdAt = "2026-01-01"): Doc => ({
  id,
  name: `${id}.pdf`,
  klass: "other",
  retentionClass: "accounting_10y",
  retentionUntil: null,
  sealed: false,
  relatedLabel: "Apt 3B",
  sizeKb: 1,
  createdAt,
  hasFile: false,
  relatedType,
  relatedId,
});

describe("the pieces of a property", () => {
  it("on the sample cabinet: the building's, its lots', tenancies' and interventions', newest first", () => {
    expect(documentsOfProperty(fr, "p-beaulieu").map((d) => d.id)).toEqual(["d-6", "d-3", "d-8", "d-2", "d-1"]);
    expect(documentsOfProperty(fr, "p-kirchberg").map((d) => d.id)).toEqual(["d-10", "d-9"]);
    // The owner's papers belong to no property.
    const everyProperty = fr.PROPERTIES.flatMap((p) => documentsOfProperty(fr, p.id).map((d) => d.id));
    expect(everyProperty).not.toContain("d-5");
    expect(everyProperty).not.toContain("d-7");
  });

  it("reads the same on both sample cabinets", () => {
    for (const p of fr.PROPERTIES) {
      expect(documentsOfProperty(lu, p.id).map((d) => d.id), p.id).toEqual(documentsOfProperty(fr, p.id).map((d) => d.id));
    }
  });

  it("goes by the record, never by a name: two buildings' Apt 3B keep their own pieces", () => {
    const source = {
      DOCUMENTS: [doc("a", "lease", "l-a"), doc("b", "lease", "l-b"), doc("pa", "property", "p-a")],
      LEASES: [{ id: "l-a", unitId: "u-a" }, { id: "l-b", unitId: "u-b" }] as unknown as DemoData["LEASES"],
      ENDED_LEASES: [],
      TICKETS: [],
    };
    expect(documentsOf(source, { propertyId: "p-a", unitIds: new Set(["u-a"]) }).map((d) => d.id)).toEqual(["a", "pa"]);
    expect(documentsOf(source, { propertyId: "p-b", unitIds: new Set(["u-b"]) }).map((d) => d.id)).toEqual(["b"]);
  });

  it("a lot leaves out the building's own; a tenancy leaves out the lot's other tenancies; an ended one keeps its own", () => {
    const source = {
      DOCUMENTS: [doc("now", "lease", "l-now"), doc("before", "lease", "l-before"), doc("lot", "unit", "u-1"), doc("bldg", "property", "p-1"), doc("fix", "ticket", "t-1")],
      LEASES: [{ id: "l-now", unitId: "u-1" }] as unknown as DemoData["LEASES"],
      ENDED_LEASES: [{ id: "l-before", label: "", tenant: "", rentCents: 0, unitId: "u-1" }],
      TICKETS: [{ id: "t-1", unitId: "u-1", leaseId: "l-now" }] as unknown as DemoData["TICKETS"],
    };
    const ids = (of: Parameters<typeof documentsOf>[1]) => documentsOf(source, of).map((d) => d.id).sort();
    expect(ids({ propertyId: "p-1", unitIds: new Set(["u-1"]) })).toEqual(["before", "bldg", "fix", "lot", "now"]);
    expect(ids({ propertyId: null, unitIds: new Set(["u-1"]) })).toEqual(["before", "fix", "lot", "now"]);
    expect(ids({ propertyId: "p-1", unitIds: new Set(["u-1"]), leaseId: "l-now" })).toEqual(["bldg", "fix", "lot", "now"]);
  });
});

describe("a real account's register narrowed to a property", () => {
  let db: FakeDb;
  let ctx: OrgContext;
  const today = isoToday();

  beforeEach(() => {
    db = new FakeDb(today);
    ctx = ctxFor(db);
  });

  it("reads that property's pieces and counts its shelves over them, and nothing of another property", async () => {
    const mine = seedProperty(db, ORG, "Maison Weber");
    const other = seedProperty(db, ORG, "Studio Gare");
    const saved = await letTo(ctx, mine.unitId, [{ firstName: "Anna", lastName: "Weber", email: "anna.weber@example.lu" }]);
    const ticket = db.insertRow("tickets", { org_id: ORG, property_id: mine.propertyId, unit_id: mine.unitId, source: "manager", category: "plumbing", severity: "normal", status: "new", title: "Fuite", created_at: `${today}T08:00:00.000Z` });
    const piece = (name: string, klass: string, related_type: string, related_id: string) =>
      db.insertRow("documents", { org_id: ORG, name, class: klass, retention_class: "accounting_10y", sealed: false, related_type, related_id, size_bytes: 2048, storage_path: "", created_at: `${today}T09:00:00.000Z` });
    piece("Acte.pdf", "deed", "property", mine.propertyId);
    piece("Plan.pdf", "other", "unit", mine.unitId);
    piece("Bail.pdf", "lease", "lease", saved.leaseId);
    piece("Devis.pdf", "invoice", "ticket", String(ticket.id));
    piece("Autre acte.pdf", "deed", "property", other.propertyId);

    const narrowed = await hydrate(db, ORG, { documents: { page: 1, size: 50 }, documentFilter: { propertyId: mine.propertyId } });
    expect(narrowed.DOCUMENTS.map((d) => d.name).sort()).toEqual(["Acte.pdf", "Bail.pdf", "Devis.pdf", "Plan.pdf"]);
    expect(narrowed.DOCUMENT_SUMMARY.total).toBe(4);
    // The rule the screens use reads the same pieces from the same rows.
    expect(documentsOfProperty(narrowed, mine.propertyId).map((d) => d.name).sort()).toEqual(["Acte.pdf", "Bail.pdf", "Devis.pdf", "Plan.pdf"]);

    const whole = await hydrate(db, ORG, { documents: { page: 1, size: 50 } });
    expect(whole.DOCUMENTS).toHaveLength(5);
  });
});
