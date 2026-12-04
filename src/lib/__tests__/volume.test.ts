import { describe, expect, it } from "vitest";
import * as cabinet from "@/lib/demo/data";
import type { DemoData } from "@/lib/demo";
import type { DemoLease, DemoProperty, DemoUnit } from "@/lib/demo/data";
import { fold } from "@/lib/fold";
import { buildSearchIndex, type SearchHit } from "@/lib/demo/search";
import { SEARCH_LIMIT, searchHits } from "@/lib/search-match";
import { addressOf, byLabel, matchesAll, paginate, queryWords, sortOf } from "@/lib/gestion/volume";
import { buildPortfolio, portfolioTotals, propertyHay } from "@/lib/gestion/portfolio";
import { NO_FLOOR, floorRank, lotNeighbours, lotTotals, sortedUnits } from "@/lib/gestion/building";

/**
 * What keeps a large portfolio readable: the lists' search, order and pages,
 * the palette's matching, a building's lots by floor, and the projection's
 * figures. The last block builds a portfolio of two thousand lots, because a
 * rule that holds on eight lots says nothing of the day there are hundreds.
 */

const demo = cabinet as unknown as DemoData;

describe("a list's search, order and pages", () => {
  it("reads the words of a search without case or accent, six at most", () => {
    expect(queryWords("  Résidence   BEAULIEU, 3b ")).toEqual(["residence", "beaulieu", "3b"]);
    expect(queryWords("a b c d e f g h")).toHaveLength(6);
    expect(queryWords(undefined)).toEqual([]);
  });

  it("finds a row only when every word is in it", () => {
    const hay = fold("Apt 3B · Résidence Beaulieu Ana Santos");
    expect(matchesAll(hay, queryWords("beaulieu santos"))).toBe(true);
    expect(matchesAll(hay, queryWords("beaulieu weber"))).toBe(false);
    expect(matchesAll(hay, [])).toBe(true);
  });

  it("cuts a page out of a list, and lands on the last page when the address points past the end", () => {
    const rows = Array.from({ length: 120 }, (_, i) => i);
    expect(paginate(rows, { page: 2, size: 50 })).toMatchObject({ rows: rows.slice(50, 100), paging: { page: 2, pages: 3, total: 120 } });
    const past = paginate(rows, { page: 9, size: 50 });
    expect(past.paging.page).toBe(3);
    expect(past.rows).toEqual(rows.slice(100));
    expect(paginate([], { page: 4, size: 50 })).toMatchObject({ rows: [], paging: { page: 1, pages: 1, total: 0 } });
  });

  it("writes an address that leaves out what is empty", () => {
    expect(addressOf("/app/baux", { statut: null, bien: "", q: undefined, page: null })).toBe("/app/baux");
    expect(addressOf("/app/baux", { statut: "active", q: "müller weber", page: 2 })).toBe("/app/baux?statut=active&q=m%C3%BCller+weber&page=2");
  });

  it("accepts only an order the list knows", () => {
    expect(sortOf("loyer", ["bien", "loyer"] as const, "bien")).toBe("loyer");
    expect(sortOf("drop table", ["bien", "loyer"] as const, "bien")).toBe("bien");
    expect(sortOf(undefined, ["bien", "loyer"] as const, "bien")).toBe("bien");
  });

  it("orders labels as a person reads them", () => {
    expect(["Apt 10", "Apt 2", "apt 1", "Écurie", "Etage"].sort(byLabel)).toEqual(["apt 1", "Apt 2", "Apt 10", "Écurie", "Etage"]);
  });
});

