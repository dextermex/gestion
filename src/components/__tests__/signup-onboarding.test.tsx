// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SignupFunnel, { SETUP_MS } from "@/components/signup/SignupFunnel";
import { getDict } from "@/lib/i18n";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import type { ApiErrorCopy } from "@/lib/api-errors";
import { quote } from "@/domain/billing/pricing";
import { price } from "@/lib/billing/format";
import { offerQuote } from "@/lib/signup/offer";

/**
 * The sign-up after the account, the iPhone app's order: the eleven
 * questions, the interests, the first month, the count while the space is
 * created, the plan, then the three trial screens and the offer only when
 * the subscription state says so. The billing routes are the other branch's:
 * mocked here in the contract's shapes.
 */
const auth = vi.hoisted(() => ({ getUser: vi.fn(), refreshSession: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ getSupabase: () => ({ auth }) }));
vi.mock("next/image", () => ({ default: (props: { alt?: string }) => <span data-image={props.alt ?? ""} /> }));
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("@/components/signup/Turnstile", () => ({ default: () => null }));
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };

const apiErrors = Object.fromEntries(LOCALES.map((l) => [l, getDict(l).apiErrors])) as Record<Locale, ApiErrorCopy>;
let root: Root;
let host: HTMLDivElement;
let assign: ReturnType<typeof vi.fn>;
let calls: { url: string; body: Record<string, unknown> | null }[];
let etat: unknown;
let checkout: { status: number; body: unknown };
/** What the workspace's settings say of who it is; `saved` is the answer to a save. */
let identite: { identity: Record<string, string> | null; complete: boolean };
let identiteSaved: { status: number; body: unknown };
const KNOWN = { kind: "natural", name: "Alex Example", street: "12, rue de la Gare", postalCode: "1611", city: "Luxembourg", country: "LU", vat: "" };

const landlord = (stage = "tailor", mobile: Record<string, unknown> = {}) => ({
  id: "u1", phone: "352621123456", phone_confirmed_at: "2026-11-27", email: "", new_email: "alex@example.test", email_confirmed_at: undefined,
  app_metadata: { provider: "phone", providers: ["phone"] },
  user_metadata: { first_name: "Alex", last_name: "Example", morada_signup: { version: 1, role: "landlord", stage, password_set_at: "2026-11-27T10:00:00Z" }, morada_mobile: mobile },
});

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/inscription");
  vi.stubEnv("NEXT_PUBLIC_PHONE_SIGNUP_ENABLED", "1");
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "test-site-key");
  auth.getUser.mockResolvedValue({ data: { user: landlord() }, error: null });
  assign = vi.fn();
  calls = [];
  etat = { configured: false, access: "open", reason: null, trialOffered: true };
  checkout = { status: 200, body: { url: "https://checkout.stripe.com/c/pay/cs_test_1" } };
  // Known already unless a test says otherwise: the payment page then opens at once.
  identite = { identity: KNOWN, complete: true };
  identiteSaved = { status: 200, body: { ok: true } };
  vi.stubGlobal("location", { ...window.location, assign, protocol: "http:" });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    const answer = (status: number, payload: unknown) => ({ ok: status < 300, status, json: async () => payload });
    if (url === "/api/abonnement/etat") return answer(200, etat);
    if (url === "/api/abonnement/checkout") return answer(checkout.status, checkout.body);
    if (url === "/api/espace/identite") return body ? answer(identiteSaved.status, identiteSaved.body) : answer(200, identite);
    return answer(200, { ok: true });
  }));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const h1 = () => host.querySelector("h1")?.textContent;
