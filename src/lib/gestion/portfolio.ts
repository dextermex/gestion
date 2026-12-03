import type { DemoData } from "@/lib/demo";
import type { DemoLease, DemoProperty, DemoRentPeriod, DemoUnit } from "@/lib/demo/data";
import type { RentStatus } from "@/lib/types";
import { coverOf, lotCoverOf, type Cover } from "@/lib/gestion/cover";
import { departureDate, leaseStanding, nextDueOn, standingTotal, type LeaseStanding } from "@/lib/gestion/ledger";

/**
 * The portfolio projection: one property-shaped view of the whole dataset.
 *
 * Every Patrimoine screen reads the owner's holdings through this function,
 * so the Biens card and the property sheet can never disagree, and a sample
 * cabinet and a real account compute identically — it takes `DemoData`, which
 * is the same seam on both. It derives; it never stores. Paid-ness in
 * particular comes from the rent period the ledger produced, never from a
 * flag on the lease.
 */

/** Structural classification, derived from the lots rather than the free-text
 *  `type` label, so it holds on a dataset that never filled that label in. */
export type PropertyKind = "building" | "house" | "apartment" | "commercial";

/** Lots that can carry a lease of their own. A parking space or a cellar is
 *  part of a home, not a home, and must not count as a vacancy. */
const LETTABLE: ReadonlySet<DemoUnit["kind"]> = new Set(["dwelling", "commercial", "office"]);

/** Whether a lot can carry a lease of its own. */
export function isLettable(unit: Pick<DemoUnit, "kind">): boolean {
  return LETTABLE.has(unit.kind);
}

const LIVE: ReadonlySet<DemoLease["status"]> = new Set(["active", "notice"]);

export type UnitLine = {
  unit: DemoUnit;
  /** The lease in force, if any. A draft never occupies a lot. */
  lease: DemoLease | null;
  tenantNames: string[];
  /** Dossiers recorded on this lot that have not started: they are shown as
   *  such, so an owner can resume, activate or discard them, and they never
   *  make the lot read as occupied. Oldest first. */
  drafts: DemoLease[];
  /** Rent plus charges: what the tenant owes each month. */
  monthlyCents: number;
  /** This month's period, once the ledger has opened it. */
  period: DemoRentPeriod | null;
  status: RentStatus | null;
  /**
   * What the tenancy still owes today, every month together: the months
   * behind, the next one to come, the credit. Null on a free lot. The
   * month's `status` alone says nothing of the months before it.
   */
  standing: LeaseStanding | null;
  vacant: boolean;
};

export type PropertyCard = {
  property: DemoProperty;
  kind: PropertyKind;
  /** What the card shows until the property has a photograph of its own. */
  cover: Cover;
  /** Lots that can be let, each with its current tenancy. */
  lots: UnitLine[];
  /** Parking, cellars and other annexes: listed, never counted as vacancy. */
  annexes: DemoUnit[];
  occupied: number;
  vacant: number;
  monthlyCents: number;
  areaSqm: number;
  /** Count per status for the current month, over let lots only. */
  mix: Partial<Record<RentStatus, number>>;
  /** What is unpaid past its due date across the lots, every month together, and on how many tenancies. */
  owed: { overdueCents: number; tenanciesBehind: number; monthsBehind: number };
  /** The single tenancy, when the property is one lot. Drives the compact
   *  card and the property header; null for a building. */
  single: UnitLine | null;
  /** Earliest upcoming due date across live leases, for "next payment". */
  nextDue: string | null;
  /** A whole property, or one lot of a building read as a sheet of its own
   *  (`lotCard`): the same shape, so every tab renders either. */
  scope: "property" | "lot";
};

export function kindOf(p: DemoProperty, units: DemoUnit[]): PropertyKind {
  const dwellings = units.filter((u) => u.kind === "dwelling");
  const commercial = units.filter((u) => u.kind === "commercial" || u.kind === "office");
  if (commercial.length > 0 && dwellings.length === 0) return "commercial";
  if (dwellings.length === 1 && units.filter((u) => LETTABLE.has(u.kind)).length === 1) {
    return p.isCopropriete ? "apartment" : "house";
  }
  return "building";
}

