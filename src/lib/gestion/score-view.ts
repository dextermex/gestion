import { SCORE_CRITERIA, complianceScore, type ScoreCriterion, type ScoreResult, type ScoreRow } from "@/domain/compliance/score";
import type { IconName } from "@/components/pro/icons";
import type { DemoData } from "@/lib/demo";

/**
 * The file's score of the active workspace: the data set read into the
 * engine's shape. A tenancy has its contract on file when the application
 * produced one for it, or when a lease sits in the register on the tenancy
 * or on its lot.
 */
export function workspaceScore(data: Pick<DemoData, "PROPERTIES" | "UNITS" | "LEASES" | "DEPOSITS" | "EDLS" | "INSURANCES" | "GENERATED" | "DOCUMENTS" | "TODAY">): ScoreResult {
  const withContract = new Set<string>();
  for (const g of data.GENERATED) if (g.kind === "lease_contract") withContract.add(g.sourceId);
  const leaseOnLot = new Set<string>();
  for (const doc of data.DOCUMENTS) {
    if (doc.klass !== "lease" || !doc.relatedId) continue;
    if (doc.relatedType === "lease") withContract.add(doc.relatedId);
    else if (doc.relatedType === "unit") leaseOnLot.add(doc.relatedId);
  }
  return complianceScore(
    {
      properties: data.PROPERTIES.map((p) => ({ id: p.id, name: p.name, cpeIssuedOn: p.cpeIssuedOn, smokeDetectorsConfirmed: p.smokeDetectorsConfirmed })),
      units: data.UNITS.map((u) => ({ id: u.id, propertyId: u.propertyId })),
      leases: data.LEASES.map((l) => ({
        id: l.id,
        unitId: l.unitId,
        type: l.type,
        status: l.status,
        startDate: l.startDate,
        rentCents: l.rentCents,
        depositMonths: l.depositMonths,
        colocation: l.colocation,
        capitalComponents: l.capitalComponents,
        hasContract: withContract.has(l.id) || leaseOnLot.has(l.unitId),
      })),
      deposits: data.DEPOSITS.map((x) => ({ leaseId: x.leaseId, status: x.status })),
      edls: data.EDLS.map((e) => ({ leaseId: e.leaseId, kind: e.kind, status: e.status })),
      insurances: data.INSURANCES.map((i) => ({ propertyId: i.propertyId, kind: i.kind, expiresOn: i.expiresOn })),
    },
    data.TODAY,
  );
}

/** One symbol per criterion, the same on the dashboard and on the matrix. */
export const SCORE_ICON: Record<ScoreCriterion, IconName> = {
  lease: "contract",
  deposit: "shield-check",
  edl: "key",
  rent_ceiling: "percent",
  cpe: "gauge",
  insurance: "lock",
  smoke: "bell",
};

/** Where a cell is acted on: the tenancy, the guarantee, the inspection, the property's file or its policies. */
export function scoreHref(criterion: ScoreCriterion, row: ScoreRow): string {
  const property = `/app/biens/${encodeURIComponent(row.propertyId)}`;
  const leaseId = row.cells[criterion].leaseId;
  switch (criterion) {
    case "lease":
    case "rent_ceiling":
      return leaseId ? `/app/baux/${encodeURIComponent(leaseId)}` : property;
    case "deposit":
      return "/app/garanties";
    case "edl":
      return "/app/edl";
    case "insurance":
      return "/app/assurances";
    default:
      return property;
  }
}

/**
 * The word beside the score. The thresholds are a reading aid chosen for the
 * screen, not legal figures: "complete" only when nothing is left to act on.
 */
export const SCORE_BANDS = ["low", "mid", "good", "top"] as const;
export type ScoreBand = (typeof SCORE_BANDS)[number];

export function scoreBand(score: number): ScoreBand {
  if (score >= 100) return "top";
  if (score >= 75) return "good";
  if (score >= 50) return "mid";
  return "low";
}

/** The band's pill, in the shape of the status maps (a pale ground, its dark word). */
export const SCORE_BAND_COLOR: Record<ScoreBand, string> = {
  low: "bg-red-100 text-red-800",
  mid: "bg-amber-100 text-amber-800",
  good: "bg-emerald-100 text-emerald-800",
  top: "bg-brand-100 text-brand-800",
};

/**
 * The one thing to do next: the point with the most cells still open
 * (what is out of time or above a ceiling first, then the matrix's own
 * order), and where the first of them is acted on. Null when all is in order.
 */
export function scoreTip(score: ScoreResult): { criterion: ScoreCriterion; open: number; href: string } | null {
  let best: { criterion: ScoreCriterion; open: number; late: number; row: ScoreRow } | null = null;
  for (const criterion of SCORE_CRITERIA) {
    let open = 0;
    let late = 0;
    let first: ScoreRow | null = null;
    for (const row of score.rows) {
      const state = row.cells[criterion].state;
      if (state !== "todo" && state !== "late") continue;
      open += 1;
      if (state === "late") late += 1;
      if (!first || (state === "late" && first.cells[criterion].state !== "late")) first = row;
    }
    if (!first) continue;
    if (!best || late > best.late || (late === best.late && open > best.open)) best = { criterion, open, late, row: first };
  }
  return best ? { criterion: best.criterion, open: best.open, href: scoreHref(best.criterion, best.row) } : null;
}
