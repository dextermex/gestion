import { describe, expect, it } from "vitest";
import { RENT_BANDS, bandOf, quote } from "@/domain/billing/pricing";
import { answerForUnits, clampUnits, offerQuote, offerRents, offerSchema, rentInBand, typicalBand, unitsFromAnswer, webProperties } from "../offer";

describe("the price the sign-up quotes", () => {
  it("quotes a bracket by its typical case, and at least one lot", () => {
    expect(["1", "2-5", "6-10", "11-20", "21-50", "0", "11+", null].map((a) => unitsFromAnswer(a))).toEqual([1, 3, 8, 15, 30, 1, 15, 1]);
    expect([1, 4, 9, 20, 44].map(answerForUnits)).toEqual(["1", "2-5", "6-10", "11-20", "21-50"]);
    expect(webProperties("21-50")).toBe("11+");
    expect(webProperties("0")).toBe("0");
  });
  it("puts a rent in each band it names", () => {
    for (let band = 0; band < RENT_BANDS.length; band++) expect(bandOf(rentInBand(band))).toBe(band);
  });
  it("prices three lots between 1 000 and 1 499 euros at 14 euros a lot: 420 euros a year, 35 euros a month", () => {
    const year = offerQuote({ units: 3, band: 1, billing: "year" });
    expect(year.charged).toBe(42_000);
    expect(year.shownMonthly).toBe(3_500);
    expect(offerQuote({ units: 3, band: 1, billing: "quarter" }).charged).toBe(12_600);
  });
  it("prices the same three lots by the month at 42 euros, charged every month", () => {
    const month = offerQuote({ units: 3, band: 1, billing: "month" });
    expect(month).toMatchObject({ rhythm: "month", charged: 4_200, shownMonthly: 4_200 });
    // The exact count the person sets, not a bracket's typical case: five lots are five.
    expect(offerQuote({ units: 5, band: 1, billing: "month" }).charged).toBe(7_000);
    expect(offerQuote({ units: 6, band: 1, billing: "month" }).charged).toBe(7_000 + 1_260);
  });
  it("refuses an offer outside the grid", () => {
    expect(offerSchema.safeParse({ units: 0, band: 0, billing: "year" }).success).toBe(false);
    expect(offerSchema.safeParse({ units: 3, band: 5, billing: "year" }).success).toBe(false);
    expect(offerSchema.safeParse({ units: 3, band: 1, billing: "month" }).success).toBe(true);
    expect(offerSchema.safeParse({ units: 3, band: 1, billing: "week" }).success).toBe(false);
    expect(offerSchema.safeParse({ units: 51, band: 1, billing: "year" }).success).toBe(false);
    expect(offerSchema.safeParse({ units: 2.5, band: 1, billing: "year" }).success).toBe(false);
  });
});

describe("the price for a workspace that already lets lots", () => {
  const letRents = [95_000, 148_000, 215_000];
  it("keeps a lot count whole, within the terms and never under the lots let", () => {
    expect([clampUnits(3), clampUnits(0), clampUnits(51), clampUnits(2.6), clampUnits(Number.NaN)]).toEqual([3, 1, 50, 3, 1]);
    expect([clampUnits(1, 9), clampUnits(12, 9), clampUnits(4, 80)]).toEqual([9, 12, 50]);
  });
  it("names the band of the middle rent among the lots let, and none without any", () => {
    expect(typicalBand(letRents)).toBe(bandOf(148_000));
    expect(typicalBand([95_000, 215_000])).toBe(bandOf(95_000));
    expect(typicalBand([])).toBeNull();
  });
  it("prices the lots let at their own rents, then the band for each lot counted beyond them", () => {
    expect(offerRents({ units: 2, band: 0 }, letRents)).toEqual(letRents);
    expect(offerRents({ units: 5, band: 2 }, letRents)).toEqual([...letRents, rentInBand(2), rentInBand(2)]);
    // What the screen shows is what the subscription page would charge for the same lots.
    expect(offerQuote({ units: 3, band: 0, billing: "year" }, letRents).charged).toBe(quote(letRents, "year", 1).charged);
    expect(offerQuote({ units: 3, band: 0, billing: "month" }, letRents).charged).toBe(quote(letRents, "month", 1).charged);
    expect(offerQuote({ units: 1, band: 0, billing: "year" }, letRents).charged).toBeGreaterThan(offerQuote({ units: 1, band: 0, billing: "year" }).charged);
  });
});
