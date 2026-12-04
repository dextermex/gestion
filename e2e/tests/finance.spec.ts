import { expect, test } from "@playwright/test";
import { createHouse, daysFromNow, foldGettingStarted, letLot, mail, signIn, signUp, unfold } from "./helpers";

/**
 * The register and the books, on the real database. A piece is uploaded
 * from Documents into the workspace's private folder and read back through
 * the signed address its row opens; a kind the bucket refuses is refused; a
 * piece for another workspace's record is not found; the register pages as
 * the address asks. A bill enters the books with its invoice, shows as due,
 * is marked paid, its piece opens from the row and sits in the register; a
 * bill without a readable amount, one on a foreign lot and a payment date
 * in the future are refused. Every row and every file is written and read
 * under the caller's own token, through the same policies as production.
 */
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const owner = { first: "Claire", last: "Hoffmann", email: mail("owner") };
const tenant = { first: "Tom", last: "Reuter", email: mail("tenant") };
const houseName = `Maison Reuter ${Date.now().toString(36)}`;
const today = new Date().toISOString().slice(0, 10);
/** A day as the product's date field reads it: day, month, year. */
const frDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** A file the bucket takes: a minimal PDF, the same bytes every time so the read-back can be compared. */
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: PDF });
const NOBODY = "00000000-0000-4000-8000-000000000000";
/** An amount as the screens print it, spacing left open: "1 240,00" whatever the thousands separator. */
const printed = (cents: number): RegExp => {
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return new RegExp(`${whole},${String(cents % 100).padStart(2, "0")}`);
};

let unitId = "";
let documentId = "";

test("the owner lets a house", async ({ page }) => {
  await signUp(page, owner);
  ({ unitId } = await createHouse(page, houseName));
  await letLot(page, unitId, tenant);
});

