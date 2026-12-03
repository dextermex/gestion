import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

/**
 * The moves every flow is made of, written once. Each one drives the real
 * screens by their visible French labels (the dictionaries are typed, so a
 * renamed label breaks the suite loudly) and waits for the outcome the
 * database produced, never for a timer.
 */

export const PASSWORD = "E2e-Passw0rd-Morada!";

/** A fresh, unmistakable address per run: the database is real, so nothing may collide. */
export function mail(who: string): string {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `${who}.${stamp}@e2e.morada.test`;
}

export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);
export const daysFromNow = (n: number): string => isoDate(new Date(Date.now() + n * 86_400_000));
/** An ISO day as the product's own date field takes it: day, month, year. */
export const frDay = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export interface Person {
  first: string;
  last: string;
  email: string;
}

/**
 * Create an account. Account creation in the product is phone-first
 * (/inscription), and this local stack has no SMS provider; the phone funnel
 * has its own suite (e2e/signup: the account, the questions saved in the
 * iPhone app's keys, the offer's outcome, the space). So the account is
 * registered through GoTrue's public signup endpoint with the publishable key
 * (no service role, the same metadata the email registration always wrote),
 * then signed in on the real door and landed where `next` says. It carries no
 * `morada_signup`, like every account from the email registration:
 * `resumeStep` reads it as finished, so the door opens its space with no
 * question, no trial screen and, on a deployment without Stripe (CI), no
 * payment step.
 */
