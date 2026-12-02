import { describe, expect, it } from "vitest";
import * as frData from "@/lib/demo/data";
import type { DemoData } from "@/lib/demo";
import { isOverdue, leaseStanding, standingTotal } from "@/lib/gestion/ledger";
import { buildPortfolio, findCard, lotCard } from "@/lib/gestion/portfolio";
import { eurosTight, remindHref, standingText } from "@/lib/gestion/standing-view";
import { fr } from "@/lib/i18n/fr";
import { en } from "@/lib/i18n/en";
import { de } from "@/lib/i18n/de";
import { lu } from "@/lib/i18n/lu";

/**
 * What a tenancy still owes, every month together. The property sheet used
 * to read the month it stands in and nothing else: a tenant two months
 * behind read "late, one month due". These hold the whole picture to the
 * ledger's own line, and every screen to the same figure.
 */

const period = (over: Partial<{ id: string; leaseId: string; period: string; status: string; dueDate: string; totalCents: number; allocatedCents: number }>) => ({
  id: "rp",
  leaseId: "l-1",
  period: "2026-08",
  status: "late",
  dueDate: "2026-08-03",
  totalCents: 100_000,
  allocatedCents: 0,
  ...over,
});

describe("leaseStanding", () => {
  const today = "2026-08-23";

  it("adds every month behind, the earlier ones included, oldest first", () => {
    const s = leaseStanding(
      "l-1",
      [
        period({ id: "aug", period: "2026-08", dueDate: "2026-08-03" }),
        period({ id: "jun", period: "2026-06", dueDate: "2026-06-03", status: "paid", allocatedCents: 100_000 }),
        period({ id: "jul", period: "2026-07", dueDate: "2026-07-03" }),
      ],
      today,
    );
    expect(s.overdueCents).toBe(200_000);
    expect(s.overdue.map((m) => m.id)).toEqual(["jul", "aug"]);
    expect(s.overdue.map((m) => m.daysLate)).toEqual([51, 20]);
  });

  it("counts only what is left of a month part-paid", () => {
    const s = leaseStanding("l-1", [period({ status: "partial", totalCents: 244_000, allocatedCents: 122_000, dueDate: "2026-08-01" })], today);
    expect(s.overdueCents).toBe(122_000);
    expect(s.overdue[0]).toMatchObject({ openCents: 122_000, totalCents: 244_000, daysLate: 22 });
  });

  it("keeps a month that has not fallen due out of what is behind, and names it as the next", () => {
    const s = leaseStanding(
      "l-1",
      [period({ id: "aug", dueDate: "2026-08-03" }), period({ id: "sep", period: "2026-09", dueDate: "2026-09-03", status: "upcoming" }), period({ id: "oct", period: "2026-10", dueDate: "2026-10-03", status: "upcoming" })],
      today,
    );
    expect(s.overdueCents).toBe(100_000);
    expect(s.upcoming).toMatchObject({ id: "sep", openCents: 100_000, daysLate: 0 });
  });

  it("does not call a rent late on the day it falls due", () => {
    const s = leaseStanding("l-1", [period({ dueDate: today, status: "pending" })], today);
    expect(s.overdueCents).toBe(0);
    expect(s.overdue).toEqual([]);
    expect(s.upcoming?.dueDate).toBe(today);
  });

  it("asks nothing of a month written off, nor of one fully paid", () => {
    const s = leaseStanding(
      "l-1",
      [period({ id: "w", status: "written_off", dueDate: "2026-05-03" }), period({ id: "p", status: "paid", allocatedCents: 100_000, dueDate: "2026-06-03" })],
      today,
    );
    expect(s).toMatchObject({ overdueCents: 0, overdue: [], upcoming: null });
  });

  it("reads one tenancy's months and no neighbour's", () => {
    const s = leaseStanding("l-1", [period({ id: "mine" }), period({ id: "theirs", leaseId: "l-2" })], today);
    expect(s.overdue.map((m) => m.id)).toEqual(["mine"]);
  });

  it("draws the same line as the ledger's own rule", () => {
    const rows = [
      period({ id: "a", dueDate: "2026-08-22" }),
      period({ id: "b", dueDate: "2026-08-23" }),
      period({ id: "c", dueDate: "2026-08-24" }),
      period({ id: "d", dueDate: "2026-07-01", status: "written_off" }),
      period({ id: "e", dueDate: "2026-07-01", allocatedCents: 100_000, status: "paid" }),
    ];
    const s = leaseStanding("l-1", rows, today);
    expect(s.overdue.map((m) => m.id)).toEqual(rows.filter((r) => isOverdue(r, today)).map((r) => r.id));
  });

  it("carries the credit, never a negative one", () => {
    expect(leaseStanding("l-1", [], today, 12_300).creditCents).toBe(12_300);
    expect(leaseStanding("l-1", [], today, -5).creditCents).toBe(0);
  });
});

describe("standingTotal", () => {
  it("adds the tenancies behind and counts them, leaving the others out", () => {
    const a = leaseStanding("a", [period({ leaseId: "a", id: "1" }), period({ leaseId: "a", id: "2", period: "2026-07", dueDate: "2026-07-03" })], "2026-08-23");
    const b = leaseStanding("b", [period({ leaseId: "b", id: "3", status: "paid", allocatedCents: 100_000 })], "2026-08-23");
    expect(standingTotal([a, b])).toEqual({ overdueCents: 200_000, tenanciesBehind: 1, monthsBehind: 2 });
    expect(standingTotal([])).toEqual({ overdueCents: 0, tenanciesBehind: 0, monthsBehind: 0 });
  });
});

