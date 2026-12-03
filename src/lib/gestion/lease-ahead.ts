import { addMonths } from "@/domain/dates";
import { computeCapitalInvesti, proposeResidentialAdjustment } from "@/domain/indexation/engine";
import type { DemoData } from "@/lib/demo";

/**
 * What comes next on a tenancy in force, the one event a portfolio list
 * shows beside it: its end (a fixed term, or the date a notice gave), an
 * indexation the engine already allows, or one it will allow soon. The
 * engines decide (the indexation engine reads its interval from the legal
 * parameters); this module only picks the nearest event inside the window
 * a list looks ahead, which is a reading horizon, not a legal figure.
 */
export type LeaseAhead =
  | { kind: "ends"; date: string; notice: boolean }
  | { kind: "indexation_now"; date: string }
  | { kind: "indexation_from"; date: string };

/** How far ahead a list looks for a tenancy's next event. */
export const AHEAD_MONTHS = 6;

type Lease = DemoData["LEASES"][number];

export function leaseAhead(lease: Lease, today: string, months = AHEAD_MONTHS): LeaseAhead | null {
  if (lease.status !== "active" && lease.status !== "notice") return null;
  const horizon = addMonths(today, months);
  const events: LeaseAhead[] = [];
  if (lease.endDate && lease.endDate >= today && lease.endDate <= horizon) {
    events.push({ kind: "ends", date: lease.endDate, notice: lease.status === "notice" });
  }
  // A dwelling's rent moves through the indexation engine once its capital investi is declared (the Indexation page's rule).
  if (lease.type === "residential" && lease.capitalComponents.length > 0) {
    const proposal = proposeResidentialAdjustment({
      currentMonthlyRent: lease.rentCents,
      lastAdjustmentDate: lease.lastAdjustmentOn,
      leaseStartDate: lease.startDate,
      proposedDate: today,
      capital: computeCapitalInvesti(lease.capitalComponents, today),
    });
    if (proposal.allowed && proposal.proposedMonthlyRent > lease.rentCents) events.push({ kind: "indexation_now", date: today });
    else if (!proposal.allowed && proposal.nextAllowedDate && proposal.nextAllowedDate <= horizon) events.push({ kind: "indexation_from", date: proposal.nextAllowedDate });
  }
  // The nearest first; on the same day, the end before the rent.
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "ends" ? -1 : b.kind === "ends" ? 1 : 0));
  return events[0] ?? null;
}