describe("the palette's matching", () => {
  const index = buildSearchIndex(demo);

  it("finds an entry by any of its words, in any order, without accents", () => {
    const building = buildPortfolio(demo).find((c) => c.single === null && c.lots.length > 1)!;
    const lot = building.lots[0].unit;
    const words = `${building.property.name.split(" ").pop()} ${lot.label}`.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
    expect(searchHits(words, index).some((h) => h.href.endsWith(`/lots/${lot.id}`))).toBe(true);
    expect(searchHits("zzzz nothing", index)).toEqual([]);
    expect(searchHits("a", index)).toEqual([]);
  });

  it("never lets one kind fill the list while others match too", () => {
    const many: SearchHit[] = [
      ...Array.from({ length: 300 }, (_, i) => ({ type: "unit" as const, label: `Apt ${i + 1}`, sub: "Tour Alpha", href: `/u/${i}`, hay: fold(`Apt ${i + 1} Tour Alpha`) })),
      { type: "property" as const, label: "Tour Alpha", sub: "", href: "/p/alpha", hay: fold("Tour Alpha") },
      { type: "tenant" as const, label: "Alphonse Alpha", sub: "", href: "/c/alpha", hay: fold("Alphonse Alpha") },
    ];
    const hits = searchHits("alpha", many);
    expect(hits).toHaveLength(SEARCH_LIMIT);
    expect(hits[0].type).toBe("property");
    expect(hits.some((h) => h.type === "tenant")).toBe(true);
  });

  it("puts a name that starts with what was typed before one that only contains it", () => {
    const two: SearchHit[] = [
      { type: "unit", label: "Grand studio", sub: "", href: "/a", hay: fold("Grand studio") },
      { type: "unit", label: "Studio 4", sub: "", href: "/b", hay: fold("Studio 4") },
    ];
    expect(searchHits("studio", two).map((h) => h.href)).toEqual(["/b", "/a"]);
  });
});

describe("a building's lots", () => {
  it("ranks floors from what was typed", () => {
    expect(floorRank("3")).toBe(3);
    expect(floorRank("-1")).toBe(-1);
    expect(floorRank("RDC")).toBe(0);
    expect(floorRank("2e étage")).toBe(2);
    expect(floorRank("")).toBe(NO_FLOOR);
    expect(floorRank(null)).toBe(NO_FLOOR);
    expect(floorRank("Mezzanine")).toBe(NO_FLOOR + 1);
  });

  it("walks from one lot to the next in the grid's own order", () => {
    const building = buildPortfolio(demo).find((c) => c.single === null && c.lots.length + c.annexes.length > 2)!;
    const order = sortedUnits(building);
    const first = lotNeighbours(building, order[0].id)!;
    expect(first).toMatchObject({ index: 0, total: order.length, previous: null });
    expect(first.next?.id).toBe(order[1].id);
    const last = lotNeighbours(building, order[order.length - 1].id)!;
    expect(last.next).toBeNull();
    expect(last.previous?.id).toBe(order[order.length - 2].id);
    expect(lotNeighbours(building, "not-a-lot")).toBeNull();
  });

  it("adds a set of lots up, annexes apart", () => {
    expect(
      lotTotals([
        { state: "let", areaSqm: 61.5, monthlyCents: 150000, owedCents: 0 },
        { state: "behind", areaSqm: 48.25, monthlyCents: 120000, owedCents: 240000 },
        { state: "vacant", areaSqm: 80, monthlyCents: 0, owedCents: 0 },
        { state: "draft", areaSqm: 0, monthlyCents: 0, owedCents: 0 },
        { state: "annex", areaSqm: 12.5, monthlyCents: 0, owedCents: 0 },
      ]),
    ).toEqual({ lots: 5, lettable: 4, let: 2, vacant: 2, areaSqm: 202.25, monthlyCents: 270000, owedCents: 240000 });
  });
});

