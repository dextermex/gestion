/**
 * The file's score: for each property, what the records allow to show, a
 * criterion at a time. It measures the file a desk keeps, never the desk
 * against others, and it is no legal opinion: a cell is "in order" when the
 * record that shows it exists and is in date.
 *
 * Pure. Every legal figure comes from `legal_params` (the guarantee's cap by
 * the day the lease started, the energy passport's validity) or from an
 * engine that reads it (the rent ceiling on the capital invested).
 */
import type { ISODate } from "@/domain/dates";
import { diffDays } from "@/domain/dates";
import { cpeExpiryDeadline } from "@/domain/compliance/deadlines";
import { checkRentCeiling, computeCapitalInvesti, type CapitalComponent } from "@/domain/indexation/engine";
import { getParamValue } from "@/domain/legal/params";

/** The columns of the matrix, in reading order: the tenancy first, then the building. */
export const SCORE_CRITERIA = ["lease", "deposit", "edl", "rent_ceiling", "cpe", "insurance", "smoke"] as const;
export type ScoreCriterion = (typeof SCORE_CRITERIA)[number];

/**
 * ok: in order. soon: in order, and a date falls within the notice window.
 * todo: a record is missing. late: out of date, or over a legal cap.
 * na: the criterion does not apply (no running tenancy, a commercial lease).
 */
export type ScoreState = "ok" | "soon" | "todo" | "late" | "na";

/** Why a cell reads as it does: a stable code, worded by the dictionary. */
export type ScoreReason =
  | "in_order"
  | "no_tenancy"
  | "contract_missing"
  | "no_guarantee"
  | "guarantee_not_received"
  | "guarantee_above_cap"
  | "entry_edl_missing"
  | "commercial"
  | "capital_missing"
  | "above_ceiling"
  | "cpe_missing"
  | "cpe_expiring"
  | "cpe_expired"
  | "policy_missing"
  | "policy_expiring"
  | "policy_expired"
  | "smoke_unconfirmed";

export interface ScoreCell {
  state: ScoreState;
  reason: ScoreReason;
  /** The date the reason turns on (an expiry), when it has one. */
  date?: ISODate;
  /** The lease the cell points at, when one of several is the one to open. */
  leaseId?: string;
}

export interface ScoreLease {
  id: string;
  unitId: string;
  type: "residential" | "commercial";
  status: "draft" | "active" | "notice" | "ended";
  startDate: ISODate;
  rentCents: number;
  depositMonths: number;
  colocation: boolean;
  capitalComponents: CapitalComponent[];
  /** A lease contract sits in the register for this tenancy (produced here or uploaded). */
  hasContract: boolean;
}

export interface ScoreInput {
  properties: Array<{ id: string; name: string; cpeIssuedOn: string; smokeDetectorsConfirmed: boolean }>;
  units: Array<{ id: string; propertyId: string }>;
  leases: ScoreLease[];
  deposits: Array<{ leaseId: string; status: string }>;
  edls: Array<{ leaseId: string; kind: string; status: string }>;
  insurances: Array<{ propertyId: string | null; kind: string; expiresOn: string | null }>;
}

export interface ScoreRow {
  propertyId: string;
  name: string;
  cells: Record<ScoreCriterion, ScoreCell>;
  /** Cells in order, of those that apply. */
  ok: number;
  applicable: number;
  late: number;
  todo: number;
}

export interface ScoreResult {
  /** 0 to 100, or null when nothing applies yet. */
  score: number | null;
  ok: number;
  applicable: number;
  /** Cells to act on: missing or out of date. */
  open: number;
  late: number;
  /** In order today, with a date inside the notice window. */
  soon: number;
  byCriterion: Record<ScoreCriterion, { ok: number; applicable: number }>;
  /** Every property, the one with the most to act on first. */
  rows: ScoreRow[];
}

/** Days before an expiry from which a cell says so. */
export const SCORE_NOTICE_DAYS = 60;

/** The policies that cover a building as its owner holds it. */
const BUILDING_POLICIES = new Set(["building", "pno"]);

const RANK: Record<ScoreState, number> = { late: 4, todo: 3, soon: 2, ok: 1, na: 0 };
/** Of several tenancies, the cell that most needs reading. */
function worst(cells: ScoreCell[]): ScoreCell {
  return cells.reduce((a, b) => (RANK[b.state] > RANK[a.state] ? b : a));
}

function leaseCell(l: ScoreLease): ScoreCell {
  return l.hasContract ? { state: "ok", reason: "in_order" } : { state: "todo", reason: "contract_missing", leaseId: l.id };
}

function depositCell(l: ScoreLease, statusByLease: Map<string, string>): ScoreCell {
  const cap = getParamValue(l.type === "commercial" ? "commercial.deposit_max_months" : "residential.deposit_max_months", l.startDate);
  if (l.depositMonths > cap) return { state: "late", reason: "guarantee_above_cap", leaseId: l.id };
  if (l.depositMonths <= 0) return { state: "ok", reason: "no_guarantee" };
  const status = statusByLease.get(l.id);
  if (!status || status === "pending") return { state: "todo", reason: "guarantee_not_received", leaseId: l.id };
  return { state: "ok", reason: "in_order" };
}

function edlCell(l: ScoreLease, entryDone: Set<string>): ScoreCell {
  return entryDone.has(l.id) ? { state: "ok", reason: "in_order" } : { state: "todo", reason: "entry_edl_missing", leaseId: l.id };
}

