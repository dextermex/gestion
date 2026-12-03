import { describe, expect, it } from "vitest";
import { countriesFor, normalizePhone } from "../phone";
import { EMPTY_PREFERENCES, bareAccount, emailGiven, funnelStep, mailLinkArrival, profileInput, providerAccount, resumeStep, safeSignupNext, signupUnfinished, stageAfter } from "../model";
import { dashboardFromQuiz } from "../dashboard";

describe("phone entry", () => {
  it("pins neighbouring countries first, without duplicates", () => {
    for (const locale of ["fr", "en", "de", "lu"] as const) {
      const countries = countriesFor(locale);
      expect(countries.slice(0, 5).map((country) => country.code)).toEqual(["LU", "BE", "FR", "DE", "NL"]);
      expect(countries[0].dial).toBe("+352");
      expect(new Set(countries.map((country) => country.code)).size).toBe(countries.length);
      expect(countries.length).toBeGreaterThan(200);
    }
  });
  it.each([
    ["621 123 456", "LU", "+352621123456"],
    ["06 12 34 56 78", "FR", "+33612345678"],
    ["0470 12 34 56", "BE", "+32470123456"],
    ["0033 6 12 34 56 78", "LU", "+33612345678"],
    ["+49 1512 3456789", "LU", "+4915123456789"],
  ] as const)("normalizes %s independently of formatting", (value, country, expected) => {
    expect(normalizePhone(value, country)).toBe(expected);
  });
  it.each(["", "12", "hello +352621123456", "+352621123456 ext 12", "+999123456789"])("rejects invalid input: %s", (value) => {
    expect(normalizePhone(value, "LU")).toBeNull();
  });
});

describe("signup navigation and input", () => {
  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "/app/../../connexion", "/app/%2e%2e/connexion", "/app/%2f%2fevil.test", "/connexion", "/app\n"])("rejects unsafe or looping destinations: %s", (value) => {
    expect(safeSignupNext(value)).toBe("/app");
  });
  it("preserves invitation paths, and keeps tenant entry out of owner provisioning", () => {
    expect(safeSignupNext("/invitation/test?source=mail", "tenant")).toBe("/invitation/test?source=mail");
    expect(safeSignupNext("/app?x=1", "tenant")).toBe("/locataire");
    expect(safeSignupNext(null, "tenant")).toBe("/locataire");
    expect(safeSignupNext("/locataire/messages")).toBe("/locataire/messages");
  });
  it("allows unanswered tailoring but rejects invented roles and malformed emails", () => {
    expect(profileInput.safeParse({ action: "complete", preferences: EMPTY_PREFERENCES }).success).toBe(true);
    expect(profileInput.safeParse({ action: "details", role: "admin", firstName: "A", lastName: "B", locale: "en" }).success).toBe(false);
    expect(profileInput.safeParse({ action: "email", email: "broken" }).success).toBe(false);
  });
});