async function submit() {
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}
async function click(text: string) {
  const button = [...host.querySelectorAll("button")].find((node) => node.textContent === text || node.getAttribute("aria-label") === text);
  if (!button) throw new Error(`no button "${text}" on "${h1()}"`);
  await act(async () => button.click());
}
/** Types into a field as a person does: the value, then React's own change. */
async function typeIn(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function choose(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  await act(async () => { setter.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function pick(value: string) {
  await act(async () => host.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!.click());
}

/** Flats, 2 to 5 lots, rents of 1 000 to 1 499 euros, and the first answer everywhere else. */
const ANSWERS = ["flats", "self", "2-5", "1", "lu", "spreadsheet", "rent", "5", "days", "rent", "word"];
async function answerAll() {
  const titles: string[] = [];
  for (const value of ANSWERS) {
    titles.push(h1() ?? "");
    await pick(value);
    await submit();
  }
  return titles;
}
async function throughSetup() {
  vi.useFakeTimers();
  await click("Continue");
  expect(h1()).toBe("Building your space");
  await act(async () => { await vi.advanceTimersByTimeAsync(SETUP_MS + 200); });
  vi.useRealTimers();
}

it("asks the eleven questions in the app's order, one per step, with the address naming the question", async () => {
  await act(async () => root.render(<SignupFunnel locale="en" signedIn />));
  expect(host.querySelectorAll('input[type="radio"]')).toHaveLength(4);
  expect(host.textContent).toContain("🏢");
  // Nothing chosen: the step says so and stays.
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Choose an answer to continue.");
  const bar = () => Number(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow"));
  const first = bar();
  expect(first).toBeGreaterThan(50);
  const titles = await answerAll();
  expect(titles).toEqual([
    "What do you let?", "You manage for…", "How many units, roughly?", "And your rents, on average?", "Where are your properties?", "How do you manage today?",
    "What weighs on you most?", "How much time does it take you?", "When rent is late, you find out…", "Your goal this year?", "Where did you hear about Morada?",
  ]);
  expect(bar()).toBeGreaterThan(first);
  expect(h1()).toBe("What matters to you?");
  // Pre-filled from the pain named (rents) and the lateness: unpaid rent, to do, cash flow, the month, late payments.
  expect(host.querySelector("form .signup-primary")?.textContent).toBe("Continue · 5 chosen");
  await click("Back");
  expect(h1()).toBe("Where did you hear about Morada?");
  expect(host.querySelector<HTMLInputElement>('input[value="word"]')?.checked).toBe(true);
});

it("reopens the question a reload names, with the answers this tab already gave", async () => {
  window.history.replaceState(null, "", "/inscription?q=4");
  sessionStorage.setItem("morada.signup.answers", JSON.stringify({ answers: { kind: "houses", manage: "self", units: "6-10" } }));
  await act(async () => root.render(<SignupFunnel locale="en" signedIn question={4} />));
  expect(h1()).toBe("And your rents, on average?");
  await click("Back");
  expect(h1()).toBe("How many units, roughly?");
  expect(host.querySelector<HTMLInputElement>('input[value="6-10"]')?.checked).toBe(true);
});

it("without payments on the deployment, saves the answers, opens the space and goes from the plan straight to the welcome", async () => {
  await act(async () => root.render(<SignupFunnel locale="en" signedIn />));
  await answerAll();
  await submit();
  expect(h1()).toBe("You have what it takes.");
  // The reviews step is skipped while there is no real quote.
  await throughSetup();
  const complete = calls.find((call) => call.body?.action === "complete")!.body!;
  expect(complete).toMatchObject({
    preferences: { properties: "2-5", challenge: "rent", involvement: "5" },
    quiz: { kind: "flats", manageFor: "self", units: "2-5", where: "lu", today: "spreadsheet", late: "days", goal: "rent", source: "word" },
    dashboard: { order: ["arrears", "cashflow", "actions", "costs", "requests", "activity"], interests: ["arrears", "cashflow", "actions"], horizon: "month", watch: ["arrears"] },
  });
  expect(calls.map((call) => call.url)).toEqual(["/api/signup/profile", "/api/espace/creer", "/api/abonnement/etat"]);
  expect(h1()).toBe("Your plan is ready.");
  expect(host.textContent).toContain("Every transfer matched to the right rent");
  // No word about money before the offer, and no trial when the deployment takes no payment.
  expect(host.textContent).not.toMatch(/€/);
  await click("Continue");
  expect(h1()).toBe("You’re all set, Alex.");
  await click("Open my space");
  expect(assign).toHaveBeenCalledWith("/app/biens/nouveau?type=apartment&tour=1");
});

it("goes to the welcome when the workspace is already open, and asks again when the answers could not be saved", async () => {
  etat = { configured: true, access: "open", reason: null, trialOffered: false };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn />));
  await answerAll(); await submit();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push({ url, body: null });
    return url === "/api/signup/profile" ? { ok: false, status: 502, json: async () => ({ error: "save_failed" }) } : { ok: true, status: 200, json: async () => etat };
  }));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await throughSetup();
  expect(h1()).toBe("Building your space");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t save your details. Please try again.");
  expect(calls.some((call) => call.url === "/api/espace/creer")).toBe(false);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (url === "/api/abonnement/etat" ? etat : { ok: true }) })));
  vi.useFakeTimers();
  await click("Try again");
  await act(async () => { await vi.advanceTimersByTimeAsync(SETUP_MS + 200); });
  vi.useRealTimers();
  expect(h1()).toBe("Your plan is ready.");
  await click("Continue");
  expect(h1()).toBe("You’re all set, Alex.");
});

