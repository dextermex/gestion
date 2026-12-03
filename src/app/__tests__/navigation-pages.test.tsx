// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fr } from "@/lib/i18n/fr";
import { fmt } from "@/lib/i18n/config";
import { buildEmptyData, orgFromWorkspace } from "@/lib/demo/data-empty";
import type { DemoData } from "@/lib/demo";
import { todayISO } from "@/lib/clock";
import { euros, formatDate, formatMonth } from "@/lib/types";
import * as cabinet from "@/lib/demo/data";

/**
 * Where the manager screens lead on an account's own data. Every card,
 * chip and link of these pages must open something that exists: a screen
 * with content, never an empty page or a control that does nothing. The
 * rows are what the real loader produces, read through the same seam.
 */
const today = todayISO();
const month = today.slice(0, 7);
/** The markup as text: React escapes quotes and ampersands, the dictionary does not. */
const text = (html: string): string => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
/** Every in-app address a rendered page links to. */
const hrefs = (html: string): string[] => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

const property: DemoData["PROPERTIES"][number] = { id: "prop-1", name: "Maison Schmit", address: "1, rue du Test", addressParts: { street: "rue du Test", number: "1", postalCode: "", city: "", country: "LU" }, commune: "Luxembourg", cadastralRef: "", cadastralParts: { commune: "", section: "", number: "" }, type: "house", constructionYear: 2015, completionDate: "", energyClass: "", cpeIssuedOn: "", isCopropriete: false, smokeDetectorsConfirmed: true, ownerContactIds: [], ownershipNote: "", unitsCount: 1, photoUrl: null };
const lease: DemoData["LEASES"][number] = {
  id: "lease-1", seq: 1, unitId: "unit-1", type: "residential", status: "active", tenantContactIds: ["c-tenant"], guarantorContactIds: [], colocation: false,
  startDate: `${Number(month.slice(0, 4)) - 2}-01-01`, endDate: null, rentCents: 125000, chargesCents: 15000, chargesRegime: "advances", depositMonths: 2, depositForm: "cash",
  paymentDay: 1, rfReference: "RF00 1234 0001", lastAdjustmentOn: null, previousRentCents: null, capitalComponents: [], vatRegime: "exempt",
};

/** An empty workspace: what a new account reads. */
function empty(): DemoData {
  return buildEmptyData(orgFromWorkspace({ id: "org-1", name: "Espace test", kind: "owner" }));
}

/** One let house, this month's rent paid, one bill: no fiscal year, no sample record. */
function account(): DemoData {
  return {
    ...empty(),
    CONTACTS: [{ id: "c-tenant", kind: "natural", name: "Lena Schmit", email: null, phone: null, language: "fr", roles: ["tenant"] }],
    PROPERTIES: [property],
    UNITS: [{ id: "unit-1", propertyId: "prop-1", label: "Maison", kind: "dwelling", floor: "", areaSqm: 120, rooms: 4, furnished: false, photoUrl: null }],
    LEASES: [lease],
    RENT_PERIODS: [{ id: "rp-1", leaseId: "lease-1", period: month, dueDate: `${month}-01`, rentCents: 125000, chargesCents: 15000, vatCents: 0, totalCents: 140000, allocatedCents: 140000, status: "paid" }],
    BILLS: [
      { id: "bill-1", direction: "expense", supplierContactId: null, supplierName: "Jos Kirsch", propertyId: "prop-1", unitId: "unit-1", unitLabel: "Maison · Maison Schmit", category: "maintenance_repairs", subject: "Chaudière", docNo: "K-1", docDate: `${month}-02`, dueOn: null, paidOn: null, cashflow: true, vatRatePct: 17, amountCents: 40000, vatCents: 5812, documentId: null, hasDocument: false, createdAt: today },
    ],
    leaseById: () => lease,
    propertyById: () => property,
    leaseTenantNames: () => ["Lena Schmit"],
    leaseUnitLabel: () => "Maison · Maison Schmit",
  };
}