describe("resumeStep (the iPhone app's, with its two departures from the web's former rules)", () => {
  const user = (over: Record<string, unknown>) => ({ user_metadata: {}, app_metadata: {}, phone_confirmed_at: null, email: null, email_confirmed_at: null, new_email: null, ...over }) as never;
  it("sends an account without funnel metadata to existing", () => {
    expect(resumeStep(user({}))).toBe("existing");
  });
  it("walks the stages in order", () => {
    const meta = { morada_signup: { version: 1, role: "landlord", stage: "email" } };
    expect(resumeStep(user({ user_metadata: meta }))).toBe("phone");
    expect(resumeStep(user({ user_metadata: { morada_signup: { version: 1, stage: "role" } }, phone_confirmed_at: "x" }))).toBe("role");
    expect(resumeStep(user({ user_metadata: meta, phone_confirmed_at: "x" }))).toBe("email");
    // The e-mail is asked, never verified in the funnel: a pending address moves on to the password.
    expect(resumeStep(user({ user_metadata: { morada_signup: { ...meta.morada_signup, stage: "password" } }, phone_confirmed_at: "x", new_email: "a@b.lu" }))).toBe("create-password");
    expect(resumeStep(user({ user_metadata: { morada_signup: { ...meta.morada_signup, stage: "password" } }, phone_confirmed_at: "x", email: "a@b.lu", email_confirmed_at: "x" }))).toBe("create-password");
    expect(resumeStep(user({ user_metadata: { morada_signup: { ...meta.morada_signup, stage: "tailor", password_set_at: "x" } }, phone_confirmed_at: "x", email: "a@b.lu", email_confirmed_at: "x" }))).toBe("properties");
    expect(resumeStep(user({ user_metadata: { morada_signup: { ...meta.morada_signup, stage: "tailor", password_set_at: "x" } }, phone_confirmed_at: "x", new_email: "a@b.lu" }))).toBe("properties");
    expect(resumeStep(user({ user_metadata: { morada_signup: { ...meta.morada_signup, stage: "complete", password_set_at: "x" } }, phone_confirmed_at: "x", new_email: "a@b.lu" }))).toBe("existing");
  });
  it("lets an Apple or Google account skip the phone and the password", () => {
    const apple = { app_metadata: { provider: "apple", providers: ["apple"] } };
    const meta = { morada_signup: { version: 1, role: "landlord", stage: "role" } };
    expect(resumeStep(user({ ...apple, user_metadata: meta }))).toBe("role");
    expect(resumeStep(user({ ...apple, user_metadata: { morada_signup: { ...meta.morada_signup, stage: "email" } } }))).toBe("email");
    expect(resumeStep(user({ ...apple, user_metadata: { morada_signup: { ...meta.morada_signup, stage: "password" } }, email: "a@b.lu", email_confirmed_at: "x" }))).toBe("properties");
    expect(resumeStep(user({ ...apple, user_metadata: { morada_signup: { ...meta.morada_signup, stage: "complete" } }, email: "a@b.lu", email_confirmed_at: "x" }))).toBe("existing");
    expect(resumeStep(user({ app_metadata: { provider: "phone", providers: ["phone", "google"] }, user_metadata: { morada_signup: { ...meta.morada_signup, stage: "password" } }, email: "a@b.lu", email_confirmed_at: "x" }))).toBe("properties");
  });
  it("sends an account finished before October 2026 without an address or a password back to them", () => {
    const done = { morada_signup: { version: 1, role: "landlord", stage: "complete" } };
    expect(resumeStep(user({ user_metadata: done, phone_confirmed_at: "x" }))).toBe("email");
    expect(resumeStep(user({ user_metadata: done, phone_confirmed_at: "x", new_email: "a@b.lu" }))).toBe("create-password");
    expect(resumeStep(user({ user_metadata: { morada_signup: { version: 1, role: "landlord", stage: "email_code" } }, phone_confirmed_at: "x", new_email: "a@b.lu" }))).toBe("create-password");
  });
  it("never opens the password step for an account that has its password", () => {
    const held = (extra: object) => user({ user_metadata: { morada_signup: { version: 1, role: "landlord", stage: "password", password_set_at: "x", ...extra } }, phone_confirmed_at: "x", new_email: "a@b.lu" });
    expect(resumeStep(held({}))).toBe("properties");
    expect(resumeStep(held({ completed_at: "x" }))).toBe("existing");
    expect(resumeStep(held({ role: "tenant" }))).toBe("existing");
    expect(resumeStep(held({ stage: "email_code" }))).toBe("properties");
    // Without an address it is still the address that is asked, and only that.
    expect(resumeStep(user({ user_metadata: { morada_signup: { version: 1, role: "landlord", stage: "password", password_set_at: "x", completed_at: "x" } }, phone_confirmed_at: "x" }))).toBe("email");
  });
  it("keeps an invitation's sign-up at the e-mail code until the address is confirmed, and nobody else", () => {
    const pending = user({ user_metadata: { morada_signup: { version: 1, role: "tenant", stage: "password" } }, phone_confirmed_at: "x", new_email: "a@b.lu" });
    expect(funnelStep(pending, true)).toBe("email-code");
    expect(funnelStep(pending, false)).toBe("create-password");
    expect(funnelStep(user({ user_metadata: { morada_signup: { version: 1, role: "tenant", stage: "email" } }, phone_confirmed_at: "x", new_email: "a@b.lu" }), true)).toBe("email");
    expect(funnelStep(user({ user_metadata: { morada_signup: { version: 1, role: "tenant", stage: "password" } }, phone_confirmed_at: "x", email: "a@b.lu", email_confirmed_at: "x" }), true)).toBe("create-password");
  });
  it("tells an Apple or Google account from a phone one by Auth's own metadata", () => {
    expect(providerAccount({ app_metadata: { provider: "google" } } as never)).toBe(true);
    expect(providerAccount({ app_metadata: { provider: "phone", providers: ["phone"] } } as never)).toBe(false);
    expect(emailGiven({ email: "", email_confirmed_at: undefined, new_email: "a@b.lu" } as never)).toBe(true);
    expect(emailGiven({ email: "", email_confirmed_at: undefined, new_email: "" } as never)).toBe(false);
  });
});