it("for a locked workspace, shows the three trial screens and the offer, priced from the answers, then opens Checkout", async () => {
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn apiErrors={apiErrors} />));
  await answerAll(); await submit();
  await throughSetup();
  expect(host.textContent).toContain("Your free 30-day trial starts right after.");
  await click("Continue");
  expect(h1()).toBe("We want you to try Morada for free.");
  expect(host.querySelector("[data-image]")?.getAttribute("data-image")).toContain("sample figures");
  expect(host.textContent).toContain("No payment due now");
  await click("Try for free");
  expect(h1()).toBe("We will remind you before your trial ends.");
  expect(host.textContent).toContain("By email, two days before it ends.");
  await click("Continue for free");
  expect(h1()).toBe("Your first 30 days are on us.");
  expect(host.querySelector(".signup-trial-rows")?.textContent).toContain("In 28 days");
  expect(host.querySelector(".signup-trial-rows")?.textContent).toContain("In 30 days");
  expect(host.querySelector("[data-price-line]")?.textContent).toBe("Try 30 days free, then €420 per year (€35 per month)");
  expect(host.querySelector(".signup-understand")?.textContent).toBe("Price for 3 units · Understand my price");
  expect(host.textContent).toContain("No payment today. Cancel anytime.");
  // On the screen itself: by the year first, with its two months; by the month changes the price at once.
  const billing = (value: string) => host.querySelector<HTMLInputElement>(`input[name="offer-billing"][value="${value}"]`)!;
  expect(billing("year").checked).toBe(true);
  expect(billing("year").closest("label")?.textContent).toBe("Yearly2 months free");
  await act(async () => billing("month").click());
  expect(host.querySelector("[data-price-line]")?.textContent).toBe("Try 30 days free, then €42 per month");
  // The lots, to the unit: the bracket answered quotes three; one more is four, and a figure typed is that figure.
  const lots = () => host.querySelector<HTMLInputElement>("#offer-lots")!;
  expect(lots().value).toBe("3");
  expect(host.querySelector<HTMLSelectElement>("#offer-rent")?.value).toBe("1");
  await click("One unit more");
  expect(lots().value).toBe("4");
  expect(host.querySelector("[data-price-line]")?.textContent).toBe("Try 30 days free, then €56 per month");
  expect(host.querySelector(".signup-understand")?.textContent).toBe("Price for 4 units · Understand my price");
  await typeIn(lots(), "12");
  expect(host.querySelector("[data-price-line]")?.textContent).toBe(`Try 30 days free, then ${price(offerQuote({ units: 12, band: 1, billing: "month" }).charged, "en")} per month`);
  await typeIn(lots(), "4");
  // A dearer rent band is a dearer price, at once.
  await choose(host.querySelector<HTMLSelectElement>("#offer-rent")!, "2");
  expect(host.querySelector("[data-price-line]")?.textContent).toBe(`Try 30 days free, then ${price(offerQuote({ units: 4, band: 2, billing: "month" }).charged, "en")} per month`);
  await choose(host.querySelector<HTMLSelectElement>("#offer-rent")!, "1");
  // The panel explains the price and holds the same lots and rent.
  await click("Understand my price");
  const panel = host.querySelector<HTMLDialogElement>(".signup-price-panel")!;
  expect(panel.open).toBe(true);
  expect(panel.textContent).toContain("After that, your subscription follows the units actually let, each at its own rent.");
  expect(panel.querySelector<HTMLInputElement>("#panel-lots")?.value).toBe("4");
  expect(host.querySelector("[data-panel-result]")?.textContent).toBe("€56 per month");
  await click("Done");
  expect(panel.open).toBe(false);
  await click("Start my 30 free days");
  expect(calls.find((call) => call.body?.action === "offer")?.body).toEqual({ action: "offer", outcome: "paywall", offer: { units: 4, band: 1, billing: "month" } });
  // Stripe is asked for exactly what the screen showed: four lots, by the month, 56 euros.
  expect(calls.find((call) => call.url === "/api/abonnement/checkout")?.body).toEqual({ source: "signup", units: 4, band: 1, billing: "month", expected: 5_600 });
  expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_1");
});

