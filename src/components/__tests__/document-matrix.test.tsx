// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DocumentMatrix, { type MatrixViewRow } from "@/components/gestion/documents/DocumentMatrix";
import { matrixLabels } from "@/lib/documents/folder-labels";
import { fr } from "@/lib/i18n/fr";

/**
 * The documents matrix: a click prepares a change and writes nothing; the
 * bar counts what is prepared; the review lists it, before and after; only
 * the confirmation sends it, once, with the cells that changed.
 */
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROWS: MatrixViewRow[] = [
  { id: "d1", name: "Facture Krier.pdf", klass: "other", folderId: null, related: { type: "property", id: "p1" }, typeLocked: false, recordLocked: false, subtitle: "8 août 2026 · 210 Ko", relatedLabel: "Résidence Beaulieu", sealed: false },
  { id: "d2", name: "Bail Apt 3B.pdf", klass: "lease", folderId: "f1", related: { type: "lease", id: "l1" }, typeLocked: true, recordLocked: true, subtitle: "20 mars 2023 · 842 Ko", relatedLabel: "Apt 3B", sealed: true },
];
const CLASSES = [
  { value: "other", label: "Autre" },
  { value: "invoice", label: "Facture" },
  { value: "lease", label: "Bail" },
];
const FOLDERS = [
  { value: "f1", label: "Résidence Beaulieu" },
  { value: "f2", label: "Fiscal" },
];
const RECORDS = [
  { value: "property:p1", label: "Résidence Beaulieu", group: "Biens" },
  { value: "lease:l1", label: "Apt 3B · Muller", group: "Baux" },
  { value: "contact:c1", label: "Krier Chauffage", group: "Contacts" },
];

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

async function show(writable = true, rows = ROWS) {
  await act(async () => {
    root.render(<DocumentMatrix rows={rows} classes={CLASSES} folders={FOLDERS} records={RECORDS} writable={writable} sampleNote="Exemple." labels={matrixLabels(fr)} />);
  });
}
const click = (el: Element | null) => act(async () => (el as HTMLElement).click());
const cell = (row: string, field: string) => host.querySelector(`[data-matrix-row="${row}"] [data-matrix-cell="${field}"]`);
const option = (value: string) => document.querySelector(`[data-matrix-picker] [data-matrix-option="${value}"]`);
async function choose(row: string, field: string, value: string) {
  await click(cell(row, field));
  expect(document.querySelector("[data-matrix-picker]")).not.toBeNull();
  await click(option(value));
  expect(document.querySelector("[data-matrix-picker]")).toBeNull();
}

describe("the documents matrix", () => {
  it("reads each piece on a line, with no bar while nothing is prepared", async () => {
    await show();
    expect(cell("d1", "klass")?.textContent).toBe("Autre");
    expect(cell("d1", "folderId")?.textContent).toBe(fr.documents.folderNone);
    expect(cell("d1", "related")?.textContent).toBe("Résidence Beaulieu");
    expect(cell("d2", "folderId")?.textContent).toBe("Résidence Beaulieu");
    expect(host.querySelector("[data-matrix-bar]")).toBeNull();
  });

  it("keeps a sealed piece's type and record out of reach, and still lets it be filed", async () => {
    await show();
    expect(cell("d2", "klass")?.tagName).toBe("SPAN");
    expect(cell("d2", "related")?.hasAttribute("data-matrix-locked")).toBe(true);
    expect(cell("d2", "folderId")?.tagName).toBe("BUTTON");
  });

  it("prepares changes cell by cell and sends nothing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await show();
    await choose("d1", "klass", "invoice");
    await choose("d1", "folderId", "f2");
    expect(cell("d1", "klass")?.textContent).toBe("Facture");
    expect(cell("d1", "klass")?.getAttribute("data-matrix-changed")).toBe("yes");
    expect(host.querySelector("[data-matrix-count]")?.textContent).toBe("2 changements préparés");
    // Set back to what the register holds, a cell leaves the draft.
    await choose("d1", "klass", "other");
    expect(host.querySelector("[data-matrix-count]")?.textContent).toBe("1 changement préparé");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists the changes before and after, and writes them once on confirmation", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, done: ["d1"], refused: [{ id: "d2", error: "sealed" }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await show();
    await choose("d1", "klass", "invoice");
    await choose("d1", "related", "contact:c1");
    await choose("d2", "folderId", "");
    await click(host.querySelector("[data-matrix-review]"));
    const lines = [...document.querySelectorAll("[data-matrix-reviewing] [data-matrix-change]")];
    expect(lines.map((l) => l.getAttribute("data-matrix-change"))).toEqual(["klass", "related", "folderId"]);
    expect(lines[0].querySelector(".mx-review-from")?.textContent).toBe("Autre");
    expect(lines[0].querySelector(".mx-review-to")?.textContent).toBe("Facture");
    expect(lines[1].querySelector(".mx-review-to")?.textContent).toBe("Krier Chauffage");
    expect(lines[2].querySelector(".mx-review-to")?.textContent).toBe(fr.documents.folderNone);
    expect(document.querySelector("[data-matrix-reviewing]")?.textContent).toContain(fr.documents.reviewShareNote);
    expect(fetchMock).not.toHaveBeenCalled();

    await click(document.querySelector("[data-matrix-confirm]"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/documents/rangement");
    expect(JSON.parse(String(init.body))).toEqual({
      changes: expect.arrayContaining([
        { id: "d1", class: "invoice", related: { type: "contact", id: "c1" } },
        { id: "d2", folderId: null },
      ]),
    });
    // What was written leaves the draft; what was refused stays prepared, with its reason.
    expect(host.querySelector("[data-matrix-note]")?.textContent).toBe("1 document mis à jour.");
    expect(host.querySelector("[data-matrix-count]")?.textContent).toBe("1 changement préparé");
    expect(host.querySelector('[data-matrix-row="d2"] [data-matrix-refused]')?.textContent).toBe(fr.documents.refusedSealed);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("drops one change from the review, or all of them from the bar", async () => {
    await show();
    await choose("d1", "klass", "invoice");
    await choose("d1", "folderId", "f1");
    await click(host.querySelector("[data-matrix-review]"));
    await click(document.querySelector('[data-matrix-change="klass"] button'));
    expect(document.querySelectorAll("[data-matrix-reviewing] [data-matrix-change]")).toHaveLength(1);
    expect(cell("d1", "klass")?.textContent).toBe("Autre");
    await click(host.querySelector("[data-matrix-bar] button"));
    expect(host.querySelector("[data-matrix-bar]")).toBeNull();
    expect(cell("d1", "folderId")?.textContent).toBe(fr.documents.folderNone);
  });

  it("writes nothing on a sample cabinet, and says so", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await show(false);
    await choose("d1", "klass", "invoice");
    await click(host.querySelector("[data-matrix-review]"));
    await click(document.querySelector("[data-matrix-confirm]"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.querySelector("[data-matrix-reviewing] [role=alert]")?.textContent).toBe("Exemple.");
  });
});
