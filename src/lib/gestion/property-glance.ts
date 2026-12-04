import type { ScoreResult } from "@/domain/compliance/score";
import type { DemoData } from "@/lib/demo";
import { isIntervention } from "@/lib/portal/types";

/** What a property's card says at a glance beside its tenancy: the file's open points, the interventions under way, the pieces on record. */
export interface PropertyGlance {
  /** Points of the file's score still to act on, and those of them out of time or above a ceiling. */
  open: number;
  late: number;
  /** Points that apply to the property at all: zero when nothing can be measured yet. */
  applicable: number;
  /** Interventions not yet done, closed or cancelled. */
  requests: number;
  documents: number;
}

const OVER: ReadonlySet<string> = new Set(["done", "closed", "cancelled"]);

/**
 * The glance of every property, in one pass over each table: a list of
 * cards reads its figures from the map instead of scanning the tickets and
 * the register once per card. A piece counts for the property it hangs off,
 * directly or through a lot, a tenancy (ended ones too) or an intervention:
 * the same pieces the property's Documents tab lists.
 */
export function propertyGlances(
  demo: Pick<DemoData, "PROPERTIES" | "UNITS" | "LEASES" | "ENDED_LEASES" | "TICKETS" | "DOCUMENTS">,
  score: ScoreResult,
): Map<string, PropertyGlance> {
  const out = new Map<string, PropertyGlance>();
  for (const p of demo.PROPERTIES) out.set(p.id, { open: 0, late: 0, applicable: 0, requests: 0, documents: 0 });
  for (const row of score.rows) {
    const g = out.get(row.propertyId);
    if (!g) continue;
    g.open = row.late + row.todo;
    g.late = row.late;
    g.applicable = row.applicable;
  }
  const ofUnit = new Map<string, string>();
  for (const u of demo.UNITS) ofUnit.set(u.id, u.propertyId);
  const ofLease = new Map<string, string>();
  for (const l of demo.LEASES) {
    const p = ofUnit.get(l.unitId);
    if (p) ofLease.set(l.id, p);
  }
  for (const l of demo.ENDED_LEASES) {
    const p = l.unitId === undefined ? undefined : ofUnit.get(l.unitId);
    if (p) ofLease.set(l.id, p);
  }
  const ofTicket = new Map<string, string>();
  for (const t of demo.TICKETS) {
    const p = ofUnit.get(t.unitId);
    if (!p) continue;
    ofTicket.set(t.id, p);
    if (isIntervention(t) && !OVER.has(t.status)) out.get(p)!.requests += 1;
  }
  for (const doc of demo.DOCUMENTS) {
    const id = doc.relatedId ?? null;
    if (!id) continue;
    const p =
      doc.relatedType === "property" ? id : doc.relatedType === "unit" ? ofUnit.get(id) : doc.relatedType === "lease" ? ofLease.get(id) : doc.relatedType === "ticket" ? ofTicket.get(id) : undefined;
    const g = p ? out.get(p) : undefined;
    if (g) g.documents += 1;
  }
  return out;
}
