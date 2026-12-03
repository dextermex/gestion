import { addMonths, diffDays } from "@/domain/dates";

/**
 * The calendar of a tenancy's ledger, as pure rules shared by the write path
 * (`openLedger`), the nightly `gestion.roll_rent_periods()` mirror in SQL, and
 * the portfolio projection every screen reads. One place decides which months
 * exist and when each one is owed, so a card, a sheet and the database never
 * disagree about a due date.
 */

/**
 * The months a live lease's ledger must hold, as YYYY-MM-01: from the start
 * month (capped a year back) through next month, never past the lease's end.
 * `trackFrom` is the month the owner chose to track rent from: a tenancy that
 * already ran when it was recorded opens no month before it, so nothing the
 * owner never asked Morada to follow reads as unpaid.
 */
export function ledgerMonths(startDate: string, endDate: string | null, today: string, trackFrom: string | null = null): string[] {
  const liveMonth = `${today.slice(0, 7)}-01`;
  const floor = addMonths(liveMonth, -11);
  const startMonth = `${startDate.slice(0, 7)}-01`;
  let m = startMonth < floor ? floor : startMonth;
  if (trackFrom && /^\d{4}-\d{2}/.test(trackFrom)) {
    const from = `${trackFrom.slice(0, 7)}-01`;
    if (from > m) m = from;
  }
  let end = addMonths(liveMonth, 1);
  if (endDate) {
    const endMonth = `${endDate.slice(0, 7)}-01`;
    if (endMonth < end) end = endMonth;
  }
  const out: string[] = [];
  while (m <= end) {
    out.push(m);
    m = addMonths(m, 1);
  }
  return out;
}

/**
 * When a month's rent falls due: the lease's payment day, except that the
 * first month can never be due before the tenancy starts. A lease signed on
 * the 17th with rent due on the 5th owes its first month on the 17th, not
 * twelve days before it began (which read as "late" on day one).
 */
export function dueDateFor(month: string, paymentDay: number, startDate: string): string {
  const day = String(Math.min(Math.max(Math.round(paymentDay) || 1, 1), 28)).padStart(2, "0");
  const due = `${month.slice(0, 7)}-${day}`;
  return due < startDate ? startDate : due;
}

/**
 * The next date a rent falls due on or after `today`, by the same rule, and
 * never after the tenancy's end: a lease that ends before its next payment
 * day owes nothing more.
 */
export function nextDueOn(today: string, paymentDay: number, startDate?: string, endDate?: string | null): string | null {
  const month = `${today.slice(0, 7)}-01`;
  for (const m of [month, addMonths(month, 1), addMonths(month, 2)]) {
    const due = dueDateFor(m, paymentDay, startDate ?? "");
    if (due >= today) return endDate && due > endDate ? null : due;
  }
  return null;
}

/**
 * Whether a tenancy is still in force today. A departure recorded ahead puts
 * the lease on notice until its date and it is over from that day on: the
 * nightly `gestion.end_due_leases()` writes `ended` on the row, and until it
 * has run the date itself decides, so no screen waits for the job. The term
 * a lease was signed for is not a departure: a lease whose term has passed
 * with nobody leaving carries on (prolonged by law), its rent still due.
 */
export function effectiveLeaseStatus<S extends string>(status: S, endDate: string | null, today: string): S | "ended" {
  return status === "notice" && endDate !== null && endDate !== "" && endDate <= today ? "ended" : status;
}

/** The day a tenancy stops being owed: its departure date when one is recorded (notice), never its contractual term. */
export function departureDate(lease: { status: string; endDate: string | null }): string | null {
  return lease.status === "notice" || lease.status === "ended" ? lease.endDate : null;
}

/** Whether something of a period is still to pay and its due date is behind us. */
export function isOverdue(period: { status: string; dueDate: string; totalCents: number; allocatedCents: number }, today: string): boolean {
  return period.status !== "written_off" && period.allocatedCents < period.totalCents && period.dueDate < today;
}

/** A month of a tenancy with something left to pay. */
export interface OpenMonth {
  id: string;
  /** YYYY-MM */
  period: string;
  dueDate: string;
  totalCents: number;
  /** What is left of it: the month's total less what payments already cover. */
  openCents: number;
  /** Days past its due date; 0 for a month that has not fallen due. */
  daysLate: number;
}

/**
 * What a tenancy still owes today, every month together.
 *
 * A sheet that reads only the month it stands in says "late, 1 000 due"
 * of a tenant who also left the two months before unpaid. This is the whole
 * picture, drawn with the ledger's own line (`isOverdue`): what is unpaid
 * past its due date is behind, what is open but not yet due is to come, and
 * the two are never added together. A month written off asks for nothing.
 */
export interface LeaseStanding {
  /** Unpaid past its due date, all months together. */
  overdueCents: number;
  /** The months behind, oldest first. */
  overdue: OpenMonth[];
  /** The next month to fall due with something left on it, if the ledger has opened one. */
  upcoming: OpenMonth | null;
  /** Received above what was due and not yet on a month: it settles the next ones by itself. */
  creditCents: number;
}

type StandingPeriod = { id: string; leaseId: string; period: string; status: string; dueDate: string; totalCents: number; allocatedCents: number };

export function leaseStanding(leaseId: string, periods: readonly StandingPeriod[], today: string, creditCents = 0): LeaseStanding {
  const open = periods
    .filter((rp) => rp.leaseId === leaseId && rp.status !== "written_off" && rp.allocatedCents < rp.totalCents)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.period.localeCompare(b.period));
  const month = (rp: StandingPeriod): OpenMonth => ({
    id: rp.id,
    period: rp.period,
    dueDate: rp.dueDate,
    totalCents: rp.totalCents,
    openCents: rp.totalCents - rp.allocatedCents,
    daysLate: Math.max(0, diffDays(rp.dueDate, today)),
  });
  const overdue = open.filter((rp) => isOverdue(rp, today)).map(month);
  const next = open.find((rp) => !isOverdue(rp, today));
  return {
    overdueCents: overdue.reduce((a, m) => a + m.openCents, 0),
    overdue,
    upcoming: next ? month(next) : null,
    creditCents: Math.max(0, creditCents),
  };
}

/** The same picture over several tenancies (a building): what is behind, and on how many of them. */
export function standingTotal(standings: readonly LeaseStanding[]): { overdueCents: number; tenanciesBehind: number; monthsBehind: number } {
  return {
    overdueCents: standings.reduce((a, s) => a + s.overdueCents, 0),
    tenanciesBehind: standings.filter((s) => s.overdueCents > 0).length,
    monthsBehind: standings.reduce((a, s) => a + s.overdue.length, 0),
  };
}

/**
 * The tenancies a payment can be recorded on: those in force, and those that
 * ended with something still owed. A dossier in preparation is not one (it
 * has no period for the money to land on), and an ended tenancy that owes
 * nothing has nothing to receive.
 */
export function paymentLeases<L extends { id: string; status: string }>(demo: {
  LEASES: L[];
  RENT_PERIODS: Array<{ leaseId: string; status: string; dueDate: string; totalCents: number; allocatedCents: number }>;
  TODAY: string;
}): L[] {
  const owing = new Set(demo.RENT_PERIODS.filter((rp) => isOverdue(rp, demo.TODAY)).map((rp) => rp.leaseId));
  return demo.LEASES.filter((l) => l.status === "active" || l.status === "notice" || (l.status === "ended" && owing.has(l.id)));
}
