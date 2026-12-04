import { describe, expect, it } from "vitest";
import { historyDays } from "@/lib/gestion/history";
import { dayOfInstant, formatTime } from "@/lib/types";

const entry = (id: string, at: string) => ({ id, at, actor: "u-1", verb: "update", objectType: "leases" });

describe("the change history", () => {
  it("groups by day, newest first, whatever order the entries came in", () => {
    const days = historyDays([entry("a", "2026-11-02T09:00:00Z"), entry("c", "2026-11-03T15:30:00Z"), entry("b", "2026-11-02T18:00:00Z")]);
    expect(days.map((d) => d.day)).toEqual(["2026-11-03", "2026-11-02"]);
    expect(days[1].entries.map((e) => e.id)).toEqual(["b", "a"]);
  });

  it("puts a write on the day Luxembourg lived it", () => {
    // 23:30 UTC on 2 November is 00:30 on the 3rd in Luxembourg.
    expect(dayOfInstant("2026-11-02T23:30:00Z")).toBe("2026-11-03");
    expect(historyDays([entry("a", "2026-11-02T23:30:00Z")])[0].day).toBe("2026-11-03");
    expect(formatTime("2026-11-02T23:30:00Z", "fr")).toBe("00:30");
  });

  it("reads a timestamp that names no zone as written", () => {
    expect(dayOfInstant("2026-08-19T18:40:00")).toBe("2026-08-19");
    expect(formatTime("2026-08-19T18:40:00", "fr")).toBe("18:40");
  });

  it("is empty when nothing was written", () => {
    expect(historyDays([])).toEqual([]);
  });
});