export async function createAccount(person: Person): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must point at the local stack");
  const res = await fetch(`${url}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ email: person.email, password: PASSWORD, data: { first_name: person.first, last_name: person.last, phone: "", preferred_language: "fr" } }),
  });
  if (!res.ok) throw new Error(`signup for ${person.email} failed: ${res.status} ${await res.text()}`);
}

export async function signUp(page: Page, person: Person, next = "/app"): Promise<void> {
  await createAccount(person);
  await signIn(page, person.email, next);
}

/**
 * The application accepts a request that changes something only from its own
 * pages: a browser says so in the `Origin` header of every POST, PATCH and
 * DELETE it sends. The specs also call routes directly (`page.request`),
 * with the browser's cookies but outside any page, and such a call carries
 * no `Origin` of its own. From here on the calls of this browser context
 * state the origin a page of the application would state, so the real check
 * stays on throughout; a header a spec sets itself wins.
 */
const SPOKEN_FOR = Symbol("same-origin requests");
export function speakAsThePage(page: Page): void {
  const request = page.context().request as APIRequestContext & { [SPOKEN_FOR]?: true };
  if (request[SPOKEN_FOR]) return;
  const origin = new URL(page.url()).origin;
  for (const method of ["post", "patch", "put", "delete"] as const) {
    const send = request[method].bind(request);
    request[method] = (url, options) => send(url, { ...options, headers: { origin, ...options?.headers } });
  }
  request[SPOKEN_FOR] = true;
}

/** Sign in on the door, leaving whatever account the browser still holds. */
/**
 * The guided tour dims the page on a first arrival and after each setup step
 * (src/components/gestion/onboarding/SetupTour.tsx). Every spec but its own
 * starts with it off on its browser: `signIn` does it, and a spec that signs
 * in by its own steps calls this first. guided-setup.spec.ts turns it back on
 * for its tab (`sessionStorage["e2e.tour"] = "on"`), which this respects.
 */
export async function quietTour(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("e2e.tour") !== "on") localStorage.setItem("morada.tour.seen", "off");
    } catch {
      /* storage refused: the tour's own first-paint check then decides */
    }
  });
}

export async function signIn(page: Page, email: string, next = "/app"): Promise<void> {
  await quietTour(page);
  // The door opens the space of whoever is signed in already (it used to name the account and wait): the account this
  // browser still holds is left first, which is what signing out does to this browser.
  await page.context().clearCookies({ name: /^morada_auth(\.\d+)?$/ });
  await page.goto(`/connexion?next=${encodeURIComponent(next)}`);
  speakAsThePage(page);
  await leaveSignedInAccountIfAny(page);
  await page.locator("#signup-email").fill(email);
  await page.locator("form button[type=submit]").click();
  await page.locator("#login-password").fill(PASSWORD);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL((url) => url.pathname.startsWith(next.split("?")[0]), { timeout: 60_000 });
}

/** Where the door still names a signed-in account (a session the server did not read, a mail link's arrival): take the other one. */
export async function leaveSignedInAccountIfAny(page: Page): Promise<void> {
  const other = page.getByRole("button", { name: "Utiliser un autre compte" });
  if (await other.isVisible().catch(() => false)) {
    await other.click();
    await expect(page.locator("#signup-email")).toBeVisible();
  }
}

/**
 * An invited tenant's first visit: the invitation offers account creation on
 * the phone funnel with the invited address, never the retired email form.
 * The way back names the invitation's page, never its token (the link left
 * it in a cookie only the server reads). The account is then created as
 * above and signed in back to the invitation.
 */
export async function createAccountFromInvitation(page: Page, person: Person, token: string): Promise<void> {
  const create = page.getByRole("link", { name: "Créer mon compte" });
  const href = (await create.getAttribute("href")) ?? "";
  expect(href).toContain("/inscription?");
  expect(new URL(href, "http://x").searchParams.get("email")).toBe(person.email);
  expect(new URL(href, "http://x").searchParams.get("next")).toBe("/invitation");
  expect(href).not.toContain(token);
  await signUp(page, person, "/invitation");
}

/** Sign out from the management shell, through its account menu (wizard screens have no shell: start from the dashboard). */
export async function signOutFromShell(page: Page): Promise<void> {
  await page.goto("/app");
  await page.getByRole("button", { name: "Mon compte" }).click();
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await page.waitForURL(/\/connexion/, { timeout: 30_000 });
}

/** Sign out from the tenant space: the account menu behind the tenant's name and avatar, on a laptop and on a phone alike. */
export async function signOutFromTenantSpace(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Mon compte/ }).click();
  await page.getByRole("menuitem", { name: "Déconnexion" }).click();
  await page.waitForURL(/\/connexion/, { timeout: 30_000 });
}

/** The e-mail the management shell's account menu shows, without leaving the page. */
export async function accountEmailInShell(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Mon compte" }).click();
  const menu = page.locator("text=/@e2e\\.morada\\.test/").first();
  const email = (await menu.textContent())?.trim() ?? "";
  await page.keyboard.press("Escape");
  return email;
}

/**
 * Click "Suivant" until the given control shows up, at most `max` times.
 * Leaving a step saves the dossier first, so the next screen appears only
 * once the server has answered: each click waits for the step's heading to
 * change before looking again, and a step that refuses to be left (a
 * validation the flow did not satisfy) fails here, naming that heading.
 */
export async function nextUntil(page: Page, target: ReturnType<Page["getByRole"]>, max = 10): Promise<void> {
  const next = page.getByRole("button", { name: "Suivant", exact: true }).first();
  // A step handing over to the next can show the control twice for a
  // moment (the old footer and the new one): the first is enough.
  const wanted = target.first();
  for (let i = 0; i < max; i++) {
    await expect(wanted.or(next).first()).toBeVisible();
    if (await wanted.isVisible()) return;
    await nextStep(page, "Suivant");
  }
  await expect(wanted).toBeVisible();
}

/** Press the step's move-on button (by its exact name) and wait for the next step's heading. */
export async function nextStep(page: Page, name: string): Promise<void> {
  const heading = page.getByRole("heading", { level: 1 }).first();
  const before = (await heading.textContent()) ?? "";
  await page.getByRole("button", { name, exact: true }).first().click();
  await expect(heading, `the step "${before}" should hand over to the next one`).not.toHaveText(before, { timeout: 30_000 });
}

/**
 * The property wizard, start to finish, for a standalone house: essentials, optional details,
 * then review to "Créer le bien". Returns the property id
 * and the "add a tenant" lot link the done screen offers.
 */
export async function createHouse(page: Page, name: string): Promise<{ propertyId: string; unitId: string }> {
  await page.goto("/app/biens/nouveau");
  await page.getByRole("radio", { name: "Maison individuelle", exact: true }).check();
  await page.getByLabel("Nom du bien", { exact: true }).fill(name);
  await page.getByLabel("Rue").fill("Rue de la Gare");
  await page.getByLabel("N°").fill("12");
  await page.getByLabel("Code postal").fill("L-8001");
  await page.getByLabel("Localité").fill("Strassen");
  await page.getByRole("button", { name: "Suivant", exact: true }).click();
  await page.getByRole("button", { name: "Passer à la vérification", exact: true }).click();
  await expect(page.getByRole("button", { name: "Créer le bien" })).toBeVisible();
  await page.getByRole("button", { name: "Créer le bien" }).first().click();
  await expect(page.getByText(`${name} a été créé.`)).toBeVisible({ timeout: 30_000 });

  // The done screen's "Ajouter un locataire" carries the lot id; the finish
  // button carries the property id. Both are read from the navigation they
  // trigger, so the ids are the database's, not guessed.
  await page.getByRole("button", { name: "Ajouter un locataire" }).click();
  await page.waitForURL(/\/app\/biens\/locataire\?lot=/);
  const unitId = new URL(page.url()).searchParams.get("lot") ?? "";
  const back = page.getByRole("link", { name: "Retour", exact: true }).first();
  const href = (await back.getAttribute("href")) ?? "";
  const propertyId = href.match(/\/app\/biens\/([^/?#]+)/)?.[1] ?? "";
  expect(unitId, "lot id from the wizard").not.toBe("");
  expect(propertyId, "property id from the wizard").not.toBe("");
  return { propertyId, unitId };
}

/**
 * The rental dossier for a lot, through its nine steps, activated at the
 * end: the tenant's identity, the rent, and "Suivant" on everything the
 * owner may fill in later. Ends on "<tenant> est locataire."
 *
 * The last step offers to invite the tenant as the rental is activated, ticked
 * by default. `invite: false` (the default here) unticks it, so the flows that
 * invite from the Location tab still start from a tenant never invited;
 * `invite: true` keeps it and returns the link the owner is handed (no mail
 * leaves in tests).
 */
export async function letLot(page: Page, unitId: string, tenant: Person, rent = "1250", startDate?: string, invite = false): Promise<string | null> {
  await page.goto(`/app/biens/locataire?lot=${encodeURIComponent(unitId)}`);
  await page.getByLabel("Prénom").first().fill(tenant.first);
  await page.getByLabel("Nom", { exact: true }).first().fill(tenant.last);
  await page.getByLabel("E-mail").first().fill(tenant.email);
  await page.getByRole("button", { name: "Suivant", exact: true }).click(); // tenant → lease
  // A tenancy that began before this month is followed from the current month unless the
  // owner says otherwise. The arrears flows start from one followed since its first day:
  // its past months open in the ledger.
  if (startDate) {
    await page.getByLabel("Début du bail").fill(frDay(startDate));
    if (startDate.slice(0, 7) < isoDate(new Date()).slice(0, 7)) await page.getByLabel("Suivre les loyers à partir de").selectOption("start");
  }
  await page.getByRole("button", { name: "Suivant", exact: true }).click(); // lease → rent
  await page.getByLabel("Loyer hors charges").fill(rent);
  await page.getByLabel("Charges mensuelles").fill("150");
  await nextUntil(page, page.getByRole("button", { name: "Activer la location" }), 8);
  const offer = page.getByRole("checkbox", { name: new RegExp(`Inviter ${tenant.first} dans l'espace locataire`) });
  await expect(offer).toBeChecked();
  if (!invite) await offer.uncheck();
  await page.getByRole("button", { name: "Activer la location" }).click();
  let link: string | null = null;
  if (invite) {
    // A dialog says how the invitation went: the rental is active, and the link is handed over.
    const done = page.getByRole("dialog", { name: "La location est active." });
    await expect(done).toBeVisible({ timeout: 30_000 });
    await expect(done.locator("[data-invite]")).toHaveCount(1);
    const code = done.locator("code").filter({ hasText: "/invitation/" });
    await expect(code).toBeVisible();
    link = (await code.textContent())?.trim() ?? "";
    await done.getByRole("button", { name: "Ouvrir la location" }).click();
  }
  // Activation lands on the property's Location tab, where the tenant now
  // appears with the day the tenancy started.
  await page.waitForURL(/\/app\/biens\/[^/?]+\?onglet=location/, { timeout: 30_000 });
  await expect(page.getByText(`${tenant.first} ${tenant.last}`).first()).toBeVisible();
  await expect(page.getByText(/Locataire depuis le/).first()).toBeVisible();
  return link;
}