function ceilingCell(l: ScoreLease, asOf: ISODate): ScoreCell {
  if (l.type !== "residential") return { state: "na", reason: "commercial" };
  if (l.capitalComponents.length === 0) return { state: "todo", reason: "capital_missing", leaseId: l.id };
  const capital = computeCapitalInvesti(l.capitalComponents, asOf);
  const check = checkRentCeiling(l.rentCents, capital, l.colocation ? { colocationCombinedRents: l.rentCents } : {});
  return check.compliant ? { state: "ok", reason: "in_order" } : { state: "late", reason: "above_ceiling", leaseId: l.id };
}

function cpeCell(issuedOn: string, name: string, asOf: ISODate): ScoreCell {
  if (!issuedOn) return { state: "todo", reason: "cpe_missing" };
  const due = cpeExpiryDeadline(name, issuedOn).dueAt;
  const days = diffDays(asOf, due);
  if (days < 0) return { state: "late", reason: "cpe_expired", date: due };
  if (days <= SCORE_NOTICE_DAYS) return { state: "soon", reason: "cpe_expiring", date: due };
  return { state: "ok", reason: "in_order", date: due };
}

function insuranceCell(policies: Array<{ expiresOn: string | null }>, asOf: ISODate): ScoreCell {
  if (policies.length === 0) return { state: "todo", reason: "policy_missing" };
  // A policy with no end date runs until it is ended; otherwise the latest end is the cover's.
  if (policies.some((p) => !p.expiresOn)) return { state: "ok", reason: "in_order" };
  const latest = policies.map((p) => p.expiresOn as string).sort().at(-1) as string;
  const days = diffDays(asOf, latest);
  if (days < 0) return { state: "late", reason: "policy_expired", date: latest };
  if (days <= SCORE_NOTICE_DAYS) return { state: "soon", reason: "policy_expiring", date: latest };
  return { state: "ok", reason: "in_order", date: latest };
}

const NO_TENANCY: ScoreCell = { state: "na", reason: "no_tenancy" };

export function complianceScore(input: ScoreInput, asOf: ISODate): ScoreResult {
  const propertyOfUnit = new Map(input.units.map((u) => [u.id, u.propertyId]));
  const running = new Map<string, ScoreLease[]>();
  for (const l of input.leases) {
    if (l.status !== "active" && l.status !== "notice") continue;
    const propertyId = propertyOfUnit.get(l.unitId);
    if (!propertyId) continue;
    running.set(propertyId, [...(running.get(propertyId) ?? []), l]);
  }
  const depositStatus = new Map(input.deposits.map((x) => [x.leaseId, x.status]));
  const entryDone = new Set(input.edls.filter((e) => e.kind === "entry" && (e.status === "signed" || e.status === "sealed")).map((e) => e.leaseId));
  const policies = new Map<string, Array<{ expiresOn: string | null }>>();
  for (const p of input.insurances) {
    if (!p.propertyId || !BUILDING_POLICIES.has(p.kind)) continue;
    policies.set(p.propertyId, [...(policies.get(p.propertyId) ?? []), { expiresOn: p.expiresOn || null }]);
  }

  const byCriterion = Object.fromEntries(SCORE_CRITERIA.map((c) => [c, { ok: 0, applicable: 0 }])) as ScoreResult["byCriterion"];
  const rows: ScoreRow[] = input.properties.map((p) => {
    const leases = running.get(p.id) ?? [];
    const perLease = (cell: (l: ScoreLease) => ScoreCell): ScoreCell => (leases.length === 0 ? NO_TENANCY : worst(leases.map(cell)));
    const cells: Record<ScoreCriterion, ScoreCell> = {
      lease: perLease(leaseCell),
      deposit: perLease((l) => depositCell(l, depositStatus)),
      edl: perLease((l) => edlCell(l, entryDone)),
      rent_ceiling: perLease((l) => ceilingCell(l, asOf)),
      cpe: cpeCell(p.cpeIssuedOn, p.name, asOf),
      insurance: insuranceCell(policies.get(p.id) ?? [], asOf),
      smoke: p.smokeDetectorsConfirmed ? { state: "ok", reason: "in_order" } : { state: "todo", reason: "smoke_unconfirmed" },
    };
    const row: ScoreRow = { propertyId: p.id, name: p.name, cells, ok: 0, applicable: 0, late: 0, todo: 0 };
    for (const c of SCORE_CRITERIA) {
      const state = cells[c].state;
      if (state === "na") continue;
      row.applicable += 1;
      byCriterion[c].applicable += 1;
      if (state === "ok" || state === "soon") {
        row.ok += 1;
        byCriterion[c].ok += 1;
      } else if (state === "late") row.late += 1;
      else row.todo += 1;
    }
    return row;
  });

  rows.sort((a, b) => b.late - a.late || b.todo - a.todo || a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" }));
  const ok = rows.reduce((n, r) => n + r.ok, 0);
  const applicable = rows.reduce((n, r) => n + r.applicable, 0);
  const late = rows.reduce((n, r) => n + r.late, 0);
  const todo = rows.reduce((n, r) => n + r.todo, 0);
  const soon = rows.reduce((n, r) => n + SCORE_CRITERIA.filter((c) => r.cells[c].state === "soon").length, 0);
  return { score: applicable === 0 ? null : Math.round((ok / applicable) * 100), ok, applicable, open: late + todo, late, soon, byCriterion, rows };
}