describe("the portfolio carries the standing", () => {
  const demo = frData as unknown as DemoData;
  const cards = buildPortfolio(demo);
  const beaulieu = findCard(cards, "p-beaulieu")!;
  const line = (unitId: string) => beaulieu.lots.find((l) => l.unit.id === unitId)!;

  it("says two months of a tenant who left July and August unpaid, where the month's status says one", () => {
    const l = line("u-b-2a");
    expect(l.status).toBe("late");
    expect(l.period!.totalCents - l.period!.allocatedCents).toBe(224_000);
    expect(l.standing!.overdueCents).toBe(448_000);
    expect(l.standing!.overdue.map((m) => m.period)).toEqual(["2026-07", "2026-08"]);
    expect(l.standing!.upcoming?.period).toBe("2026-09");
  });

  it("matches what Loyers lists as still to collect on the same tenancy", () => {
    for (const l of beaulieu.lots.filter((x) => x.lease)) {
      const loyers = demo.RENT_PERIODS.filter((rp) => rp.leaseId === l.lease!.id && isOverdue(rp, demo.TODAY)).reduce((a, rp) => a + rp.totalCents - rp.allocatedCents, 0);
      expect(l.standing!.overdueCents).toBe(loyers);
    }
  });

  it("has nothing to say of a free lot", () => {
    const free = cards.flatMap((c) => c.lots).filter((l) => l.vacant);
    expect(free.length).toBeGreaterThan(0);
    for (const l of free) expect(l.standing).toBeNull();
  });

  it("adds the lots of a building, and a lot read alone keeps its own", () => {
    const sum = beaulieu.lots.reduce((a, l) => a + (l.standing?.overdueCents ?? 0), 0);
    expect(beaulieu.owed.overdueCents).toBe(sum);
    expect(beaulieu.owed.tenanciesBehind).toBe(beaulieu.lots.filter((l) => (l.standing?.overdueCents ?? 0) > 0).length);
    const lot = lotCard(beaulieu, "u-b-2a", demo.TODAY)!;
    expect(lot.owed).toEqual({ overdueCents: 448_000, tenanciesBehind: 1, monthsBehind: 2 });
    const parking = lotCard(beaulieu, "u-b-p1", demo.TODAY)!;
    expect(parking.single!.standing).toBeNull();
    expect(parking.owed.overdueCents).toBe(0);
  });
});

describe("standingText", () => {
  const demo = frData as unknown as DemoData;
  const beaulieu = findCard(buildPortfolio(demo), "p-beaulieu")!;
  const standing = (unitId: string) => beaulieu.lots.find((l) => l.unit.id === unitId)!.standing;

  it("says the amount to the cent and how many rents, in French", () => {
    const t = standingText(standing("u-b-2a"), fr, "fr");
    expect(t.behind).toBe(true);
    expect(t.amount.replace(/\s/g, " ")).toBe("4.480,00 €");
    expect(t.badge.replace(/\s/g, " ")).toBe("4.480 € en retard");
    expect(t.short).toBe("2 loyers en retard");
    expect(t.long).toBe("2 loyers en retard, le plus ancien depuis le 3 juil. 2026");
  });

  it("uses the singular for one rent", () => {
    expect(standingText(standing("u-b-1a"), fr, "fr").short).toBe("1 loyer en retard");
    expect(standingText(standing("u-b-1a"), en, "en").short).toBe("1 rent late");
    expect(standingText(standing("u-b-2a"), en, "en").short).toBe("2 rents late");
  });

  it("says up to date of a tenancy with nothing behind, and of no tenancy at all", () => {
    for (const s of [standing("u-b-3c"), null]) {
      const t = standingText(s, fr, "fr");
      expect(t).toMatchObject({ behind: false, amount: "", badge: "", short: "Aucun retard", long: "Aucun loyer en retard." });
    }
  });

  it("leaves no placeholder unfilled in any language", () => {
    for (const [d, locale] of [[fr, "fr"], [en, "en"], [de, "de"], [lu, "lu"]] as const) {
      for (const s of [standing("u-b-2a"), standing("u-b-1a"), standing("u-b-3c")]) {
        const t = standingText(s, d, locale);
        for (const v of [t.amount, t.badge, t.short, t.long]) expect(v).not.toMatch(/[{}]/);
      }
    }
  });

  it("never rounds a debt in a badge", () => {
    expect(eurosTight(448_000, "fr").replace(/\s/g, " ")).toBe("4.480 €");
    expect(eurosTight(448_050, "fr").replace(/\s/g, " ")).toBe("4.480,50 €");
  });

  it("opens the month's own row in Loyers", () => {
    expect(remindHref("rp-l-2a-2026-07")).toBe("/app/loyers?vue=impayes&ouvrir=rp-l-2a-2026-07#rp-l-2a-2026-07");
  });
});

describe("the wording follows the copy rules", () => {
  it("has no em dash and no arrow in any language", () => {
    for (const d of [fr, en, de, lu]) {
      const keys = ["owed", "owedLateOne", "owedLateMany", "owedLateShortOne", "owedLateShortMany", "owedBadge", "owedNone", "owedNoneBody", "owedNoneShort", "owedUpcoming", "owedRecord", "owedByLot", "owedMonthsAria", "kpiOwedOne", "kpiOwedMany"] as const;
      for (const k of keys) {
        expect(d.bien[k]).toBeTruthy();
        expect(d.bien[k]).not.toMatch(/[—→]/);
      }
    }
  });
});
