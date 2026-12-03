import { describe, expect, it } from "vitest";
import { addMonths } from "@/domain/dates";
import { getParamValue } from "@/domain/legal/params";
import { leaseAhead } from "@/lib/gestion/lease-ahead";
import { LEASES, TODAY } from "@/lib/demo/data";
import * as lu from "@/lib/demo/data-lu";

/**
 * A tenancy's next event, as Baux lists it: its end inside the window, an
 * indexation the engine allows now, or one it will allow inside the window.
 * The interval comes from the legal parameters, never from this module.
 */
type Lease = (typeof LEASES)[number];
const today = "2026-08-23";
const base: Lease = {
  ...LEASES[0],
  id: "l-x",
  type: "residential",
  status: "active",
  startDate: "2020-01-01",
  endDate: null,
  rentCents: 100_000,
  lastAdjustmentOn: null,
  // A capital large enough that the ceiling never binds before the step cap.
  capitalComponents: [{ year: 2019, amount: 100_000_000, kind: "construction" }],
};

describe("a tenancy's next event", () => {
  it("is an indexation the engine allows today, on a dwelling whose capital is declared", () => {
    expect(leaseAhead(base, today)).toEqual({ kind: "indexation_now", date: today });
  });

  it("is the day the next indexation becomes possible, when that falls inside the window", () => {
    const interval = getParamValue("residential.rent_adjustment_min_interval_months", today);
    const last = addMonths(today, -(interval - 2));
    expect(leaseAhead({ ...base, lastAdjustmentOn: last }, today)).toEqual({ kind: "indexation_from", date: addMonths(last, interval) });
    // Further than the window: nothing yet.
    expect(leaseAhead({ ...base, lastAdjustmentOn: addMonths(today, -2) }, today)).toBeNull();
  });

  it("is the end, before an indexation that comes later, and says when a notice gave it", () => {
    const end = addMonths(today, 2);
    const interval = getParamValue("residential.rent_adjustment_min_interval_months", today);
    expect(leaseAhead({ ...base, status: "notice", endDate: end, lastAdjustmentOn: addMonths(today, -(interval - 4)) }, today)).toEqual({ kind: "ends", date: end, notice: true });
  });

  it("asks nothing of a lease without a declared capital, a commercial lease, or one not in force", () => {
    expect(leaseAhead({ ...base, capitalComponents: [] }, today)).toBeNull();
    expect(leaseAhead({ ...base, type: "commercial" }, today)).toBeNull();
    expect(leaseAhead({ ...base, status: "draft" }, today)).toBeNull();
    expect(leaseAhead({ ...base, status: "ended" as Lease["status"] }, today)).toBeNull();
  });

  it("reads the same on both sample cabinets", () => {
    for (const l of LEASES) {
      const other = lu.LEASES.find((x) => x.id === l.id)!;
      expect(leaseAhead(other, TODAY), l.id).toEqual(leaseAhead(l, TODAY));
    }
  });
});
