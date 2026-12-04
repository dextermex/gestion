import { describe, expect, it } from "vitest";
import { EMPTY_SERIES, MAX_LOTS_PER_REQUEST, lotSeries, seriesCount, specOf, withoutTaken, type SeriesDraft } from "@/lib/gestion/lot-series";
import { seriesOutcome } from "@/components/gestion/LotSeries";

/** A building described once instead of typed lot by lot: what the series creates, and what it refuses. */

const draft = (over: Partial<SeriesDraft>): SeriesDraft => ({ ...EMPTY_SERIES, ...over });

describe("a series of lots", () => {
  it("names lots by floor and place, from the lower floor up, each on its floor", () => {
    const spec = specOf(draft({ prefix: " Apt ", floorFrom: "2", floorTo: "1", perFloor: "3", areaSqm: "62,5" }))!;
    const lots = lotSeries(spec);
    expect(seriesCount(spec)).toBe(6);
    expect(lots.map((l) => l.label)).toEqual(["Apt 1.01", "Apt 1.02", "Apt 1.03", "Apt 2.01", "Apt 2.02", "Apt 2.03"]);
    expect(lots.map((l) => l.floor)).toEqual(["1", "1", "1", "2", "2", "2"]);
    expect(lots.every((l) => l.kind === "dwelling" && l.areaSqm === "62,5")).toBe(true);
  });

  it("takes one floor when the second is left empty, basements included", () => {
    const lots = lotSeries(specOf(draft({ prefix: "Parking", kind: "parking", floorFrom: "-1", perFloor: "2" }))!);
    expect(lots).toEqual([
      { label: "Parking -1.01", kind: "parking", floor: "-1", areaSqm: "" },
      { label: "Parking -1.02", kind: "parking", floor: "-1", areaSqm: "" },
    ]);
  });

  it("numbers lots in a row from the first number, on the one floor given", () => {
    const lots = lotSeries(specOf(draft({ prefix: "P", kind: "parking", byFloor: false, start: "12", count: "3", floor: "-2" }))!);
    expect(lots.map((l) => `${l.label}@${l.floor}`)).toEqual(["P 12@-2", "P 13@-2", "P 14@-2"]);
    expect(lotSeries(specOf(draft({ byFloor: false, start: "1", count: "2" }))!).map((l) => l.label)).toEqual(["1", "2"]);
  });

  it("waits for the numbers it needs, and refuses what is not one", () => {
    expect(specOf(EMPTY_SERIES)).toBeNull();
    expect(specOf(draft({ floorFrom: "1", floorTo: "4" }))).toBeNull();
    expect(specOf(draft({ floorFrom: "1", perFloor: "0" }))).toBeNull();
    expect(specOf(draft({ floorFrom: "1e3", perFloor: "2" }))).toBeNull();
    expect(specOf(draft({ floorFrom: "200", perFloor: "2" }))).toBeNull();
    expect(specOf(draft({ byFloor: false, start: "1", count: "" }))).toBeNull();
  });

  it("never creates more than the limit, and says so instead of cutting quietly", () => {
    const d = draft({ prefix: "Apt", floorFrom: "1", floorTo: "20", perFloor: "30" });
    expect(seriesCount(specOf(d)!)).toBe(600);
    expect(lotSeries(specOf(d)!)).toHaveLength(MAX_LOTS_PER_REQUEST);
    expect(seriesOutcome(d, [], MAX_LOTS_PER_REQUEST)).toMatchObject({ over: true, ready: false });
    expect(seriesOutcome(draft({ prefix: "Apt", floorFrom: "1", floorTo: "20", perFloor: "25" }), [], MAX_LOTS_PER_REQUEST)).toMatchObject({ over: false, ready: true });
  });

  it("leaves out a name a lot already carries, whatever its case", () => {
    const lots = lotSeries(specOf(draft({ prefix: "Apt", floorFrom: "1", perFloor: "3" }))!);
    const { fresh, skipped } = withoutTaken(lots, ["APT 1.02 ", "Cave 1"]);
    expect(fresh.map((l) => l.label)).toEqual(["Apt 1.01", "Apt 1.03"]);
    expect(skipped).toBe(1);
    const outcome = seriesOutcome(draft({ prefix: "Apt", floorFrom: "1", perFloor: "1" }), ["apt 1.01"], 500);
    expect(outcome).toMatchObject({ lots: [], skipped: 1, ready: false });
  });
});
