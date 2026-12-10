import { describe, expect, it } from "vitest";
import { FOLDER_MAX, folderLines, folderName, folderRefusal, folderTotals, folderWithin, type Folder } from "@/lib/documents/folders";
import { cellChanged, cellValue, draftChanges, draftPayload, draftWithout, setCell, type Draft, type MatrixRow } from "@/lib/documents/matrix";
import { filterDocuments, summariseDocuments } from "@/lib/documents/summary";

/**
 * The register's folders and the matrix's draft, as pure rules: what a
 * folder may be, how the folders read, what a prepared change amounts to
 * and what is sent on confirmation.
 */
const F: Folder[] = [
  { id: "a", name: "Résidence Beaulieu", parentId: null },
  { id: "a1", name: "Copropriété", parentId: "a" },
  { id: "a1x", name: "2025", parentId: "a1" },
  { id: "a1xy", name: "AG", parentId: "a1x" },
  { id: "b", name: "acquisitions", parentId: null },
  { id: "c", name: "Baux 10", parentId: null },
  { id: "d", name: "Baux 9", parentId: null },
];

describe("folders", () => {
  it("keeps a name on one line, trimmed and bounded", () => {
    expect(folderName("  Copropriété \n 2025  ")).toBe("Copropriété 2025");
    expect(folderName(" \t ")).toBe("");
    expect(folderName("x".repeat(200))).toHaveLength(80);
  });

  it("reads the folders in order, each followed by what it holds, numbers as a person sorts them", () => {
    const lines = folderLines(F, "fr");
    expect(lines.map((f) => f.id)).toEqual(["b", "d", "c", "a", "a1", "a1x", "a1xy"]);
    expect(lines.find((f) => f.id === "a1x")).toMatchObject({ depth: 3, path: ["Résidence Beaulieu", "Copropriété", "2025"] });
  });

  it("reads a folder whose parent is not there at the root, and never drops one", () => {
    const lines = folderLines([{ id: "x", name: "Orphelin", parentId: "gone" }, { id: "y", name: "Boucle", parentId: "y" }], "fr");
    expect(lines.map((f) => [f.id, f.depth])).toEqual([
      ["y", 1],
      ["x", 1],
    ]);
  });

  it("knows what sits inside a folder, and counts the pieces of the folders inside it", () => {
    expect([...folderWithin(F, "a1")].sort()).toEqual(["a1", "a1x", "a1xy"]);
    expect(folderTotals(F, { a: 1, a1: 2, a1xy: 4, b: 3 })).toMatchObject({ a: 7, a1: 6, a1x: 4, a1xy: 4, b: 3, c: 0 });
  });

  it("refuses a nameless folder, a second of the same name in the same place, a missing parent", () => {
    expect(folderRefusal(F, { id: null, name: "  ", parentId: null })).toBe("name");
    expect(folderRefusal(F, { id: null, name: "ACQUISITIONS ", parentId: null })).toBe("duplicate");
    expect(folderRefusal(F, { id: null, name: "Acquisitions", parentId: "a" })).toBeNull();
    expect(folderRefusal(F, { id: null, name: "Notes", parentId: "nowhere" })).toBe("parent");
    expect(folderRefusal(F, { id: "b", name: "acquisitions", parentId: null })).toBeNull();
  });

  it("holds four levels: no fifth, and a moved folder brings its own levels with it", () => {
    expect(folderRefusal(F, { id: null, name: "PV", parentId: "a1xy" })).toBe("too_deep");
    expect(folderRefusal(F, { id: null, name: "PV", parentId: "a1x" })).toBeNull();
    // "a1" carries three levels: under "b" it would reach a fourth, under "c" then "b" a fifth.
    expect(folderRefusal(F, { id: "a1", name: "Copropriété", parentId: "b" })).toBeNull();
    expect(folderRefusal(F, { id: "a", name: "Résidence Beaulieu", parentId: "b" })).toBe("too_deep");
  });

  it("never puts a folder inside itself or inside what it holds", () => {
    expect(folderRefusal(F, { id: "a", name: "Résidence Beaulieu", parentId: "a" })).toBe("inside_itself");
    expect(folderRefusal(F, { id: "a", name: "Résidence Beaulieu", parentId: "a1x" })).toBe("inside_itself");
  });

  it("stops at what a workspace may hold", () => {
    const many = Array.from({ length: FOLDER_MAX }, (_, i) => ({ id: `f${i}`, name: `Dossier ${i}`, parentId: null }));
    expect(folderRefusal(many, { id: null, name: "Un de plus", parentId: null })).toBe("too_many");
    expect(folderRefusal(many, { id: "f1", name: "Renommé", parentId: null })).toBeNull();
  });
});

