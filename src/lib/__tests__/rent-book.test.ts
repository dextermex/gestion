import { describe, expect, it } from "vitest";
import * as frData from "@/lib/demo/data";
import * as luData from "@/lib/demo/data-lu";
import type { DemoLease, DemoProperty, DemoRentPeriod, DemoUnit } from "@/lib/demo/data";
import { leaseStanding } from "@/lib/gestion/ledger";
import type { RentStatus } from "@/lib/types";
import { bookSummary, bookView, buildRentBook, collectionByMonth, findPeriod, monthLines, monthOf, monthState, parseView, shownByDefault, type UnitBook } from "@/lib/gestion/rent-book";

/**
 * Loyers read by rental unit. Each lot once, every month of every tenancy of
 * it together, what is behind kept apart from what is not yet due, and the
 * figures always the ledger's: these hold the list to the same amounts the
 * property sheets show.
 */

const TODAY = "2026-08-23";
const byKey = (books: UnitBook[], key: string) => books.find((b) => b.key === key)!;

describe("buildRentBook on the sample cabinet", () => {
  const books = buildRentBook(frData);

  it("lists each lot with a tenancy once, and leaves out a vacant lot that owes nothing", () => {
    const keys = books.map((b) => b.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain("u-gare");
    expect(keys).toEqual(expect.arrayContaining(["u-b-2a", "u-b-1a", "u-b-3b", "u-b-3c", "u-bert", "u-k-01", "u-b-rdc"]));
  });

  it("adds every month behind: Apt 2A owes July and August, 4.480 €", () => {
    const b = byKey(books, "u-b-2a");
    expect(b.state).toBe("late");
    expect(b.overdueCents).toBe(448_000);
    expect(b.lateMonths).toEqual(["2026-07", "2026-08"]);
    expect(b.tenantNames).toEqual(["Ana Santos", "Lucas Weber"]);
    expect(b.title).toBe("Apt 2A · Résidence Beaulieu");
    expect(b.current?.period).toBe("2026-08");
    expect(b.monthlyCents).toBe(224_000);
  });

  it("says part-paid where money came in short, with the exact amount still open", () => {
    const b = byKey(books, "u-b-3b");
    expect(b.state).toBe("partial");
    expect(b.overdueCents).toBe(7_000);
    const august = monthOf(b, "2026-08")!.month;
    expect(august.state).toBe("partial");
    expect(august.openCents).toBe(august.expectedCents - august.collectedCents);
    expect(august.openCents).toBe(7_000);
  });

  it("agrees with the property sheets: the same ledger line for every tenancy", () => {
    for (const b of books) {
      const fromLedger = b.tenancies.reduce((a, t) => a + leaseStanding(t.lease.id, frData.RENT_PERIODS, TODAY).overdueCents, 0);
      expect(b.overdueCents, b.key).toBe(fromLedger);
    }
  });

  it("puts what is behind first, the largest debt leading, then part-paid, then what is to come, then settled", () => {
    expect(books.map((b) => b.key).slice(0, 3)).toEqual(["u-b-2a", "u-b-1a", "u-b-3b"]);
    const rank = { late: 0, partial: 1, upcoming: 2, paid: 3 } as const;
    for (let i = 1; i < books.length; i++) expect(rank[books[i - 1].state]).toBeLessThanOrEqual(rank[books[i].state]);
  });

  it("names a property let as one lot by itself", () => {
    expect(byKey(books, "u-bert").title).toBe("Maison Bertrange");
  });

  it("reads a tenancy signed ahead as to come, never as paid", () => {
    const b = byKey(books, "u-bert");
    expect(b.startsOn).toBe("2026-12-01");
    expect(b.state).toBe("upcoming");
    expect(bookView(b)).toBe("avenir");
    expect(b.owedCents).toBe(0);
  });

  it("totals the page: 5.770 € behind on three lots, and August's collection as the rent screen always read it", () => {
    const s = bookSummary(books, frData.RENT_PERIODS, TODAY, null);
    expect(s).toMatchObject({ overdueCents: 577_000, booksBehind: 3, dueSoonCents: 0, month: "2026-08" });
    const august = frData.RENT_PERIODS.filter((rp) => rp.period === "2026-08");
    expect(s.expectedCents).toBe(august.reduce((a, rp) => a + rp.totalCents, 0));
    expect(s.collectedCents).toBe(august.reduce((a, rp) => a + rp.allocatedCents, 0));
  });

  it("finds the lot of a rent period, so an old reminder address still lands on it", () => {
    const july = monthOf(byKey(books, "u-b-2a"), "2026-07")!.month;
    expect(findPeriod(books, july.id)?.book.key).toBe("u-b-2a");
    expect(findPeriod(books, "nobody")).toBeNull();
  });

  it("keeps the Lëtzebuergesch cabinet to the same figures, line for line", () => {
    const lu = buildRentBook(luData);
    expect(lu.map((b) => [b.key, b.state, b.overdueCents, b.owedCents, b.lateMonths])).toEqual(books.map((b) => [b.key, b.state, b.overdueCents, b.owedCents, b.lateMonths]));
  });
});

describe("the optional month view", () => {
  const books = buildRentBook(frData);

  it("shows each lot's figures for that month, worst first", () => {
    const lines = monthLines(books, "2026-08");
    expect(lines[0].book.key).toBe("u-b-2a");
    expect(lines.every((l) => l.month.period === "2026-08")).toBe(true);
    // A lot whose tenancy has no August is not in August's list.
    expect(lines.map((l) => l.book.key)).not.toContain("u-bert");
  });

  it("totals only that month: July's open rent is Apt 2A's July", () => {
    const s = bookSummary(books, frData.RENT_PERIODS, TODAY, "2026-07");
    expect(s).toMatchObject({ month: "2026-07", overdueCents: 224_000, booksBehind: 1 });
  });
});

describe("monthState", () => {
  const base = { status: "pending" as RentStatus, dueDate: "2026-08-05", totalCents: 100_000, allocatedCents: 0 };
  it("tells paid, part-paid, late, to come and written off apart", () => {
    expect(monthState({ ...base, allocatedCents: 100_000 }, TODAY)).toBe("paid");
    expect(monthState({ ...base, allocatedCents: 40_000 }, TODAY)).toBe("partial");
    expect(monthState(base, TODAY)).toBe("late");
    expect(monthState({ ...base, dueDate: "2026-08-25" }, TODAY)).toBe("upcoming");
    expect(monthState({ ...base, status: "written_off" as RentStatus }, TODAY)).toBe("written_off");
  });
  it("calls a month part-paid before its due date part-paid, and not behind", () => {
    expect(monthState({ ...base, dueDate: "2026-08-25", allocatedCents: 40_000 }, TODAY)).toBe("partial");
  });
});

describe("parseView", () => {
  it("reads the older address for what is behind", () => {
    expect(parseView("impayes")).toBe("retard");
    expect(parseView("retard")).toBe("retard");
    expect(parseView("avenir")).toBe("avenir");
    expect(parseView("payes")).toBe("payes");
    expect(parseView("anything")).toBeUndefined();
    expect(parseView(undefined)).toBeUndefined();
  });
});

/* ------------------------- a lot let twice, by hand ------------------------ */

const property = (id: string, name: string) => ({ id, name, photoUrl: null }) as unknown as DemoProperty;
const unit = (id: string, propertyId: string, label: string) => ({ id, propertyId, label, kind: "dwelling" }) as unknown as DemoUnit;
const lease = (over: Partial<DemoLease> & Pick<DemoLease, "id" | "unitId" | "status" | "startDate">) =>
  ({ seq: 1, endDate: null, rentCents: 100_000, chargesCents: 10_000, ...over }) as unknown as DemoLease;
const month = (leaseId: string, period: string, allocatedCents: number, totalCents = 110_000): DemoRentPeriod => ({
  id: `${leaseId}-${period}`,
  leaseId,
  period,
  dueDate: `${period}-05`,
  rentCents: totalCents - 10_000,
  chargesCents: 10_000,
  vatCents: 0,
  totalCents,
  allocatedCents,
  status: allocatedCents >= totalCents ? "paid" : allocatedCents > 0 ? "partial" : "late",
});

function relet() {
  const names: Record<string, string[]> = { old: ["Marc Dupont"], now: ["Léa Martin"], gone: ["Paul Kass"] };
  return {
    TODAY,
    PROPERTIES: [property("p-1", "Résidence Test")],
    UNITS: [unit("u-1", "p-1", "Apt 1"), unit("u-2", "p-1", "Apt 2")],
    LEASES: [
      lease({ id: "old", unitId: "u-1", status: "ended", startDate: "2025-09-01", endDate: "2026-04-30" }),
      lease({ id: "now", unitId: "u-1", status: "active", startDate: "2026-05-01", seq: 2 }),
      lease({ id: "gone", unitId: "u-2", status: "ended", startDate: "2025-01-01", endDate: "2026-06-30", seq: 3 }),
    ],
    RENT_PERIODS: [
      month("old", "2026-03", 110_000),
      month("old", "2026-04", 30_000),
      month("now", "2026-05", 110_000),
      month("now", "2026-06", 110_000),
      month("now", "2026-07", 110_000),
      month("now", "2026-08", 110_000),
      // Paid ahead: September shows up, counted.
      month("now", "2026-09", 110_000),
      month("gone", "2026-06", 0),
    ],
    LEASE_CREDITS: {} as Record<string, number>,
    leaseTenantNames: (l: DemoLease) => names[l.id] ?? [],
    leaseUnitLabel: (l: DemoLease) => `Lot de ${l.id}`,
  };
}

describe("a lot let twice", () => {
  const books = buildRentBook(relet());

  it("is one line, speaking for the tenancy in force, with what the former tenant still owes said apart", () => {
    const b = byKey(books, "u-1");
    expect(books.filter((x) => x.key === "u-1")).toHaveLength(1);
    expect(b.lease.id).toBe("now");
    expect(b.tenantNames).toEqual(["Léa Martin"]);
    expect(b.live).toBe(true);
    expect(b.overdueCents).toBe(80_000);
    expect(b.formerOwedCents).toBe(80_000);
    expect(b.state).toBe("partial");
    expect(b.tenancies.map((t) => t.lease.id)).toEqual(["now", "old"]);
  });

  it("lists a month paid ahead once money sits on it", () => {
    const b = byKey(books, "u-1");
    expect(b.tenancies[0].months[0]).toMatchObject({ period: "2026-09", state: "paid", when: "future" });
  });

  it("keeps a vacant lot whose former tenancy still owes, as that tenancy's line", () => {
    const b = byKey(books, "u-2");
    expect(b.live).toBe(false);
    expect(b.lease.id).toBe("gone");
    expect(b.tenantNames).toEqual(["Paul Kass"]);
    expect(b.state).toBe("late");
    expect(b.overdueCents).toBe(110_000);
    expect(b.formerOwedCents).toBe(0);
  });

  it("shows the latest six months and every open one first, the rest behind 'see everything'", () => {
    const b = byKey(books, "u-1");
    const [own, former] = b.tenancies;
    expect(own.months.every((m, i) => shownByDefault(b, own, i, m, null))).toBe(true);
    const shown = former.months.filter((m, i) => shownByDefault(b, former, i, m, null)).map((m) => m.period);
    // The former tenant's open April stays in view; their paid March folds away.
    expect(shown).toEqual(["2026-04"]);
    // Unless the address opens it.
    expect(shownByDefault(b, former, 1, former.months[1], former.months[1].id)).toBe(true);
  });
});

describe("a lot the read did not bring back", () => {
  it("still lists its tenancy's rents, named from the lease, rather than dropping them", () => {
    const data = relet();
    const books = buildRentBook({ ...data, UNITS: data.UNITS.filter((u) => u.id !== "u-2") });
    const b = byKey(books, "u-2");
    expect(b.title).toBe("Lot de gone");
    expect(b.property.id).toBe("");
    expect(b.overdueCents).toBe(110_000);
  });
});

describe("collectionByMonth", () => {
  const rows = collectionByMonth(frData.RENT_PERIODS, TODAY);

  it("gives each month's collection, newest first, from the same periods as every other figure", () => {
    expect(rows.map((r) => r.month)).toEqual(["2026-08", "2026-07", "2026-06", "2026-05"]);
    for (const r of rows) {
      const of = frData.RENT_PERIODS.filter((rp) => rp.period === r.month && rp.status !== "written_off");
      expect(r.expectedCents, r.month).toBe(of.reduce((a, rp) => a + rp.totalCents, 0));
      expect(r.collectedCents, r.month).toBe(of.reduce((a, rp) => a + rp.allocatedCents, 0));
    }
  });

  it("says what of each month is still behind today, the page's total once added up", () => {
    expect(rows.find((r) => r.month === "2026-08")!.overdueCents).toBe(353_000);
    expect(rows.find((r) => r.month === "2026-07")!.overdueCents).toBe(224_000);
    expect(rows.reduce((a, r) => a + r.overdueCents, 0)).toBe(577_000);
  });

  it("leaves out months that asked for nothing, and a month ahead", () => {
    expect(rows.map((r) => r.month)).not.toContain("2026-09");
    expect(collectionByMonth([], TODAY)).toEqual([]);
  });
});
