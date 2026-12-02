import Link from "next/link";
import { Icon } from "@/components/pro/icons";
import HeroCreate from "@/components/gestion/HeroCreate";
import type { Dict } from "@/lib/i18n";
import { fmt, type Locale } from "@/lib/i18n/config";
import type { LeaseStanding } from "@/lib/gestion/ledger";
import { remindHref, standingText } from "@/lib/gestion/standing-view";
import { euros, formatDate, formatMonth } from "@/lib/types";

/**
 * What a tenancy still owes, said once and in full: the amount behind,
 * every month together, then each month behind with what is left of it,
 * then what comes next. A sheet that named only the month it stands in read
 * "late, 2 240 due" of a tenant who owed two months.
 *
 * Every figure is the ledger's (`leaseStanding`); this only lays it out.
 * The red is kept to the amount and its well: the rest stays the sheet's
 * own ink, so the block warns without shouting.
 */
export default function StandingBlock({
  standing,
  leaseId,
  d,
  locale,
  quiet,
  actions = true,
}: {
  standing: LeaseStanding;
  /** The tenancy on screen: the payment sheet opens on it. */
  leaseId: string;
  d: Dict;
  locale: Locale;
  /** What the block says under "up to date" when the sheet has something to add (this month's line). */
  quiet?: string;
  /** Off where the sheet already carries its own (a lease's payments). */
  actions?: boolean;
}) {
  const text = standingText(standing, d, locale);
  const next = standing.upcoming;
  return (
    <div data-standing={text.behind ? "behind" : "clear"}>
      <div className={`flex items-center gap-3.5 rounded-2xl p-4 ${text.behind ? "bg-red-50" : "bg-emerald-50"}`}>
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
            text.behind ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"
          }`}
        >
          <Icon name={text.behind ? "alert" : "check"} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{d.bien.owed}</p>
          <p
            className={`font-display text-2xl font-bold leading-tight tracking-tight tabular-nums ${text.behind ? "text-red-800" : "text-emerald-900"}`}
            data-standing-amount
          >
            {text.behind ? text.amount : d.bien.owedNone}
          </p>
          <p className="mt-0.5 text-sm text-ink-soft">{text.behind ? text.long : (quiet ?? text.long)}</p>
        </div>
      </div>

      {text.behind && (
        <ul aria-label={d.bien.owedMonthsAria} className="mt-2 divide-y divide-sand-100">
          {standing.overdue.map((m) => (
            <li key={m.id}>
              <Link
                href={remindHref(m.id)}
                className="group flex min-h-12 items-center justify-between gap-3 rounded-xl px-1 py-2.5 transition hover:bg-sand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                data-standing-month={m.period}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{formatMonth(m.period, locale)}</span>
                  <span className="block text-xs text-ink-soft">
                    {fmt(d.legal.arrears.daysLate, { n: m.daysLate })}
                    {m.openCents < m.totalCents && ` · ${fmt(d.loyers.partialOf, { open: euros(m.openCents, locale), total: euros(m.totalCents, locale) })}`}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="text-sm font-bold tabular-nums text-red-800">{euros(m.openCents, locale)}</span>
                  <Icon name="chevron-right" size={15} className="text-ink-soft/70 transition group-hover:text-brand-700" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {next && (
        // What comes next is said in the sheet's quiet ink, laid out like a month behind: to come is not owed yet.
        <div className={`flex items-center justify-between gap-3 px-1 ${text.behind ? "border-t border-sand-100 py-2.5" : "pt-3"}`} data-standing-next>
          <p className="min-w-0">
            <span className="block text-sm text-ink-soft">{fmt(d.bien.owedUpcoming, { month: formatMonth(next.period, locale) })}</span>
            <span className="block text-xs text-ink-soft">{fmt(d.loyers.dueOn, { date: formatDate(next.dueDate, locale) })}</span>
          </p>
          <p className="shrink-0 text-sm tabular-nums text-ink-soft">{euros(next.openCents, locale)}</p>
        </div>
      )}

      {standing.creditCents > 0 && (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900" data-lease-credit>
          {fmt(d.baux.creditLine, { amount: euros(standing.creditCents, locale) })}
        </p>
      )}

      {actions && text.behind && (
        // On a phone the two moves stack, each the width of the screen: the label never breaks.
        <div className="mt-3.5 flex flex-wrap items-center gap-2.5 max-sm:flex-col max-sm:items-stretch">
          <HeroCreate
            kind="payment"
            leaseId={leaseId}
            className="tactile inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-sm:w-full max-sm:justify-center"
          >
            <Icon name="plus" size={15} />
            {d.bien.owedRecord}
          </HeroCreate>
          <Link
            href={remindHref(standing.overdue[0].id)}
            className="tactile inline-flex min-h-11 items-center rounded-xl border border-sand-200 bg-white px-4 py-2 text-sm font-semibold text-ink shadow-sm transition hover:border-brand-300 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-sm:w-full max-sm:justify-center"
          >
            {d.loyers.relaunch}
          </Link>
        </div>
      )}
    </div>
  );
}
