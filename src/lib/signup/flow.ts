import { MAX_LOTS, RENT_BANDS, TRIAL_DAYS } from "@/domain/billing/pricing";
import { clampUnits, offerQuote, typicalBand, unitsFromAnswer, WINBACK_PCT, type Offer, type UnitsAnswer } from "./offer";
import type { Kind } from "./quiz";

/**
 * The parts of the sign-up after the account that decide where the person
 * goes next, kept pure so each rule is tested on its own.
 */

/** `GET /api/abonnement/etat`, as the billing side answers it. */
export interface BillingState {
  configured: boolean;
  access: "open" | "locked";
  reason: "no_trial" | "ended" | "payment" | null;
  trialOffered: boolean;
  /** The rents of the lots the workspace already lets, in cents: the offer is quoted on them first. Empty for a new space, and when they could not be read. */
  rents: number[];
}

/** The most rents an answer may carry: far beyond the published terms, short of a body made to weigh on the page. */
const RENTS_READ = 500;

/** Reads the answer of `/api/abonnement/etat`; anything else is no answer. */
export function billingState(raw: unknown): BillingState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.configured !== "boolean" || (r.access !== "open" && r.access !== "locked")) return null;
  const reason = r.reason === "no_trial" || r.reason === "ended" || r.reason === "payment" ? r.reason : null;
  const rents = Array.isArray(r.rents)
    ? r.rents.slice(0, RENTS_READ).filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0).map((value) => Math.round(value))
    : [];
  return { configured: r.configured, access: r.access, reason, trialOffered: r.trialOffered === true, rents };
}

/**
 * The step after "Votre plan est prêt": the three trial screens only when
 * the deployment takes payments and this workspace is locked. Without a
 * Stripe key (`configured: false`, CI), with a subscription already running
 * (`open`), with no answer at all, or for an account that joins someone
 * else's workspace by invitation, straight to "Bienvenue" (the space itself
 * decides who may enter).
 */
export function afterPlan(state: BillingState | null, invited: boolean): "try" | "welcome" {
  if (invited || !state) return "welcome";
  return state.configured && state.access === "locked" ? "try" : "welcome";
}

/**
 * Where a signed-in account with nothing left to answer lands on the sign-up
 * page, by the address it arrived at. An account from before this funnel
 * (opened by e-mail, no sign-up record) is a landlord's like any other: the
 * locked screen sends it to the offer too, and after Checkout it goes
 * straight to its space, since "Bienvenue" is the end of a sign-up it never
 * made. `account` is the screen that names the account signed in.
 *
 * The sign-in door (`loginMode`) opens the space for whoever is signed in
 * already, as any sign-in page does, but only when the server itself read
 * the session (`serverSession`): a session the browser holds and the server
 * does not see would be sent back here by the space, and round again.
 */
export type Arrival = "welcome" | "offer" | "space" | "account";
export function arrivalFor(input: { entry?: "offer" | "welcome"; funnel: boolean; role: "landlord" | "tenant" | null; invited: boolean; arriving: boolean; loginMode: boolean; serverSession?: boolean }): Arrival {
  if (input.entry === "welcome") return input.funnel ? "welcome" : "space";
  if (input.entry === "offer" && input.role !== "tenant" && !input.invited) return "offer";
  if (!input.arriving || input.entry) return "account";
  if (input.loginMode) return input.serverSession ? "space" : "account";
  // A landlord whose sign-up is done has nothing left here: the space (which shows the locked screen when it must).
  return input.funnel && input.role === "landlord" ? "space" : "account";
}

/** Closing the offer opens the one-time offer, once; after that, the space (which shows the locked screen). */
export const afterOfferClosed = (winbackShown: boolean): "winback" | "leave" => (winbackShown ? "leave" : "winback");