describe("stageAfter (a step never moves an account back)", () => {
  it("records the step reached on a new account", () => {
    expect(stageAfter({ role: "landlord", stage: "role" }, "email")).toBe("email");
    expect(stageAfter({ role: "landlord" }, "email")).toBe("email");
    expect(stageAfter({ role: "landlord", stage: "email" }, "password")).toBe("password");
    expect(stageAfter({ role: "landlord", stage: "email_code" }, "password")).toBe("password");
  });
  it("keeps a later stage when an earlier step is submitted again", () => {
    for (const stage of ["password", "tailor", "complete"] as const) expect(stageAfter({ role: "landlord", stage }, "email")).toBe(stage);
    expect(stageAfter({ role: "landlord", stage: "email_code" }, "email")).toBe("email_code");
    for (const stage of ["tailor", "complete"] as const) expect(stageAfter({ role: "landlord", stage }, "password")).toBe(stage);
  });
  it("puts an account back where its own records say it is", () => {
    expect(stageAfter({ role: "landlord", stage: "password", password_set_at: "x", completed_at: "x" }, "password")).toBe("complete");
    expect(stageAfter({ role: "landlord", stage: "email", password_set_at: "x", completed_at: "x" }, "email")).toBe("complete");
    expect(stageAfter({ role: "landlord", stage: "password", password_set_at: "x" }, "password")).toBe("tailor");
    expect(stageAfter({ role: "tenant", stage: "email", password_set_at: "x" }, "email")).toBe("complete");
  });
});

describe("the questions' answers the profile route accepts", () => {
  const quiz = { kind: "flats", manageFor: "self", units: "2-5", where: "lu", today: "spreadsheet", late: "days", goal: "rent", source: "word" };
  const preferences = { properties: "2-5", challenge: "rent", involvement: "5" };
  it("takes the app's keys, and leaves them out when there are none", () => {
    expect(profileInput.safeParse({ action: "complete", preferences, quiz, dashboard: dashboardFromQuiz("rent", "days") }).success).toBe(true);
    expect(profileInput.safeParse({ action: "complete", preferences, quiz: { ...quiz, kind: null, units: "0" } }).success).toBe(true);
    expect(profileInput.safeParse({ action: "complete", preferences: EMPTY_PREFERENCES }).success).toBe(true);
  });
  it("refuses any other key or value, and anything free-form", () => {
    expect(profileInput.safeParse({ action: "complete", preferences, quiz: { ...quiz, kind: "castle" } }).success).toBe(false);
    expect(profileInput.safeParse({ action: "complete", preferences, quiz: { ...quiz, note: "call me" } }).success).toBe(false);
    expect(profileInput.safeParse({ action: "complete", preferences, quiz: { ...quiz, units: "11+" } }).success).toBe(false);
    expect(profileInput.safeParse({ action: "complete", preferences: { ...preferences, properties: "11-20" } }).success).toBe(false);
    const dashboard = dashboardFromQuiz("rent", null);
    expect(profileInput.safeParse({ action: "complete", preferences, dashboard: { ...dashboard, order: [...dashboard.order, "arrears"] } }).success).toBe(false);
    expect(profileInput.safeParse({ action: "complete", preferences, dashboard: { ...dashboard, horizon: "week" } }).success).toBe(false);
    expect(profileInput.safeParse({ action: "complete", preferences, dashboard: { ...dashboard, theme: "dark" } }).success).toBe(false);
  });
  it("takes an offer's outcome in the app's words, with a price on the grid", () => {
    expect(profileInput.safeParse({ action: "offer", outcome: "declined", offer: { units: 3, band: 1, billing: "year" } }).success).toBe(true);
    expect(profileInput.safeParse({ action: "offer", outcome: "maybe", offer: { units: 3, band: 1, billing: "year" } }).success).toBe(false);
    // By the month as well as by the year, as the iPhone app records it; no other period.
    expect(profileInput.safeParse({ action: "offer", outcome: "paywall", offer: { units: 3, band: 1, billing: "month" } }).success).toBe(true);
    expect(profileInput.safeParse({ action: "offer", outcome: "paywall", offer: { units: 3, band: 1, billing: "week" } }).success).toBe(false);
    // The plan choice of the former funnel is gone: the offer screen replaces it.
    expect(profileInput.safeParse({ action: "plan", rhythm: "year" }).success).toBe(false);
  });
});

