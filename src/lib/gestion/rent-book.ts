import type { DemoData } from "@/lib/demo";
import type { DemoLease, DemoProperty, DemoRentPeriod, DemoUnit } from "@/lib/demo/data";
import { addMonths, diffDays } from "@/domain/dates";
import { effectiveLeaseStatus, isOverdue } from "@/lib/gestion/ledger";
import { isLettable, kindOf, propertyCover, unitCover, type PropertyKind } from "@/lib/gestion/portfolio";
import type { Cover } from "@/lib/gestion/cover";

/**
 * Loyers, read by rental unit.
 *
 * The rent screen used to be a calendar: a month, and under it whoever owed
 * something that month. An owner thinks the other way round: which flat is
 * behind, by how much, since when. This is that reading. Every lot that has
 * a tenancy in force, or a former one that still owes, appears once, with
 * its months under it, newest first, every tenancy of the lot together.
 *
 * It only derives. The figures are the ledger's: a month's expected amount is
 * its period's total, what was collected is what the allocations put on it
 * (paid-ness is never a flag), and "behind" is the ledger's own line
 * (`isOverdue`): unpaid past its due date. What is open but not yet due is
 * never added to what is behind; the two are kept apart all the way to the
 * screen, which colours them differently.
 */

/** A month as an owner reads it: paid, part-paid, unpaid past its due date, not yet due, or written off. */
export type MonthState = "paid" | "partial" | "late" | "upcoming" | "written_off";

/** A lot's line, from the worst of its months: unpaid and late, part-paid, open but not yet due, or nothing owed. */
export type BookState = "late" | "partial" | "upcoming" | "paid";

/** The list's views, as the address names them: what is behind, what is to come, what is settled. */
export type BookView = "retard" | "avenir" | "payes";

export interface RentMonth {
  /** The rent period's id. */
  id: string;
  leaseId: string;
  /** YYYY-MM */
  period: string;
  dueDate: string;
  expectedCents: number;
  collectedCents: number;
  /** What is left of it; nothing on a month written off. */
  openCents: number;
  state: MonthState;
  /** Something of it is unpaid past its due date (the ledger's line). */
  overdue: boolean;
  /** Days past its due date while something is unpaid; 0 otherwise. */
  daysLate: number;
  /** Before the month the screen stands in, that month, or a month ahead (listed only once money sits on it). */
  when: "past" | "current" | "future";
}

export interface Tenancy {
  lease: DemoLease;
  tenantNames: string[];
  /** In force today: active, or on notice until its departure date. */
  live: boolean;
  /** Newest first. */
  months: RentMonth[];
  overdueCents: number;
  /** Open, not yet due, in the months up to the current one. */
  dueSoonCents: number;
}

export interface UnitBook {
  /** The lot's id: the key the address selects it by. */
  key: string;
  unit: DemoUnit;
  property: DemoProperty;
  /** "Apt 2A · Résidence Beaulieu"; a property let as one lot is named by itself. */
  title: string;
  /** The lot's photograph, else the property's; null for the drawn placeholder. */
  photoUrl: string | null;
  /** The same photograph at card size. */
  photoThumbUrl: string | null;
  /** What the placeholder draws when there is no photograph. */
  kind: PropertyKind;
  /** The drawing itself: the property's, or the lot's own inside a building. */
  cover: Cover;
  /** The tenancy the line speaks for: the one in force, else the last one that still owes. */
  lease: DemoLease;
  tenantNames: string[];
  /** False when the line is a former tenancy that still owes (the lot is vacant or relet since). */
  live: boolean;
  /** What the tenancy is asked each month: this month's total once the ledger opened it, else rent plus charges. */
  monthlyCents: number;
  /** The tenancy's month the screen stands in, once the ledger opened it. */
  current: RentMonth | null;
  /** Unpaid past its due date, every month and every tenancy of the lot together. */
  overdueCents: number;
  /** Open but not yet due, in the months up to the current one. */
  dueSoonCents: number;
  /** Everything left to pay up to this month: behind plus not yet due. */
  owedCents: number;
  /** Of what is owed, the part former tenancies of the lot owe. */
  formerOwedCents: number;
  /** The months with something behind, oldest first, as YYYY-MM. */
  lateMonths: string[];
  state: BookState;
  /** Every tenancy of the lot, the line's own first, then the others newest first. */
  tenancies: Tenancy[];
  /** Received above what was due and not yet on a month, for the line's tenancy. */
  creditCents: number;
  /** The day a tenancy signed ahead begins, while the ledger has no month of it yet; null once it runs. */
  startsOn: string | null;
}

const RANK: Record<BookState, number> = { late: 0, partial: 1, upcoming: 2, paid: 3 };
const MONTH_RANK: Record<MonthState, number> = { late: 0, partial: 1, upcoming: 2, paid: 3, written_off: 4 };