describe("the register read by folder and by record", () => {
  const docs = [
    { name: "Bail", relatedLabel: "Apt 3B", klass: "lease", sealed: true, retentionUntil: null, createdAt: "2026-01-01", folderId: "a", relatedType: "lease", sizeKb: 800 },
    { name: "Facture", relatedLabel: "INT-1", klass: "invoice", sealed: false, retentionUntil: null, createdAt: "2026-02-01", folderId: null, relatedType: "ticket", sizeKb: 200 },
    { name: "Acte", relatedLabel: "Gare", klass: "deed", sealed: true, retentionUntil: null, createdAt: "2026-03-01", relatedType: "property", sizeKb: 4000 },
  ];
  it("narrows to the pieces filed directly in a folder, and to what they hang off", () => {
    expect(filterDocuments(docs, { folderId: "a" }, "2026-06-01").map((d) => d.name)).toEqual(["Bail"]);
    expect(filterDocuments(docs, { relatedTypes: ["property", "unit"] }, "2026-06-01").map((d) => d.name)).toEqual(["Acte"]);
    expect(filterDocuments(docs, { relatedTypes: ["lease"], folderId: "b" }, "2026-06-01")).toEqual([]);
  });
  it("adds up what the pieces weigh", () => {
    expect(summariseDocuments(docs, "2026-06-01").sizeKb).toBe(5000);
  });
});

const row = (over: Partial<MatrixRow> = {}): MatrixRow => ({ id: "d1", name: "Facture Krier.pdf", klass: "other", folderId: null, related: { type: "property", id: "p1" }, typeLocked: false, recordLocked: false, ...over });

describe("the matrix draft", () => {
  it("prepares a change per cell and shows it in place of what the register holds", () => {
    const r = row();
    let draft: Draft = {};
    draft = setCell(draft, r, { klass: "invoice" });
    draft = setCell(draft, r, { folderId: "a" });
    expect(cellValue(draft, r, "klass")).toBe("invoice");
    expect(cellValue(draft, r, "folderId")).toBe("a");
    expect(cellValue(draft, r, "related")).toEqual({ type: "property", id: "p1" });
    expect(cellChanged(draft, "d1", "klass")).toBe(true);
    expect(cellChanged(draft, "d1", "related")).toBe(false);
  });

  it("forgets a cell set back to what the register holds, and the line with its last cell", () => {
    const r = row();
    let draft = setCell({}, r, { klass: "invoice" });
    draft = setCell(draft, r, { related: { type: "lease", id: "l1" } });
    draft = setCell(draft, r, { klass: "other" });
    expect(draft).toEqual({ d1: { related: { type: "lease", id: "l1" } } });
    draft = setCell(draft, r, { related: { type: "property", id: "p1" } });
    expect(draft).toEqual({});
  });

  it("can take a piece out of its folder and off its record, which is a change like another", () => {
    const r = row({ folderId: "a" });
    const draft = setCell(setCell({}, r, { folderId: null }), r, { related: null });
    expect(draftPayload(draft)).toEqual([{ id: "d1", folderId: null, related: null }]);
  });

  it("leaves a locked cell alone: a sealed piece keeps its type, a held piece its record, both can be filed", () => {
    const sealed = row({ typeLocked: true, recordLocked: true });
    let draft = setCell({}, sealed, { klass: "invoice" });
    draft = setCell(draft, sealed, { related: null });
    expect(draft).toEqual({});
    draft = setCell(draft, sealed, { folderId: "a" });
    expect(draft).toEqual({ d1: { folderId: "a" } });
  });

  it("lists every change in the order of the lines, before and after, and sends only the cells that changed", () => {
    const a = row();
    const b = row({ id: "d2", name: "Bail.pdf", klass: "lease", folderId: "a" });
    let draft = setCell({}, b, { folderId: null });
    draft = setCell(draft, a, { klass: "invoice" });
    draft = setCell(draft, a, { related: { type: "contact", id: "c1" } });
    expect(draftChanges(draft, [a, b])).toEqual([
      { id: "d1", name: "Facture Krier.pdf", field: "klass", from: "other", to: "invoice" },
      { id: "d1", name: "Facture Krier.pdf", field: "related", from: { type: "property", id: "p1" }, to: { type: "contact", id: "c1" } },
      { id: "d2", name: "Bail.pdf", field: "folderId", from: "a", to: null },
    ]);
    expect(draftPayload(draft)).toEqual(
      expect.arrayContaining([
        { id: "d2", folderId: null },
        { id: "d1", class: "invoice", related: { type: "contact", id: "c1" } },
      ]),
    );
    expect(draftWithout(draft, ["d1"])).toEqual({ d2: { folderId: null } });
  });
});
