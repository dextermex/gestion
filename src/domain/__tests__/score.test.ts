import { describe, expect, it } from "vitest";
import { SCORE_CRITERIA, SCORE_NOTICE_DAYS, complianceScore, type ScoreInput, type ScoreLease } from "@/domain/compliance/score";
import { computeCapitalInvesti } from "@/domain/indexation/engine";
import { getParamValue } from "@/domain/legal/params";
import { addDays } from "@/domain/dates";

const TODAY = "2026-08-23";
const CAPITAL = [
  { year: 2015, amount: 40_000_000, kind: "construction" as const },
  { year: 2015, amount: 10_000_000, kind: "land" as const },
];
const ceiling = computeCapitalInvesti(CAPITAL, TODAY).monthlyRentCeiling;

const lease = (over: Partial<ScoreLease> = {}): ScoreLease => ({
  id: "l1",
  unitId: "u1",
  type: "residential",
  status: "active",
  startDate: "2025-01-01",
  rentCents: Math.min(150_000, ceiling),
  depositMonths: 2,
  colocation: false,
  capitalComponents: CAPITAL,
  hasContract: true,
  ...over,
});

/** A property whose file shows everything. */
const full = (over: Partial<ScoreInput> = {}): ScoreInput => ({
  properties: [{ id: "p1", name: "Maison Reuter", cpeIssuedOn: "2022-03-01", smokeDetectorsConfirmed: true }],
  units: [{ id: "u1", propertyId: "p1" }],
  leases: [lease()],
  deposits: [{ leaseId: "l1", status: "held" }],
  edls: [{ leaseId: "l1", kind: "entry", status: "sealed" }],
  insurances: [{ propertyId: "p1", kind: "building", expiresOn: "2027-06-30" }],
  ...over,
});
const cells = (input: ScoreInput) => complianceScore(input, TODAY).rows[0].cells;