/** The drawing a property shows until it has a photograph: one derivation, so every screen draws the same one. */
export function propertyCover(property: DemoProperty, units: DemoUnit[]): Cover {
  return coverOf({
    id: property.id,
    name: property.name,
    number: property.addressParts?.number ?? null,
    address: property.address,
    kind: kindOf(property, units),
    lots: units.filter(isLettable).length,
  });
}

/** A lot's own drawing inside its building; a property let as one lot keeps the property's. */
export function unitCover(building: Cover, unit: DemoUnit): Cover {
  return lotCoverOf(building, { id: unit.id, label: unit.label, floor: unit.floor });
}

/** The month a screen is standing in, as YYYY-MM. */
export function currentMonth(today: string): string {
  return today.slice(0, 7);
}

export function buildPortfolio(demo: DemoData): PropertyCard[] {
  const month = currentMonth(demo.TODAY);
  const periodsByLease = new Map<string, DemoRentPeriod[]>();
  for (const rp of demo.RENT_PERIODS) {
    const list = periodsByLease.get(rp.leaseId);
    if (list) list.push(rp);
    else periodsByLease.set(rp.leaseId, [rp]);
  }

  // One pass over the lots and one over the leases, whatever the size of the portfolio: a thousand lots read
  // against a thousand leases one by one is a million comparisons on every page that shows a property.
  const unitsByProperty = new Map<string, DemoUnit[]>();
  for (const u of demo.UNITS) {
    const list = unitsByProperty.get(u.propertyId);
    if (list) list.push(u);
    else unitsByProperty.set(u.propertyId, [u]);
  }
  const liveByUnit = new Map<string, DemoLease>();
  const draftsByUnit = new Map<string, DemoLease[]>();
  for (const l of demo.LEASES) {
    // The first live lease in the dataset's order, as before: a lot carries one tenancy in force.
    if (LIVE.has(l.status) && !liveByUnit.has(l.unitId)) liveByUnit.set(l.unitId, l);
    if (l.status === "draft") {
      const list = draftsByUnit.get(l.unitId);
      if (list) list.push(l);
      else draftsByUnit.set(l.unitId, [l]);
    }
  }

  return demo.PROPERTIES.map((property) => {
    const units = unitsByProperty.get(property.id) ?? [];
    const lettable = units.filter((u) => LETTABLE.has(u.kind));
    const annexes = units.filter((u) => !LETTABLE.has(u.kind));

    const lots: UnitLine[] = lettable.map((unit) => {
      const lease = liveByUnit.get(unit.id) ?? null;
      const drafts = (draftsByUnit.get(unit.id) ?? []).slice().sort((a, b) => a.seq - b.seq);
      const period = lease
        ? (periodsByLease.get(lease.id) ?? []).find((rp) => rp.period === month) ?? null
        : null;
      return {
        unit,
        lease,
        tenantNames: lease ? demo.leaseTenantNames(lease) : [],
        drafts,
        monthlyCents: lease ? lease.rentCents + lease.chargesCents : 0,
        period,
        status: period?.status ?? null,
        standing: lease ? leaseStanding(lease.id, periodsByLease.get(lease.id) ?? [], demo.TODAY, demo.LEASE_CREDITS[lease.id] ?? 0) : null,
        vacant: lease === null,
      };
    });

    const mix: Partial<Record<RentStatus, number>> = {};
    for (const line of lots) {
      if (line.status) mix[line.status] = (mix[line.status] ?? 0) + 1;
    }

    // The next rent to fall due, read from the lease's payment day rather
    // than from the open period: mid-month every period is already past, and
    // an owner still wants to know when the next one lands. A tenancy that
    // ends before then owes nothing more, so it contributes no date.
    const due = lots
      .filter((l) => l.lease)
      .map((l) => nextDueOn(demo.TODAY, l.lease!.paymentDay, l.lease!.startDate, departureDate(l.lease!)))
      .filter((d): d is string => d !== null)
      .sort();

    const kind = kindOf(property, units);
    return {
      property,
      kind,
      cover: propertyCover(property, units),
      lots,
      annexes,
      occupied: lots.filter((l) => !l.vacant).length,
      vacant: lots.filter((l) => l.vacant).length,
      monthlyCents: lots.reduce((a, l) => a + l.monthlyCents, 0),
      areaSqm: units.reduce((a, u) => a + u.areaSqm, 0),
      mix,
      owed: standingTotal(lots.flatMap((l) => (l.standing ? [l.standing] : []))),
      single: lots.length === 1 ? lots[0] : null,
      nextDue: due[0] ?? null,
      scope: "property",
    };
  });
}

