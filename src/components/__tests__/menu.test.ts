import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { destinations } from "@/components/gestion/Shell";
import { fr } from "@/lib/i18n/fr";
import { en } from "@/lib/i18n/en";

/**
 * The manager's menu, by how often a landlord needs it: the work of every
 * day, then the portfolio, then the rest folded. Every page of the space has
 * a way in from it: a page reached only through another page's link is a
 * page nobody finds.
 */
/** The pages directly under `dir`, a route group "(name)" read through: it groups files, not addresses. */
function pagesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("["))
    .flatMap((e) => (e.name.startsWith("(") ? pagesUnder(`${dir}/${e.name}`) : existsSync(`${dir}/${e.name}/page.tsx`) ? [`/app/${e.name}`] : []));
}
const ROUTES = pagesUnder("src/app/app");

const reach = (nav: ReturnType<typeof destinations>) => new Set(nav.flatMap((i) => [i.href, ...(i.children?.map((c) => c.href) ?? []), ...(i.also ?? [])]));

describe("the menu", () => {
  it("gives every page of the manager space a way in", () => {
    expect(ROUTES.length).toBeGreaterThan(20);
    // A sample cabinet lists AML / KYC; an owner's own space has no such obligation and no entry for it.
    expect(ROUTES.filter((r) => !reach(destinations(fr, { review: 0, unread: 0 }, "manager", true)).has(r))).toEqual([]);
    expect(ROUTES.filter((r) => !reach(destinations(fr, { review: 0, unread: 0 }, "owner", false)).has(r))).toEqual(["/app/aml"]);
  });

  it("is read by frequency: the day's work, the portfolio, then the rest", () => {
    const nav = destinations(fr, { review: 2, unread: 1 }, "owner", false);
    expect(nav.filter((i) => i.section).map((i) => i.section)).toEqual([fr.nav.groupDaily, fr.nav.groupAssets, fr.nav.groupMore]);
    const daily = nav.slice(nav.findIndex((i) => i.section === fr.nav.groupDaily), nav.findIndex((i) => i.section === fr.nav.groupAssets));
    expect(daily.map((i) => i.href)).toEqual(["/app/loyers", "/app/messages", "/app/interventions", "/app/banque"]);
    // The day's counts sit on the entries they concern.
    expect(nav.find((i) => i.href === "/app/banque")?.badge).toBe(2);
    expect(nav.find((i) => i.href === "/app/messages")?.badge).toBe(1);
    // The portfolio's sections are entries of their own: Baux is no longer reached only through a lease.
    const assets = nav.slice(nav.findIndex((i) => i.section === fr.nav.groupAssets), nav.findIndex((i) => i.section === fr.nav.groupMore));
    expect(assets.map((i) => i.href)).toEqual(["/app/biens", "/app/baux", "/app/contacts", "/app/documents"]);
  });

  it("names each entry as its page is titled, in each language", () => {
    const nav = destinations(en, { review: 0, unread: 0 }, "owner", false);
    const child = (href: string) => nav.flatMap((i) => i.children ?? []).find((c) => c.href === href)?.label;
    expect(child("/app/charges")).toBe(en.charges.title);
    expect(child("/app/workflows")).toBe(en.workflows.title);
    expect(nav.find((i) => i.href === "/app/finance")?.label).toBe(en.finance.title);
    expect(fr.charges.title).not.toBe(fr.finance.tabCosts);
  });

  it("never names two entries alike, in any language", async () => {
    const { de } = await import("@/lib/i18n/de");
    const { lu } = await import("@/lib/i18n/lu");
    for (const dict of [fr, en, de, lu]) {
      const nav = destinations(dict, { review: 0, unread: 0 }, "manager", true);
      const labels = nav.flatMap((i) => (i.children ? [i.label, ...i.children.filter((c) => c.href !== i.href || c.label !== i.label).map((c) => c.label)] : [i.label]));
      // A group may open on a page of its own name (Documents); two different places never share one.
      const byLabel = new Map<string, Set<string>>();
      for (const i of nav) {
        byLabel.set(i.label, new Set([...(byLabel.get(i.label) ?? []), i.href]));
        for (const c of i.children ?? []) byLabel.set(c.label, new Set([...(byLabel.get(c.label) ?? []), c.href]));
      }
      const clashes = [...byLabel.entries()].filter(([, hrefs]) => hrefs.size > 1).map(([label]) => label);
      expect(clashes, `${dict.nav.home}`).toEqual([]);
      expect(labels.length).toBeGreaterThan(10);
    }
  });
});
