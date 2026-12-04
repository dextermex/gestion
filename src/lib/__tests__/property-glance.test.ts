import { describe, expect, it } from "vitest";
import * as fr from "@/lib/demo/data";
import { documentsOfProperty } from "@/lib/documents/of-property";
import { propertyGlances } from "@/lib/gestion/property-glance";
import { workspaceScore } from "@/lib/gestion/score-view";
import { isIntervention } from "@/lib/portal/types";

/**
 * A property card's glance: the same pieces as the property's Documents tab,
 * the interventions still under way, the open points of the file's score,
 * all read in one pass for the whole list.
 */
describe("the glance of a property's card", () => {
  const score = workspaceScore(fr);
  const glances = propertyGlances(fr, score);

  it("has a line for every property", () => {
    expect([...glances.keys()].sort()).toEqual(fr.PROPERTIES.map((p) => p.id).sort());
  });

  it("counts the pieces the property's Documents tab lists", () => {
    for (const p of fr.PROPERTIES) expect(glances.get(p.id)!.documents).toBe(documentsOfProperty(fr, p.id).length);
    expect([...glances.values()].reduce((n, g) => n + g.documents, 0)).toBeGreaterThan(0);
  });

  it("counts the interventions still under way, lot by lot", () => {
    for (const p of fr.PROPERTIES) {
      const units = new Set(fr.UNITS.filter((u) => u.propertyId === p.id).map((u) => u.id));
      const open = fr.TICKETS.filter((t) => units.has(t.unitId) && isIntervention(t) && !["done", "closed", "cancelled"].includes(t.status)).length;
      expect(glances.get(p.id)!.requests).toBe(open);
    }
  });

  it("takes the open points from the score's own line", () => {
    for (const row of score.rows) expect(glances.get(row.propertyId)).toMatchObject({ open: row.late + row.todo, late: row.late, applicable: row.applicable });
  });

  it("leaves out a piece that hangs off nothing it knows", () => {
    const stray = { ...fr.DOCUMENTS[0], relatedType: "lease", relatedId: "nowhere" } as (typeof fr.DOCUMENTS)[number];
    const none = { ...fr.DOCUMENTS[0], relatedType: null, relatedId: null } as unknown as (typeof fr.DOCUMENTS)[number];
    const again = propertyGlances({ ...fr, DOCUMENTS: [...fr.DOCUMENTS, stray, none] }, score);
    for (const p of fr.PROPERTIES) expect(again.get(p.id)!.documents).toBe(glances.get(p.id)!.documents);
  });
});
