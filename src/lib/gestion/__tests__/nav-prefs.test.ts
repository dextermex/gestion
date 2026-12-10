import { describe, expect, it } from "vitest";
import { destinations } from "@/lib/gestion/menu";
import { EMPTY_NAV_PREFS, NAV_ALWAYS, applyNavPrefs, moveInGroup, navGroups, orderGroup, parseNavPrefs, placeInGroup, storedNavPrefs } from "@/lib/gestion/nav-prefs";
import { fr } from "@/lib/i18n/fr";

const menu = () => destinations(fr, { review: 0, unread: 0 }, "owner", false);
const hrefs = (items: Array<{ href: string }>) => items.map((i) => i.href);

describe("a person's own menu", () => {
  it("is the designed menu until something is chosen", () => {
    expect(applyNavPrefs(menu(), null)).toEqual(menu());
    expect(applyNavPrefs(menu(), EMPTY_NAV_PREFS)).toEqual(menu());
  });

  it("reads the menu as its groups, the overview alone at the top", () => {
    const groups = navGroups(menu());
    expect(groups.map((g) => g.heading)).toEqual([undefined, fr.nav.groupDaily, fr.nav.groupAssets, fr.nav.groupMore]);
    expect(hrefs(groups[0].items)).toEqual(["/app"]);
    expect(hrefs(groups[1].items)).toEqual(["/app/loyers", "/app/messages", "/app/interventions", "/app/banque"]);
  });

  it("reorders inside a group and keeps the heading on whichever entry comes first", () => {
    const out = applyNavPrefs(menu(), { order: ["/app/banque", "/app/loyers", "/app/messages", "/app/interventions"], hidden: [] });
    const daily = out.slice(1, 5);
    expect(hrefs(daily)).toEqual(["/app/banque", "/app/loyers", "/app/messages", "/app/interventions"]);
    expect(daily[0].section).toBe(fr.nav.groupDaily);
    expect(daily[1].section).toBeUndefined();
    // Every heading still appears once, and nothing was lost.
    expect(out.filter((i) => i.section).map((i) => i.section)).toEqual([fr.nav.groupDaily, fr.nav.groupAssets, fr.nav.groupMore]);
    expect(hrefs(out).sort()).toEqual(hrefs(menu()).sort());
  });

  it("never moves an entry out of its group, whatever the stored order says", () => {
    const out = applyNavPrefs(menu(), { order: ["/app/reglages", "/app/biens", "/app"], hidden: [] });
    expect(out[0].href).toBe("/app");
    const groups = navGroups(out);
    expect(hrefs(groups[1].items)).toEqual(["/app/loyers", "/app/messages", "/app/interventions", "/app/banque"]);
    expect(groups[3].items[0].href).toBe("/app/reglages");
  });

  it("hides what was hidden, and never the entries that are always shown", () => {
    const out = applyNavPrefs(menu(), { order: [], hidden: ["/app/messages", "/app/emprunts", ...NAV_ALWAYS] });
    expect(hrefs(out)).not.toContain("/app/messages");
    expect(hrefs(out)).not.toContain("/app/emprunts");
    for (const always of NAV_ALWAYS) expect(hrefs(out)).toContain(always);
  });

  it("drops a group left with nothing, heading included", () => {
    const more = navGroups(menu())[3].items.map((i) => i.href).filter((h) => !NAV_ALWAYS.includes(h));
    const out = applyNavPrefs(menu(), { order: [], hidden: more });
    expect(navGroups(out)[3].items.map((i) => i.href)).toEqual(["/app/reglages"]);
    expect(navGroups(out)[3].heading).toBe(fr.nav.groupMore);
  });

  it("keeps a new entry the stored order does not know, after the placed ones", () => {
    const items = [{ href: "/app/a" }, { href: "/app/b" }, { href: "/app/new" }];
    expect(hrefs(orderGroup(items, ["/app/b", "/app/a"]))).toEqual(["/app/b", "/app/a", "/app/new"]);
  });

  it("moves one place at a time and stops at the ends", () => {
    const g = ["/app/a", "/app/b", "/app/c"];
    expect(moveInGroup(g, "/app/b", -1)).toEqual(["/app/b", "/app/a", "/app/c"]);
    expect(moveInGroup(g, "/app/b", 1)).toEqual(["/app/a", "/app/c", "/app/b"]);
    expect(moveInGroup(g, "/app/a", -1)).toEqual(g);
    expect(moveInGroup(g, "/app/c", 1)).toEqual(g);
    expect(moveInGroup(g, "/app/x", 1)).toEqual(g);
  });
});

describe("what is stored on the account", () => {
  it("is read defensively: only menu addresses survive", () => {
    expect(parseNavPrefs(null)).toEqual(EMPTY_NAV_PREFS);
    expect(parseNavPrefs("x")).toEqual(EMPTY_NAV_PREFS);
    expect(parseNavPrefs({ order: "no", hidden: 3 })).toEqual(EMPTY_NAV_PREFS);
    expect(parseNavPrefs({ order: ["/app/banque", "/app/banque", "https://example.test", "/app/../x", "/autre", 4, "/app/baux/b-1"], hidden: ["/app/messages", "javascript:alert(1)"] })).toEqual({
      order: ["/app/banque"],
      hidden: ["/app/messages"],
    });
  });

  it("never stores an always-shown entry as hidden, and bounds the lists", () => {
    expect(parseNavPrefs({ order: [], hidden: ["/app/reglages", "/app", "/app/messages"] }).hidden).toEqual(["/app/messages"]);
    const many = Array.from({ length: 200 }, (_, i) => `/app/p${i}`);
    expect(parseNavPrefs({ order: many, hidden: [] }).order.length).toBe(40);
  });

  it("is found under the web application's own key", () => {
    expect(storedNavPrefs({ morada_web: { nav: { order: ["/app/banque"], hidden: [] } } })).toEqual({ order: ["/app/banque"], hidden: [] });
    expect(storedNavPrefs({ morada_mobile: { nav: { order: ["/app/banque"] } } })).toEqual(EMPTY_NAV_PREFS);
    expect(storedNavPrefs(undefined)).toEqual(EMPTY_NAV_PREFS);
  });
});

describe("an entry dragged onto another", () => {
  const group = ["/app/a", "/app/b", "/app/c", "/app/d"];
  it("takes that place, downwards and upwards", () => {
    expect(placeInGroup(group, "/app/a", "/app/c")).toEqual(["/app/b", "/app/c", "/app/a", "/app/d"]);
    expect(placeInGroup(group, "/app/d", "/app/b")).toEqual(["/app/a", "/app/d", "/app/b", "/app/c"]);
  });
  it("changes nothing when dropped on itself or on an entry of another group", () => {
    expect(placeInGroup(group, "/app/b", "/app/b")).toEqual(group);
    expect(placeInGroup(group, "/app/b", "/app/z")).toEqual(group);
  });
});