/** A month's state, from its figures and today's date. */
export function monthState(rp: Pick<DemoRentPeriod, "status" | "dueDate" | "totalCents" | "allocatedCents">, today: string): MonthState {
  if (rp.status === "written_off") return "written_off";
  if (rp.allocatedCents >= rp.totalCents) return "paid";
  if (rp.allocatedCents > 0) return "partial";
  return rp.dueDate < today ? "late" : "upcoming";
}

function rentMonth(rp: DemoRentPeriod, today: string, liveMonth: string): RentMonth {
  const state = monthState(rp, today);
  const overdue = isOverdue(rp, today);
  return {
    id: rp.id,
    leaseId: rp.leaseId,
    period: rp.period,
    dueDate: rp.dueDate,
    expectedCents: rp.totalCents,
    collectedCents: Math.min(rp.allocatedCents, rp.totalCents),
    openCents: state === "written_off" ? 0 : Math.max(0, rp.totalCents - rp.allocatedCents),
    state,
    overdue,
    daysLate: overdue ? Math.max(0, diffDays(rp.dueDate, today)) : 0,
    when: rp.period < liveMonth ? "past" : rp.period === liveMonth ? "current" : "future",
  };
}

/** Which list a lot belongs to: behind, to come, or settled. */
export function bookView(b: Pick<UnitBook, "overdueCents" | "owedCents" | "startsOn">): BookView {
  return b.overdueCents > 0 ? "retard" : b.owedCents > 0 || b.startsOn ? "avenir" : "payes";
}

/** The address's view, the older names included ("impayes" was the list of what is behind). */
export function parseView(raw: string | undefined): BookView | undefined {
  if (raw === "retard" || raw === "impayes") return "retard";
  if (raw === "avenir") return "avenir";
  if (raw === "payes") return "payes";
  return undefined;
}

/**
 * Every lot with something to collect, worst first: behind before part-paid,
 * part-paid before what is to come, settled last; the largest debt leading
 * each, then the lots in their natural order ("Apt 2A" before "Apt 10A").
 */
