import { beforeEach, describe, expect, it } from "vitest";
import { arrangeDocuments, changeFolder, createFolder, parseArrangement, readFolders, removeFolder } from "@/lib/gestion/document-folders";
import { reclassDocument } from "@/lib/gestion/documents";
import { MATRIX_BATCH_MAX } from "@/lib/documents/matrix";
import { FakeDb } from "./helpers/fake-postgrest";
import { ORG, OTHER_ORG, ctxFor, hydrate, seedProperty } from "./helpers/tenancy";

/**
 * The register rearranged, on one database: folders made and moved under
 * the rules, pieces filed, hung off another record or put on another shelf,
 * and what is refused: a sealed piece's type and record, a request's own
 * piece, a folder or a record of another workspace.
 */
let db: FakeDb;
const piece = (over: Record<string, unknown> = {}) =>
  String(
    db.insertRow("documents", {
      org_id: ORG,
      class: "other",
      retention_class: "accounting_10y",
      retention_until: "2036-01-01",
      name: "Facture Krier.pdf",
      storage_path: `${ORG}/documents/a.pdf`,
      sealed: false,
      related_type: null,
      related_id: null,
      shared_with_tenant: false,
      created_at: "2026-03-01T10:00:00.000Z",
      ...over,
    }).id,
  );
const read = (id: string) => db.table("documents").find((d) => d.id === id)!;

beforeEach(() => {
  db = new FakeDb("2026-06-01");
});

describe("folders of the register", () => {
  it("makes a folder, one inside it, and reads them back", async () => {
    const ctx = ctxFor(db);
    const top = await createFolder(ctx, { name: "  Résidence  Beaulieu ", parentId: null });
    if ("error" in top) throw new Error(top.error);
    expect(top.name).toBe("Résidence Beaulieu");
    const inside = await createFolder(ctx, { name: "Copropriété", parentId: top.id });
    if ("error" in inside) throw new Error(inside.error);
    const folders = await readFolders(ctx);
    expect(folders).toEqual(expect.arrayContaining([{ id: top.id, name: "Résidence Beaulieu", parentId: null }, { id: inside.id, name: "Copropriété", parentId: top.id }]));
  });

  it("says why a folder is refused, before anything is written", async () => {
    const ctx = ctxFor(db);
    const top = await createFolder(ctx, { name: "Fiscal", parentId: null });
    if ("error" in top) throw new Error(top.error);
    expect(await createFolder(ctx, { name: "fiscal", parentId: null })).toEqual({ error: "duplicate" });
    expect(await createFolder(ctx, { name: " ", parentId: null })).toEqual({ error: "name" });
    expect(await createFolder(ctx, { name: "Ailleurs", parentId: "0f0f0f0f-0000-4000-8000-000000000404" })).toEqual({ error: "parent" });
    expect(await changeFolder(ctx, top.id, { parentId: top.id })).toEqual({ error: "inside_itself" });
    expect(db.table("document_folders")).toHaveLength(1);
  });

  it("never lets one workspace use another's folder", async () => {
    const theirs = await createFolder(ctxFor(db, OTHER_ORG), { name: "Chez eux", parentId: null });
    if ("error" in theirs) throw new Error(theirs.error);
    const ctx = ctxFor(db);
    expect(await createFolder(ctx, { name: "Chez nous", parentId: theirs.id })).toEqual({ error: "parent" });
    expect(await changeFolder(ctx, theirs.id, { name: "Pris" })).toEqual({ error: "not_found" });
    expect(await removeFolder(ctx, theirs.id)).toEqual({ error: "not_found" });
    const id = piece();
    expect(await reclassDocument(ctx, id, { folderId: theirs.id })).toEqual({ error: "invalid" });
    expect(read(id).folder_id ?? null).toBeNull();
  });

  it("renames a folder, moves it, and takes it out", async () => {
    const ctx = ctxFor(db);
    const a = await createFolder(ctx, { name: "A", parentId: null });
    const b = await createFolder(ctx, { name: "B", parentId: null });
    if ("error" in a || "error" in b) throw new Error("setup");
    expect(await changeFolder(ctx, b.id, { name: "Baux", parentId: a.id })).toEqual({ id: b.id, name: "Baux", parentId: a.id });
    expect(await removeFolder(ctx, b.id)).toEqual({ removed: true });
    expect(db.table("document_folders").map((f) => f.id)).toEqual([a.id]);
  });

  it("answers that the base is not ready when the folders are not there yet", async () => {
    db.absent.add("document_folders");
    expect(await readFolders(ctxFor(db))).toEqual({ error: "schema_outdated" });
    expect(await createFolder(ctxFor(db), { name: "A", parentId: null })).toEqual({ error: "schema_outdated" });
  });
});