let data: DemoData = account();
let sample = false;
vi.mock("@/lib/demo", () => ({ getDemo: async () => data, isSampleData: async () => sample, getDatasetId: async () => (sample ? "fr" : "real") }));
vi.mock("@/lib/i18n", () => ({ getI18n: async () => ({ locale: "fr", d: fr }) }));
vi.mock("@/lib/workspace", () => ({ getIdentity: async () => ({ userId: "u-1", email: "lena@example.invalid", displayName: "Nadia Kremer", workspaces: [], active: { id: "org-1", name: "Espace test", kind: "owner", role: "owner" } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/app", redirect: (to: string) => { throw new Error(`redirect:${to}`); }, notFound: () => { throw new Error("not-found"); } }));

beforeEach(() => {
  data = account();
  sample = false;
});

describe("Fiscalité on an account's own data", () => {
  const render = async (params: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/app/fiscalite/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };

  it("reads this quarter and the year so far from the rent periods and the bills", async () => {
    const html = await render();
    expect(html).toContain(fr.fiscalite.quarterTitle);
    expect(html).toContain(fr.fiscalite.ytdTitle);
    // 1 400 € of rent in, 400 € of bills out: 1 000 € left, on both cards.
    expect(html.match(/1[\s  .]?000/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain(fr.fiscalite.stepsTitle);
    expect(html).toContain(fr.fiscalite.calendarTitle);
    expect(hrefs(html)).toEqual(expect.arrayContaining(["/app/finance?vue=revenus", "/app/finance?vue=charges"]));
  });

  it("says the pack is not produced yet and offers no control for it", async () => {
    const html = await render();
    expect(html).toContain(fr.fiscalite.packSoonTitle);
    expect(html).toContain(fr.fiscalite.packSoonBody);
    expect(html).not.toContain("/api/fiscalite/pack");
    expect(html).not.toContain(fr.fiscalite.downloadPdf);
    expect(html).not.toContain(fr.fiscalite.tabDetail);
  });

  it("counts one annex per property let in the exercise the next return covers", async () => {
    const html = await render();
    const running = Number(today.slice(0, 4));
    // The return for last year is due on 31 December of this one: it is the one ahead until then.
    expect(html).toContain(fmt(fr.fiscalite.calReturn, { year: running - 1 }));
    expect(html).toContain(fr.fiscalite.stateUpcoming);
    expect(html).not.toContain(fr.fiscalite.stateLate);
  });

  it("keeps the plain empty state for a workspace with nothing recorded", async () => {
    data = empty();
    const html = await render();
    expect(html).toContain(fmt(fr.common.emptyTitle, { section: fr.fiscalite.title }));
    expect(html).not.toContain(fr.fiscalite.quarterTitle);
  });
});

describe("Rapports", () => {
  const render = async () => {
    const { default: Page } = await import("@/app/app/rapports/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve({}) })));
  };

  it("links the tax summary and lists the tax pack as not built on an account without a prepared exercise", async () => {
    const html = await render();
    expect(hrefs(html)).toContain("/app/fiscalite");
    expect(hrefs(html)).not.toContain("/app/fiscalite?vue=detail");
    // The pack's card is there, marked, and is not a link.
    const card = html.slice(html.indexOf(fr.reports.items.taxPack.title) - 600, html.indexOf(fr.reports.items.taxPack.title) + 200);
    expect(card).toContain('aria-disabled="true"');
    expect(card).toContain(fr.reports.soon);
  });
});

describe("Baux", () => {
  const render = async (params: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/app/baux/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };

  it("says there is no lease yet and where one starts, instead of a filter that cannot be reset", async () => {
    data = empty();
    const html = await render();
    expect(html).toContain(fr.baux.noneTitle);
    expect(html).toContain(fr.baux.noneBody);
    expect(html).not.toContain(fr.common.resetFilters);
    expect(hrefs(html)).toContain("/app/biens");
  });

  it("keeps the reset link for a filter that matched nothing", async () => {
    const html = await render({ statut: "preavis" });
    expect(html).toContain(fr.baux.emptyTitle);
    expect(html).toContain(fr.common.resetFilters);
    expect(html).not.toContain(fr.baux.noneTitle);
  });
});

describe("Loyers", () => {
  const render = async (params: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/app/loyers/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };
  /** The month before this one, unpaid and past its due date. */
  const withArrears = (): DemoData => {
    const [y, m] = month.split("-").map(Number);
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const base = account();
    return { ...base, RENT_PERIODS: [...base.RENT_PERIODS, { id: "rp-0", leaseId: "lease-1", period: prev, dueDate: `${prev}-01`, rentCents: 125000, chargesCents: 15000, vatCents: 0, totalCents: 140000, allocatedCents: 0, status: "late" }] };
  };

  it("names the view on screen and offers the way out of it", async () => {
    data = withArrears();
    // The older address of the late view still opens it.
    const html = await render({ vue: "impayes" });
    expect(html).toContain(fr.loyers.tabsAria);
    // The four views are links; the one on screen is marked.
    expect(hrefs(html)).toEqual(expect.arrayContaining(["/app/loyers", "/app/loyers?vue=retard", "/app/loyers?vue=avenir", "/app/loyers?vue=payes"]));
    expect(html).toMatch(new RegExp(`aria-current="page"[^>]*>${fr.loyers.viewLate}`));
    // The lot behind is in this view, with the month it owes.
    expect(html).toContain(fmt(fr.loyers.rowLateOn, { months: "" }).trim());
    // In the paid view it is not, and the screen says so with the way back to every lot.
    const paid = await render({ vue: "payes" });
    expect(paid).toContain(fr.loyers.emptyView);
    expect(hrefs(paid)).toContain("/app/loyers");
  });

  it("keeps the view and the month together in every address", async () => {
    data = withArrears();
    // The month behind, in the late view.
    const late = data.RENT_PERIODS.find((rp) => rp.id === "rp-0")!.period;
    const html = await render({ vue: "retard", mois: late });
    // Choosing a lot keeps the view and the month; changing the view keeps the month.
    expect(hrefs(html)).toContain(`/app/loyers?vue=retard&mois=${late}&bien=unit-1`);
    expect(hrefs(html)).toContain(`/app/loyers?vue=payes&mois=${late}`);
  });

  it("lists a lot once with everything it owes, the months before this one included", async () => {
    data = withArrears();
    const html = await render();
    // One line for the lot; behind: the month before this one (1.400 €), this month being paid.
    expect(html.match(/data-rent-row="unit-1"/g)).toHaveLength(1);
    expect(html).toContain(fmt(fr.loyers.sumBehindSubOne, { n: 1 }));
    expect(html).toMatch(/1[.\u202f\u00a0]?400\s?€/);
    // Its history is beside the list, the month behind in it, open on its reminders.
    expect(html).toContain('id="rp-0"');
  });

  it("narrows to one property when a property's sheet sends for more, and keeps it in every address", async () => {
    data = withArrears();
    const html = await render({ propriete: "prop-1" });
    expect(hrefs(html)).toContain("/app/loyers?vue=retard&propriete=prop-1");
    expect(hrefs(html)).toContain("/app/loyers?propriete=prop-1&bien=unit-1");
    // A property the account does not have is not a filter: everything is listed.
    const unknown = await render({ propriete: "someone-else" });
    expect(hrefs(unknown)).toContain("/app/loyers?vue=retard");
    expect(hrefs(unknown).some((h) => h.includes("someone-else"))).toBe(false);
  });

  it("opens every month Accueil can show", async () => {
    const { monthWindow } = await import("@/lib/months");
    const oldest = monthWindow(month)[0];
    const html = await render({ mois: oldest });
    // The oldest month of the window is shown as asked, not replaced by every month.
    expect(html).toContain(fmt(fr.loyers.sumBehindMonth, { month: formatMonth(oldest, "fr") }));
    expect(html).toContain(fr.loyers.nothingDue);
  });
});

describe("Accueil", () => {
  const render = async (params: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/app/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };

  it("does not say everything is collected while a rent of the month is still to come", async () => {
    const base = account();
    data = { ...base, RENT_PERIODS: base.RENT_PERIODS.map((rp) => ({ ...rp, allocatedCents: 0, status: "pending" as const })) };
    const html = await render();
    expect(html).toContain("0/1");
    expect(html).not.toContain(fr.home.ringAllPaid);
    expect(html).toContain(fmt(fr.home.ringOpen, { n: 1 }));
  });

  it("says everything is collected once every rent of the month is paid", async () => {
    const html = await render();
    expect(html).toContain("1/1");
    expect(html).toContain(fr.home.ringAllPaid);
  });

  it("opens the properties from the lots chip, and Loyers on the month shown from the month chip", async () => {
    const { monthWindow } = await import("@/lib/months");
    const oldest = monthWindow(month)[0];
    const html = await render({ mois: oldest });
    expect(hrefs(html)).toContain("/app/biens");
    expect(hrefs(html)).not.toContain("/app/biens?occupation=vacants");
    expect(hrefs(html)).toContain(`/app/loyers?mois=${oldest}`);
  });
});

describe("États des lieux", () => {
  it("links a session to its lease sheet only when that sheet exists", async () => {
    // The sample cabinet keeps an exit inspection for a tenancy it no longer lists.
    data = cabinet;
    sample = true;
    const { default: Page } = await import("@/app/app/edl/page");
    const html = text(renderToString(await Page({ searchParams: Promise.resolve({}) })));
    const sheets = new Set(cabinet.LEASES.map((l) => l.id));
    const orphan = cabinet.EDLS.find((e) => !sheets.has(e.leaseId))!;
    expect(orphan, "the sample has such a session").toBeDefined();
    expect(html).toContain(orphan.unitLabel);
    expect(hrefs(html)).not.toContain(`/app/baux/${orphan.leaseId}?onglet=edl`);
    for (const e of cabinet.EDLS.filter((x) => sheets.has(x.leaseId))) expect(hrefs(html)).toContain(`/app/baux/${e.leaseId}?onglet=edl`);
  });
});

describe("Finance", () => {
  const render = async (params: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/app/finance/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };
  const twoProperties = (): DemoData => {
    const base = account();
    return { ...base, PROPERTIES: [...base.PROPERTIES, { ...property, id: "prop-2", name: "Studio Gare" }] };
  };

  it("keeps a stretch of months to Trésorerie: the other views are not opened on it", async () => {
    data = twoProperties();
    const html = await render({ periode: "12m", bien: "prop-1" });
    expect(html).toContain(fmt(fr.finance.heroLabel, { month: fr.finance.span12 }));
    const views = hrefs(html).filter((h) => h.startsWith("/app/finance?") && h.includes("vue="));
    expect(views.length).toBeGreaterThan(0);
    for (const h of views) expect(h, h).not.toContain("periode=");
    // The property stays: it is shown, and can be changed, on every view.
    for (const h of views) expect(h, h).toContain("bien=prop-1");
  });

  it("narrowed to a property, leads back to that property's own page, on its Finances tab", async () => {
    data = twoProperties();
    expect(hrefs(await render({ bien: "prop-1" }))).toContain("/app/biens/prop-1?onglet=finances");
  });

  it("reads Revenus for the month on screen even when the address still names a stretch", async () => {
    data = twoProperties();
    const html = await render({ vue: "revenus", periode: "12m" });
    expect(html).toContain(fmt(fr.finance.heroLabel, { month: formatMonth(month, "fr") }));
    expect(html).not.toContain(fmt(fr.finance.heroLabel, { month: fr.finance.span12 }));
    // The property select is there outside Trésorerie; the period select is not.
    expect(html).toContain(`aria-label="${fr.finance.propertyAria}"`);
    expect(html).not.toContain(`aria-label="${fr.finance.periodAria}"`);
  });
});

describe("AML", () => {
  it("says in plain words that the screen is not available on an account's own data", async () => {
    const { default: Page } = await import("@/app/app/aml/page");
    const html = text(renderToString(await Page()));
    expect(html).toContain(fr.aml.soonTitle);
    expect(html).toContain(fr.aml.soonBody);
    // Not the empty state that promises to fill as records arrive: no record would ever fill it.
    expect(html).not.toContain(fr.common.emptyBody);
  });
});

describe("A file that could not be handed over", () => {
  const render = async (params: Record<string, string>) => {
    const { default: Page } = await import("@/app/app/documents/indisponible/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };

  it("says why, leads back to the screen the link was on, and to the documents", async () => {
    const html = await render({ raison: "absent", retour: "/app/loyers?mois=2026-10" });
    expect(html).toContain(fr.errors.fileTitle);
    expect(html).toContain(fr.errors.fileAbsent);
    expect(hrefs(html)).toEqual(["/app/loyers?mois=2026-10", "/app/documents"]);
    expect(text(renderToString(await (await import("@/app/app/documents/indisponible/page")).default({ searchParams: Promise.resolve({ raison: "refuse" }) })))).toContain(fr.errors.fileRefused);
  });

  it("offers to write to the team when the storage failed, and never returns outside the management space", async () => {
    const html = await render({ raison: "echec", retour: "https://example.invalid/app" });
    expect(html).toContain(fr.errors.fileFailed);
    const links = hrefs(html);
    expect(links).not.toContain("https://example.invalid/app");
    expect(links[0]).toBe("/app/documents");
    expect(links.some((h) => h.startsWith("mailto:"))).toBe(true);
    // An unknown reason reads as a failure, not as a missing file.
    expect(await render({ raison: "x" })).toContain(fr.errors.fileFailed);
    expect(hrefs(await render({ retour: "/locataire" }))).not.toContain("/locataire");
  });
});

describe("A property's Finances tab", () => {
  const sheet = async (onglet?: string) => {
    const { default: Page } = await import("@/app/app/biens/[id]/page");
    return text(renderToString(await Page({ params: Promise.resolve({ id: "prop-1" }), searchParams: Promise.resolve(onglet ? { onglet } : {}) })));
  };

  it("reads the year as Finances does once narrowed to the property, with the bill to pay and a way to add one", async () => {
    const html = await sheet("finances");
    const { default: Finance } = await import("@/app/app/finance/page");
    const books = text(renderToString(await Finance({ searchParams: Promise.resolve({ bien: "prop-1", vue: "resultat" }) })));
    // This month's 1 400 € of rent received, a 400 € bill: 1 000 € left, on both screens.
    const result = euros(100000, "fr");
    expect(html).toContain(result);
    expect(books).toContain(result);
    expect(html).toContain(fmt(fr.bien.financeTitle, { year: month.slice(0, 4) }));
    // The unpaid bill is listed once, with the row Finances uses, and can be added to from here.
    expect(html.match(/data-bill="bill-1"/g)?.length).toBe(1);
    expect(html).toContain("data-bill-add");
    expect(hrefs(html)).toContain("/app/finance?bien=prop-1");
  });

  it("is a tab of its own: the overview keeps to the essentials", async () => {
    const overview = await sheet();
    expect(overview).not.toContain("data-property-finances");
    expect(hrefs(overview)).toContain("/app/biens/prop-1?onglet=finances");
    // The payments on the overview lead to the property's own Location tab, not to the portfolio's list.
    expect(hrefs(overview)).not.toContain("/app/loyers");
    // The tenants are written to from their block: the tenancy's conversation, started on the first word.
    expect(hrefs(overview)).toContain(`/app/messages?fil=${encodeURIComponent("lease:lease-1")}`);
    expect(overview).toContain(fr.loyers.actWrite);
  });
});

describe("What a tenancy owes, where the tenancy is listed", () => {
  /** The month before this one, unpaid and past its due date. */
  const withArrears = (): DemoData => {
    const [y, m] = month.split("-").map(Number);
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const base = account();
    return { ...base, RENT_PERIODS: [...base.RENT_PERIODS, { id: "rp-0", leaseId: "lease-1", period: prev, dueDate: `${prev}-01`, rentCents: 125000, chargesCents: 15000, vatCents: 0, totalCents: 140000, allocatedCents: 0, status: "late" }] };
  };

  it("Baux and the tenant's page say the amount behind, every month together, and open it in Loyers", async () => {
    data = withArrears();
    const { default: Baux } = await import("@/app/app/baux/page");
    const list = text(renderToString(await Baux({ searchParams: Promise.resolve({}) })));
    expect(list).toContain(fr.baux.colOwed);
    expect(list.match(/data-owed/g)?.length).toBe(1);
    expect(hrefs(list)).toContain("/app/loyers?bien=unit-1");
    const { default: Contact } = await import("@/app/app/contacts/[id]/page");
    const page = text(renderToString(await Contact({ params: Promise.resolve({ id: "c-tenant" }) })));
    expect(page.match(/data-owed/g)?.length).toBe(1);
    expect(hrefs(page)).toContain("/app/loyers?bien=unit-1");
  });

  it("says nothing when nothing is behind", async () => {
    const { default: Baux } = await import("@/app/app/baux/page");
    expect(text(renderToString(await Baux({ searchParams: Promise.resolve({}) })))).not.toContain("data-owed");
    const { default: Contact } = await import("@/app/app/contacts/[id]/page");
    expect(text(renderToString(await Contact({ params: Promise.resolve({ id: "c-tenant" }) })))).not.toContain("data-owed");
  });
});

describe("Interventions at both levels", () => {
  type Ticket = DemoData["TICKETS"][number];
  const ticket = (over: Partial<Ticket>): Ticket => ({
    id: "t-x", ref: "INT-X", unitId: "unit-1", unitLabel: "Maison · Maison Schmit", leaseId: "lease-1", source: "manager", category: "heating", severity: "routine", status: "new",
    title: "Chaudière", description: null, createdAt: `${today}T08:00:00.000Z`, updatedAt: `${today}T08:00:00.000Z`, closedAt: null, slaDueAt: null, conversationId: null, interventionId: null, attachments: [], workOrder: null,
    ...over,
  });
  /** Two properties: a house with a routine job, a tenant's request and a closed job; a studio with an urgent one that has a cost. */
  const withTickets = (): DemoData => {
    const base = account();
    return {
      ...base,
      PROPERTIES: [...base.PROPERTIES, { ...property, id: "prop-2", name: "Studio Gare" }],
      UNITS: [...base.UNITS, { id: "unit-2", propertyId: "prop-2", label: "Studio", kind: "dwelling", floor: "", areaSqm: 30, rooms: 1, furnished: false, photoUrl: null }],
      TICKETS: [
        ticket({ id: "t-routine", title: "Joint de douche" }),
        ticket({ id: "t-closed", title: "Volet réparé", status: "closed", closedAt: `${today}T09:00:00.000Z` }),
        ticket({ id: "t-request", title: "Fuite sous l'évier", source: "tenant" }),
        ticket({ id: "t-urgent", unitId: "unit-2", unitLabel: "Studio · Studio Gare", title: "Plus d'eau chaude", severity: "urgent", workOrder: { id: "wo-1", status: "scheduled", artisanContactId: null, scheduledAt: null, amountCents: 48000, vatCents: 0 } }),
      ] as DemoData["TICKETS"],
    };
  };
  const section = async (params: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/app/interventions/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };

  it("lists the most pressing first, with its cost, the requests to decide above, and a way to add one", async () => {
    data = withTickets();
    const html = await section();
    expect(html).toContain(fr.interventions.add);
    expect(html.indexOf("Plus d'eau chaude")).toBeLessThan(html.indexOf("Joint de douche"));
    expect(html.indexOf("Joint de douche")).toBeLessThan(html.indexOf("Volet réparé"));
    expect(html).toContain(euros(48000, "fr"));
    // The tenant's request is at home here, above the interventions, waiting for a decision; it is not a row of their table.
    expect(html).toContain(fr.interventions.requestsTitle);
    expect(html).toContain("data-requests-desk");
    expect(html).toContain("Fuite sous l'évier");
    expect(html.indexOf("Fuite sous l'évier")).toBeLessThan(html.indexOf("Plus d'eau chaude"));
    expect(html).not.toContain('data-intervention-open="t-request"');
  });

  it("sends the old tracking view of Messages to the requests' home, and keeps a request's own address in its conversation", async () => {
    data = withTickets();
    const { default: Messages } = await import("@/app/app/messages/page");
    await expect(Messages({ searchParams: Promise.resolve({ onglet: "demandes" }) })).rejects.toThrow("redirect:/app/interventions#demandes");
    const html = text(renderToString(await Messages({ searchParams: Promise.resolve({ demande: "t-request" }) })));
    expect(html).toContain("data-requests-home");
    expect(hrefs(html)).toContain("/app/interventions#demandes");
    expect(html).not.toContain('role="tablist"');
  });

  it("narrows to one property and leads back to it", async () => {
    data = withTickets();
    const html = await section({ bien: "prop-2" });
    expect(html).toContain("Plus d'eau chaude");
    expect(html).not.toContain("Joint de douche");
    expect(html).not.toContain("Fuite sous l'évier");
    expect(hrefs(html)).toContain("/app/biens/prop-2?onglet=interventions");
  });

  it("on a property's tab: its own interventions, a way to add one there, and the section narrowed to it", async () => {
    data = withTickets();
    const { default: Page } = await import("@/app/app/biens/[id]/page");
    const html = text(renderToString(await Page({ params: Promise.resolve({ id: "prop-1" }), searchParams: Promise.resolve({ onglet: "interventions" }) })));
    expect(html).toContain("Joint de douche");
    expect(html).not.toContain("Plus d'eau chaude");
    expect(html).toContain(fr.interventions.add);
    expect(hrefs(html)).toContain("/app/interventions?bien=prop-1");
  });
  it("on a property's tab: a tenant's request still waiting for a decision, on the same desk as the section; none on another property, none once settled", async () => {
    data = withTickets();
    const { default: Page } = await import("@/app/app/biens/[id]/page");
    const tab = async (id: string) => text(renderToString(await Page({ params: Promise.resolve({ id }), searchParams: Promise.resolve({ onglet: "interventions" }) })));
    const house = await tab("prop-1");
    expect(house).toContain("data-requests-desk");
    expect(house).toContain(fr.interventions.requestsTitle);
    expect(house).toContain("Fuite sous l'évier");
    // Decided above the work, never a row of it.
    expect(house.indexOf("Fuite sous l'évier")).toBeLessThan(house.indexOf("Joint de douche"));
    expect(house).not.toContain('data-intervention-open="t-request"');
    const studio = await tab("prop-2");
    expect(studio).not.toContain("data-requests-desk");
    // Settled without an intervention: it lives in Interventions and its conversation, the tab stays a list of work.
    data = { ...withTickets(), TICKETS: withTickets().TICKETS.map((t) => (t.id === "t-request" ? { ...t, status: "closed", closedAt: `${today}T10:00:00.000Z` } : t)) };
    expect(await tab("prop-1")).not.toContain("data-requests-desk");
  });
});

describe("Baux across the portfolio", () => {
  /** Two properties: the house's lease may be indexed now; the studio's ends on a notice in two months. */
  const twoLeases = (): DemoData => {
    const base = account();
    const [y, m] = month.split("-").map(Number);
    const end = `${m + 2 > 12 ? y + 1 : y}-${String(((m + 1) % 12) + 1).padStart(2, "0")}-15`;
    const house = { ...lease, capitalComponents: [{ year: 2019, amount: 100_000_000, kind: "construction" as const }] };
    const studio = { ...lease, id: "lease-2", seq: 2, unitId: "unit-2", status: "notice" as const, endDate: end };
    return {
      ...base,
      PROPERTIES: [...base.PROPERTIES, { ...property, id: "prop-2", name: "Studio Gare" }],
      UNITS: [...base.UNITS, { id: "unit-2", propertyId: "prop-2", label: "Studio", kind: "dwelling", floor: "", areaSqm: 30, rooms: 1, furnished: false, photoUrl: null }],
      LEASES: [house, studio],
      leaseById: (id: string) => [house, studio].find((l) => l.id === id)!,
      leaseUnitLabel: (l: { id: string }) => (l.id === "lease-2" ? "Studio · Studio Gare" : "Maison · Maison Schmit"),
    };
  };
  const render = async (params: Record<string, string> = {}) => {
    const { default: Page } = await import("@/app/app/baux/page");
    return text(renderToString(await Page({ searchParams: Promise.resolve(params) })));
  };

  it("says what comes next on each lease, and lists them nearest first in its own view", async () => {
    data = twoLeases();
    const html = await render();
    expect(html).toContain(fr.baux.aheadIndexNow);
    expect(html).toContain('data-ahead="ends"');
    expect(hrefs(html)).toContain("/app/baux/lease-1?onglet=indexation");
    const view = await render({ statut: "avenir" });
    expect(view.indexOf('data-ahead="indexation_now"')).toBeLessThan(view.indexOf('data-ahead="ends"'));
  });

  it("narrows to one property, keeps the view, and leads back to the property", async () => {
    data = twoLeases();
    const html = await render({ bien: "prop-2", statut: "avenir" });
    expect(html).toContain('data-ahead="ends"');
    expect(html).not.toContain('data-ahead="indexation_now"');
    expect(hrefs(html)).toContain("/app/biens/prop-2?onglet=location");
    // The status chips keep the property.
    expect(hrefs(html)).toContain("/app/baux?statut=actifs&bien=prop-2");
  });
});

describe("A tenancy at both levels", () => {
  it("the property's Location tab opens each of the lease's sections in Baux", async () => {
    const { default: Sheet } = await import("@/app/app/biens/[id]/page");
    const html = text(renderToString(await Sheet({ params: Promise.resolve({ id: "prop-1" }), searchParams: Promise.resolve({ onglet: "location" }) })));
    expect(hrefs(html)).toContain("/app/baux/lease-1");
    expect(hrefs(html)).toContain("/app/baux/lease-1?onglet=garantie");
    expect(hrefs(html)).toContain("/app/baux/lease-1?onglet=edl");
    expect(html).toContain(fr.bien.openRental);
  });
});

describe("Échéances légales by property", () => {
  it("narrows the calendar to one property, and the property's Technique tab leads there", async () => {
    const base = account();
    data = { ...base, PROPERTIES: [{ ...property, cpeIssuedOn: "2020-03-01" }, { ...property, id: "prop-2", name: "Studio Gare", cpeIssuedOn: "2021-05-01" }] };
    const { default: Page } = await import("@/app/app/conformite/page");
    const all = text(renderToString(await Page({ searchParams: Promise.resolve({}) })));
    const one = text(renderToString(await Page({ searchParams: Promise.resolve({ bien: "prop-2" }) })));
    // Each certificate expires ten years on (the validity is a legal parameter): two dates on the whole calendar, one on the narrowed one.
    const studio = formatDate("2031-05-01", "fr");
    const house = formatDate("2030-03-01", "fr");
    expect(all).toContain(studio);
    expect(all).toContain(house);
    expect(one).toContain(studio);
    expect(one).not.toContain(house);
    expect(hrefs(one)).toContain("/app/biens/prop-2?onglet=technique");
    const { default: Sheet } = await import("@/app/app/biens/[id]/page");
    const technique = text(renderToString(await Sheet({ params: Promise.resolve({ id: "prop-1" }), searchParams: Promise.resolve({ onglet: "technique" }) })));
    expect(hrefs(technique)).toContain("/app/conformite?bien=prop-1");
  });
});

describe("Rapports", () => {
  it("lists the true reports and exports first, then the shortcuts", async () => {
    const { default: Page } = await import("@/app/app/rapports/page");
    const html = text(renderToString(await Page({ searchParams: Promise.resolve({}) })));
    const exportsAt = html.indexOf(fr.reports.gExports);
    expect(exportsAt).toBeGreaterThan(-1);
    expect(exportsAt).toBeLessThan(html.indexOf(fr.reports.gFin));
    // The tax pack and the year's result open the reports group; the cash flow is a shortcut after it.
    expect(html.indexOf(fr.reports.items.taxPack.title)).toBeLessThan(html.indexOf(fr.reports.items.cashflow.title));
    expect(html.indexOf(fr.reports.items.yearResult.title)).toBeLessThan(html.indexOf(fr.reports.items.cashflow.title));
  });
});

describe("A new account's sections with nothing in them", () => {
  const pages = {
    garanties: [() => import("@/app/app/garanties/page"), fr.garanties.title, fr.hubs.deposits],
    charges: [() => import("@/app/app/charges/page"), fr.charges.title, fr.hubs.statements],
    conformite: [() => import("@/app/app/conformite/page"), fr.conformite.title, fr.conformite.title],
    indexation: [() => import("@/app/app/indexation/page"), fr.indexation.title, fr.hubs.indexation],
    edl: [() => import("@/app/app/edl/page"), fr.edl.title, fr.hubs.edl],
    messages: [() => import("@/app/app/messages/page"), fr.messages.title, fr.hubs.messages],
  } as const;

  it.each(Object.keys(pages) as Array<keyof typeof pages>)("%s keeps its title above the empty state, as every section does", async (name) => {
    data = empty();
    const [load, title, section] = pages[name];
    const { default: Page } = await load();
    const html = text(renderToString(await (Page as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>)({ searchParams: Promise.resolve({}) })));
    expect(html).toMatch(new RegExp(`<h1[^>]*>${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</h1>`));
    expect(html).toContain(fmt(fr.common.emptyTitle, { section }));
  });

  it("AML, opened by its address on an account it does not serve yet, keeps its title above the notice", async () => {
    data = empty();
    const { default: Page } = await import("@/app/app/aml/page");
    const html = text(renderToString(await (Page as () => Promise<React.ReactElement>)()));
    expect(html).toMatch(new RegExp(`<h1[^>]*>${fr.aml.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</h1>`));
    expect(html).toContain(fr.aml.soonTitle);
  });
});
