/**
 * Lots written as a series: a building of forty flats is described once
 * ("Apt", floors 1 to 8, five per floor), not typed forty times. Pure: the
 * wizard, the "add a lot" dialog and the routes read the same rules, and the
 * tests read them too.
 *
 * Two ways of numbering. By floor, a lot is named after its floor and its
 * place on it ("Apt 3.02"), and carries that floor. In a row, lots are
 * numbered one after the other ("Parking 14") and carry the one floor given,
 * if any.
 */

/** The most lots one request may create, on a new property or an existing one. Above, the request is refused in words. */
export const MAX_LOTS_PER_REQUEST = 500;
/** Floors a series may span, basements included. */
export const FLOOR_MIN = -9;
export const FLOOR_MAX = 99;
/** Lots on one floor of a series. */
export const PER_FLOOR_MAX = 99;

export const LOT_KINDS = ["dwelling", "commercial", "office", "parking", "cellar", "other"] as const;
export type LotKind = (typeof LOT_KINDS)[number];

export interface SeriesSpec {
  /** What comes before the number: "Apt", "Parking", or nothing. */
  prefix: string;
  kind: LotKind;
  /** Numbered by floor ("3.02") or in a row ("14"). */
  byFloor: boolean;
  floorFrom: number;
  floorTo: number;
  perFloor: number;
  /** In a row: the first number and how many. */
  start: number;
  count: number;
  /** In a row: the floor every lot of the series is on, as typed; "" when not said. */
  floor: string;
  /** The area every lot of the series starts with, as typed; "" when not said. */
  areaSqm: string;
}

export interface SeriesLot {
  label: string;
  kind: LotKind;
  floor: string;
  areaSqm: string;
}

const whole = (n: number, min: number, max: number): number => (Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : min);

/** How many lots the series describes, before any limit is applied: what the form tells the person as they type. */
export function seriesCount(spec: SeriesSpec): number {
  if (!spec.byFloor) return whole(spec.count, 0, 100000);
  const from = whole(spec.floorFrom, FLOOR_MIN, FLOOR_MAX);
  const to = whole(spec.floorTo, FLOOR_MIN, FLOOR_MAX);
  return (Math.abs(to - from) + 1) * whole(spec.perFloor, 0, PER_FLOOR_MAX);
}

/**
 * The lots of the series, in the order they are numbered, never more than
 * `limit`. Floors run from the lower to the higher whichever way they were
 * typed.
 */
export function lotSeries(spec: SeriesSpec, limit: number = MAX_LOTS_PER_REQUEST): SeriesLot[] {
  const prefix = spec.prefix.trim().slice(0, 40);
  const name = (number: string): string => (prefix ? `${prefix} ${number}` : number);
  const areaSqm = spec.areaSqm.trim();
  const lots: SeriesLot[] = [];
  if (!spec.byFloor) {
    const start = whole(spec.start, 0, 99999);
    const count = whole(spec.count, 0, 100000);
    for (let i = 0; i < count && lots.length < limit; i++) {
      lots.push({ label: name(String(start + i)), kind: spec.kind, floor: spec.floor.trim().slice(0, 20), areaSqm });
    }
    return lots;
  }
  const a = whole(spec.floorFrom, FLOOR_MIN, FLOOR_MAX);
  const b = whole(spec.floorTo, FLOOR_MIN, FLOOR_MAX);
  const perFloor = whole(spec.perFloor, 0, PER_FLOOR_MAX);
  for (let floor = Math.min(a, b); floor <= Math.max(a, b); floor++) {
    for (let i = 1; i <= perFloor; i++) {
      if (lots.length >= limit) return lots;
      lots.push({ label: name(`${floor}.${String(i).padStart(2, "0")}`), kind: spec.kind, floor: String(floor), areaSqm });
    }
  }
  return lots;
}

/** A lot's name as two lots are compared: no case, no outer spaces. The routes and the forms agree on it. */
export function lotNameKey(label: string): string {
  return label.trim().toLocaleLowerCase("fr");
}

/**
 * The lots of a series that can be added beside the names already there, and
 * how many were left out because their name is taken (in the building or
 * earlier in the same list).
 */
export function withoutTaken<T extends { label: string }>(lots: readonly T[], taken: Iterable<string>): { fresh: T[]; skipped: number } {
  const seen = new Set<string>();
  for (const label of taken) seen.add(lotNameKey(label));
  const fresh: T[] = [];
  let skipped = 0;
  for (const lot of lots) {
    const key = lotNameKey(lot.label);
    if (key === "" || seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    fresh.push(lot);
  }
  return { fresh, skipped };
}

/** The series as the form holds it: what was typed, field by field. */
export interface SeriesDraft {
  prefix: string;
  kind: LotKind;
  byFloor: boolean;
  floorFrom: string;
  floorTo: string;
  perFloor: string;
  start: string;
  count: string;
  floor: string;
  areaSqm: string;
}

export const EMPTY_SERIES: SeriesDraft = { prefix: "", kind: "dwelling", byFloor: true, floorFrom: "", floorTo: "", perFloor: "", start: "1", count: "", floor: "", areaSqm: "" };

const typed = (v: string): number => (/^-?\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : NaN);

/** The series the form describes, or null while a number it needs is missing or is not one. */
export function specOf(draft: SeriesDraft): SeriesSpec | null {
  const base = { prefix: draft.prefix, kind: draft.kind, floor: draft.floor, areaSqm: draft.areaSqm };
  if (draft.byFloor) {
    const floorFrom = typed(draft.floorFrom);
    // One floor: the second field may stay empty.
    const floorTo = draft.floorTo.trim() === "" ? floorFrom : typed(draft.floorTo);
    const perFloor = typed(draft.perFloor);
    if (![floorFrom, floorTo, perFloor].every(Number.isFinite) || perFloor < 1) return null;
    if (floorFrom < FLOOR_MIN || floorFrom > FLOOR_MAX || floorTo < FLOOR_MIN || floorTo > FLOOR_MAX || perFloor > PER_FLOOR_MAX) return null;
    return { ...base, byFloor: true, floorFrom, floorTo, perFloor, start: 1, count: 0 };
  }
  const start = typed(draft.start);
  const count = typed(draft.count);
  if (!Number.isFinite(start) || !Number.isFinite(count) || start < 0 || count < 1) return null;
  return { ...base, byFloor: false, floorFrom: 0, floorTo: 0, perFloor: 0, start, count };
}
