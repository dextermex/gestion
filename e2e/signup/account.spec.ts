import { expect, test, type APIRequestContext } from "@playwright/test";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { IDENTITY_COLUMNS, identityColumns, type BillingIdentity } from "../../src/lib/billing/identity";

// NextURL normalizes loopback addresses to localhost. Use the browser's same
// canonical origin so the real CSRF check remains enabled throughout this test.
const APP = "http://localhost:4321";
const MAIL = "http://127.0.0.1:54324";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const preferences = { properties: "2-5", challenge: "rent", involvement: "5" };

test.beforeAll(() => {
  // Never run fixture identities or known OTPs against a hosted project.
  expect(API).toBe("http://127.0.0.1:54321");
  expect(KEY.length).toBeGreaterThan(20);
});

function client() {
  return createClient(API, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

function sessionHeaders(session: Session) {
  // Same cookie format read by getSession; tokens still get verified by Auth.
  const value = "b64." + Buffer.from(JSON.stringify({ access_token: session.access_token })).toString("base64url");
  return { origin: APP, cookie: "morada_auth=" + value };
}

async function save(request: APIRequestContext, session: Session, data: Record<string, unknown>) {
  return request.post("/api/signup/profile", { headers: sessionHeaders(session), data });
}

async function phoneAccount(phone: string) {
  const db = client();
  const sent = await db.auth.signInWithOtp({ phone, options: { data: { preferred_language: "en", morada_signup: { version: 1, stage: "role" } } } });
  expect(sent.error).toBeNull();
  const wrong = await db.auth.verifyOtp({ phone, type: "sms", token: "000000" });
  expect(wrong.error).not.toBeNull();
  expect(wrong.data.session).toBeNull();
  const verified = await db.auth.verifyOtp({ phone, type: "sms", token: "123456" });
  expect(verified.error).toBeNull();
  expect(verified.data.user?.phone_confirmed_at).toBeTruthy();
  expect(verified.data.session).not.toBeNull();
  return { db, session: verified.data.session! };
}

/** Every mail the address received, newest first. */
async function messagesTo(request: APIRequestContext, email: string): Promise<{ ID: string }[]> {
  const response = await request.get(MAIL + "/api/v1/search", { params: { query: "to:" + email } });
  expect(response.ok()).toBe(true);
  return (await response.json()).messages ?? [];
}

async function latestMessage(request: APIRequestContext, email: string) {
  let messageId = "";
  await expect.poll(async () => {
    const response = await request.get(MAIL + "/api/v1/search", { params: { query: "to:" + email } });
    expect(response.ok()).toBe(true);
    const body = await response.json();
    messageId = body.messages?.[0]?.ID ?? "";
    return messageId;
  }).not.toBe("");
  return (await request.get(MAIL + "/api/v1/message/" + messageId)).json();
}

/** The six-digit code the email-change template shows beside its link. */
async function emailCode(request: APIRequestContext, email: string) {
  const message = await latestMessage(request, email);
  const code = String(message.HTML).match(/data-code[^>]*>\s*(\d{6})\s*</)?.[1];
  expect(code, "the email carries a six-digit code").toMatch(/^\d{6}$/);
  return code!;
}

async function confirmEmail(request: APIRequestContext, email: string) {
  const message = await latestMessage(request, email);
  const links = String(message.HTML).match(/https?:[^"<>\s]+/g) ?? [];
  const link = links.map((value) => new URL(value.replaceAll("&amp;", "&"))).find((url) => url.pathname === "/auth/v1/verify");
  expect(link).toBeDefined();
  // This is real email verification, confined to the throwaway Auth server.
  expect(link!.origin).toBe(API);
  expect(link!.searchParams.get("redirect_to")).toBe("https://app.morada.lu/inscription");
  const confirmed = await request.get(link!.toString(), { maxRedirects: 0 });
  expect([302, 303]).toContain(confirmed.status());
  const destination = new URL(confirmed.headers().location);
  expect(destination.origin + destination.pathname).toBe("https://app.morada.lu/inscription");
  expect(destination.hash).not.toContain("error");
}

const quiz = { kind: "flats", manageFor: "self", units: "2-5", where: "lu", today: "spreadsheet", late: "days", goal: "rent", source: "word" };
const dashboard = { order: ["arrears", "actions", "cashflow", "costs", "requests", "activity"], hidden: ["costs", "requests"], interests: ["arrears", "actions", "cashflow"], horizon: "month", watch: ["arrears"] };

test("phone signup persists one identity, records its email without waiting for it, sets a password, saves the questions in the app's keys and provisions a private landlord workspace", async ({ request }) => {
  const anonymous = await request.post("/api/signup/profile", { headers: { origin: APP }, data: { action: "complete", preferences } });
  expect(anonymous.status()).toBe(401);
  const { db, session } = await phoneAccount("+12025550101");
  const id = session.user.id;
  const initial = await db.from("profiles").select("id").eq("id", id).single();
  expect(initial.error).toBeNull();
  expect(initial.data?.id).toBe(id);
  const details = { action: "details", firstName: "Signup", lastName: "Landlord", role: "landlord", locale: "en" };
  const foreignOrigin = await request.post("/api/signup/profile", { headers: { ...sessionHeaders(session), origin: "https://foreign.test" }, data: details });
  expect(foreignOrigin.status()).toBe(403);
  expect((await save(request, session, { action: "complete", preferences })).status()).toBe(400);
  expect((await save(request, session, details)).status()).toBe(200);
  const profile = await db.from("profiles").select("first_name,last_name,phone,preferred_language").eq("id", id).single();
  expect(profile.error).toBeNull();
  expect(profile.data).toEqual({ first_name: "Signup", last_name: "Landlord", phone: "12025550101", preferred_language: "en" });
  // No password and no finish before an address is given.
  expect((await save(request, session, { action: "password", password: "Signup-Passw0rd" })).status()).toBe(409);
  const email = `landlord.${Date.now()}@signup.morada.test`;
  const registered = await save(request, session, { action: "email", email });
  expect(registered.status()).toBe(200);
  expect(await registered.json()).toEqual({ ok: true, emailPending: true, next: "create-password" });
  // The address waits on the sign-up record: the account system has not been given it, so no mail has gone out that the
  // password would withdraw (a person used to receive two, and the first one's link was dead).
  const waiting = (await db.auth.getUser()).data.user;
  expect(waiting?.new_email ?? "").toBe("");
  expect(waiting?.user_metadata.morada_signup).toMatchObject({ stage: "password", email_typed: email });
  expect(await messagesTo(request, email)).toEqual([]);
  expect((await save(request, session, { action: "email_confirmed" })).status()).toBe(409);
  expect(await (await save(request, session, { action: "complete", preferences })).json()).toEqual({ error: "password_required" });
  const passwordSet = await save(request, session, { action: "password", password: "Signup-Passw0rd" });
  expect(await passwordSet.json()).toEqual({ ok: true, stage: "tailor", email: "sent" });
  const withPassword = (await db.auth.getUser()).data.user;
  expect(withPassword?.user_metadata.morada_signup).toMatchObject({ stage: "tailor", password_set_at: expect.any(String) });
  // Handed over with the password: pending at the account system, gone from the sign-up record, and one mail, no more.
  expect(withPassword?.new_email).toBe(email);
  expect(withPassword?.user_metadata.morada_signup).not.toHaveProperty("email_typed");
  await expect.poll(async () => (await messagesTo(request, email)).length).toBe(1);
  // The questions, in the iPhone app's keys only.
  expect((await save(request, session, { action: "complete", preferences, quiz: { ...quiz, kind: "castle" } })).status()).toBe(400);
  expect((await save(request, session, { action: "complete", preferences, quiz: { ...quiz, note: "hello" } })).status()).toBe(400);
  expect((await save(request, session, { action: "complete", preferences, quiz, dashboard })).status()).toBe(200);
  // The former plan choice is gone; what the offer screen came to is kept beside the answers.
  expect((await save(request, session, { action: "plan", rhythm: "year" })).status()).toBe(400);
  expect((await save(request, session, { action: "offer", outcome: "declined", offer: { units: 3, band: 1, billing: "year" } })).status()).toBe(200);
  const completed = (await db.auth.getUser()).data.user;
  expect(completed?.user_metadata.morada_signup).toMatchObject({ role: "landlord", stage: "complete", preferences });
  expect(completed?.user_metadata.morada_mobile).toEqual({ quiz: { ...quiz, offer: "declined" }, dashboard, offer: { units: 3, band: 1, billing: "year", addon: false } });
  // Still one mail after everything the funnel does: the one sent with the password.
  expect(await messagesTo(request, email)).toHaveLength(1);
  const firstCode = await emailCode(request, email);
  // Asked for again by the person (the account screen's button): a second mail, and the first one's code is withdrawn.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(await (await save(request, session, { action: "email_resend" })).json()).toEqual({ ok: true });
  await expect.poll(async () => (await messagesTo(request, email)).length).toBe(2);
  const wrongCode = await db.auth.verifyOtp({ email, token: "000000", type: "email_change" });
  expect(wrongCode.error).not.toBeNull();
  const secondCode = await emailCode(request, email);
  if (secondCode !== firstCode) expect((await db.auth.verifyOtp({ email, token: firstCode, type: "email_change" })).error).not.toBeNull();
  // The newest mail's code confirms the address, which then signs in with the password.
  const confirmedByCode = await db.auth.verifyOtp({ email, token: secondCode, type: "email_change" });
  expect(confirmedByCode.error).toBeNull();
  const current = confirmedByCode.data.session ?? session;
  const user = await db.auth.getUser();
  expect(user.data.user?.id).toBe(id);
  expect(user.data.user?.email).toBe(email);
  expect(user.data.user?.email_confirmed_at).toBeTruthy();
  const byPassword = await client().auth.signInWithPassword({ email, password: "Signup-Passw0rd" });
  expect(byPassword.error).toBeNull();
  expect(byPassword.data.user?.id).toBe(id);
  // Confirmed, there is nothing left to send again, and the route says so.
  expect(await (await save(request, current, { action: "email_resend" })).json()).toEqual({ ok: true, confirmed: true });
  // The funnel opens the space while it counts, as /app would on first entry.
  const created = await request.post("/api/espace/creer", { headers: sessionHeaders(current) });
  expect(created.status()).toBe(200);
  const dashboardPage = await request.get("/app", { headers: sessionHeaders(current) });
  expect(dashboardPage.status()).toBe(200);
  expect(new URL(dashboardPage.url()).pathname).toBe("/app");
  const memberships = await db.from("crm_members").select("agency_id,role").eq("user_id", id);
  expect(memberships.error).toBeNull();
  expect(memberships.data).toHaveLength(1);
  expect(memberships.data![0].role).toBe("owner");
  const workspace = await db.from("agencies").select("name,kind,is_public").eq("id", memberships.data![0].agency_id).single();
  expect(workspace.error).toBeNull();
  expect(workspace.data).toEqual({ name: "Signup Landlord", kind: "owner", is_public: false });
});

test("tenant signup saves its own profile and opens without creating a landlord workspace", async ({ request }) => {
  const { db, session } = await phoneAccount("+12025550102");
  expect((await save(request, session, { action: "details", firstName: "Signup", lastName: "Tenant", role: "tenant", locale: "fr" })).status()).toBe(200);
  // An address another account holds is refused at the e-mail step, in words: the step is not passed and nothing follows it.
  const held = `held.${Date.now()}@signup.morada.test`;
  expect((await client().auth.signUp({ email: held, password: "Held-Passw0rd" })).error).toBeNull();
  const refused = await save(request, session, { action: "email", email: held, confirm: true });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ error: "email_exists" });
  expect((await db.auth.getUser()).data.user?.user_metadata.morada_signup).toMatchObject({ stage: "email" });
  expect((await save(request, session, { action: "password", password: "Tenant-Passw0rd" })).status()).toBe(409);
  const email = `tenant.${Date.now()}@signup.morada.test`;
  // An invitation's sign-up waits for the confirmation (`confirm`): its mail goes out at the e-mail step, and it is the only one.
  expect((await save(request, session, { action: "email", email, confirm: true })).status()).toBe(200);
  await expect.poll(async () => (await messagesTo(request, email)).length).toBe(1);
  // It confirms the address before going on: the link in the email works as well as the code.
  await confirmEmail(request, email);
  expect((await save(request, session, { action: "email_confirmed" })).status()).toBe(200);
  expect(await (await save(request, session, { action: "password", password: "Tenant-Passw0rd" })).json()).toEqual({ ok: true, stage: "complete", email: "none" });
  expect(await messagesTo(request, email)).toHaveLength(1);
  expect((await db.auth.getUser()).data.user?.user_metadata.morada_signup).toMatchObject({ role: "tenant", stage: "complete", preferences: null });
  // A tenant has no offer to answer.
  expect((await save(request, session, { action: "offer", outcome: "paywall", offer: { units: 1, band: 0, billing: "quarter" } })).status()).toBe(400);
  expect((await client().auth.signInWithPassword({ email, password: "Tenant-Passw0rd" })).error).toBeNull();
  const tenant = await request.get("/locataire", { headers: sessionHeaders(session) });
  expect(tenant.status()).toBe(200);
  expect(new URL(tenant.url()).pathname).toBe("/locataire");
  const memberships = await db.from("crm_members").select("agency_id").eq("user_id", session.user.id);
  expect(memberships.error).toBeNull();
  expect(memberships.data).toEqual([]);
  const otherProfiles = await db.from("profiles").select("id").neq("id", session.user.id);
  expect(otherProfiles.error).toBeNull();
  expect(otherProfiles.data).toEqual([]);
});

test("an address another account holds, typed before the password, is asked again once the password is set: nothing is lost, nobody is told whose it is", async ({ request }) => {
  const { db, session } = await phoneAccount("+12025550105");
  expect((await save(request, session, { action: "details", firstName: "Signup", lastName: "Late", role: "landlord", locale: "fr" })).status()).toBe(200);
  const held = `held.late.${Date.now()}@signup.morada.test`;
  expect((await client().auth.signUp({ email: held, password: "Held-Passw0rd" })).error).toBeNull();
  // The e-mail step cannot know: the account system is only asked with the password.
  expect(await (await save(request, session, { action: "email", email: held })).json()).toEqual({ ok: true, emailPending: true, next: "create-password" });
  expect(await (await save(request, session, { action: "password", password: "Late-Passw0rd" })).json()).toEqual({ ok: true, stage: "tailor", email: "exists" });
  const refused = (await db.auth.getUser()).data.user;
  expect(refused?.new_email ?? "").toBe("");
  expect(refused?.user_metadata.morada_signup).toMatchObject({ stage: "tailor", password_set_at: expect.any(String) });
  // The password is set and stays set; another address goes to the account system at once, since nothing later would send it.
  expect((await save(request, session, { action: "password", password: "Other-Passw0rd" })).status()).toBe(409);
  const email = `late.${Date.now()}@signup.morada.test`;
  expect(await (await save(request, session, { action: "email", email })).json()).toEqual({ ok: true, emailPending: true, next: "properties" });
  const given = (await db.auth.getUser()).data.user;
  expect(given?.new_email).toBe(email);
  expect(given?.user_metadata.morada_signup).not.toHaveProperty("email_typed");
  await expect.poll(async () => (await messagesTo(request, email)).length).toBe(1);
  const confirmed = await db.auth.verifyOtp({ email, token: await emailCode(request, email), type: "email_change" });
  expect(confirmed.error).toBeNull();
  expect((await client().auth.signInWithPassword({ email, password: "Late-Passw0rd" })).error).toBeNull();
});

/** A landlord far enough through the sign-up to have a space of their own: the name, an address, a password, the questions, then the space. */
async function landlordWithSpace(request: APIRequestContext, phone: string, lastName: string) {
  const { db, session } = await phoneAccount(phone);
  expect((await save(request, session, { action: "details", firstName: "Identity", lastName, role: "landlord", locale: "en" })).status()).toBe(200);
  expect((await save(request, session, { action: "email", email: `identity.${lastName.toLowerCase()}.${Date.now()}@signup.morada.test` })).status()).toBe(200);
  expect((await save(request, session, { action: "password", password: "Identity-Passw0rd" })).status()).toBe(200);
  expect((await save(request, session, { action: "complete", preferences, quiz, dashboard })).status()).toBe(200);
  const created = await request.post("/api/espace/creer", { headers: sessionHeaders(session) });
  expect(created.status()).toBe(200);
  const org = String((await created.json()).workspaceId);
  expect(org).toMatch(/^[0-9a-f-]{36}$/);
  return { db, session, org };
}

/** The settings row as the person's own token sees it: the identity's columns, and three others a save of the identity must leave alone. */
const settingsRow = (db: SupabaseClient, org: string) => db.schema("gestion").from("workspace_settings").select(IDENTITY_COLUMNS + ",iban,document_lang,updated_by").eq("org_id", org).maybeSingle();

/**
 * The iPhone app's save (`src/lib/data/lessor.ts` in dextermex/morada-mobile-app): the route's own two steps,
 * sent straight to the database under the person's token, with no server of ours in between. Only the
 * policies of the table stand between that token and the row.
 */
async function appSave(db: SupabaseClient, org: string, userId: string, identity: BillingIdentity) {
  const g = db.schema("gestion");
  const existing = await g.from("workspace_settings").select("org_id").eq("org_id", org).maybeSingle();
  expect(existing.error).toBeNull();
  const stamp = { updated_at: new Date().toISOString(), updated_by: userId };
  if (existing.data) {
    const updated = await g.from("workspace_settings").update({ ...identityColumns(identity, false), ...stamp }).eq("org_id", org).select("org_id");
    return { error: updated.error, rows: updated.data?.length ?? 0 };
  }
  const inserted = await g.from("workspace_settings").insert({ org_id: org, ...identityColumns(identity, true), ...stamp });
  return { error: inserted.error, rows: inserted.error ? 0 : 1 };
}

test("who the workspace is: the web's route and the iPhone app's own write keep one identity under the person's token, and another account can neither read it nor change it, whatever id it names", async ({ request }) => {
  const owner = await landlordWithSpace(request, "+12025550106", "Owner");
  const other = await landlordWithSpace(request, "+12025550107", "Other");
  expect(owner.org).not.toBe(other.org);
  const identite = (session: Session) => request.get("/api/espace/identite", { headers: sessionHeaders(session) });
  const company: BillingIdentity = { kind: "legal", name: "Immo Owner SARL", street: "12, rue de la Gare", postalCode: "L-1611", city: "Luxembourg", country: "LU", vat: "LU12345678" };

  // 1. The web's route. Nothing is known at first; nobody signed out is heard; a form that will not do is refused by its first field.
  expect(await (await identite(owner.session)).json()).toEqual({ identity: null, complete: false });
  expect((await request.post("/api/espace/identite", { headers: { origin: APP }, data: company })).status()).toBe(401);
  const invalid = await request.post("/api/espace/identite", { headers: sessionHeaders(owner.session), data: { ...company, street: "" } });
  expect(invalid.status()).toBe(400);
  expect(await invalid.json()).toEqual({ error: "invalid", problem: "street" });
  expect((await settingsRow(owner.db, owner.org)).data).toBeNull();
  // A company is saved: its name and address, no signatory guessed, the VAT number kept out of the row, every other column at its default.
  expect((await request.post("/api/espace/identite", { headers: sessionHeaders(owner.session), data: company })).status()).toBe(200);
  expect(await (await identite(owner.session)).json()).toEqual({ identity: { kind: "legal", name: "Immo Owner SARL", street: "12, rue de la Gare", postalCode: "L-1611", city: "Luxembourg", country: "LU", vat: "" }, complete: true });
  const saved = await settingsRow(owner.db, owner.org);
  expect(saved.error).toBeNull();
  expect(saved.data).toEqual({ legal_name: "Immo Owner SARL", signatory_name: "", address_street: "12, rue de la Gare", address_number: "", postal_code: "L-1611", city: "Luxembourg", country: "LU", lessor_kind: "legal", iban: "", document_lang: "fr", updated_by: owner.session.user.id });

  // 2. Another account, and nobody at all. Neither sees the owner's row, and neither changes it by naming its id.
  const signedOut = await client().schema("gestion").from("workspace_settings").select("org_id").eq("org_id", owner.org);
  expect(signedOut.data ?? []).toEqual([]);
  const peek = await settingsRow(other.db, owner.org);
  expect(peek.error).toBeNull();
  expect(peek.data).toBeNull();
  const hijack = await other.db.schema("gestion").from("workspace_settings").update({ legal_name: "Hijacked" }).eq("org_id", owner.org).select("org_id");
  expect(hijack.error).toBeNull();
  expect(hijack.data).toEqual([]);
  const planted = await other.db.schema("gestion").from("workspace_settings").insert({ org_id: owner.org, legal_name: "Planted" });
  expect(planted.error?.code).toBe("42501");
  expect((await appSave(other.db, owner.org, other.session.user.id, { ...company, name: "Planted by the app's path" })).error?.code).toBe("42501");

  // 3. The iPhone app's own write, for its own workspace: a new row for a person, who is then its signatory.
  const person: BillingIdentity = { kind: "natural", name: "Identity Other", street: "4, rue de l'Eau", postalCode: "1449", city: "Luxembourg", country: "LU", vat: "" };
  expect(await appSave(other.db, other.org, other.session.user.id, person)).toEqual({ error: null, rows: 1 });
  expect((await settingsRow(other.db, other.org)).data).toEqual({ legal_name: "Identity Other", signatory_name: "Identity Other", address_street: "4, rue de l'Eau", address_number: "", postal_code: "1449", city: "Luxembourg", country: "LU", lessor_kind: "natural", iban: "", document_lang: "fr", updated_by: other.session.user.id });
  // The web reads what the app wrote, and asks nothing more before a payment.
  expect(await (await identite(other.session)).json()).toEqual({ identity: person, complete: true });
  // Saved again from the app as a company: the same row, its signatory left as it was.
  expect(await appSave(other.db, other.org, other.session.user.id, { ...person, kind: "legal", name: "Other Immo SA" })).toEqual({ error: null, rows: 1 });
  expect((await settingsRow(other.db, other.org)).data).toMatchObject({ legal_name: "Other Immo SA", signatory_name: "Identity Other", lessor_kind: "legal" });

  // 4. The web's route takes the workspace from the person's own memberships: a cookie naming someone else's is not followed.
  const forged = await request.post("/api/espace/identite", { headers: { origin: APP, cookie: sessionHeaders(other.session).cookie + "; morada_workspace=" + owner.org }, data: { ...person, name: "Identity Other, again" } });
  expect(forged.status()).toBe(200);
  expect((await settingsRow(other.db, other.org)).data).toMatchObject({ legal_name: "Identity Other, again", lessor_kind: "natural" });
  // After all of it, the owner's row is exactly what the owner saved.
  expect((await settingsRow(owner.db, owner.org)).data).toEqual(saved.data);
});
