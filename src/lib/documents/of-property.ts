import type { DemoData } from "@/lib/demo";

type Source = Pick<DemoData, "DOCUMENTS" | "LEASES" | "ENDED_LEASES" | "TICKETS">;
type Doc = DemoData["DOCUMENTS"][number];

/**
 * The pieces of a property, a lot or a tenancy, by the record each hangs off
 * (never by a name: two buildings may each have an "Apt 3B"). A property's
 * are those of the property itself, its lots, every tenancy of those lots
 * (ended ones too) and their interventions; a lot's leave out the property's
 * own; a tenancy's are its own, its interventions' and its lot's. The
 * property's Documents tab, the lease's and the register narrowed to a
 * property all read them here, so the two levels list the same pieces.
 */
export function documentsOf(
  demo: Source,
  of: { propertyId?: string | null; unitIds: ReadonlySet<string>; leaseId?: string | null },
): Doc[] {
  const leaseIds = new Set<string>(
    of.leaseId
      ? [of.leaseId]
      : [
          ...demo.LEASES.filter((l) => of.unitIds.has(l.unitId)).map((l) => l.id),
          ...demo.ENDED_LEASES.filter((l) => l.unitId !== undefined && of.unitIds.has(l.unitId)).map((l) => l.id),
        ],
  );
  const ticketIds = new Set(
    demo.TICKETS.filter((t) => (of.leaseId ? t.leaseId === of.leaseId : of.unitIds.has(t.unitId))).map((t) => t.id),
  );
  return demo.DOCUMENTS.filter((doc) => {
    const id = doc.relatedId ?? null;
    if (!id) return false;
    switch (doc.relatedType) {
      case "property":
        return Boolean(of.propertyId) && id === of.propertyId;
      case "unit":
        return of.unitIds.has(id);
      case "lease":
        return leaseIds.has(id);
      case "ticket":
        return ticketIds.has(id);
      default:
        return false;
    }
  })
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/** A property's pieces: its own and its lots'. */
export function documentsOfProperty(demo: Source & Pick<DemoData, "UNITS">, propertyId: string): Doc[] {
  const unitIds = new Set(demo.UNITS.filter((u) => u.propertyId === propertyId).map((u) => u.id));
  return documentsOf(demo, { propertyId, unitIds });
}
