// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DocumentUpload from "@/components/gestion/DocumentUpload";
import { fr } from "@/lib/i18n/fr";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/app/biens/p-1" }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

/** A piece added from a property's page starts attached to that property (or to the lot's tenancy). */
describe("a document added where one stands", () => {
  const upload = (defaultRelated?: string) => (
    <DocumentUpload
      classes={[{ value: "other", label: "Autre" }]}
      properties={[{ id: "p-1", label: "Maison Schmit" }, { id: "p-2", label: "Studio Gare" }]}
      leases={[{ id: "l-1", label: "Studio · Studio Gare" }]}
      writable={false}
      sampleNote={null}
      labels={{ ...fr.documents, close: fr.common.close }}
      recognition={false}
      locale="fr"
      defaultRelated={defaultRelated}
    />
  );
  const relatedSelect = () => [...document.querySelectorAll<HTMLSelectElement>("select")].find((s) => [...s.options].some((o) => o.value === "property:p-1"))!;

  it("opens on the property the page is about, and on nothing from the register", async () => {
    await act(async () => root.render(upload("property:p-2")));
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === fr.documents.add)!.click());
    expect(relatedSelect().value).toBe("property:p-2");
    await act(async () => root.render(<></>));
    await act(async () => root.render(upload()));
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === fr.documents.add)!.click());
    expect(relatedSelect().value).toBe("");
  });
});