describe("a piece rearranged", () => {
  it("is filed in a folder, then taken out of it, whether or not it is sealed", async () => {
    const ctx = ctxFor(db);
    const folder = await createFolder(ctx, { name: "Fiscal", parentId: null });
    if ("error" in folder) throw new Error(folder.error);
    const sealed = piece({ sealed: true, class: "lease" });
    expect(await reclassDocument(ctx, sealed, { folderId: folder.id })).toMatchObject({ id: sealed });
    expect(read(sealed)).toMatchObject({ folder_id: folder.id, class: "lease", sealed: true });
    expect(await reclassDocument(ctx, sealed, { folderId: null })).toMatchObject({ id: sealed });
    expect(read(sealed).folder_id).toBeNull();
  });

  it("is hung off another record of the workspace, and is then no longer in front of the former tenants", async () => {
    const ctx = ctxFor(db);
    const { propertyId } = seedProperty(db);
    const id = piece({ related_type: "lease", related_id: "0f0f0f0f-0000-4000-8000-0000000000aa", shared_with_tenant: true });
    expect(await reclassDocument(ctx, id, { related: { type: "property", id: propertyId } })).toMatchObject({ id });
    expect(read(id)).toMatchObject({ related_type: "property", related_id: propertyId, shared_with_tenant: false });
    expect(await reclassDocument(ctx, id, { related: null })).toMatchObject({ id });
    expect(read(id)).toMatchObject({ related_type: null, related_id: null });
  });

  it("refuses a record that is not the workspace's, or is not one a piece is hung off by hand", async () => {
    const ctx = ctxFor(db);
    const theirs = seedProperty(db, OTHER_ORG, "Chez eux");
    const id = piece();
    expect(await reclassDocument(ctx, id, { related: { type: "property", id: theirs.propertyId } })).toEqual({ error: "invalid" });
    expect(await reclassDocument(ctx, id, { related: { type: "ticket" as "property", id: "x" } })).toEqual({ error: "invalid" });
    expect(read(id).related_type).toBeNull();
  });

  it("keeps a sealed piece, a produced piece and a request's own piece on their record", async () => {
    const ctx = ctxFor(db);
    const { propertyId } = seedProperty(db);
    const to = { type: "property" as const, id: propertyId };
    const sealed = piece({ sealed: true });
    expect(await reclassDocument(ctx, sealed, { related: to })).toEqual({ error: "sealed" });
    const produced = piece({ storage_path: `${ORG}/documents/b.pdf` });
    db.insertRow("generated_documents", { org_id: ORG, document_id: produced, kind: "rent_receipt", source_id: "x" });
    expect(await reclassDocument(ctx, produced, { related: to })).toEqual({ error: "produced" });
    const requested = piece({ related_type: "ticket", related_id: "0f0f0f0f-0000-4000-8000-0000000000bb", storage_path: `${ORG}/documents/c.pdf` });
    expect(await reclassDocument(ctx, requested, { related: to })).toEqual({ error: "in_use" });
    const billed = piece({ storage_path: `${ORG}/documents/d.pdf` });
    db.insertRow("bills", { org_id: ORG, document_id: billed, amount_cents: 1000 });
    expect(await reclassDocument(ctx, billed, { related: to })).toEqual({ error: "in_use" });
    for (const id of [sealed, produced, billed]) expect(read(id).related_type).toBeNull();
    expect(read(requested).related_type).toBe("ticket");
  });

  it("writes the confirmed changes a piece at a time: one refusal does not hold the others back", async () => {
    const ctx = ctxFor(db);
    const folder = await createFolder(ctx, { name: "Fiscal", parentId: null });
    if ("error" in folder) throw new Error(folder.error);
    const open = piece();
    const sealed = piece({ sealed: true, storage_path: `${ORG}/documents/s.pdf` });
    const result = await arrangeDocuments(ctx, [
      { id: open, klass: "invoice", folderId: folder.id },
      { id: sealed, klass: "invoice" },
      { id: "0f0f0f0f-0000-4000-8000-000000000404", folderId: folder.id },
    ]);
    expect(result).toEqual({ done: [open], refused: [{ id: sealed, error: "sealed" }, { id: "0f0f0f0f-0000-4000-8000-000000000404", error: "not_found" }] });
    expect(read(open)).toMatchObject({ class: "invoice", folder_id: folder.id, retention_class: "accounting_10y" });
    expect(read(sealed).class).toBe("other");
  });

  it("shows the folder on the register's lines and counts each folder's pieces", async () => {
    const ctx = ctxFor(db);
    const folder = await createFolder(ctx, { name: "Fiscal", parentId: null });
    if ("error" in folder) throw new Error(folder.error);
    const a = piece();
    piece({ storage_path: `${ORG}/documents/z.pdf`, name: "Autre.pdf" });
    await reclassDocument(ctx, a, { folderId: folder.id });
    const data = await hydrate(db, ORG, { documentFolders: true });
    expect(data.FOLDERS_READY).toBe(true);
    expect(data.DOCUMENT_FOLDERS).toEqual([{ id: folder.id, name: "Fiscal", parentId: null }]);
    expect(data.DOCUMENT_FOLDER_COUNTS).toEqual({ [folder.id]: 1 });
    expect(data.DOCUMENTS.find((d) => d.id === a)?.folderId).toBe(folder.id);
    const inside = await hydrate(db, ORG, { documentFolders: true, documentFilter: { folderId: folder.id } });
    expect(inside.DOCUMENTS.map((d) => d.id)).toEqual([a]);
  });

  it("reads the register as before on a base without folders", async () => {
    db.absent.add("document_folders");
    const a = piece();
    const data = await hydrate(db, ORG, { documentFolders: true });
    expect(data.FOLDERS_READY).toBe(false);
    expect(data.DOCUMENT_FOLDERS).toEqual([]);
    expect(data.DOCUMENTS.map((d) => d.id)).toEqual([a]);
    expect(data.DEGRADED ?? []).not.toContain("document_folders");
  });
});

