import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/**
 * The sign-up as a person does it, in a real browser, against the throwaway
 * Auth, PostgREST and app servers: the phone, its code, the role, the name,
 * the address, the password, the eleven questions and the space. The API
 * checks beside this file call the routes with a cookie they build
 * themselves; this one proves what they cannot: that the session the browser
 * was given by the SMS code reaches the server on the very next step, that a
 * person receives one confirmation mail and that its link works, that the
 * space is named after them, and what the sign-in door and a dead link then
 * show. Run on Chromium and on a phone-sized WebKit, the closest a Linux
 * runner comes to iPhone Safari.
 */
const APP = "http://localhost:4321";
const MAIL = "http://127.0.0.1:54324";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const PASSWORD = "Funnel-Passw0rd";

/** One fixture number and one name per browser: each creates its own account. */
const PEOPLE: Record<string, { phone: string; typed: string; first: string; last: string }> = {
  chromium: { phone: "+12025550103", typed: "+1 202 555 0103", first: "Camille", last: "Chromium" },
  "iphone-webkit": { phone: "+12025550104", typed: "+1 202 555 0104", first: "Sacha", last: "Safari" },
};

test.beforeAll(() => {
  // Never run fixture identities or known OTPs against a hosted project.
  expect(API).toBe("http://127.0.0.1:54321");
  expect(KEY.length).toBeGreaterThan(20);
});

/**
 * The security check is Cloudflare's widget, loaded from its network. Its
 * script is answered here with one that hands the page a token at once, so
 * the run depends on nothing outside the runner; the local Auth server does
 * not ask for the token.
 */
async function standInForSecurityCheck(page: Page) {
  await page.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({
    contentType: "application/javascript",
    body: "window.turnstile={render:function(el,o){setTimeout(function(){o.callback('e2e-token')},0);return 'e2e'},remove:function(){}};",
  }));
}

async function messagesTo(request: APIRequestContext, email: string): Promise<{ ID: string }[]> {
  const response = await request.get(MAIL + "/api/v1/search", { params: { query: "to:" + email } });
  expect(response.ok()).toBe(true);
  return (await response.json()).messages ?? [];
}

/** The step's own main button: the form's, or the screen's. */
const next = (page: Page) => page.locator(".signup-step button.signup-primary");
const title = (page: Page) => page.locator("#signup-title");

/** Presses the step's button and waits for the profile route's answer to that press. */
async function saved(page: Page): Promise<number> {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/signup/profile") && r.request().method() === "POST"),
    next(page).click(),
  ]);
  return response.status();
}