describe("the portfolio's figures", () => {
  const LIVE = new Set(["active", "notice"]);

  it("gives every lot the tenancy the dataset's order gives it", () => {
    // The projection reads the leases through a map; the reading it replaced looked each lot up in the whole list.
    for (const card of buildPortfolio(demo)) {
      for (const line of card.lots) {
        const expected = demo.LEASES.find((l) => l.unitId === line.unit.id && LIVE.has(l.status)) ?? null;
        expect(line.lease?.id ?? null, line.unit.label).toBe(expected?.id ?? null);
        expect(line.drafts.map((l) => l.id)).toEqual(demo.LEASES.filter((l) => l.unitId === line.unit.id && l.status === "draft").sort((a, b) => a.seq - b.seq).map((l) => l.id));
      }
    }
  });

  it("adds the sample cabinet up the way its cards do", () => {
    const cards = buildPortfolio(demo);
    const totals = portfolioTotals(cards);
    expect(totals.properties).toBe(cards.length);
    expect(totals.lots).toBe(cards.reduce((a, c) => a + c.lots.length, 0));
    expect(totals.occupied).toBe(cards.reduce((a, c) => a + c.occupied, 0));
    expect(totals.vacant).toBe(cards.reduce((a, c) => a + c.vacant, 0));
    expect(totals.monthlyCents).toBe(cards.reduce((a, c) => a + c.monthlyCents, 0));
    expect(totals.overdueCents).toBe(cards.reduce((a, c) => a + c.owed.overdueCents, 0));
    expect(totals.occupancyPct).toBeCloseTo((totals.occupied / totals.lots) * 100, 6);
  });

  it("says nothing where there is nothing to divide by", () => {
    expect(portfolioTotals([])).toMatchObject({ properties: 0, lots: 0, occupancyPct: null, rentPerSqmCents: null });
  });

  // Forty buildings of fifty lots: two thousand lots, one in four vacant, every lot of 50 m² let at 1 000 € plus 200 €.
  const template = demo.LEASES.find((l) => LIVE.has(l.status))!;
  const PROPERTIES: DemoProperty[] = Array.from({ length: 40 }, (_, p) => ({ ...demo.PROPERTIES[0], id: `big-${p}`, name: `Tour ${p + 1}`, address: `${p + 1} rue du Test, Luxembourg` }));
  const UNITS: DemoUnit[] = PROPERTIES.flatMap((prop, p) =>
    Array.from({ length: 50 }, (_, u) => ({ ...demo.UNITS[0], id: `big-${p}-${u}`, propertyId: prop.id, label: `Apt ${Math.floor(u / 5) + 1}.${String((u % 5) + 1).padStart(2, "0")}`, kind: "dwelling" as const, floor: String(Math.floor(u / 5) + 1), areaSqm: 50 })),
  );
  const LEASES: DemoLease[] = UNITS.filter((_, i) => i % 4 !== 0).map((unit, i) => ({ ...template, id: `big-lease-${i}`, seq: i + 1, unitId: unit.id, status: "active" as const, rentCents: 100000, chargesCents: 20000 }));
  const big = { ...demo, PROPERTIES, UNITS, LEASES, RENT_PERIODS: [], LEASE_CREDITS: {} } as unknown as DemoData;

  it("reads two thousand lots at once, and reads them right", () => {
    const started = performance.now();
    const cards = buildPortfolio(big);
    const elapsed = performance.now() - started;
    const totals = portfolioTotals(cards);
    expect(totals).toMatchObject({ properties: 40, lots: 2000, occupied: 1500, vacant: 500, monthlyCents: 1500 * 120000, areaSqm: 100000, rentPerSqmCents: 2000 });
    expect(totals.occupancyPct).toBe(75);
    expect(cards.every((c) => c.kind === "building" && c.lots.length === 50)).toBe(true);
    // A generous bound: the reading it replaced compared every lot with every lease.
    expect(elapsed).toBeLessThan(1500);
  });

  it("finds a property by a lot or a street, and pages the cards", () => {
    const cards = buildPortfolio(big);
    const found = cards.filter((c) => matchesAll(fold(propertyHay(c)), queryWords("tour 17 rue")));
    expect(found.map((c) => c.property.name)).toEqual(["Tour 17"]);
    expect(cards.filter((c) => matchesAll(fold(propertyHay(c)), queryWords("apt 10.05")))).toHaveLength(40);
    const page = paginate(cards, { page: 2, size: 24 });
    expect(page.rows).toHaveLength(16);
    expect(page.paging).toMatchObject({ page: 2, pages: 2, total: 40 });
  });
});
