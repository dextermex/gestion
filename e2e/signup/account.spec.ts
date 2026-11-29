import { expect, test, type APIRequestContext } from "@playwright/test";
import { createClient, type Session } from "@supabase/supabase-js";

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
  // The address is recorded and its mail goes out; the funnel goes on to the password without waiting for it.
  expect((await save(request, session, { action: "email_confirmed" })).status()).toBe(409);
  expect(await (await save(request, session, { action: "complete", preferences })).json()).toEqual({ error: "password_required" });
  const passwordSet = await save(request, session, { action: "password", password: "Signup-Passw0rd" });
  expect(await passwordSet.json()).toEqual({ ok: true, stage: "tailor" });
  expect((await db.auth.getUser()).data.user?.user_metadata.morada_signup).toMatchObject({ stage: "tailor", password_set_at: expect.any(String) });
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
  // The confirmation mail did go out: its code still confirms the address, which then signs in with the password.
  const wrongCode = await db.auth.verifyOtp({ email, token: "000000", type: "email_change" });
  expect(wrongCode.error).not.toBeNull();
  const confirmedByCode = await db.auth.verifyOtp({ email, token: await emailCode(request, email), type: "email_change" });
  expect(confirmedByCode.error).toBeNull();
  const current = confirmedByCode.data.session ?? session;
  const user = await db.auth.getUser();
  expect(user.data.user?.id).toBe(id);
  expect(user.data.user?.email).toBe(email);
  expect(user.data.user?.email_confirmed_at).toBeTruthy();
  const byPassword = await client().auth.signInWithPassword({ email, password: "Signup-Passw0rd" });
  expect(byPassword.error).toBeNull();
  expect(byPassword.data.user?.id).toBe(id);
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
  const refused = await save(request, session, { action: "email", email: held });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ error: "email_exists" });
  expect((await db.auth.getUser()).data.user?.user_metadata.morada_signup).toMatchObject({ stage: "email" });
  expect((await save(request, session, { action: "password", password: "Tenant-Passw0rd" })).status()).toBe(409);
  const email = `tenant.${Date.now()}@signup.morada.test`;
  expect((await save(request, session, { action: "email", email })).status()).toBe(200);
  // An invitation's sign-up confirms the address before going on: the link in the email works as well as the code.
  await confirmEmail(request, email);
  expect((await save(request, session, { action: "email_confirmed" })).status()).toBe(200);
  expect(await (await save(request, session, { action: "password", password: "Tenant-Passw0rd" })).json()).toEqual({ ok: true, stage: "complete" });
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
