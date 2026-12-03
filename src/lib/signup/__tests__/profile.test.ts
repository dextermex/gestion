import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/signup/profile/route";
import { authedClient, getSession } from "@/lib/supabase/server";
import { updateSignupUser } from "../update-user";
import { EMPTY_PREFERENCES } from "../model";

vi.mock("@/lib/supabase/server", () => ({ getSession: vi.fn(), authedClient: vi.fn() }));
vi.mock("../update-user", () => ({ updateSignupUser: vi.fn() }));

const user = () => ({
  id: "verified-user", phone: "352621123456", phone_confirmed_at: "2026-09-27",
  email: "", new_email: "", email_confirmed_at: "",
  user_metadata: { morada_signup: { role: "landlord", stage: "email" } },
});
let current: ReturnType<typeof user>;
let db: ReturnType<typeof database>;
function database() {
  const query = {
    update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { id: "verified-user", first_name: "Alex", last_name: "Example" }, error: null }),
  };
  // The confirmation e-mails are counted in the database, under the caller's token.
  const rpc = vi.fn(async (): Promise<{ data: unknown; error: null }> => ({ data: true, error: null }));
  return { from: vi.fn(() => query), query, rpc, schema: vi.fn(() => ({ rpc })), auth: { getUser: vi.fn(async () => ({ data: { user: current }, error: null })) } };
}
const details = { action: "details", firstName: "Alex", lastName: "Example", locale: "en", role: "landlord" };
function request(body: unknown, origin = "https://app.morada.lu") {
  return new NextRequest("https://app.morada.lu/api/signup/profile", {
    method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  current = user(); db = database();
  vi.mocked(getSession).mockResolvedValue({ userId: current.id, email: "", contact: "", accessToken: "user-token" });
  vi.mocked(authedClient).mockReturnValue(db as unknown as ReturnType<typeof authedClient>);
  vi.mocked(updateSignupUser).mockResolvedValue({ error: null });
});

describe("authenticated profile completion", () => {
  it("rejects cross-origin writes before touching authentication", async () => {
    expect((await POST(request(details, "https://evil.test"))).status).toBe(403);
    expect(getSession).not.toHaveBeenCalled();
  });
  it("rejects signed-out and unverified-phone accounts", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null);
    expect((await POST(request(details))).status).toBe(401);
    current.phone_confirmed_at = "";
    expect((await POST(request(details))).status).toBe(403);
    expect(db.from).not.toHaveBeenCalled();
  });
  it("writes only the verified identity, ignoring submitted account IDs", async () => {
    expect((await POST(request({ ...details, id: "another-user" }))).status).toBe(200);
    expect(db.query.eq).toHaveBeenCalledWith("id", "verified-user");
    expect(db.query.update).toHaveBeenCalledWith({ first_name: "Alex", last_name: "Example", phone: current.phone, preferred_language: "en" });
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", expect.objectContaining({ data: expect.objectContaining({ morada_signup: expect.objectContaining({ stage: "email" }) }) }));
  });
  it("does not advance if profile persistence fails", async () => {
    db.query.single.mockResolvedValueOnce({ data: null, error: { message: "RLS denied" } });
    expect((await POST(request(details))).status).toBe(502);
    expect(updateSignupUser).not.toHaveBeenCalled();
  });
  it("keeps the address on the sign-up record until the password is set: no confirmation goes out that the password would withdraw", async () => {
    const response = await POST(request({ action: "email", email: "Alex@example.test" }));
    expect(await response.json()).toEqual({ ok: true, emailPending: true, next: "create-password" });
    // One write, the sign-up record: the account system is not given the address yet, so it mails nothing.
    expect(updateSignupUser).toHaveBeenCalledTimes(1);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ stage: "password", email_typed: "alex@example.test" }) } });
  });
  it("hands the address over at once when nothing later would: an invitation that waits for it, an account that has its password", async () => {
    const invited = await POST(request({ action: "email", email: "Alex@example.test", confirm: true }));
    expect(await invited.json()).toEqual({ ok: true, emailPending: true, next: "create-password" });
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { email: "alex@example.test" });
    // Handed over, it no longer waits on the sign-up record.
    expect(vi.mocked(updateSignupUser).mock.calls.at(-1)?.[1]).toEqual({ data: { morada_signup: { role: "landlord", stage: "password" } } });
    vi.mocked(updateSignupUser).mockClear();
    Object.assign(current.user_metadata.morada_signup, { stage: "tailor", password_set_at: "2026-11-29T15:10:51Z", email_typed: "old@example.test" });
    await POST(request({ action: "email", email: "late@example.test" }));
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { email: "late@example.test" });
    expect(vi.mocked(updateSignupUser).mock.calls.at(-1)?.[1]).toEqual({ data: { morada_signup: { role: "landlord", stage: "tailor", password_set_at: "2026-11-29T15:10:51Z" } } });
  });
  it("does not resend a confirmation for an unchanged pending address", async () => {
    current.new_email = "alex@example.test";
    expect((await POST(request({ action: "email", email: current.new_email, confirm: true }))).status).toBe(200);
    expect(updateSignupUser).toHaveBeenCalledTimes(1);
    expect(updateSignupUser).not.toHaveBeenCalledWith("user-token", { email: current.new_email });
  });
  it("cannot finish before an address is given and a password set, and never converts tenant preferences into access", async () => {
    const body = { action: "complete", preferences: EMPTY_PREFERENCES };
    expect((await POST(request(body))).status).toBe(409);
    // A pending address is enough: the funnel does not wait for the confirmation mail.
    current.new_email = "tenant@example.test";
    expect(await (await POST(request(body))).json()).toEqual({ error: "password_required" });
    Object.assign(current.user_metadata.morada_signup, { role: "tenant", password_set_at: "2026-09-27" });
    expect((await POST(request(body))).status).toBe(200);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ role: "tenant", stage: "complete", preferences: null }) } });
    expect(db.query.update).not.toHaveBeenCalled();
  });
  it("records the address and moves on to the password, confirmed or not, never moving a later stage back", async () => {
    await POST(request({ action: "email", email: "alex@example.test" }));
    expect(updateSignupUser).toHaveBeenLastCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ stage: "password" }) } });
    vi.mocked(updateSignupUser).mockClear();
    Object.assign(current, { email: "alex@example.test", email_confirmed_at: "2026-09-27" });
    const response = await POST(request({ action: "email", email: "alex@example.test" }));
    expect(await response.json()).toEqual({ ok: true, emailPending: false, next: "create-password" });
    expect(updateSignupUser).toHaveBeenCalledTimes(1);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ stage: "password" }) } });
    vi.mocked(updateSignupUser).mockClear();
    current.user_metadata.morada_signup.stage = "complete";
    await POST(request({ action: "email", email: "alex@example.test" }));
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ stage: "complete" }) } });
  });
  it("advances past the email only when Auth reports it confirmed", async () => {
    current.new_email = "alex@example.test";
    expect(await (await POST(request({ action: "email_confirmed" }))).json()).toEqual({ error: "email_unconfirmed" });
    expect(updateSignupUser).not.toHaveBeenCalled();
    Object.assign(current, { email: "alex@example.test", new_email: "", email_confirmed_at: "2026-09-27" });
    expect((await POST(request({ action: "email_confirmed" }))).status).toBe(200);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ stage: "password" }) } });
  });
  it("sets the password only past the e-mail step, then tailoring for a landlord and done for a tenant", async () => {
    expect((await POST(request({ action: "password", password: "long-enough-1" }))).status).toBe(409);
    expect((await POST(request({ action: "password", password: "short" }))).status).toBe(400);
    Object.assign(current, { email: "alex@example.test", email_confirmed_at: "2026-09-27" });
    const landlord = await POST(request({ action: "password", password: "long-enough-1" }));
    // The address is the account's own, confirmed: nothing to send.
    expect(await landlord.json()).toEqual({ ok: true, stage: "tailor", email: "none" });
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { password: "long-enough-1", data: { morada_signup: expect.objectContaining({ stage: "tailor", password_set_at: expect.any(String) }) } });
    current.user_metadata.morada_signup.role = "tenant";
    expect(await (await POST(request({ action: "password", password: "long-enough-1" }))).json()).toEqual({ ok: true, stage: "complete", email: "none" });
    vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: { code: "weak_password" } });
    expect(await (await POST(request({ action: "password", password: "password1" }))).json()).toEqual({ error: "weak_password" });
  });
  it("gives the account system the address right after the password, never before: one confirmation mail, whose link works", async () => {
    Object.assign(current.user_metadata.morada_signup, { stage: "password", email_typed: "alex@example.test" });
    expect(await (await POST(request({ action: "password", password: "long-enough-1" }))).json()).toEqual({ ok: true, stage: "tailor", email: "sent" });
    // The password first (it withdraws every confirmation pending), then the address, which leaves the sign-up record.
    const calls = vi.mocked(updateSignupUser).mock.calls.map(([, patch]) => patch as Record<string, unknown>);
    expect(calls.map((patch) => Object.keys(patch))).toEqual([["password", "data"], ["email", "data"]]);
    expect(calls[0]).toEqual({ password: "long-enough-1", data: { morada_signup: expect.objectContaining({ email_typed: "alex@example.test", stage: "tailor" }) } });
    expect(calls[1].email).toBe("alex@example.test");
    expect((calls[1].data as { morada_signup: Record<string, unknown> }).morada_signup).not.toHaveProperty("email_typed");
    expect((calls[1].data as { morada_signup: Record<string, unknown> }).morada_signup).toMatchObject({ stage: "tailor", password_set_at: expect.any(String) });
  });
  it("asks again for a confirmation left pending before the password (an earlier visit, the iPhone app), since that one stops working", async () => {
    Object.assign(current, { new_email: "alex@example.test" });
    current.user_metadata.morada_signup.stage = "password";
    expect(await (await POST(request({ action: "password", password: "long-enough-1" }))).json()).toEqual({ ok: true, stage: "tailor", email: "sent" });
    expect(vi.mocked(updateSignupUser).mock.calls.at(-1)?.[1]).toMatchObject({ email: "alex@example.test" });
  });
  it("never fails the password over the address: one another account holds is said, a mail that could not go out keeps the address for later", async () => {
    Object.assign(current.user_metadata.morada_signup, { stage: "password", email_typed: "held@example.test" });
    vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: "email_exists" } });
    expect(await (await POST(request({ action: "password", password: "long-enough-1" }))).json()).toEqual({ ok: true, stage: "tailor", email: "exists" });
    vi.mocked(updateSignupUser).mockClear();
    vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: "over_email_send_rate_limit" } });
    expect(await (await POST(request({ action: "password", password: "long-enough-1" }))).json()).toEqual({ ok: true, stage: "tailor", email: "unsent" });
    // Not handed over: the address stays on the record the password wrote, for the e-mail step to offer again.
    expect(vi.mocked(updateSignupUser).mock.calls[0][1]).toMatchObject({ data: { morada_signup: { email_typed: "held@example.test" } } });
    // A password the account system refuses sends no address at all.
    vi.mocked(updateSignupUser).mockClear();
    vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: { code: "weak_password" } });
    expect(await (await POST(request({ action: "password", password: "password1" }))).json()).toEqual({ error: "weak_password" });
    expect(updateSignupUser).toHaveBeenCalledTimes(1);
  });
  it("keeps an account finished before passwords existed finished once it sets one", async () => {
    Object.assign(current, { email: "alex@example.test", email_confirmed_at: "2026-09-27" });
    current.user_metadata.morada_signup.stage = "complete";
    expect(await (await POST(request({ action: "password", password: "long-enough-1" }))).json()).toEqual({ ok: true, stage: "complete", email: "none" });
  });
  it("sends the confirmation again on request, to the pending address only", async () => {
    // Nothing pending: nothing to send.
    expect((await POST(request({ action: "email_resend" }))).status).toBe(409);
    expect(updateSignupUser).not.toHaveBeenCalled();
    Object.assign(current, { new_email: "alex@example.test" });
    Object.assign(current.user_metadata.morada_signup, { stage: "complete", password_set_at: "2026-11-29T15:10:51Z", completed_at: "2026-11-29T15:11:39Z" });
    // An address in the request is not read: the account's own pending one is used.
    expect(await (await POST(request({ action: "email_resend", email: "attacker@example.test" }))).json()).toEqual({ ok: true });
    expect(updateSignupUser).toHaveBeenCalledTimes(1);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { email: "alex@example.test" });
    expect(db.rpc).toHaveBeenCalledWith("rate_take", expect.objectContaining({ p_action: "mail.account" }));
    // Over the limit, or refused by the account system as too soon: said, nothing sent twice.
    vi.mocked(updateSignupUser).mockClear();
    db.rpc.mockResolvedValueOnce({ data: false, error: null });
    expect((await POST(request({ action: "email_resend" }))).status).toBe(429);
    expect(updateSignupUser).not.toHaveBeenCalled();
    vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: { code: "over_email_send_rate_limit" } });
    expect(await (await POST(request({ action: "email_resend" }))).json()).toEqual({ error: "rate_limited" });
    // Confirmed meanwhile (the link, on another device): said, nothing sent.
    vi.mocked(updateSignupUser).mockClear();
    Object.assign(current, { email: "alex@example.test", new_email: "", email_confirmed_at: "2026-12-03" });
    expect(await (await POST(request({ action: "email_resend" }))).json()).toEqual({ ok: true, confirmed: true });
    expect(updateSignupUser).not.toHaveBeenCalled();
  });
  it("says so when the account system will not attach the address, and records nothing", async () => {
    for (const code of ["email_exists", "user_already_exists"]) {
      vi.mocked(updateSignupUser).mockClear();
      vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: { code } });
      const response = await POST(request({ action: "email", email: "existing@example.test", confirm: true }));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "email_exists" });
      // The address was asked for once; the stage was not written.
      expect(updateSignupUser).toHaveBeenCalledTimes(1);
    }
    // The step is not passed: no password before an address is held.
    expect(await (await POST(request({ action: "password", password: "long-enough-1" }))).json()).toEqual({ error: "email_unconfirmed" });
    vi.mocked(updateSignupUser).mockClear();
    vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: { code: "over_email_send_rate_limit" } });
    expect(await (await POST(request({ action: "email", email: "other@example.test", confirm: true }))).json()).toEqual({ error: "rate_limited" });
  });
  it("lets an account that finished without an address give one later, and sends it on to what it still lacks", async () => {
    // A finished account whose stage was moved back: the address heals it and nothing is asked twice.
    Object.assign(current.user_metadata.morada_signup, { stage: "password", password_set_at: "2026-11-29T15:10:51Z", completed_at: "2026-11-29T15:11:39Z" });
    const done = await POST(request({ action: "email", email: "late@example.test" }));
    expect(await done.json()).toEqual({ ok: true, emailPending: true, next: "existing" });
    expect(updateSignupUser).toHaveBeenLastCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ stage: "complete" }) } });
    // A landlord with a password who never answered the questions goes to them, not to the password.
    current.user_metadata.morada_signup = { role: "landlord", stage: "password", password_set_at: "2026-11-29T15:10:51Z" } as never;
    const asked = await POST(request({ action: "email", email: "late@example.test" }));
    expect(await asked.json()).toEqual({ ok: true, emailPending: true, next: "properties" });
    expect(updateSignupUser).toHaveBeenLastCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ stage: "tailor" }) } });
  });
  it("never moves a stage back when the name is given again, and keeps a finished account's role", async () => {
    Object.assign(current.user_metadata.morada_signup, { stage: "complete", password_set_at: "2026-11-29T15:10:51Z", completed_at: "2026-11-29T15:11:39Z" });
    expect((await POST(request({ ...details, role: "tenant" }))).status).toBe(200);
    expect(updateSignupUser).toHaveBeenLastCalledWith("user-token", expect.objectContaining({ data: expect.objectContaining({ morada_signup: expect.objectContaining({ stage: "complete", role: "landlord" }) }) }));
    // Before the account is finished, the role can still be corrected.
    current.user_metadata.morada_signup = { role: "landlord", stage: "password" } as never;
    await POST(request({ ...details, role: "tenant" }));
    expect(updateSignupUser).toHaveBeenLastCalledWith("user-token", expect.objectContaining({ data: expect.objectContaining({ morada_signup: expect.objectContaining({ stage: "password", role: "tenant" }) }) }));
  });
  it("records the optional box about tips and offers only when a landlord ticked it, and never for a refused address", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    const withTable = () => db.schema.mockImplementation((() => ({ rpc: db.rpc, from: vi.fn(() => ({ insert })) })) as never);
    withTable();
    // Unticked: nothing is written. No row is no marketing.
    expect((await POST(request({ action: "email", email: "alex@example.test" }))).status).toBe(200);
    expect((await POST(request({ action: "email", email: "alex2@example.test", marketing: false }))).status).toBe(200);
    expect(insert).not.toHaveBeenCalled();
    // Ticked: one row, the person's own, with the language of the account.
    Object.assign(current.user_metadata, { preferred_language: "de" });
    expect((await POST(request({ action: "email", email: "alex3@example.test", marketing: true }))).status).toBe(200);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "verified-user", email: true, sms: true, locale: "de", source: "web_signup" }));
    // A tenant is not asked, and a refused address records nothing.
    insert.mockClear();
    current.user_metadata.morada_signup.role = "tenant";
    await POST(request({ action: "email", email: "alex4@example.test", marketing: true }));
    current.user_metadata.morada_signup.role = "landlord";
    vi.mocked(updateSignupUser).mockResolvedValueOnce({ error: { code: "email_exists" } });
    expect((await POST(request({ action: "email", email: "held@example.test", marketing: true, confirm: true }))).status).toBe(409);
    expect(insert).not.toHaveBeenCalled();
  });
  it("sets the first password only: a password already set is changed through the reset link", async () => {
    Object.assign(current, { email: "alex@example.test", email_confirmed_at: "2026-09-27" });
    Object.assign(current.user_metadata.morada_signup, { password_set_at: "2026-09-27T10:00:00Z" });
    const refused = await POST(request({ action: "password", password: "long-enough-2" }));
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "password_set" });
    expect(updateSignupUser).not.toHaveBeenCalled();
  });
  it("counts the confirmation e-mails it asks for, and stops over the limit before asking for another", async () => {
    expect((await POST(request({ action: "email", email: "alex@example.com" }))).status).toBe(200);
    expect(db.rpc).toHaveBeenCalledWith("rate_take", expect.objectContaining({ p_action: "mail.account", p_org: null, p_user_max: 6 }));
    vi.mocked(updateSignupUser).mockClear();
    db.rpc.mockResolvedValueOnce({ data: false, error: null });
    const refused = await POST(request({ action: "email", email: "another@example.com" }));
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: "rate_limited" });
    expect(updateSignupUser).not.toHaveBeenCalled();
    // The same address given again (the step re-submitted) is one address: not counted twice.
    db.rpc.mockClear();
    current.user_metadata.morada_signup = { role: "landlord", stage: "password", email_typed: "alex@example.com" } as never;
    expect((await POST(request({ action: "email", email: "alex@example.com" }))).status).toBe(200);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe("the questions and the offer, saved in the iPhone app's keys", () => {
  const quiz = { kind: "flats", manageFor: "self", units: "2-5", where: "lu", today: "spreadsheet", late: "days", goal: "rent", source: "word" };
  const preferences = { properties: "2-5", challenge: "rent", involvement: "5" };
  const dashboard = { order: ["arrears", "actions", "cashflow", "costs", "requests", "activity"], hidden: ["costs", "requests"], interests: ["arrears", "actions", "cashflow"], horizon: "month", watch: ["arrears"] };
  const ready = () => {
    Object.assign(current, { new_email: "alex@example.test" });
    Object.assign(current.user_metadata.morada_signup, { stage: "tailor", password_set_at: "2026-11-27T10:00:00Z" });
  };
  it("finishes the account with the web's preferences, the app's quiz and its home screen", async () => {
    ready();
    (current.user_metadata as Record<string, unknown>).morada_mobile = { tour: 1 };
    expect((await POST(request({ action: "complete", preferences, quiz, dashboard }))).status).toBe(200);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: {
      morada_signup: expect.objectContaining({ stage: "complete", completed_at: expect.any(String), preferences }),
      morada_mobile: { tour: 1, quiz: { ...quiz, offer: null }, dashboard },
    } });
  });
  it("refuses a key or a value that is not the app's, and saves nothing", async () => {
    ready();
    expect((await POST(request({ action: "complete", preferences, quiz: { ...quiz, kind: "castle" } }))).status).toBe(400);
    expect((await POST(request({ action: "complete", preferences, quiz: { ...quiz, comment: "hello" } }))).status).toBe(400);
    expect((await POST(request({ action: "complete", preferences, dashboard: { ...dashboard, order: ["everything"] } }))).status).toBe(400);
    expect(updateSignupUser).not.toHaveBeenCalled();
  });
  it("keeps a tenant's account free of landlord answers", async () => {
    ready();
    current.user_metadata.morada_signup.role = "tenant";
    expect((await POST(request({ action: "complete", preferences, quiz, dashboard }))).status).toBe(200);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: { morada_signup: expect.objectContaining({ preferences: null }) } });
  });
  it("lets an Apple or Google account finish without a phone or a password of its own", async () => {
    Object.assign(current, { phone_confirmed_at: "", phone: "", email: "alex@privaterelay.appleid.com", email_confirmed_at: "2026-11-27" });
    (current as Record<string, unknown>).app_metadata = { provider: "apple", providers: ["apple"] };
    current.user_metadata.morada_signup.stage = "password";
    expect((await POST(request({ action: "complete", preferences, quiz }))).status).toBe(200);
    (current as Record<string, unknown>).app_metadata = { provider: "phone", providers: ["phone"] };
    expect((await POST(request({ action: "complete", preferences, quiz }))).status).toBe(403);
  });
  it("records what the offer screen came to once the account is complete, and only for a landlord", async () => {
    ready();
    const outcome = { action: "offer", outcome: "declined", offer: { units: 3, band: 1, billing: "year" } };
    expect(await (await POST(request(outcome))).json()).toEqual({ error: "details_required" });
    current.user_metadata.morada_signup.stage = "complete";
    (current.user_metadata as Record<string, unknown>).morada_mobile = { quiz: { ...quiz, offer: null }, dashboard };
    expect((await POST(request(outcome))).status).toBe(200);
    expect(updateSignupUser).toHaveBeenCalledWith("user-token", { data: { morada_mobile: {
      quiz: { ...quiz, offer: "declined" }, dashboard, offer: { units: 3, band: 1, billing: "year", addon: false },
    } } });
    expect((await POST(request({ ...outcome, outcome: "later" }))).status).toBe(400);
    expect((await POST(request({ ...outcome, offer: { units: 99, band: 1, billing: "year" } }))).status).toBe(400);
    current.user_metadata.morada_signup.role = "tenant";
    expect((await POST(request(outcome))).status).toBe(400);
  });
});