describe("what a confirmation may carry", () => {
  it("reads a sound body", () => {
    expect(parseArrangement({ changes: [{ id: "d1", class: "invoice", folderId: null, related: { type: "lease", id: "l1" } }, { id: "d2", related: null }] })).toEqual([
      { id: "d1", klass: "invoice", folderId: null, related: { type: "lease", id: "l1" } },
      { id: "d2", related: null },
    ]);
  });
  it("refuses anything else whole", () => {
    expect(parseArrangement(null)).toBeNull();
    expect(parseArrangement({ changes: [] })).toBeNull();
    expect(parseArrangement({ changes: [{ id: "d1" }] })).toBeNull();
    expect(parseArrangement({ changes: [{ id: "d1", class: "poem" }] })).toBeNull();
    expect(parseArrangement({ changes: [{ id: "d1", related: { type: "ticket", id: "t1" } }] })).toBeNull();
    expect(parseArrangement({ changes: [{ id: "d1", folderId: 3 }] })).toBeNull();
    expect(parseArrangement({ changes: [{ id: "d1", folderId: "a" }, { id: "d1", folderId: "b" }] })).toBeNull();
    expect(parseArrangement({ changes: Array.from({ length: MATRIX_BATCH_MAX + 1 }, (_, i) => ({ id: `d${i}`, folderId: null })) })).toBeNull();
  });
});