export function buildRentBook(demo: Pick<DemoData, "TODAY" | "LEASES" | "UNITS" | "PROPERTIES" | "RENT_PERIODS" | "LEASE_CREDITS" | "leaseTenantNames" | "leaseUnitLabel">): UnitBook[] {
  const today = demo.TODAY;
  const liveMonth = today.slice(0, 7);
  const periodsByLease = new Map<string, DemoRentPeriod[]>();
  for (const rp of demo.RENT_PERIODS) {
    const list = periodsByLease.get(rp.leaseId);
    if (list) list.push(rp);
    else periodsByLease.set(rp.leaseId, [rp]);
  }
  const leasesByUnit = new Map<string, DemoLease[]>();
  for (const l of demo.LEASES) {
    if (l.status === "draft") continue;
    const list = leasesByUnit.get(l.unitId);
    if (list) list.push(l);
    else leasesByUnit.set(l.unitId, [l]);
  }
  const unitById = new Map(demo.UNITS.map((u) => [u.id, u]));
  const propertyById = new Map(demo.PROPERTIES.map((p) => [p.id, p]));
  const lettableCount = new Map<string, number>();
  const unitsOf = new Map<string, DemoUnit[]>();
  for (const u of demo.UNITS) {
    if (isLettable(u)) lettableCount.set(u.propertyId, (lettableCount.get(u.propertyId) ?? 0) + 1);
    const list = unitsOf.get(u.propertyId);
    if (list) list.push(u);
    else unitsOf.set(u.propertyId, [u]);
  }
  // One drawing per property, worked out once; a lot in a building of several lots carries its own.
  const coverOfProperty = new Map<string, Cover>();
  const coverFor = (property: DemoProperty, unit: DemoUnit): Cover => {
    let cover = coverOfProperty.get(property.id);
    if (!cover) {
      cover = propertyCover(property, unitsOf.get(property.id) ?? [unit]);
      coverOfProperty.set(property.id, cover);
    }
    return (lettableCount.get(property.id) ?? 0) <= 1 ? cover : unitCover(cover, unit);
  };

  const books: UnitBook[] = [];
  for (const [unitId, leases] of leasesByUnit) {
    const knownUnit = unitById.get(unitId);
    const knownProperty = knownUnit ? propertyById.get(knownUnit.propertyId) : undefined;
    // A lot or a property the read did not bring back (a table that failed) still has its rents:
    // the line is named from the lease, as the tenancy's own label says, rather than dropped.
    const named = !knownUnit || !knownProperty ? demo.leaseUnitLabel(leases[0]) : "";
    const unit = knownUnit ?? ({ id: unitId, propertyId: "", label: named, kind: "dwelling", floor: "", areaSqm: 0, rooms: 0, furnished: false } as DemoUnit);
    const property = knownProperty ?? ({ id: "", name: named, address: "", isCopropriete: false, photoUrl: null } as unknown as DemoProperty);
    const tenancies: Tenancy[] = leases.map((lease) => {
      const status = effectiveLeaseStatus(lease.status, lease.endDate, today);
      const months = (periodsByLease.get(lease.id) ?? [])
        .map((rp) => rentMonth(rp, today, liveMonth))
        // A month ahead is listed once money sits on it: a tenant who paid early sees it counted.
        .filter((m) => m.when !== "future" || m.collectedCents > 0)
        .sort((a, b) => b.period.localeCompare(a.period));
      return {
        lease,
        tenantNames: demo.leaseTenantNames(lease),
        live: status === "active" || status === "notice",
        months,
        overdueCents: months.filter((m) => m.overdue).reduce((a, m) => a + m.openCents, 0),
        dueSoonCents: months.filter((m) => !m.overdue && m.when !== "future").reduce((a, m) => a + m.openCents, 0),
      };
    });
    const owing = (t: Tenancy) => t.overdueCents + t.dueSoonCents > 0;
    const newest = (a: Tenancy, b: Tenancy) => b.lease.startDate.localeCompare(a.lease.startDate) || b.lease.seq - a.lease.seq;
    const own = tenancies.filter((t) => t.live).sort(newest)[0] ?? tenancies.filter(owing).sort(newest)[0];
    // A lot with nobody in it and nothing owed has no rent to follow: it lives on Biens.
    if (!own) continue;
    const ordered = [own, ...tenancies.filter((t) => t !== own).sort(newest)];
    const all = ordered.flatMap((t) => t.months.filter((m) => m.when !== "future"));
    const overdueCents = ordered.reduce((a, t) => a + t.overdueCents, 0);
    const dueSoonCents = ordered.reduce((a, t) => a + t.dueSoonCents, 0);
    const current = own.months.find((m) => m.when === "current") ?? null;
    // A tenancy signed ahead has no month yet: its first rent is to come, it is not "paid".
    const startsOn = own.live && own.months.length === 0 && own.lease.startDate > today ? own.lease.startDate : null;
    const state: BookState = all.some((m) => m.state === "late")
      ? "late"
      : all.some((m) => m.state === "partial" && m.openCents > 0)
        ? "partial"
        : overdueCents + dueSoonCents > 0 || startsOn
          ? "upcoming"
          : "paid";
    books.push({
      key: unit.id,
      unit,
      property,
      title: named || ((lettableCount.get(property.id) ?? 0) <= 1 ? property.name : `${unit.label} · ${property.name}`),
      photoUrl: unit.photoUrl ? unit.photoUrl : (property.photoUrl ?? null),
      photoThumbUrl: (unit.photoUrl ? unit.photoThumbUrl : property.photoThumbUrl) ?? null,
      kind: kindOf(property, unitsOf.get(property.id) ?? [unit]),
      cover: coverFor(property, unit),
      lease: own.lease,
      tenantNames: own.tenantNames,
      live: own.live,
      monthlyCents: current?.expectedCents ?? own.lease.rentCents + own.lease.chargesCents,
      current,
      overdueCents,
      dueSoonCents,
      owedCents: overdueCents + dueSoonCents,
      formerOwedCents: ordered.slice(1).reduce((a, t) => a + t.overdueCents + t.dueSoonCents, 0),
      lateMonths: [...new Set(all.filter((m) => m.overdue).map((m) => m.period))].sort(),
      state,
      tenancies: ordered,
      creditCents: Math.max(0, demo.LEASE_CREDITS[own.lease.id] ?? 0),
      startsOn,
    });
  }
  return books.sort(byUrgency);
}

const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

function byUrgency(a: UnitBook, b: UnitBook): number {
  return RANK[a.state] - RANK[b.state] || b.overdueCents - a.overdueCents || b.owedCents - a.owedCents || collator.compare(a.title, b.title);
}

/** One lot's month, whichever of its tenancies it belongs to. */
export function monthOf(book: UnitBook, period: string): { tenancy: Tenancy; month: RentMonth } | null {
  for (const tenancy of book.tenancies) {
    const month = tenancy.months.find((m) => m.period === period);
    if (month) return { tenancy, month };
  }
  return null;
}

/** The lot and the month a rent period belongs to (the address `?ouvrir=` names a period). */
export function findPeriod(books: readonly UnitBook[], periodId: string): { book: UnitBook; month: RentMonth } | null {
  for (const book of books) {
    for (const t of book.tenancies) {
      const month = t.months.find((m) => m.id === periodId);
      if (month) return { book, month };
    }
  }
  return null;
}