describe("the file's score", () => {
  it("is 100 when every record is there and in date", () => {
    const s = complianceScore(full(), TODAY);
    expect(s.score).toBe(100);
    expect(s.ok).toBe(SCORE_CRITERIA.length);
    expect(s.applicable).toBe(SCORE_CRITERIA.length);
    expect(s.open).toBe(0);
    for (const c of SCORE_CRITERIA) expect(s.byCriterion[c]).toEqual({ ok: 1, applicable: 1 });
  });

  it("measures nothing, and says so, on a workspace with no property", () => {
    const s = complianceScore({ properties: [], units: [], leases: [], deposits: [], edls: [], insurances: [] }, TODAY);
    expect(s.score).toBeNull();
    expect(s.rows).toEqual([]);
  });

  it("leaves the tenancy's criteria out of the count on a property with no running tenancy", () => {
    for (const leases of [[], [lease({ status: "draft" })], [lease({ status: "ended" })]]) {
      const s = complianceScore(full({ leases, deposits: [], edls: [] }), TODAY);
      const row = s.rows[0];
      for (const c of ["lease", "deposit", "edl", "rent_ceiling"] as const) expect(row.cells[c]).toEqual({ state: "na", reason: "no_tenancy" });
      expect(row.applicable).toBe(3);
      expect(s.score).toBe(100);
    }
  });

  it("asks for the written lease, the guarantee's receipt and the entry inspection when they are missing", () => {
    const c = cells(full({ leases: [lease({ hasContract: false })], deposits: [{ leaseId: "l1", status: "pending" }], edls: [{ leaseId: "l1", kind: "entry", status: "in_progress" }] }));
    expect(c.lease).toEqual({ state: "todo", reason: "contract_missing", leaseId: "l1" });
    expect(c.deposit).toEqual({ state: "todo", reason: "guarantee_not_received", leaseId: "l1" });
    expect(c.edl).toEqual({ state: "todo", reason: "entry_edl_missing", leaseId: "l1" });
    // No record of the guarantee at all reads the same as one not yet received; an exit inspection is not an entry one.
    expect(cells(full({ deposits: [] })).deposit.reason).toBe("guarantee_not_received");
    expect(cells(full({ edls: [{ leaseId: "l1", kind: "exit", status: "sealed" }] })).edl.state).toBe("todo");
    expect(cells(full({ edls: [{ leaseId: "l1", kind: "entry", status: "signed" }] })).edl.state).toBe("ok");
  });

  it("reads the guarantee's cap from the legal parameters, on the day the lease started", () => {
    const now = getParamValue("residential.deposit_max_months", "2025-01-01");
    const before = getParamValue("residential.deposit_max_months", "2023-01-01");
    expect(before).toBeGreaterThan(now);
    // The former cap, on a lease of its time: in order. The same months on a lease of today: over the cap.
    expect(cells(full({ leases: [lease({ startDate: "2023-01-01", depositMonths: before })] })).deposit.state).toBe("ok");
    expect(cells(full({ leases: [lease({ depositMonths: before })] })).deposit).toEqual({ state: "late", reason: "guarantee_above_cap", leaseId: "l1" });
    // A commercial lease has its own cap; a lease with no guarantee has nothing to receive.
    const commercial = getParamValue("commercial.deposit_max_months", "2025-01-01");
    expect(cells(full({ leases: [lease({ type: "commercial", depositMonths: commercial })] })).deposit.state).toBe("ok");
    expect(cells(full({ leases: [lease({ type: "commercial", depositMonths: commercial + 1 })] })).deposit.state).toBe("late");
    expect(cells(full({ leases: [lease({ depositMonths: 0 })], deposits: [] })).deposit).toEqual({ state: "ok", reason: "no_guarantee" });
  });

  it("checks a residential rent against the ceiling on the capital invested, and only a residential one", () => {
    expect(cells(full({ leases: [lease({ rentCents: ceiling })] })).rent_ceiling.state).toBe("ok");
    expect(cells(full({ leases: [lease({ rentCents: ceiling + 1 })] })).rent_ceiling).toEqual({ state: "late", reason: "above_ceiling", leaseId: "l1" });
    expect(cells(full({ leases: [lease({ capitalComponents: [] })] })).rent_ceiling).toEqual({ state: "todo", reason: "capital_missing", leaseId: "l1" });
    const commercial = complianceScore(full({ leases: [lease({ type: "commercial", depositMonths: 3, capitalComponents: [] })] }), TODAY);
    expect(commercial.rows[0].cells.rent_ceiling).toEqual({ state: "na", reason: "commercial" });
    expect(commercial.rows[0].applicable).toBe(SCORE_CRITERIA.length - 1);
  });

  it("follows the energy passport from missing to in date, to expiring, to expired", () => {
    const years = getParamValue("compliance.cpe_validity_years", "2022-03-01");
    const issued = (daysLeft: number) => {
      const due = addDays(TODAY, daysLeft);
      return `${Number(due.slice(0, 4)) - years}${due.slice(4)}`;
    };
    const at = (issuedOn: string) => cells(full({ properties: [{ id: "p1", name: "Maison Reuter", cpeIssuedOn: issuedOn, smokeDetectorsConfirmed: true }] })).cpe;
    expect(at("")).toEqual({ state: "todo", reason: "cpe_missing" });
    expect(at("2022-03-01")).toEqual({ state: "ok", reason: "in_order", date: "2032-03-01" });
    expect(at(issued(SCORE_NOTICE_DAYS + 1)).state).toBe("ok");
    expect(at(issued(SCORE_NOTICE_DAYS))).toMatchObject({ state: "soon", reason: "cpe_expiring", date: addDays(TODAY, SCORE_NOTICE_DAYS) });
    expect(at(issued(0)).state).toBe("soon");
    expect(at(issued(-1))).toMatchObject({ state: "late", reason: "cpe_expired" });
  });

  it("reads the building's cover: the policies of the property, the latest end, an open-ended policy", () => {
    const at = (insurances: ScoreInput["insurances"]) => cells(full({ insurances })).insurance;
    expect(at([])).toEqual({ state: "todo", reason: "policy_missing" });
    // A tenant's liability policy, or another property's policy, is not this building's cover.
    expect(at([{ propertyId: "p1", kind: "liability", expiresOn: "2027-06-30" }, { propertyId: "p2", kind: "building", expiresOn: "2027-06-30" }]).state).toBe("todo");
    expect(at([{ propertyId: "p1", kind: "pno", expiresOn: null }])).toEqual({ state: "ok", reason: "in_order" });
    expect(at([{ propertyId: "p1", kind: "building", expiresOn: addDays(TODAY, -1) }])).toMatchObject({ state: "late", reason: "policy_expired" });
    expect(at([{ propertyId: "p1", kind: "building", expiresOn: addDays(TODAY, 10) }])).toMatchObject({ state: "soon", reason: "policy_expiring" });
    // A lapsed policy replaced by a running one: the running one is the cover.
    expect(at([{ propertyId: "p1", kind: "building", expiresOn: "2025-12-31" }, { propertyId: "p1", kind: "building", expiresOn: "2027-12-31" }])).toEqual({ state: "ok", reason: "in_order", date: "2027-12-31" });
  });

  it("counts a date that approaches as in order, and names it", () => {
    const s = complianceScore(full({ insurances: [{ propertyId: "p1", kind: "building", expiresOn: addDays(TODAY, 10) }] }), TODAY);
    expect(s.score).toBe(100);
    expect(s.soon).toBe(1);
    expect(s.open).toBe(0);
  });

  it("shows, for a building of several tenancies, the cell that most needs reading, and the lease to open", () => {
    const s = complianceScore(
      full({
        units: [{ id: "u1", propertyId: "p1" }, { id: "u2", propertyId: "p1" }, { id: "u3", propertyId: "p1" }],
        leases: [lease(), lease({ id: "l2", unitId: "u2", hasContract: false }), lease({ id: "l3", unitId: "u3", rentCents: ceiling + 10_000 })],
        deposits: [{ leaseId: "l1", status: "held" }, { leaseId: "l2", status: "held" }, { leaseId: "l3", status: "held" }],
        edls: [{ leaseId: "l1", kind: "entry", status: "sealed" }, { leaseId: "l2", kind: "entry", status: "sealed" }, { leaseId: "l3", kind: "entry", status: "sealed" }],
      }),
      TODAY,
    );
    const row = s.rows[0];
    expect(row.cells.lease).toEqual({ state: "todo", reason: "contract_missing", leaseId: "l2" });
    expect(row.cells.rent_ceiling).toEqual({ state: "late", reason: "above_ceiling", leaseId: "l3" });
    expect(row.cells.deposit.state).toBe("ok");
    expect([row.ok, row.applicable, row.late, row.todo]).toEqual([5, 7, 1, 1]);
    expect(s.score).toBe(71);
  });

  it("ignores a lease on a lot it does not know, and orders the properties by what is left to act on", () => {
    const s = complianceScore(
      {
        properties: [
          { id: "a", name: "Résidence 2", cpeIssuedOn: "2022-03-01", smokeDetectorsConfirmed: true },
          { id: "b", name: "Résidence 10", cpeIssuedOn: "", smokeDetectorsConfirmed: false },
          { id: "c", name: "Atelier", cpeIssuedOn: "2010-01-01", smokeDetectorsConfirmed: true },
          { id: "d", name: "Résidence 1", cpeIssuedOn: "2022-03-01", smokeDetectorsConfirmed: true },
        ],
        units: [],
        leases: [lease({ unitId: "ghost" })],
        deposits: [],
        edls: [],
        insurances: ["a", "b", "c", "d"].map((propertyId) => ({ propertyId, kind: "building", expiresOn: null })),
      },
      TODAY,
    );
    // An expired passport first, then two missing records, then the clean files by name, numbers read as numbers.
    expect(s.rows.map((r) => r.name)).toEqual(["Atelier", "Résidence 10", "Résidence 1", "Résidence 2"]);
    expect(s.rows.every((r) => r.cells.lease.state === "na")).toBe(true);
    expect([s.ok, s.applicable, s.late, s.open]).toEqual([9, 12, 1, 3]);
    expect(s.score).toBe(75);
  });
});