/** Where "Ouvrir mon espace" leads a landlord: the first property's form, its type from the first question, or the home screen when there is no lot yet. */
export function spaceAddress(quiz: { kind?: Kind | null; units?: UnitsAnswer | null } | null | undefined): string {
  if (!quiz?.units || quiz.units === "0") return "/app?tour=1";
  const type = quiz.kind === "flats" ? "apartment" : quiz.kind === "houses" ? "house" : quiz.kind === "building" ? "building" : null;
  return type ? `/app/biens/nouveau?type=${type}&tour=1` : "/app/biens/nouveau?tour=1";
}

/** The offer the funnel quotes from the answers: lots from the bracket, the band, the rhythm. */
export function offerFrom(units: UnitsAnswer | null, band: number | null, billing: Offer["billing"]): Offer {
  const b = band === null || !Number.isInteger(band) ? 0 : Math.min(Math.max(0, band), RENT_BANDS.length - 1);
  return { units: unitsFromAnswer(units), band: b, billing };
}

/**
 * The offer as the screen holds it while the person adjusts it.
 *
 *  - The lots: what the person set; before that, the bracket they answered
 *    by its typical case, and never fewer than the lots the workspace
 *    already lets (those are billed whatever is typed).
 *  - The band prices the lots counted beyond those already let: the one
 *    chosen on this screen; else, for a workspace that lets lots, the band
 *    most of them fall in (its own rents say more than an answer given at
 *    sign-up, which an older screen may have filled in for the person);
 *    else the answer given.
 *  - `ready` is false when a lot depends on a band nobody gave: the screen
 *    then asks for the rent instead of showing the lowest band's price as if
 *    it were the person's.
 */
export interface OfferDraft {
  offer: Offer;
  /** The fewest lots the offer may count: those already let, one at least. */
  least: number;
  /** A lot is counted beyond those already let, so the band has a say in the price. */
  usesBand: boolean;
  /** The band shown as chosen; null when none is known. */
  band: number | null;
  ready: boolean;
  /** More lots are let than the published terms take: the price is built with the team. */
  beyondTerms: boolean;
}

export function offerDraft(input: { lots: number | null; answer: UnitsAnswer | null; band: number | null; chosenBand?: number | null; billing: Offer["billing"]; letRents?: readonly number[] }): OfferDraft {
  const letRents = input.letRents ?? [];
  const least = Math.max(1, Math.min(letRents.length, MAX_LOTS));
  const units = clampUnits(input.lots ?? Math.max(unitsFromAnswer(input.answer), letRents.length), least);
  const usesBand = units > letRents.length;
  const within = (value: number | null | undefined) => (typeof value === "number" && Number.isInteger(value) ? Math.min(Math.max(0, value), RENT_BANDS.length - 1) : null);
  const band = within(input.chosenBand) ?? typicalBand(letRents) ?? within(input.band);
  const beyondTerms = letRents.length > MAX_LOTS;
  return { offer: { units, band: band ?? 0, billing: input.billing }, least, usesBand, band, ready: !beyondTerms && (!usesBand || band !== null), beyondTerms };
}

/** The figures of one price line: one charge for the period and the month it amounts to, in cents. */
export function priceLine(offer: Offer, letRents: readonly number[] = []): { perPeriod: number; monthly: number } {
  const q = offerQuote(offer, letRents);
  return { perPeriod: q.charged, monthly: q.shownMonthly };
}

/** The one-time offer on the yearly plan: a quarter off the first year, then the full year, in cents. */
export function winbackLine(offer: Offer, letRents: readonly number[] = []): { firstYear: number; monthly: number; fullYear: number; fullMonthly: number } {
  const q = offerQuote({ ...offer, billing: "year" }, letRents);
  const firstYear = Math.round((q.charged * (100 - WINBACK_PCT)) / 100);
  return { firstYear, monthly: Math.round(firstYear / 12), fullYear: q.charged, fullMonthly: q.shownMonthly };
}

/** Days before the trial's end the reminder e-mail goes out ("in 28 days"). */
export const TRIAL_REMINDER_BEFORE_DAYS = 2;
export const REMINDER_DAY = TRIAL_DAYS - TRIAL_REMINDER_BEFORE_DAYS;

/** Where Checkout may send the browser: our own pages or an https page (Stripe's), nothing else. */
export function checkoutTarget(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}