test("documents: a piece uploaded from the register, read back through its signed address, the wrong kind and a foreign record refused", async ({ page }) => {
  await signIn(page, owner.email);
  await page.goto("/app/documents");
  await foldGettingStarted(page);
  await page.getByRole("button", { name: "Ajouter un document" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#document-file").setInputFiles(pdf("quittance-septembre.pdf"));
  // The file's name is offered as the piece's; the owner names it herself.
  await expect(dialog.getByLabel("Nom", { exact: true })).toHaveValue("quittance-septembre.pdf");
  await dialog.getByLabel("Nom", { exact: true }).fill("Quittance septembre");
  await dialog.getByLabel("Classe").selectOption("receipt");
  await dialog.getByLabel("Rattaché à").selectOption({ label: houseName });
  const stored = page.waitForResponse((r) => r.url().endsWith("/api/documents") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Téléverser" }).click();
  const res = await stored;
  expect(res.status(), "the piece is stored").toBe(201);
  const body = (await res.json()) as { id: string; name: string; sizeBytes: number; sha256: string };
  documentId = body.id;
  expect(body.name).toBe("Quittance septembre");
  expect(body.sizeBytes).toBe(PDF.length);
  expect(body.sha256).toMatch(/^[0-9a-f]{64}$/);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Document ajouté." })).toBeVisible();
  // The row: the name opens the file, the property it hangs off is named, the class is the one chosen.
  const link = page.locator(`[data-document-file="${documentId}"]`);
  await expect(link).toHaveText("Quittance septembre");
  const row = page.locator("tr").filter({ has: link });
  await expect(row).toContainText(houseName);
  await expect(row).toContainText("Reçu");
  await expect(row).not.toContainText("Référence sans fichier");
  // The file itself, through the signed address the link opens: the bytes that went in.
  const file = await page.request.get(`/api/documents/${documentId}/fichier`);
  expect(file.status(), "the signed address serves the file").toBe(200);
  expect(Buffer.from(await file.body()).equals(PDF), "the same bytes come back").toBe(true);
  // A kind the bucket does not take.
  const refused = await page.request.post("/api/documents", {
    multipart: { file: { name: "script.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") }, class: "other", name: "script" },
  });
  expect(refused.status(), "an executable is refused").toBe(415);
  // A piece for a record that is not this workspace's, and one with no class.
  const foreign = await page.request.post("/api/documents", { multipart: { file: pdf("x.pdf"), class: "other", name: "x", relatedType: "property", relatedId: NOBODY } });
  expect(foreign.status(), "another workspace's record is not found").toBe(404);
  const unclassed = await page.request.post("/api/documents", { multipart: { file: pdf("x.pdf"), class: "poem", name: "x" } });
  expect(unclassed.status()).toBe(400);
  // A piece nobody registered has no file to serve.
  expect((await page.request.get(`/api/documents/${NOBODY}/fichier`, { maxRedirects: 0 })).status()).toBe(404);
});

test("documents: the register pages as the address asks, bounded", async ({ page }) => {
  await signIn(page, owner.email);
  // Two more pieces straight through the door.
  for (const name of ["facture-eau.pdf", "attestation-assurance.pdf"]) {
    const res = await page.request.post("/api/documents", { multipart: { file: pdf(name), class: "invoice", name } });
    expect(res.status(), `${name} is stored`).toBe(201);
  }
  await page.goto("/app/documents?taille=2");
  const nav = page.locator("[data-pagination]");
  await expect(nav).toContainText(/Page 1 sur [2-9]/);
  await expect(page.locator("[data-document-file]")).toHaveCount(2);
  // Newest first: the last two pieces open the register.
  await expect(page.locator("[data-document-file]").first()).toHaveText("attestation-assurance.pdf");
  await nav.getByRole("link", { name: "Suivante" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator("[data-pagination]")).toContainText(/Page 2 sur [2-9]/);
  await expect(page.locator("[data-document-file]").first()).toBeVisible();
  // A size or a page the address may not ask for is bounded, never an error: everything on one page.
  await page.goto("/app/documents?taille=0&page=-3");
  await expect(page.locator(`[data-document-file="${documentId}"]`)).toBeVisible();
  await expect(page.locator("[data-document-file]").filter({ hasText: "facture-eau.pdf" })).toBeVisible();
  await expect(page.locator("[data-pagination]")).toHaveCount(0);
});

test("documents: a folder is made and a piece filed in it; the matrix prepares changes and writes them on confirmation only", async ({ page }) => {
  await signIn(page, owner.email);
  await page.goto("/app/documents");
  await foldGettingStarted(page);
  // A folder of the desk's own, made from the register.
  await page.locator('[data-folder-new="button"]').click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Un document se range dans un seul dossier à la fois.");
  await dialog.getByLabel("Nom", { exact: true }).fill("Maison Reuter");
  const made = page.waitForResponse((r) => r.url().endsWith("/api/documents/dossiers") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Créer le dossier" }).click();
  const madeRes = await made;
  expect(madeRes.ok(), "the folder is written").toBe(true);
  const folderId = ((await madeRes.json()) as { folder: { id: string } }).folder.id;
  await expect(dialog).toBeHidden();
  await expect(page.locator(`[data-folder-tile="${folderId}"]`)).toContainText("Maison Reuter");
  // The same name at the same place, a folder inside a folder nobody holds, and a fifth level: refused.
  expect((await page.request.post("/api/documents/dossiers", { data: { name: " maison reuter " } })).status(), "one folder per name and place").toBe(409);
  expect((await page.request.post("/api/documents/dossiers", { data: { name: "Ailleurs", parentId: NOBODY } })).status(), "a folder sits in a folder of its own workspace").toBe(400);
  let parent = folderId;
  for (const name of ["Niveau 2", "Niveau 3", "Niveau 4"]) {
    const res = await page.request.post("/api/documents/dossiers", { data: { name, parentId: parent } });
    expect(res.ok(), `${name} is written`).toBe(true);
    parent = ((await res.json()) as { folder: { id: string } }).folder.id;
  }
  expect((await page.request.post("/api/documents/dossiers", { data: { name: "Niveau 5", parentId: parent } })).status(), "four levels at most").toBe(400);
  expect((await page.request.patch(`/api/documents/dossiers/${folderId}`, { data: { name: "Maison Reuter", parentId: parent } })).status(), "a folder does not sit inside itself").toBe(400);

  // The matrix: a click prepares, nothing is written before the confirmation.
  await page.goto("/app/documents/matrice");
  const cell = (id: string, field: string) => page.locator(`[data-matrix-row="${id}"] [data-matrix-cell="${field}"]`);
  await expect(cell(documentId, "klass")).toHaveText("Reçu");
  await expect(cell(documentId, "folderId")).toHaveText("Aucun dossier");
  await cell(documentId, "folderId").click();
  await page.locator(`[data-matrix-picker] [data-matrix-option="${folderId}"]`).click();
  await cell(documentId, "klass").click();
  await page.locator('[data-matrix-picker] [data-matrix-option="invoice"]').click();
  await expect(page.locator("[data-matrix-count]")).toHaveText("2 changements préparés");
  await expect(cell(documentId, "folderId")).toHaveAttribute("data-matrix-changed", "yes");
  // Read again from the database: still as it was.
  await page.goto("/app/documents");
  await expect(page.locator("tr").filter({ has: page.locator(`[data-document-file="${documentId}"]`) })).toContainText("Reçu");
  await expect(page.locator(`[data-folder-tile="${folderId}"]`)).toContainText(/0 documents?/);

  await page.goto("/app/documents/matrice");
  await cell(documentId, "folderId").click();
  await page.locator(`[data-matrix-picker] [data-matrix-option="${folderId}"]`).click();
  await cell(documentId, "klass").click();
  await page.locator('[data-matrix-picker] [data-matrix-option="invoice"]').click();
  await page.locator("[data-matrix-review]").click();
  const review = page.locator("[data-matrix-reviewing]");
  await expect(review.locator("[data-matrix-change]")).toHaveCount(2);
  await expect(review).toContainText("Maison Reuter");
  const written = page.waitForResponse((r) => r.url().endsWith("/api/documents/rangement") && r.request().method() === "POST");
  await page.locator("[data-matrix-confirm]").click();
  const writtenRes = await written;
  expect(writtenRes.ok()).toBe(true);
  expect(((await writtenRes.json()) as { done: string[]; refused: unknown[] }).done).toEqual([documentId]);
  await expect(page.locator("[data-matrix-note]")).toHaveText("1 document mis à jour.");
  await expect(page.locator("[data-matrix-bar]")).toHaveCount(0);
  await expect(cell(documentId, "klass")).toHaveText("Facture");
  await expect(cell(documentId, "folderId")).toHaveText("Maison Reuter");

  // The folder holds the piece, and only it; the register still lists every piece.
  await page.goto(`/app/documents?dossier=${folderId}`);
  await expect(page.locator(`[data-folder-open="${folderId}"]`)).toContainText("Maison Reuter");
  await expect(page.locator("[data-document-file]")).toHaveCount(1);
  await expect(page.locator(`[data-document-file="${documentId}"]`)).toBeVisible();
  // What the door refuses: a folder nobody holds, a record of another workspace, a change with no cell.
  const foreign = await page.request.post("/api/documents/rangement", { data: { changes: [{ id: documentId, folderId: NOBODY }, { id: NOBODY, class: "other" }] } });
  expect(foreign.ok()).toBe(true);
  expect(((await foreign.json()) as { done: string[]; refused: Array<{ id: string }> }).done, "neither is written").toEqual([]);
  expect((await page.request.post("/api/documents/rangement", { data: { changes: [{ id: documentId, related: { type: "property", id: NOBODY } }] } }).then((r) => r.json() as Promise<{ done: string[] }>)).done).toEqual([]);
  expect((await page.request.post("/api/documents/rangement", { data: { changes: [{ id: documentId }] } })).status()).toBe(400);
  // The folder goes, with what it held; the piece stays in the register, in no folder.
  expect((await page.request.delete(`/api/documents/dossiers/${folderId}`)).ok()).toBe(true);
  await page.goto(`/app/documents?dossier=${folderId}`);
  await expect(page).toHaveURL(/\/app\/documents$/);
  await expect(page.locator(`[data-document-file="${documentId}"]`)).toHaveText("Quittance septembre");
  await expect(page.locator("[data-folder-tile]")).toHaveCount(0);
});

test("finance: a bill with its invoice enters the books, is due, is marked paid, its piece opens; a bad amount, a foreign lot and a future payment are refused", async ({ page }) => {
  await signIn(page, owner.email);
  await page.goto("/app/finance");
  await foldGettingStarted(page);
  await expect(page.getByText("Aucune facture pour l'instant.")).toBeVisible();
  await page.locator("[data-bill-add]").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#bill-file").setInputFiles(pdf("facture-chaudiere.pdf"));
  await expect(dialog).toContainText("facture-chaudiere.pdf");
  // What every bill needs first; what an accountant asks for waits under "Plus de détails".
  await dialog.getByLabel("Montant").fill("1240");
  await dialog.getByLabel("Objet").fill("Entretien chaudière");
  // No lot and no category are chosen for the owner: a bill sits on the lot they pick, in the bucket they pick.
  await expect(dialog.getByLabel("Bien / lot")).toHaveValue("");
  await dialog.getByLabel("Bien / lot").selectOption({ index: 1 });
  await dialog.getByLabel("Date du document").fill(frDay(today));
  await expect(dialog.getByLabel("Catégorie")).toHaveValue("");
  await dialog.getByLabel("Catégorie").selectOption("maintenance_repairs");
  await dialog.getByLabel("TVA").selectOption("17");
  await dialog.getByText("Plus de détails").click();
  await dialog.getByLabel("N° de document").fill("F-2026-118");
  await dialog.getByLabel("Échéance").fill(frDay(daysFromNow(30)));
  const created = page.waitForResponse((r) => r.url().endsWith("/api/finance/factures") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Enregistrer la facture" }).click();
  const res = await created;
  expect(res.status(), "the bill is written").toBe(201);
  const bill = (await res.json()) as { id: string; documentId: string | null; amountCents: number; vatCents: number };
  // The total is the amount entered; the VAT inside it is derived once, on the server.
  expect([bill.amountCents, bill.vatCents]).toEqual([124000, 18017]);
  expect(bill.documentId, "the invoice is registered with the bill").not.toBeNull();
  await expect(dialog.getByRole("status").filter({ hasText: "Facture enregistrée." })).toBeVisible();
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await expect(dialog).toBeHidden();

  const row = page.locator(`[data-bill="${bill.id}"]`);
  // A bill is a row; its details, its piece and its one action wait inside.
  await unfold(row);
  await expect(row).toContainText("Entretien chaudière");
  await expect(row).toContainText("F-2026-118");
  await expect(row).toContainText(houseName);
  await expect(row).toContainText(printed(124000));
  await expect(row).toContainText(printed(18017));
  await expect(row).toContainText("À payer");
  const openDoc = row.getByRole("link", { name: "Voir la pièce" });
  await expect(openDoc).toHaveAttribute("href", `/api/documents/${bill.documentId}/fichier`);
  const file = await page.request.get(`/api/documents/${bill.documentId}/fichier`);
  expect(file.status(), "the invoice opens through its signed address").toBe(200);

  // Paid today, from the row; the books say so after a reload too.
  const paid = page.waitForResponse((r) => r.url().includes(`/api/finance/factures/${bill.id}`) && r.request().method() === "PATCH");
  await row.locator(`[data-bill-paid="${bill.id}"]`).click();
  expect((await paid).ok(), "the payment date is written").toBe(true);
  await expect(row.getByRole("status")).toContainText("marquée payée");
  await page.reload();
  await expect(page.locator(`[data-bill="${bill.id}"]`)).toContainText("Payée");
  await expect(page.locator(`[data-bill="${bill.id}"] [data-bill-paid]`)).toHaveCount(0);

  // The invoice is in the register, as an invoice, with its file.
  await page.goto("/app/documents");
  const piece = page.locator(`[data-document-file="${bill.documentId}"]`);
  await expect(piece).toHaveText("facture-chaudiere.pdf");
  await expect(page.locator("tr").filter({ has: piece })).toContainText("Facture");

  // What the books refuse: no readable amount, a lot of another workspace, a payment date in the future.
  const bad = await page.request.post("/api/finance/factures", { multipart: { subject: "Sans montant", category: "other_frais", vatRate: "17", amount: "abc", direction: "expense" } });
  expect(bad.status(), "a bill needs an amount").toBe(400);
  expect(((await bad.json()) as { problem: string }).problem).toBe("amount");
  const foreign = await page.request.post("/api/finance/factures", {
    multipart: { subject: "Lot étranger", category: "other_frais", vatRate: "17", amount: "10", direction: "expense", unitId: NOBODY },
  });
  expect(foreign.status(), "a foreign lot is refused").toBe(400);
  const early = await page.request.patch(`/api/finance/factures/${bill.id}`, { data: { paidOn: daysFromNow(3) } });
  expect(early.status(), "a payment cannot be dated in the future").toBe(400);
  expect((await page.request.patch(`/api/finance/factures/${NOBODY}`, { data: { paidOn: today } })).status()).toBe(404);
});