it("says a failed Checkout on the screen with a retry, and welcomes a space that already has its subscription", async () => {
  auth.getUser.mockResolvedValue({ data: { user: landlord("complete", { quiz: { kind: "houses", units: "1" }, offer: { units: 1, band: 2, billing: "year", addon: false } }) }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  checkout = { status: 503, body: { error: "billing_unavailable" } };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  expect(h1()).toBe("Your first 30 days are on us.");
  expect(host.querySelector("[data-price-line]")?.textContent).toBe("Try 30 days free, then €190 per year (€15.83 per month)");
  await click("Start my 30 free days");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Online payment is unavailable for now. Try again later.");
  expect(assign).not.toHaveBeenCalled();
  checkout = { status: 409, body: { error: "already_subscribed" } };
  await click("Start my 30 free days");
  expect(h1()).toBe("You’re all set, Alex.");
  await click("Open my space");
  expect(assign).toHaveBeenCalledWith("/app/biens/nouveau?type=house&tour=1");
});

it("closing the offer opens the one-time offer once; declining it leads to the space, and the next close does not show it again", async () => {
  auth.getUser.mockResolvedValue({ data: { user: landlord("complete", { quiz: { kind: "flats", units: "2-5" }, offer: { units: 3, band: 1, billing: "year", addon: false } }) }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" />));
  await click("Not now");
  expect(h1()).toBe("25% off\nyour first year");
  expect(host.querySelector(".signup-badge")?.textContent).toBe("25% off");
  expect(host.querySelector(".signup-winback-price")?.textContent).toBe("€26.25per month€35");
  expect(host.querySelector(".signup-winback-under")?.textContent).toBe("€315 the first year, then €420 per year");
  expect(host.querySelector(".signup-understand")).not.toBeNull();
  await click("No thanks");
  expect(calls.find((call) => call.body?.action === "offer")?.body).toEqual({ action: "offer", outcome: "declined", offer: { units: 3, band: 1, billing: "year" } });
  expect(assign).toHaveBeenCalledWith("/app");
  // From the locked screen again (`?etape=offre`): closing the offer now leads to the space.
  await act(async () => root.unmount());
  root = createRoot(host);
  assign.mockClear();
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" />));
  await click("Not now");
  expect(assign).toHaveBeenCalledWith("/app");
});

it("back from a cancelled Checkout opens the one-time offer, whose button asks for it", async () => {
  auth.getUser.mockResolvedValue({ data: { user: landlord("complete", { quiz: { kind: "flats", units: "2-5" } }) }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" cancelled />));
  expect(h1()).toBe("25% off\nyour first year");
  // No rent was ever given: nothing is priced on the lowest one in its place. The screen asks, and the button waits.
  expect(host.querySelector(".signup-winback-card")).toBeNull();
  expect(host.querySelector("[data-price-needed]")?.textContent).toBe("Tell us the average rent of your units to see your price.");
  expect(host.querySelector<HTMLButtonElement>(".signup-step .signup-primary")?.disabled).toBe(true);
  expect(host.querySelector<HTMLSelectElement>("#winback-rent")?.value).toBe("");
  await choose(host.querySelector<HTMLSelectElement>("#winback-rent")!, "1");
  expect(host.querySelector(".signup-winback-under")?.textContent).toBe("€315 the first year, then €420 per year");
  await click("Start my 30 free days");
  expect(calls.find((call) => call.url === "/api/abonnement/checkout")?.body).toEqual({ source: "signup", units: 3, band: 1, billing: "year", expected: 42_000, winback: true });
  expect(calls.find((call) => call.body?.action === "offer")?.body).toMatchObject({ outcome: "winback" });
});

it("promises no free days to a workspace that already had them: the subscription starts today", async () => {
  auth.getUser.mockResolvedValue({ data: { user: landlord("complete", { quiz: { units: "2-5" }, offer: { units: 3, band: 1, billing: "year", addon: false } }) }, error: null });
  etat = { configured: true, access: "locked", reason: "ended", trialOffered: false };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" />));
  expect(h1()).toBe("Your subscription starts today.");
  expect(host.querySelector(".signup-trial-rows")).toBeNull();
  expect(host.querySelector("[data-price-line]")?.textContent).toBe("€420 per year (€35 per month)");
  expect(host.textContent).toContain("€420 per year, charged today and renewed automatically. Cancel anytime.");
  expect(host.querySelector(".signup-step .signup-primary")?.textContent).toBe("Start my subscription");
  // It resumes: after paying it returns to its space, not to a sign-up's welcome.
  await click("Start my subscription");
  expect(calls.find((call) => call.url === "/api/abonnement/checkout")?.body).toEqual({ source: "resume", units: 3, band: 1, billing: "year", expected: 42_000 });
});

/** Nine lots let, at rents across the bands: what `/api/abonnement/etat` sends for a workspace that is already used. */
const NINE = [95_000, 125_000, 148_000, 182_000, 215_000, 95_000, 125_000, 148_000, 182_000];

it("quotes a workspace that already lets lots on those lots, each at its own rent, never on one lot at the lowest", async () => {
  // The account recorded one lot in the first band (the old default), and lets nine.
  auth.getUser.mockResolvedValue({ data: { user: landlord("complete", { quiz: { units: "1" }, offer: { units: 1, band: 0, billing: "year", addon: false } }) }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true, rents: NINE };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  const real = quote(NINE, "year", 1);
  expect(host.querySelector<HTMLInputElement>("#offer-lots")?.value).toBe("9");
  expect(host.querySelector(".signup-understand")?.textContent).toBe("Price for 9 units · Understand my price");
  expect(host.querySelector("[data-price-line]")?.textContent).toBe(`Try 30 days free, then ${price(real.charged, "en")} per year (${price(real.shownMonthly, "en")} per month)`);
  expect(real.charged).toBeGreaterThan(9 * 10_000);
  expect(host.querySelector("[data-let-lots]")?.textContent).toBe("9 units already let in your space, counted at their actual rents.");
  // The lots let are billed whatever is typed: no fewer than nine, and no rent to answer while every lot counted is let.
  expect(host.querySelector<HTMLButtonElement>('[data-lots="fewer"]')?.disabled).toBe(true);
  expect(host.querySelector("#offer-rent")).toBeNull();
  await typeIn(host.querySelector<HTMLInputElement>("#offer-lots")!, "2");
  await act(async () => host.querySelector<HTMLInputElement>("#offer-lots")!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  expect(host.querySelector<HTMLInputElement>("#offer-lots")?.value).toBe("9");
  // A tenth lot is priced in the band most of the nine fall in, which can be changed.
  await click("One unit more");
  expect(host.querySelector<HTMLSelectElement>("#offer-rent")?.value).toBe("1");
  expect(host.querySelector("[data-price-line]")?.textContent).toContain(price(offerQuote({ units: 10, band: 1, billing: "year" }, NINE).charged, "en"));
  await click("One unit fewer");
  await click("Start my 30 free days");
  expect(calls.find((call) => call.url === "/api/abonnement/checkout")?.body).toEqual({ source: "signup", units: 9, band: 1, billing: "year", expected: real.charged });
});

it("shows the price again, on the lots really let, when they changed before the payment page", async () => {
  auth.getUser.mockResolvedValue({ data: { user: landlord("complete", { quiz: { units: "2-5" }, offer: { units: 3, band: 1, billing: "year", addon: false } }) }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  checkout = { status: 409, body: { error: "price_changed", rents: NINE } };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  expect(host.querySelector("[data-price-line]")?.textContent).toBe("Try 30 days free, then €420 per year (€35 per month)");
  await click("Start my 30 free days");
  // Nothing opened: the offer again, with the price of the nine lots and why it moved.
  expect(assign).not.toHaveBeenCalled();
  expect(h1()).toBe("Your first 30 days are on us.");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Your price was worked out again from the units let in your space. Check it, then continue.");
  const real = quote(NINE, "year", 1);
  expect(host.querySelector("[data-price-line]")?.textContent).toContain(price(real.charged, "en"));
  checkout = { status: 200, body: { url: "https://checkout.stripe.com/c/pay/cs_test_2" } };
  await click("Start my 30 free days");
  expect(calls.filter((call) => call.url === "/api/abonnement/checkout").at(-1)?.body).toMatchObject({ units: 9, expected: real.charged });
  expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_1".replace("_1", "_2"));
});

it("sends a complete landlord arriving at the sign-up to the space, and opens the welcome it is sent to", async () => {
  auth.getUser.mockResolvedValue({ data: { user: landlord("complete", { quiz: { kind: "flats", units: "0" } }) }, error: null });
  await act(async () => root.render(<SignupFunnel locale="en" signedIn />));
  expect(assign).toHaveBeenCalledWith("/app");
  await act(async () => root.unmount());
  root = createRoot(host);
  assign.mockClear();
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="welcome" />));
  expect(h1()).toBe("You’re all set, Alex.");
  await click("Open my space");
  expect(assign).toHaveBeenCalledWith("/app?tour=1");
});

it("an invited landlord answers the questions but opens no space of its own and sees no payment", async () => {
  auth.getUser.mockResolvedValue({ data: { user: { ...landlord(), email: "staff@example.test", new_email: "", email_confirmed_at: "2026-11-27" } }, error: null });
  await act(async () => root.render(<SignupFunnel locale="en" signedIn next="/invitation" />));
  await answerAll(); await submit();
  await throughSetup();
  expect(calls.map((call) => call.url)).toEqual(["/api/signup/profile"]);
  await click("Continue");
  expect(h1()).toBe("You’re all set, Alex.");
  await click("Open my space");
  expect(assign).toHaveBeenCalledWith("/invitation");
});

const offerAccount = (quiz: Record<string, unknown> = { kind: "flats", units: "2-5" }) => landlord("complete", { quiz, offer: { units: 3, band: 1, billing: "year", addon: false } });
async function type(id: string, value: string) {
  const field = host.querySelector<HTMLInputElement>("#" + id);
  if (!field) throw new Error(`no field #${id} on "${h1()}"`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("asks who the workspace is before Stripe's page, once: a person by default, with the name given at sign-up", async () => {
  auth.getUser.mockResolvedValue({ data: { user: offerAccount() }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  identite = { identity: null, complete: false };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  await click("Start my 30 free days");
  // Nothing is sent to Stripe before the workspace has said who it is.
  expect(h1()).toBe("Who should your invoices be made out to?");
  expect(calls.some((call) => call.url === "/api/abonnement/checkout")).toBe(false);
  expect(assign).not.toHaveBeenCalled();
  const kinds = [...host.querySelectorAll<HTMLInputElement>('input[name="billing-kind"]')];
  expect(kinds.map((input) => [input.value, input.checked])).toEqual([["natural", true], ["legal", false]]);
  expect(host.querySelector('[role="radiogroup"]')?.getAttribute("aria-label")).toBe("You let as");
  expect(host.querySelector<HTMLInputElement>("#billing-name")?.value).toBe("Alex Example");
  expect(host.querySelector('label[for="billing-name"]')?.textContent).toBe("Full name");
  expect(host.querySelector("#billing-vat")).toBeNull();
  expect(host.querySelector<HTMLSelectElement>("#billing-country")?.value).toBe("LU");
  // An address left out is said on its own field, and nothing is saved.
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Enter the street and number.");
  expect(host.querySelector("#billing-street")?.getAttribute("aria-invalid")).toBe("true");
  expect(calls.some((call) => call.url === "/api/espace/identite" && call.body)).toBe(false);
  await type("billing-street", "12, rue de la Gare");
  await type("billing-postal", "1611");
  await type("billing-city", "Luxembourg");
  await submit();
  expect(calls.find((call) => call.url === "/api/espace/identite" && call.body)?.body).toEqual({ kind: "natural", name: "Alex Example", street: "12, rue de la Gare", postalCode: "1611", city: "Luxembourg", country: "LU", vat: "" });
  // Saved first, then the payment page for the offer that was quoted.
  expect(calls.filter((call) => call.body && call.url !== "/api/signup/profile").map((call) => call.url)).toEqual(["/api/espace/identite", "/api/abonnement/checkout"]);
  expect(calls.find((call) => call.url === "/api/abonnement/checkout")?.body).toEqual({ source: "signup", units: 3, band: 1, billing: "year", expected: 42_000 });
  expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_1");
});

it("switches to a company with one tap: the company's name, an optional VAT number that goes to Stripe with the payment", async () => {
  auth.getUser.mockResolvedValue({ data: { user: offerAccount() }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  identite = { identity: null, complete: false };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" cancelled apiErrors={apiErrors} />));
  // The one-time offer's button asks the same question, and remembers which offer it was pressed on.
  expect(h1()).toBe("25% off\nyour first year");
  await click("Start my 30 free days");
  expect(host.querySelector<HTMLInputElement>("#billing-name")?.value).toBe("Alex Example");
  await pick("legal");
  // The person's own name is not a company's: it leaves the field with the switch, and comes back with it.
  expect(host.querySelector<HTMLInputElement>("#billing-name")?.value).toBe("");
  await pick("natural");
  expect(host.querySelector<HTMLInputElement>("#billing-name")?.value).toBe("Alex Example");
  await pick("legal");
  expect(host.querySelector('label[for="billing-name"]')?.textContent).toBe("Company name");
  expect(host.querySelector<HTMLInputElement>("#billing-name")?.getAttribute("autocomplete")).toBe("organization");
  await type("billing-name", "Immo Example S.à r.l.");
  await type("billing-street", "4, place de Paris");
  await type("billing-postal", "2314");
  await type("billing-city", "Luxembourg");
  await type("billing-vat", "not a number");
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("This VAT number isn’t recognised. Correct it or leave the field empty.");
  await type("billing-vat", "LU 1234 5678");
  await submit();
  expect(calls.find((call) => call.url === "/api/espace/identite" && call.body)?.body).toMatchObject({ kind: "legal", name: "Immo Example S.à r.l.", vat: "LU 1234 5678" });
  expect(calls.find((call) => call.url === "/api/abonnement/checkout")?.body).toEqual({ source: "signup", units: 3, band: 1, billing: "year", expected: 42_000, winback: true, vat: "LU 1234 5678" });
});

it("opens the payment page at once for a workspace that has said who it is, and offers a company first to someone who manages for clients", async () => {
  auth.getUser.mockResolvedValue({ data: { user: offerAccount() }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  await click("Start my 30 free days");
  expect(calls.some((call) => call.url === "/api/espace/identite" && call.body)).toBe(false);
  expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_1");
  await act(async () => root.unmount());
  root = createRoot(host);
  // Another account on another day: the answers this tab kept are not its own.
  sessionStorage.clear();
  identite = { identity: null, complete: false };
  auth.getUser.mockResolvedValue({ data: { user: offerAccount({ kind: "flats", units: "2-5", manageFor: "clients" }) }, error: null });
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  await click("Start my 30 free days");
  expect(host.querySelector<HTMLInputElement>('input[name="billing-kind"][value="legal"]')?.checked).toBe(true);
  expect(host.querySelector<HTMLInputElement>("#billing-name")?.value).toBe("");
  // Back returns to the offer.
  await click("Back");
  expect(h1()).toBe("Your first 30 days are on us.");
});

it("never lets details that could not be saved stand between a person and their payment", async () => {
  auth.getUser.mockResolvedValue({ data: { user: offerAccount() }, error: null });
  etat = { configured: true, access: "locked", reason: "no_trial", trialOffered: true };
  identite = { identity: { ...KNOWN, name: "" }, complete: false };
  identiteSaved = { status: 502, body: { error: "storage_failed" } };
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  await click("Start my 30 free days");
  // What the settings already hold opens the form: only the missing name is asked.
  expect(host.querySelector<HTMLInputElement>("#billing-street")?.value).toBe("12, rue de la Gare");
  await submit();
  expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_1");
  // A field the server will not take is said on that field, and the payment waits.
  await act(async () => root.unmount());
  root = createRoot(host);
  assign.mockClear();
  identiteSaved = { status: 400, body: { error: "invalid", problem: "postalCode" } };
  await act(async () => root.render(<SignupFunnel locale="en" signedIn entry="offer" apiErrors={apiErrors} />));
  await click("Start my 30 free days");
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Enter the postal code.");
  expect(assign).not.toHaveBeenCalled();
});
