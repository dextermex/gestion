// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsForm from "@/components/gestion/SettingsForm";
import { LESSOR } from "@/lib/demo/data";
import type { DemoLessor } from "@/lib/demo/data";
import { settingsLabels } from "@/lib/gestion/settings-labels";
import { fr } from "@/lib/i18n/fr";

/**
 * The workspace screen: lines that are read, cards that open in place, and
 * one bar that saves what was changed. A line with nothing in it offers to
 * add it; nothing is sent until the bar's button is pressed.
 */
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EMPTY: DemoLessor = {
  ...LESSOR,
  legalName: "", signatoryName: "", addressStreet: "", addressNumber: "", postalCode: "", city: "", country: "LU",
  email: "", phone: "", iban: "", bic: "", holderName: "", lessorKind: "", civility: "", birthDate: "", birthPlace: "",
  nationality: "", legalForm: "", rcsNumber: "", signatoryRole: "", complete: false,
};
const LANGS = [{ value: "fr", label: "Français" }];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  refresh.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function show(initial: DemoLessor, writable = true) {
  await act(async () => {
    root.render(<SettingsForm initial={initial} languages={LANGS} writable={writable} sampleNote="Exemple." locale="fr" labels={settingsLabels(fr)} />);
  });
}
const click = (el: Element | null) => act(async () => (el as HTMLElement).click());
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  return act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("the workspace screen", () => {
  it("reads what the workspace holds, the IBAN in fours, and shows no bar while nothing changed", async () => {
    await show(LESSOR);
    expect(host.querySelector('[data-settings-value="legalName"]')?.textContent).toBe(LESSOR.legalName);
    expect(host.querySelector('[data-settings-value="iban"]')?.textContent).toMatch(/^([A-Z0-9]{4} )+[A-Z0-9]{1,4}$/);
    expect(host.querySelector('[data-settings-value="iban"]')?.textContent?.replace(/ /g, "")).toBe(LESSOR.iban.replace(/ /g, ""));
    expect(host.querySelectorAll("input:not([type=checkbox])")).toHaveLength(0);
    expect(host.querySelector("[data-settings-add]")).toBeNull();
    expect(host.querySelector("[data-settings-savebar]")).toBeNull();
  });

  it("offers to add each line an empty workspace lacks, and opens its card", async () => {
    await show(EMPTY);
    const adds = [...host.querySelectorAll("[data-settings-add]")].map((b) => b.getAttribute("data-settings-add"));
    expect(adds).toEqual(expect.arrayContaining(["legalName", "signatoryName", "address", "email", "phone", "iban", "bic", "holderName"]));
    expect(host.querySelector("[data-settings-value]")?.getAttribute("data-settings-value")).toBe("documentLang");
    await click(host.querySelector('[data-settings-add="iban"]'));
    const card = host.querySelector('[data-settings-group="payment"]')!;
    expect(card.querySelectorAll("input")).toHaveLength(3);
    expect(host.querySelector('[data-settings-group="identity"] input')).toBeNull();
    expect(host.querySelector("[data-settings-savebar]")).not.toBeNull();
  });

  it("saves every open card in one request, then reads the new values", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit = {}) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    await show(EMPTY);
    await click(host.querySelector('[data-settings-edit="identity"]'));
    await click(host.querySelector('[data-settings-edit="payment"]'));
    const inputs = (g: string) => [...host.querySelectorAll<HTMLInputElement>(`[data-settings-group="${g}"] input`)];
    await type(inputs("identity")[0], "Nora Kremer");
    await type(inputs("payment")[0], "LU28 0019 4006 4475 0000");
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ legalName: "Nora Kremer", iban: "LU28 0019 4006 4475 0000" });
    expect(host.querySelector('[data-settings-value="legalName"]')?.textContent).toBe("Nora Kremer");
    expect(host.querySelector('[data-settings-value="iban"]')?.textContent).toBe("LU28 0019 4006 4475 0000");
    expect(host.querySelector("[data-settings-savebar]")).toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).toBe(fr.reglages.lessorSaved);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("cancelling gives back what the workspace holds, and a sample cabinet sends nothing", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await show(LESSOR, false);
    await click(host.querySelector('[data-settings-edit="identity"]'));
    const name = host.querySelector<HTMLInputElement>('[data-settings-group="identity"] input')!;
    await type(name, "Autre nom");
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Exemple.");
    const cancel = [...host.querySelectorAll("[data-settings-savebar] button")].find((b) => b.textContent === fr.common.cancel)!;
    await click(cancel);
    expect(host.querySelector('[data-settings-value="legalName"]')?.textContent).toBe(LESSOR.legalName);
    expect(host.querySelector("[data-settings-savebar]")).toBeNull();
  });

  it("a notification switch is a real checkbox, and changing it asks to be saved", async () => {
    await show(LESSOR);
    const box = host.querySelector<HTMLInputElement>("[data-settings-notify-tenant]")!;
    expect(box.type).toBe("checkbox");
    await click(box);
    expect(box.checked).toBe(!LESSOR.notifyTenantMessages);
    expect(host.querySelector("[data-settings-savebar]")).not.toBeNull();
  });
});