/** The lease id, read from the departure link the property's Location tab offers. */
export async function leaseIdOf(page: Page, propertyId: string): Promise<string> {
  await page.goto(`/app/biens/${propertyId}?onglet=location`);
  const link = page.getByRole("link", { name: "Enregistrer le départ du locataire" });
  await expect(link).toBeVisible();
  const href = (await link.getAttribute("href")) ?? "";
  const id = href.match(/bail=([^&]+)/)?.[1] ?? "";
  expect(id, "lease id from the departure link").not.toBe("");
  return decodeURIComponent(id);
}

/**
 * The floating "Bien démarrer" card sits over the bottom-left of a laptop
 * viewport and takes the clicks meant for what lies under it. A person folds
 * it with its own button; so does the flow, once per browser (the choice is
 * remembered), before reaching for anything at the bottom of a page.
 */
/**
 * A row that keeps its tools folded until it is opened (a rent on Loyers,
 * its reminder ladder and its papers inside): open every fold around or
 * under the element, so what is inside can be read and used.
 */
export async function unfold(target: Locator): Promise<void> {
  await target.first().evaluate((el) => {
    for (let d = el.closest("details"); d; d = d.parentElement ? d.parentElement.closest("details") : null) d.open = true;
    el.querySelectorAll("details").forEach((d) => {
      d.open = true;
    });
  });
}

