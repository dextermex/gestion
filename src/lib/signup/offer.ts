import { z } from "zod";
import { MAX_LOTS, RENT_BANDS, bandOf, quote, type Quote, type Rhythm } from "@/domain/billing/pricing";
import type { Cents } from "@/domain/money";

/**
 * The price the offer quotes: the lots the person counts and the average
 * rent they answered, priced on the one grid (src/domain/billing/pricing.ts).
 * The iPhone app quotes the same way (its src/lib/addons.ts), so the figure
 * is the same on both.
 *
 * A workspace that already lets lots is quoted on them first, each at its
 * own rent (`offerRents`): the answers then only price the lots counted
 * beyond those. So the figure on the screen is the one the subscription
 * would be brought to anyway, never an entry price that the first visit
 * rewrites (two real trials started that way, quoted one lot at the lowest
 * rent for nine properties let). Once lots are let, the subscription follows
 * the real portfolio (src/lib/billing/service.ts).
 */
export const UNITS_ANSWERS = ["1", "2-5", "6-10", "11-20", "21-50", "0"] as const;
export type UnitsAnswer = (typeof UNITS_ANSWERS)[number];

/** A lot count to quote from a bracket answer: the bracket's typical case ("2-5" quotes as 3). "0" (no lot yet) quotes one lot, the least a subscription bills. */
export function unitsFromAnswer(answer: string | null | undefined): number {
  switch (answer) {
    case "2-5":
      return 3;
    case "6-10":
      return 8;
    case "11+":
    case "11-20":
      return 15;
    case "21-50":
      return 30;
    default:
      return 1;
  }
}

/** The bracket a lot count falls in. */
export function answerForUnits(units: number): Exclude<UnitsAnswer, "0"> {
  if (units <= 1) return "1";
  if (units <= 5) return "2-5";
  if (units <= 10) return "6-10";
  if (units <= 20) return "11-20";
  return "21-50";
}

/** The web's own five brackets (`morada_signup.preferences.properties`) from the funnel's six. */
export const webProperties = (answer: UnitsAnswer | null): "0" | "1" | "2-5" | "6-10" | "11+" | null =>
  answer === null ? null : answer === "11-20" || answer === "21-50" ? "11+" : answer;

/** What the person accepted on the offer screen; saved as `morada_mobile.offer`, the shape the iPhone app writes. */
export const offerSchema = z.object({
  units: z.number().int().min(1).max(50),
  band: z.number().int().min(0).max(RENT_BANDS.length - 1),
  billing: z.enum(["year", "quarter", "month"]),
});
export type Offer = z.infer<typeof offerSchema>;

/** A rent that falls in a band, for pricing: the band's lower bound (its price does not depend on where in the band the rent sits). */
export function rentInBand(band: number): Cents {
  const index = Math.min(Math.max(0, Math.round(band)), RENT_BANDS.length - 1);
  return index === 0 ? 0 : (RENT_BANDS[index - 1].below as Cents);
}

/** A lot count as an offer takes it: whole, never under `least` (the lots already let, one at least), never over the published terms. */
export function clampUnits(value: number, least = 1): number {
  const floor = Math.min(MAX_LOTS, Math.max(1, Math.round(Number.isFinite(least) ? least : 1)));
  const wanted = Number.isFinite(value) ? Math.round(value) : floor;
  return Math.min(MAX_LOTS, Math.max(floor, wanted));
}

/** The band of the middle rent among the lots already let: what one more lot is likely to cost. Null without any. */
export function typicalBand(letRents: readonly Cents[]): number | null {
  if (letRents.length === 0) return null;
  const sorted = [...letRents].sort((a, b) => a - b);
  return bandOf(sorted[Math.floor((sorted.length - 1) / 2)]);
}

/**
 * The rents an offer is priced on: the lots the workspace already lets, at
 * their own rents, then one lot in the offer's band for each lot counted
 * beyond them. Never fewer than the lots let: those are billed whatever a
 * form says.
 */
export function offerRents(offer: Pick<Offer, "units" | "band">, letRents: readonly Cents[] = []): Cents[] {
  const beyond = Math.max(0, offer.units - letRents.length);
  return [...letRents, ...Array.from({ length: beyond }, () => rentInBand(offer.band))];
}

/** The offer priced on the grid, first year; `letRents` are the rents of the lots the workspace already lets. */
export function offerQuote(offer: Offer, letRents: readonly Cents[] = []): Quote {
  return quote(offerRents(offer, letRents), offer.billing as Rhythm, 1);
}

/** The one-time offer, shown once when the offer screen is closed: a quarter off the first year (the iPhone app's WINBACK). */
export const WINBACK_PCT = 25;