/** A lot's line in one month, for the optional month view: that month's figures, worst first. */
export interface MonthLine {
  book: UnitBook;
  tenancy: Tenancy;
  month: RentMonth;
}

export function monthLines(books: readonly UnitBook[], period: string): MonthLine[] {
  const out: MonthLine[] = [];
  for (const book of books) {
    const hit = monthOf(book, period);
    if (hit) out.push({ book, ...hit });
  }
  return out.sort(
    (a, b) => MONTH_RANK[a.month.state] - MONTH_RANK[b.month.state] || (b.month.overdue ? b.month.openCents : 0) - (a.month.overdue ? a.month.openCents : 0) || b.month.openCents - a.month.openCents || collator.compare(a.book.title, b.book.title),
  );
}

/** Which list a month belongs to, by the same three views. */
export function monthView(m: Pick<RentMonth, "overdue" | "openCents">): BookView {
  return m.overdue ? "retard" : m.openCents > 0 ? "avenir" : "payes";
}

/**
 * The page's three figures. Without a month: what is behind (every month,
 * every lot) and on how many lots, what is still to come this month, and the
 * live month's collection. With a month: the same three for that month only.
 * The collection reads every period of the month, a former tenancy's
 * included, as the rent screen always has.
 */
export interface BookSummary {
  overdueCents: number;
  booksBehind: number;
  dueSoonCents: number;
  /** The month the collection figures are for (YYYY-MM). */
  month: string;
  expectedCents: number;
  collectedCents: number;
}

export function bookSummary(books: readonly UnitBook[], periods: readonly DemoRentPeriod[], today: string, month: string | null): BookSummary {
  const liveMonth = today.slice(0, 7);
  const at = month ?? liveMonth;
  const ofMonth = periods.filter((rp) => rp.period === at && rp.status !== "written_off");
  const collection = {
    month: at,
    expectedCents: ofMonth.reduce((a, rp) => a + rp.totalCents, 0),
    collectedCents: ofMonth.reduce((a, rp) => a + Math.min(rp.allocatedCents, rp.totalCents), 0),
  };
  if (month) {
    const lines = monthLines(books, month);
    return {
      overdueCents: lines.filter((l) => l.month.overdue).reduce((a, l) => a + l.month.openCents, 0),
      booksBehind: lines.filter((l) => l.month.overdue).length,
      dueSoonCents: lines.filter((l) => !l.month.overdue).reduce((a, l) => a + l.month.openCents, 0),
      ...collection,
    };
  }
  return {
    overdueCents: books.reduce((a, b) => a + b.overdueCents, 0),
    booksBehind: books.filter((b) => b.overdueCents > 0).length,
    dueSoonCents: books.reduce((a, b) => a + b.dueSoonCents, 0),
    ...collection,
  };
}

/**
 * The months a lot's history shows before "see everything": the line's own
 * tenancy's six latest, and every month of any tenancy with something still
 * open, so a debt is never folded away. The month the address opens is shown too.
 */
export const HISTORY_SHOWN = 6;

export function shownByDefault(book: UnitBook, tenancy: Tenancy, index: number, month: RentMonth, opened: string | null): boolean {
  if (month.openCents > 0 || month.id === opened) return true;
  return tenancy === book.tenancies[0] && index < HISTORY_SHOWN;
}

/** A month's collection across the lots on screen: what was asked, what came in, what of it is still behind today. */
export interface MonthCollection {
  /** YYYY-MM */
  month: string;
  expectedCents: number;
  collectedCents: number;
  overdueCents: number;
}

/**
 * The last months' collection, newest first, from the same periods as every
 * other figure: a month written off asks for nothing, and what is still
 * behind is the ledger's line. Months that asked for nothing are left out.
 */
export function collectionByMonth(periods: readonly DemoRentPeriod[], today: string, count = 12): MonthCollection[] {
  const live = `${today.slice(0, 7)}-01`;
  const out: MonthCollection[] = [];
  for (let i = 0; i < count; i++) {
    const month = addMonths(live, -i).slice(0, 7);
    const of = periods.filter((rp) => rp.period === month && rp.status !== "written_off");
    const expectedCents = of.reduce((a, rp) => a + rp.totalCents, 0);
    if (expectedCents === 0) continue;
    out.push({
      month,
      expectedCents,
      collectedCents: of.reduce((a, rp) => a + Math.min(rp.allocatedCents, rp.totalCents), 0),
      overdueCents: of.filter((rp) => isOverdue(rp, today)).reduce((a, rp) => a + rp.totalCents - rp.allocatedCents, 0),
    });
  }
  return out;
}