export async function foldGettingStarted(page: Page): Promise<void> {
  const card = page.getByRole("region", { name: "Terminez votre installation" });
  const fold = card.getByRole("button", { name: "Réduire", exact: true });
  if (await fold.isVisible().catch(() => false)) {
    await fold.click();
    await expect(card).toBeHidden();
  }
}

/** Invite the lease's tenant and read the link the owner is handed (no mail leaves in tests). */
export async function inviteTenant(page: Page, propertyId: string): Promise<{ token: string; link: string }> {
  await page.goto(`/app/biens/${propertyId}?onglet=location`);
  await foldGettingStarted(page);
  await page.getByRole("button", { name: "Inviter le locataire" }).first().click();
  const code = page.locator("code").filter({ hasText: "/invitation/" }).first();
  await expect(code).toBeVisible({ timeout: 30_000 });
  const link = (await code.textContent())?.trim() ?? "";
  const token = link.split("/invitation/")[1]?.split(/[?#]/)[0] ?? "";
  expect(token.length, "invitation token").toBeGreaterThanOrEqual(32);
  return { token, link };
}

/**
 * Safari's way of filling a form: the value appears in the field, no input
 * event reaches the page's scripts.
 */
export async function autofill(page: Page, values: Record<string, string>): Promise<void> {
  await page.evaluate((v) => {
    for (const [selector, value] of Object.entries(v)) {
      const el = document.querySelector<HTMLInputElement>(selector);
      if (el) el.value = value;
    }
  }, values);
}

/** Type key by key into a field and report whether it kept the caret and the whole text. */
export async function typeAndKeepFocus(page: Page, selector: string, text: string): Promise<void> {
  const field = page.locator(selector).first();
  await field.click();
  const before = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));
  await page.keyboard.type(text, { delay: 30 });
  const after = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));
  expect(after, "the field kept the caret while typing").toBe(before);
  await expect(field).toHaveValue(new RegExp(`${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
}
