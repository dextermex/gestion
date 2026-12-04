import { describe, expect, it } from "vitest";
import * as fr from "@/lib/demo/data";
import * as lu from "@/lib/demo/data-lu";
import { SCORE_CRITERIA } from "@/domain/compliance/score";
import { SCORE_ICON, scoreHref, workspaceScore } from "@/lib/gestion/score-view";
import { scoreMatrixLabels, scoreReason, scoreSummary } from "@/lib/gestion/score-labels";
import { fr as dictFr } from "@/lib/i18n/fr";
import { en } from "@/lib/i18n/en";
import { de } from "@/lib/i18n/de";
import { lu as dictLu } from "@/lib/i18n/lu";

/**
 * The score read from a workspace's data: the sample cabinets give the same
 * figures in both languages, a contract counts when it is on the tenancy or
 * on its lot, and every cell and reason has its words in the four languages.
 */
describe("the workspace's score", () => {
  it("reads the sample cabinet: a line per property, figures that add up", () => {
    const s = workspaceScore(fr);
    expect(s.rows).toHaveLength(fr.PROPERTIES.length);
    expect(s.score).not.toBeNull();
    expect(s.ok + s.open).toBe(s.applicable);
    expect(s.rows.reduce((n, r) => n + r.applicable, 0)).toBe(s.applicable);
    expect(SCORE_CRITERIA.reduce((n, c) => n + s.byCriterion[c].applicable, 0)).toBe(s.applicable);
    // The cabinet has something in order and something to act on: the matrix has both to show.
    expect(s.ok).toBeGreaterThan(0);
    expect(s.open).toBeGreaterThan(0);
  });

  it("gives the two sample cabinets the same score: same ids, same figures, other words", () => {
    const a = workspaceScore(fr);
    const b = workspaceScore(lu);
    expect([b.score, b.ok, b.applicable, b.late]).toEqual([a.score, a.ok, a.applicable, a.late]);
    expect(b.rows.map((r) => r.propertyId).sort()).toEqual(a.rows.map((r) => r.propertyId).sort());
  });

  it("counts a lease in the register on the tenancy or on its lot, and nothing else, as the written lease", () => {
    const base = { ...fr, GENERATED: [], DOCUMENTS: [] };
    const running = fr.LEASES.find((l) => l.status === "active")!;
    const propertyId = fr.UNITS.find((u) => u.id === running.unitId)!.propertyId;
    const others = fr.LEASES.filter((l) => l.id === running.id);
    const cell = (docs: Array<Partial<(typeof fr.DOCUMENTS)[number]>>) =>
      workspaceScore({ ...base, LEASES: others, DOCUMENTS: docs as typeof fr.DOCUMENTS }).rows.find((r) => r.propertyId === propertyId)!.cells.lease;
    expect(cell([])).toMatchObject({ state: "todo", reason: "contract_missing", leaseId: running.id });
    expect(cell([{ klass: "lease", relatedType: "lease", relatedId: running.id }]).state).toBe("ok");
    expect(cell([{ klass: "lease", relatedType: "unit", relatedId: running.unitId }]).state).toBe("ok");
    expect(cell([{ klass: "invoice", relatedType: "lease", relatedId: running.id }]).state).toBe("todo");
    expect(cell([{ klass: "lease", relatedType: "lease", relatedId: "another" }]).state).toBe("todo");
    const produced = workspaceScore({ ...base, LEASES: others, GENERATED: [{ kind: "lease_contract", sourceId: running.id }] as typeof fr.GENERATED });
    expect(produced.rows.find((r) => r.propertyId === propertyId)!.cells.lease.state).toBe("ok");
  });

  it("opens each cell where it is acted on", () => {
    const row = workspaceScore(fr).rows[0];
    const withLease = { ...row, cells: { ...row.cells, lease: { state: "todo" as const, reason: "contract_missing" as const, leaseId: "l 1" }, rent_ceiling: { state: "ok" as const, reason: "in_order" as const } } };
    expect(scoreHref("lease", withLease)).toBe("/app/baux/l%201");
    expect(scoreHref("rent_ceiling", withLease)).toBe(`/app/biens/${row.propertyId}`);
    expect(scoreHref("deposit", row)).toBe("/app/garanties");
    expect(scoreHref("edl", row)).toBe("/app/edl");
    expect(scoreHref("insurance", row)).toBe("/app/assurances");
    expect(scoreHref("cpe", row)).toBe(`/app/biens/${row.propertyId}`);
    expect(scoreHref("smoke", row)).toBe(`/app/biens/${row.propertyId}`);
  });

  it("has a symbol, a name, an explanation and a reason in words for everything it can show, in the four languages", () => {
    const s = workspaceScore(fr);
    for (const [locale, d] of [["fr", dictFr], ["en", en], ["de", de], ["lu", dictLu]] as const) {
      const labels = scoreMatrixLabels(d);
      const reason = scoreReason(d, locale);
      for (const c of SCORE_CRITERIA) {
        expect(SCORE_ICON[c]).toBeTruthy();
        expect(labels.criteria[c]).toBeTruthy();
        expect(d.score.how[c]).toBeTruthy();
      }
      for (const row of s.rows) for (const c of SCORE_CRITERIA) {
        const words = reason(row.cells[c]);
        expect(words).toBeTruthy();
        expect(words).not.toContain("{");
      }
      // A reason that turns on a date prints it; one that does not carries no placeholder.
      expect(reason({ state: "late", reason: "cpe_expired", date: "2026-03-01" })).toMatch(/2026/);
      expect(scoreSummary(d, locale, s).label).toContain(String(s.ok));
    }
  });

  it("says in one line what is in order and what is left", () => {
    const s = workspaceScore(fr);
    const line = scoreSummary(dictFr, "fr", s);
    expect(line.value).toBe(String(s.score));
    expect(line.label).toBe(`${s.ok} points sur ${s.applicable} en ordre`);
    expect(line.sub).toContain(s.open === 1 ? "1 point à traiter" : `${s.open} points à traiter`);
    const clean = { ...s, open: 0, late: 0, soon: 2 };
    expect(scoreSummary(dictFr, "fr", clean).sub).toBe("Tout est en ordre, 2 échéances approchent");
    expect(scoreSummary(dictFr, "fr", { ...s, score: null })).toEqual({ value: "", label: "Rien à mesurer pour l'instant", sub: "" });
  });
});
