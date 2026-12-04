import type { DemoUnit, UnitKind } from "@/lib/demo/data";
import type { PropertyCard } from "@/lib/gestion/portfolio";

/**
 * What a building's page says about itself, derived from its lots and
 * nothing else: how many lots, how many are let, the occupancy rate, what
 * the month brings in, how many rents are late. The page formats; it never
 * types a figure in.
 */
export interface BuildingStats {
  /** Every lot of the building, annexes included. */
  lots: number;
  /** Lots that can carry a lease of their own. */
  lettable: number;
  occupied: number;
  vacant: number;
  /** occupied / lettable, or null when nothing here can be let. */
  occupancyRate: number | null;
  monthlyCents: number;
  /** This month's rents that are late, over let lots. */
  late: number;
  /** This month's rents that arrived in part. */
  partial: number;
}

export function buildingStats(card: PropertyCard): BuildingStats {
  const lettable = card.lots.length;
  return {
    lots: lettable + card.annexes.length,
    lettable,
    occupied: card.occupied,
    vacant: card.vacant,
    occupancyRate: lettable === 0 ? null : card.occupied / lettable,
    monthlyCents: card.monthlyCents,
    late: card.mix.late ?? 0,
    partial: card.mix.partial ?? 0,
  };
}

/** The four families the Lots tab filters by. */
export type LotFamily = "apartments" | "commercial" | "parking" | "other";

export function lotFamilyOf(unit: Pick<DemoUnit, "kind">): LotFamily {
  switch (unit.kind) {
    case "dwelling":
      return "apartments";
    case "commercial":
    case "office":
      return "commercial";
    case "parking":
      return "parking";
    default:
      return "other";
  }
}

/** How many lots each family holds, annexes included. */
export function lotFamilyCounts(card: PropertyCard): Record<LotFamily, number> {
  const counts: Record<LotFamily, number> = { apartments: 0, commercial: 0, parking: 0, other: 0 };
  for (const line of card.lots) counts[lotFamilyOf(line.unit)] += 1;
  for (const unit of card.annexes) counts[lotFamilyOf(unit)] += 1;
  return counts;
}

/** How many lots of each kind, in the order a sentence lists them. */
export function unitComposition(card: PropertyCard): Array<{ kind: UnitKind; n: number }> {
  const order: UnitKind[] = ["dwelling", "commercial", "office", "parking", "cellar", "other"];
  const counts = new Map<UnitKind, number>();
  for (const unit of [...card.lots.map((l) => l.unit), ...card.annexes]) counts.set(unit.kind, (counts.get(unit.kind) ?? 0) + 1);
  return order.filter((k) => (counts.get(k) ?? 0) > 0).map((k) => ({ kind: k, n: counts.get(k)! }));
}

/**
 * Where a floor stands in a building, read from what was typed: "3", "3e",
 * "Étage 3" are the third, "RDC" and "0" the ground, "-1" a basement. A lot
 * with no floor, or with a word that names none, sorts under every floor.
 */
export const NO_FLOOR = -1000;
export function floorRank(floor: string | null | undefined): number {
  const f = (floor ?? "").trim().toLowerCase();
  if (f === "" || f === "—") return NO_FLOOR;
  if (/^(rdc|rez|eg|ground|0)/.test(f)) return 0;
  const m = f.match(/-?\d+/);
  return m ? Number(m[0]) : NO_FLOOR + 1;
}

/** The lots of a building in the order the grid shows them: by floor from the top, then by label. */
export function sortedUnits(card: PropertyCard): DemoUnit[] {
  return [...card.lots.map((l) => l.unit), ...card.annexes].sort((a, b) => floorRank(b.floor) - floorRank(a.floor) || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/** The lot before and the lot after, in the grid's order, so a manager walks a building lot by lot without returning to the list. */
export function lotNeighbours(card: PropertyCard, unitId: string): { index: number; total: number; previous: DemoUnit | null; next: DemoUnit | null } | null {
  const units = sortedUnits(card);
  const index = units.findIndex((u) => u.id === unitId);
  if (index < 0) return null;
  return { index, total: units.length, previous: units[index - 1] ?? null, next: units[index + 1] ?? null };
}

/** What a lot is doing today, the one question the Lots tab filters by. */
export type LotState = "let" | "behind" | "vacant" | "draft" | "annex";

/** The figures a set of lots adds up to: what the grid says above the lots it shows, and above each floor. */
export interface LotTotals {
  lots: number;
  lettable: number;
  let: number;
  vacant: number;
  areaSqm: number;
  monthlyCents: number;
  owedCents: number;
}

export function lotTotals(lots: ReadonlyArray<{ state: LotState; areaSqm: number; monthlyCents: number; owedCents: number }>): LotTotals {
  const t: LotTotals = { lots: 0, lettable: 0, let: 0, vacant: 0, areaSqm: 0, monthlyCents: 0, owedCents: 0 };
  for (const l of lots) {
    t.lots += 1;
    if (l.state !== "annex") t.lettable += 1;
    if (l.state === "let" || l.state === "behind") t.let += 1;
    if (l.state === "vacant" || l.state === "draft") t.vacant += 1;
    t.areaSqm += l.areaSqm;
    t.monthlyCents += l.monthlyCents;
    t.owedCents += l.owedCents;
  }
  // Areas are entered to two decimals: the sum is said to the same precision, never as a float's tail.
  t.areaSqm = Math.round(t.areaSqm * 100) / 100;
  return t;
}
