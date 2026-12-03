// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LotGrid, { LOTS_PAGE, type LotCardView } from "@/components/gestion/LotGrid";
import { lotGridLabels } from "@/lib/gestion/lot-grid-labels";
import { fr } from "@/lib/i18n/fr";

/**
 * A building of three hundred lots on the Lots tab: the page shows a first
 * set and says how many there are, groups them by floor with each floor's
 * figures, narrows to the lots behind on their rent, finds one by its tenant,
 * and never draws three hundred photographs at once.
 */
let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(search) }));
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Thirty floors of ten lots. On each floor: seven let (one of them behind), two free, one with a dossier.
const lots: LotCardView[] = Array.from({ length: 300 }, (_, i) => {
  const floor = Math.floor(i / 10) + 1;
  const place = (i % 10) + 1;
  const state = place <= 6 ? "let" : place === 7 ? "behind" : place <= 9 ? "vacant" : "draft";
  const let_ = state === "let" || state === "behind";
  return {
    id: `u-${i}`,
    href: `/app/biens/p/lots/u-${i}`,
    label: `Apt ${floor}.${String(place).padStart(2, "0")}`,
    family: "apartments",
    kindLabel: "Appartement",
    kind: "apartment",
    photoUrl: null,
    floor: String(floor),
    areaLabel: "50 m²",
    bedroomsLabel: "",
    tenant: let_ ? (i === 123 ? "Élodie Würth" : `Locataire ${i}`) : "",
    draftLabel: state === "draft" ? "Dossier en préparation · 3/9 étapes" : "",
    rentLabel: let_ ? "1 200 €/mois" : "",
    status: let_ ? { label: state === "behind" ? "En retard" : "Payé", color: "bg-emerald-100 text-emerald-800" } : null,
    lettable: true,
    state,
    floorRank: floor,
    areaSqm: 50,
    monthlyCents: let_ ? 120000 : 0,
    owedCents: state === "behind" ? 240000 : 0,
  } as LotCardView;
});
const counts = { apartments: 300, commercial: 0, parking: 0, other: 0 };

let host: HTMLDivElement;
let root: Root;
const cards = () => host.querySelectorAll("[data-lots] li").length;
const text = (selector: string) => (host.querySelector(selector)?.textContent ?? "").replace(/ | /g, " ");
const click = async (selector: string) => act(async () => (host.querySelector(selector) as HTMLElement).click());
const type = async (value: string) =>
  act(async () => {
    const input = host.querySelector("[data-lots] input[type=search]") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeEach(async () => {
  search = "";
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const mount = async () => act(async () => root.render(<LotGrid lots={lots} counts={counts} labels={lotGridLabels(fr, lots.length)} locale="fr" />));

describe("the Lots tab of a large building", () => {
  it("draws a first set, by floor from the top, and says what the whole building adds up to", async () => {
    await mount();
    expect(cards()).toBe(LOTS_PAGE);
    expect(text("[data-lots-count]")).toContain("300 sur 300 lots");
    // 300 lots of 50 m²; 210 let at 1 200 €, 30 of them two months behind. The thousands mark is the locale's own.
    expect(text("[data-lots-count]")).toMatch(/15.?000 m²/);
    expect(text("[data-lots-count]")).toMatch(/252.000 €\/mois/);
    expect(text("[data-lots-count]")).toMatch(/72.000 € en retard/);
    const floors = [...host.querySelectorAll("[data-floor]")].map((f) => f.getAttribute("data-floor"));
    expect(floors.slice(0, 3)).toEqual(["30", "29", "28"]);
    expect(text('[data-floor="30"] h3 span')).toBe("Étage 30");
    expect(text('[data-floor="30"]')).toContain("10 lots · 7 occupés · 3 libres");
  });

  it("shows more on request, a set at a time", async () => {
    await mount();
    expect(text("[data-lots-more]")).toBe(`Afficher ${LOTS_PAGE} lots de plus`);
    await click("[data-lots-more]");
    expect(cards()).toBe(LOTS_PAGE * 2);
  });

  it("narrows to the lots behind on their rent, with their count on the chip", async () => {
    await mount();
    expect(text('[data-state="behind"]')).toContain("30");
    await click('[data-state="behind"]');
    expect(cards()).toBe(30);
    expect(text("[data-lots-count]")).toContain("30 sur 300 lots");
    expect(host.querySelector("[data-lots-more]")).toBeNull();
  });

  it("finds a lot by its tenant, without case or accent", async () => {
    await mount();
    await type("elodie wurth");
    expect(cards()).toBe(1);
    expect(host.querySelector("[data-lots] li")?.textContent).toContain("Apt 13.04");
  });

  it("opens on the view its address names", async () => {
    search = "etat=vacant&tri=nom&q=apt+2.";
    await mount();
    // "2." is in the names of floors 2, 12 and 22: three floors, each with two free lots and one dossier, by name.
    expect(cards()).toBe(9);
    expect(host.querySelector("[data-floor]")).toBeNull();
    expect(host.querySelector("[data-lots] li")?.textContent).toContain("Apt 2.08");
  });
});