test("a landlord signs up by phone in a real browser: one confirmation mail whose link works, a space under their name, the door and a dead link saying what is true", async ({ page, request }, info) => {
  const person = PEOPLE[info.project.name];
  expect(person, `a fixture for the project ${info.project.name}`).toBeDefined();
  const email = `funnel.${info.project.name}.${Date.now()}@signup.morada.test`;
  await standInForSecurityCheck(page);

  // 1. The number and its code.
  await page.goto("/inscription?lang=en");
  await page.locator("#signup-phone").fill(person.typed);
  await expect(next(page)).toBeEnabled();
  await next(page).click();
  await page.getByRole("button", { name: "Confirm and send code" }).click();
  await expect(title(page)).toHaveText("Check your messages");
  await page.locator("#signup-code").fill("123456");
  await next(page).click();

  // 2. The role, then the name: the first step the server hears of. The session the code just gave must reach it.
  await expect(page.locator('input[name="role"]')).toHaveCount(2);
  await page.locator("label.signup-choice").first().click();
  await next(page).click();
  await page.locator("#signup-first").fill(person.first);
  await page.locator("#signup-last").fill(person.last);
  expect(await saved(page), "the name is saved under the session the SMS code opened").toBe(200);

  // 3. The address: recorded, and no mail yet (the password would withdraw its link).
  await expect(title(page)).toHaveText("Add your email");
  await page.locator("#signup-email").fill(email);
  expect(await saved(page)).toBe(200);
  await expect(title(page)).toHaveText("Create your password");
  await expect(page.locator(".signup-intro")).toContainText(email);
  expect(await messagesTo(request, email)).toEqual([]);

  // 4. The password: with it, the one confirmation mail.
  await page.locator("#create-password").fill(PASSWORD);
  await page.locator("#confirm-password").fill(PASSWORD);
  expect(await saved(page)).toBe(200);
  await expect(title(page)).toHaveText("What do you let?");
  await expect.poll(async () => (await messagesTo(request, email)).length).toBe(1);

  // 5. Its link works: the account system confirms the address and sends the person back to the sign-up page.
  const mail = await (await request.get(MAIL + "/api/v1/message/" + (await messagesTo(request, email))[0].ID)).json();
  const links = String(mail.HTML).match(/https?:[^"<>\s]+/g) ?? [];
  const link = links.map((value) => new URL(value.replaceAll("&amp;", "&"))).find((url) => url.pathname === "/auth/v1/verify");
  expect(link, "the mail carries its confirmation link").toBeDefined();
  expect(link!.origin).toBe(API);
  const confirmed = await request.get(link!.toString(), { maxRedirects: 0 });
  expect([302, 303]).toContain(confirmed.status());
  const destination = new URL(confirmed.headers().location);
  expect(destination.origin + destination.pathname).toBe("https://app.morada.lu/inscription");
  expect(destination.hash, "the link is not refused as expired").not.toContain("error");
  // The address now signs in with the password the person chose.
  const account = createClient(API, KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const signedIn = await account.auth.signInWithPassword({ email, password: PASSWORD });
  expect(signedIn.error).toBeNull();
  expect(signedIn.data.user?.phone).toBe(person.phone.slice(1));

  // 6. The eleven questions, the first answer each time, then what follows them.
  for (let question = 1; question <= 11; question++) {
    await expect(page).toHaveURL(new RegExp("[?&]q=" + question + "(&|$)"));
    await page.locator("label.signup-choice").first().click();
    await next(page).click();
  }
  await expect(page.locator('.signup-step[data-step="interests"]')).toBeVisible();
  await next(page).click();
  // The first month, the reviews when there are any, the count while the space is created, the plan.
  for (let screen = 0; screen < 6 && !(await page.locator('.signup-step[data-step="welcome"]').count()); screen++) {
    const step = await page.locator(".signup-step").getAttribute("data-step");
    if (step === "setup") { await expect(page.locator('.signup-step[data-step="setup"]')).toHaveCount(0, { timeout: 30_000 }); continue; }
    await next(page).click();
    await expect(page.locator(`.signup-step[data-step="${step}"]`)).toHaveCount(0);
  }
  // This deployment takes no payment: the plan leads to the welcome, by the person's first name.
  await expect(title(page)).toHaveText(`You’re all set, ${person.first}.`);
  await next(page).click();
  await page.waitForURL(/\/app(\/|\?|$)/);
  expect(new URL(page.url()).pathname.startsWith("/app")).toBe(true);

  // 7. The space is the person's own, under their name: never a number, never an address.
  const memberships = await account.from("crm_members").select("agency_id,role").eq("user_id", signedIn.data.user!.id);
  expect(memberships.error).toBeNull();
  expect(memberships.data).toHaveLength(1);
  const workspace = await account.from("agencies").select("name,kind,is_public").eq("id", memberships.data![0].agency_id).single();
  expect(workspace.data).toEqual({ name: `${person.first} ${person.last}`, kind: "owner", is_public: false });

  // 8. The sign-in door, signed in: the space, not a screen in between.
  await page.goto("/connexion?lang=en");
  await page.waitForURL(/\/app(\/|\?|$)/);

  // 9. A confirmation link that has served already, opened again: said as it is, to the account by its name.
  await page.goto("/connexion?lang=en#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
  await expect(title(page)).toHaveText("You’re already at home.");
  await expect(page.locator(".signup-intro")).toHaveText(`You’re signed in as ${person.first} ${person.last} · ${email}.`);
  await expect(page.locator('.signup-step [role="status"]')).toHaveText("This link was already used: your email address is confirmed.");
  await expect(page.locator("body")).not.toContainText("Sign-in wasn’t completed");
  expect(new URL(page.url()).hash).toBe("");
  expect(APP).toBe(new URL(page.url()).origin);
});