describe("a phone account with nothing else (the iPhone app creates the account before it records the sign-up's first stage)", () => {
  const bare = { phone_confirmed_at: "2026-12-03", email: "", user_metadata: {}, app_metadata: { provider: "phone", providers: ["phone"] } };
  it("has the whole funnel left to do, although resumeStep reads it as an account from before the funnel", () => {
    expect(resumeStep(bare)).toBe("existing");
    expect(bareAccount(bare)).toBe(true);
    expect(signupUnfinished(bare)).toBe(true);
    expect(funnelStep(bare, false)).toBe("role");
  });
  it("is not an account opened by e-mail, by Apple or Google, or one that has a name, an address or a sign-up record", () => {
    for (const other of [
      { ...bare, email: "anne@example.lu", email_confirmed_at: "2025-01-01" },
      { ...bare, new_email: "anne@example.lu" },
      { ...bare, phone_confirmed_at: undefined, email: "anne@example.lu" },
      { ...bare, app_metadata: { provider: "apple", providers: ["apple"] } },
      { ...bare, user_metadata: { first_name: "Anne" } },
      { ...bare, user_metadata: { morada_signup: { version: 1, stage: "complete", role: "landlord", password_set_at: "2026-11-01" } }, new_email: "anne@example.lu" },
    ]) {
      expect(bareAccount(other)).toBe(false);
    }
    // An account from morada.lu, opened by e-mail long before the funnel: its space opens, nothing is asked.
    expect(signupUnfinished({ ...bare, phone_confirmed_at: undefined, email: "anne@example.lu", email_confirmed_at: "2025-01-01" })).toBe(false);
  });
});

describe("the address typed before the password (handed to the account system with it, so one confirmation mail goes out)", () => {
  const typed = { phone_confirmed_at: "2026-12-03", email: "", app_metadata: { provider: "phone", providers: ["phone"] }, user_metadata: { morada_signup: { version: 1, role: "landlord" as const, stage: "password" as const, email_typed: "alex@example.test" } } };
  it("opens the password on this surface when the page is read again, where the app's rule alone would ask the address twice", () => {
    expect(resumeStep(typed)).toBe("email");
    expect(funnelStep(typed, false)).toBe("create-password");
    expect(signupUnfinished(typed)).toBe(true);
  });
  it("still asks the address when none was typed, and of an invitation's sign-up, which confirms it first", () => {
    expect(funnelStep({ ...typed, user_metadata: { morada_signup: { version: 1, role: "landlord", stage: "password" } } }, false)).toBe("email");
    expect(funnelStep(typed, true)).toBe("email");
  });
});

describe("arriving from a link the account system mailed", () => {
  const at = (rest: string) => mailLinkArrival(new URL("https://app.morada.lu/inscription" + rest));
  it("knows a confirmation that went through from one whose link had expired or had served already", () => {
    expect(at("#access_token=a.b.c&expires_in=3600&refresh_token=r&token_type=bearer&type=email_change")).toBe("confirmed");
    expect(at("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toBe("expired");
    expect(at("?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toBe("expired");
    // An older release of the account system said it in words only.
    expect(at("#error=unauthorized_client&error_code=401&error_description=Email+link+is+invalid+or+has+expired")).toBe("expired");
  });
  it("is not a mail link's arrival otherwise: a plain visit, a sign-in with Google that failed, a recovery or a sign-in link", () => {
    expect(at("")).toBeNull();
    expect(at("?lang=fr&ref=hero")).toBeNull();
    expect(at("?oauth=login&error=server_error&error_description=morada_phone_signup_required")).toBeNull();
    expect(at("#access_token=a.b.c&type=recovery")).toBeNull();
    expect(at("#access_token=a.b.c&type=magiclink")).toBeNull();
  });
});