/**
 * One lot of a building, as a sheet of its own: the building's card cut down
 * to that lot, with the lot as its `single` tenancy. An annex (a parking, a
 * cellar) gets the same shape with nothing let on it. Null when the lot is
 * not in this building, which is what a tampered URL hits.
 */
export function lotCard(card: PropertyCard, unitId: string, today: string): PropertyCard | null {
  const line =
    card.lots.find((l) => l.unit.id === unitId) ??
    card.annexes
      .filter((u) => u.id === unitId)
      .map<UnitLine>((unit) => ({ unit, lease: null, tenantNames: [], drafts: [], monthlyCents: 0, period: null, status: null, standing: null, vacant: true }))[0];
  if (!line) return null;
  const mix: Partial<Record<RentStatus, number>> = line.status ? { [line.status]: 1 } : {};
  const nextDue = line.lease ? nextDueOn(today, line.lease.paymentDay, line.lease.startDate, departureDate(line.lease)) : null;
  return {
    ...card,
    cover: unitCover(card.cover, line.unit),
    lots: [line],
    annexes: [],
    occupied: line.vacant ? 0 : 1,
    vacant: line.vacant ? 1 : 0,
    monthlyCents: line.monthlyCents,
    areaSqm: line.unit.areaSqm,
    mix,
    owed: standingTotal(line.standing ? [line.standing] : []),
    single: line,
    nextDue,
    scope: "lot",
  };
}

export { nextDueOn };

export function findCard(cards: PropertyCard[], propertyId: string): PropertyCard | null {
  return cards.find((c) => c.property.id === propertyId) ?? null;
}

/** Occupancy in one word, for the badge on a card. */
export type Occupancy = "occupied" | "vacant" | "partial";
export function occupancyOf(card: PropertyCard): Occupancy {
  if (card.lots.length === 0 || card.occupied === 0) return "vacant";
  return card.vacant === 0 ? "occupied" : "partial";
}

/**
 * The portfolio in one line of figures, for the head of Biens. The occupancy
 * rate counts lots that can be let; the rent per square metre is read on the
 * lots let today whose area is known, rent without charges over their area,
 * so a lot without an area neither raises nor lowers it. Null where there is
 * nothing to divide by: a screen says nothing rather than zero.
 */
export interface PortfolioTotals {
  properties: number;
  lots: number;
  occupied: number;
  vacant: number;
  /** Rent plus charges of the lots let today, per month. */
  monthlyCents: number;
  /** Area of the lots that can be let. */
  areaSqm: number;
  /** Lots let over lots that can be let, in percent. Null without a lot. */
  occupancyPct: number | null;
  /** Rent without charges per square metre and per month, in cents. Null when no let lot has an area. */
  rentPerSqmCents: number | null;
  overdueCents: number;
}

export function portfolioTotals(cards: readonly PropertyCard[]): PortfolioTotals {
  let lots = 0;
  let occupied = 0;
  let monthlyCents = 0;
  let areaSqm = 0;
  let letRentCents = 0;
  let letAreaSqm = 0;
  let overdueCents = 0;
  for (const card of cards) {
    overdueCents += card.owed.overdueCents;
    for (const line of card.lots) {
      lots += 1;
      areaSqm += line.unit.areaSqm;
      monthlyCents += line.monthlyCents;
      if (!line.lease) continue;
      occupied += 1;
      if (line.unit.areaSqm > 0) {
        letRentCents += line.lease.rentCents;
        letAreaSqm += line.unit.areaSqm;
      }
    }
  }
  return {
    properties: cards.length,
    lots,
    occupied,
    vacant: lots - occupied,
    monthlyCents,
    areaSqm,
    occupancyPct: lots > 0 ? (occupied / lots) * 100 : null,
    rentPerSqmCents: letAreaSqm > 0 ? Math.round(letRentCents / letAreaSqm) : null,
    overdueCents,
  };
}

/** The words a property is found by: its name, its address, its lots and the people living there. Folded by the caller. */
export function propertyHay(card: PropertyCard): string {
  const parts = [card.property.name, card.property.address];
  for (const line of card.lots) {
    parts.push(line.unit.label, ...line.tenantNames);
  }
  for (const unit of card.annexes) parts.push(unit.label);
  return parts.join(" ");
}
