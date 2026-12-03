// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fr } from "@/lib/i18n/fr";
import * as cabinet from "@/lib/demo/data";

/**
 * The two levels over the sample cabinet: each section narrowed to a
 * property says so and leads back to it, on the tab where the same things
 * sit; each property tab leads to its section already narrowed to it; both
 * read the same rows through the same rules.
 */
vi.mock("@/lib/demo", () => ({ getDemo: async () => cabinet, getDatasetId: async () => "fr", isSampleData: async () => true }));
vi.mock("@/lib/i18n", () => ({ getI18n: async () => ({ locale: "fr", d: fr }) }));
vi.mock("@/lib/supabase/server", () => ({ getSession: async () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/app",
  useSearchParams: () => new URLSearchParams(),
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));

const text = (html: string): string => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const hrefs = (html: string): string[] => Array.from(html.matchAll(/href="([^"]+)"/g), (m) => m[1].replace(/&amp;/g, "&"));

type Section = "garanties" | "indexation" | "edl" | "charges" | "assurances" | "compteurs";
async function section(name: Section, params: Record<string, string> = {}): Promise<string> {
  const pages = {
    garanties: () => import("@/app/app/garanties/page"),
    indexation: () => import("@/app/app/indexation/page"),
    edl: () => import("@/app/app/edl/page"),
    charges: () => import("@/app/app/charges/page"),
    assurances: () => import("@/app/app/assurances/page"),
    compteurs: () => import("@/app/app/compteurs/page"),
  } as const;
  const { default: Page } = await pages[name]();
  return text(renderToString(await (Page as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>)({ searchParams: Promise.resolve(params) })));
}

describe("a section narrowed to a property", () => {
  const period = cabinet.CHARGE_PERIODS[0].id;
  const cases: Array<[Section, string, string, string, string]> = [
    // section, property, the property's tab, a row of the property, a row of another that must go
    ["garanties", "p-beaulieu", "location", 'data-deposit="dep-3b"', 'data-deposit="dep-k01"'],
    ["indexation", "p-beaulieu", "location", 'data-indexation-lease="l-3b"', 'data-indexation-lease="l-bert"'],
    ["charges", "p-beaulieu", "finances", `data-charge-period="${period}"`, "data-charge-period=\"none\""],
    ["assurances", "p-beaulieu", "technique", "GLI-77120", "HAB-90114"],
    ["compteurs", "p-gare", "technique", "LU-ENO-501822", "LU-ENO-448291"],
  ];
  it.each(cases)("%s names the property, leads back to its tab, keeps its rows and none of another", async (name, property, tab, mine, other) => {
    const html = await section(name, { bien: property });
    expect(html).toContain("data-property-filter");
    expect(hrefs(html)).toContain(`/app/biens/${property}?onglet=${tab}`);
    expect(html).toContain(mine);
    expect(html).not.toContain(other);
    // The whole portfolio is one choice away.
    expect(html).toContain(fr.finance.allProperties);
  });

  it("Charges narrowed to another property lists none of Beaulieu's statements", async () => {
    const html = await section("charges", { bien: "p-bertrange" });
    expect(html).not.toContain(`data-charge-period="${period}"`);
  });

  it("keeps the meter kind it is filtered by, and the property, in every chip", async () => {
    const html = await section("compteurs", { bien: "p-beaulieu", type: "electricite" });
    expect(hrefs(html)).toContain("/app/compteurs?bien=p-beaulieu");
    expect(hrefs(html).some((h) => h.startsWith("/app/compteurs?type=") && h.includes("bien=p-beaulieu"))).toBe(true);
  });

  it("lists every property's rows without the filter", async () => {
    const html = await section("assurances");
    expect(html).toContain("Résidence Beaulieu");
    expect(hrefs(html)).toContain("/app/biens/p-beaulieu?onglet=technique");
  });
});

describe("a property's tabs lead to their sections, narrowed to it", () => {
  const sheet = async (onglet: string) => {
    const { default: Page } = await import("@/app/app/biens/[id]/page");
    return text(renderToString(await Page({ params: Promise.resolve({ id: "p-beaulieu" }), searchParams: Promise.resolve({ onglet }) })));
  };

  it("Technique: its owner, its meters and its policies, each with its section", async () => {
    const html = await sheet("technique");
    expect(html).toContain(fr.bien.owners);
    expect(hrefs(html)).toContain("/app/contacts/c-sci-bealieu");
    expect(hrefs(html)).toContain("/app/compteurs?bien=p-beaulieu");
    expect(hrefs(html)).toContain("/app/assurances?bien=p-beaulieu");
    // The policy's expiry in words, as Assurances says it.
    expect(html).toMatch(/Foyer Assurances[\s\S]*31 déc\. 2026/);
  });

  it("Finances: its service-charge statements, with the same balance as Charges locatives", async () => {
    const html = await sheet("finances");
    expect(html).toContain(fr.hubs.statements);
    expect(hrefs(html)).toContain("/app/charges?bien=p-beaulieu");
    const period = cabinet.CHARGE_PERIODS[0];
    expect(hrefs(html)).toContain(`/app/charges?periode=${period.id}&bien=p-beaulieu`);
  });

  it("Documents: the register narrowed to it", async () => {
    const html = await sheet("documents");
    expect(hrefs(html)).toContain("/app/documents?bien=p-beaulieu");
  });

  it("Historique: its tenancies, past and present, and its leases in Baux", async () => {
    const html = await sheet("historique");
    expect(html).toContain(fr.bien.rentalsTitle);
    expect(hrefs(html)).toContain("/app/baux?bien=p-beaulieu");
  });
});

describe("the lease leads to its property's sections", () => {
  it("Loyers on its lot, the register and Indexation narrowed to its property", async () => {
    const { default: Page } = await import("@/app/app/baux/[id]/page");
    const lease = cabinet.LEASES.find((l) => l.id === "l-3b")!;
    const unit = cabinet.UNITS.find((u) => u.id === lease.unitId)!;
    const loyer = text(renderToString(await Page({ params: Promise.resolve({ id: "l-3b" }), searchParams: Promise.resolve({}) })));
    expect(hrefs(loyer)).toContain(`/app/loyers?propriete=${unit.propertyId}&bien=${unit.id}`);
    const docs = text(renderToString(await Page({ params: Promise.resolve({ id: "l-3b" }), searchParams: Promise.resolve({ onglet: "contrat" }) })));
    expect(hrefs(docs)).toContain(`/app/documents?bien=${unit.propertyId}`);
  });

  it.each([
    ["garantie", "/app/garanties", fr.bien.seeDeposits],
    ["indexation", "/app/indexation", fr.bien.seeIndexation],
    ["edl", "/app/edl", fr.bien.seeEdl],
  ])("its %s tab leads to the section narrowed to its property, in the words every section link uses", async (onglet, section, label) => {
    const { default: Page } = await import("@/app/app/baux/[id]/page");
    const lease = cabinet.LEASES.find((l) => l.id === "l-3b")!;
    const unit = cabinet.UNITS.find((u) => u.id === lease.unitId)!;
    const html = text(renderToString(await Page({ params: Promise.resolve({ id: "l-3b" }), searchParams: Promise.resolve({ onglet }) })));
    expect(hrefs(html)).toContain(`${section}?bien=${unit.propertyId}`);
    expect(html).toContain(label);
  });
});

describe("an owner and their properties name each other", () => {
  it("the owner's contact page lists the properties they own, each leading to its page", async () => {
    const { default: Page } = await import("@/app/app/contacts/[id]/page");
    const owner = "c-sci-bealieu";
    const owned = cabinet.PROPERTIES.filter((p) => p.ownerContactIds.includes(owner));
    expect(owned.length).toBeGreaterThan(0);
    const html = text(renderToString(await Page({ params: Promise.resolve({ id: owner }) })));
    expect(html).toContain(fr.hubs.portfolio);
    for (const p of owned) {
      expect(html).toContain(`data-owner-property="${p.id}"`);
      expect(hrefs(html)).toContain(`/app/biens/${p.id}`);
    }
    // A tenant is no owner: no such list on their page.
    const tenant = text(renderToString(await Page({ params: Promise.resolve({ id: "c-muller" }) })));
    expect(tenant).not.toContain("data-owner-property");
  });
});
