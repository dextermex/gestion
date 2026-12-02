import Link from "next/link";
import DegradedNote from "@/components/gestion/DegradedNote";
import { Icon } from "@/components/pro/icons";
import { Segments } from "@/components/gestion/Hero";
import RentList, { type ListSelect, type MonthOption, type RentRow } from "@/components/gestion/RentList";
import { fold } from "@/lib/fold";
import { getDemo, isSampleData } from "@/lib/demo";
import { formatDate, formatMonth, formatPct, rentStatusMeta } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { dateInWords, fmt, plural } from "@/lib/i18n/config";
import { addMonths } from "@/domain/dates";
import { monthWindow } from "@/lib/months";
import { eurosTight } from "@/lib/gestion/standing-view";
import {
  bookSummary,
  bookView,
  buildRentBook,
  collectionByMonth,
  findPeriod,
  monthLines,
  monthView,
  parseView,
  type BookView,
  type RentMonth,
  type UnitBook,
} from "@/lib/gestion/rent-book";
import RentDetail from "@/components/gestion/RentDetail";

/**
 * Loyers, by rental unit.
 *
 * Each lot appears once, worst first: what it is asked each month, what is
 * left to pay in all and since when. Choosing one shows its history beside
 * the list (on a phone, as a screen of its own): every month with what was
 * expected, what came in and its state, the reminders and the papers inside
 * each month. A month can still be chosen, as an option: the list then
 * reads that month only.
 *
 * The address holds the screen: `vue` (retard, avenir, payes; the older
 * `impayes` still works), `mois` (YYYY-MM), `propriete` (one property's lots:
 * where a property's sheet sends for more), `bien` (a lot) and `ouvrir`
 * (a rent period, opened in its lot's history: where a reminder link lands).
 *
 * The portfolio's view of the money a property's sheet shows for itself: the
 * same rent book, the same history, the same actions, plus what only makes
 * sense across lots (the views, the month, the property, the collection
 * month by month).
 */
export default async function LoyersPage({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string; vue?: string; ouvrir?: string; bien?: string; propriete?: string }>;
}) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const demo = await getDemo();
  const { DEGRADED, RENT_PERIODS, TODAY } = demo;
  const sample = await isSampleData();
  const rentMeta = rentStatusMeta(d);
  const liveMonth = TODAY.slice(0, 7);
  const all = buildRentBook(demo);
  // The properties that have rent to follow, by name; filtering by one is offered from two.
  const properties = [...new Map(all.filter((b) => b.property.id).map((b) => [b.property.id, b.property.name])).entries()].sort((a, b) => a[1].localeCompare(b[1], "fr", { numeric: true }));
  const propriete = params.propriete && properties.some(([id]) => id === params.propriete) ? params.propriete : null;
  const books = propriete ? all.filter((b) => b.property.id === propriete) : all;
  const leaseIds = new Set(books.flatMap((b) => b.tenancies.map((t) => t.lease.id)));
  const periods = propriete ? RENT_PERIODS.filter((rp) => leaseIds.has(rp.leaseId)) : RENT_PERIODS;

  // The months a rent was asked for, a year back and the next one at most, and every month
  // Accueil pages through (a link from there opens the month it showed, rents or none); newest first.
  const floor = addMonths(`${liveMonth}-01`, -12).slice(0, 7);
  const ceiling = addMonths(`${liveMonth}-01`, 1).slice(0, 7);
  const monthsAsked = [...new Set([...monthWindow(liveMonth), ...RENT_PERIODS.map((rp) => rp.period).filter((m) => m >= floor && m <= ceiling)])].sort().reverse();
  const month = params.mois && monthsAsked.includes(params.mois) ? params.mois : null;
  const view = parseView(params.vue);

  /** The address of the screen: the view, the month, the property and the lot, in that order; the bare page is everything. */
  const hrefFor = (o: { vue?: BookView; mois?: string | null; propriete?: string | null; bien?: string }) => {
    const q = new URLSearchParams();
    if (o.vue) q.set("vue", o.vue);
    if (o.mois) q.set("mois", o.mois);
    if (o.propriete) q.set("propriete", o.propriete);
    if (o.bien) q.set("bien", o.bien);
    const qs = q.toString();
    return qs ? `/app/loyers?${qs}` : "/app/loyers";
  };

  // The lines: every lot, or with a month chosen, every lot's line of that month.
  type Line = { book: UnitBook; month: RentMonth | null; view: BookView };
  const lines: Line[] = month
    ? monthLines(books, month).map((l) => ({ book: l.book, month: l.month, view: monthView(l.month) }))
    : books.map((b) => ({ book: b, month: null, view: bookView(b) }));
  const count = (v: BookView) => lines.filter((l) => l.view === v).length;
  const listed = view ? lines.filter((l) => l.view === view) : lines;

  // A lot or a month the address names is shown even outside the filters: it was asked for by name.
  const opened = params.ouvrir ? findPeriod(all, params.ouvrir) : null;
  const picked = params.bien ? (all.find((b) => b.key === params.bien) ?? null) : null;
  const selected = picked ?? opened?.book ?? listed[0]?.book ?? null;
  const explicit = Boolean(picked || opened);
  const listHref = hrefFor({ vue: view, mois: month, propriete });
  const backTo = hrefFor({ vue: view, mois: month, propriete, bien: selected?.key });

  /** "juil., août"; past three months, a count ("5 mois"). */
  const shortMonths = (periods: readonly string[]) =>
    periods.length > 3
      ? plural(locale, periods.length, d.loyers.monthsOne, d.loyers.monthsMany)
      : periods.map((p) => dateInWords(new Date(`${p}-01T00:00:00`), locale, { month: "short" })).join(", ");

  const rows: RentRow[] = listed.map(({ book: b, month: m }) => {
    const names = b.tenantNames.join(", ") || d.common.none;
    const who = b.live ? names : `${names} · ${d.loyers.formerTenant}`;
    // The badge says the state in a word; the line under it says what it concerns.
    let amount: string | null = null;
    let tone: RentRow["tone"] = "paid";
    let note: string | null = null;
    let noteTone: RentRow["noteTone"] = "soft";
    if (m) {
      // The month view: that month's state and what is left of it.
      amount = m.openCents > 0 ? eurosTight(m.openCents, locale) : null;
      tone = m.state === "late" ? "late" : m.state === "partial" ? "partial" : m.state === "upcoming" ? "upcoming" : "paid";
      note = m.openCents > 0 ? fmt(d.loyers.dueOn, { date: formatDate(m.dueDate, locale) }) : null;
      noteTone = m.overdue ? (tone === "partial" ? "partial" : "late") : "soft";
    } else if (b.overdueCents > 0) {
      // Behind: what is behind, in red when a month went wholly unpaid, in orange when money came in short.
      amount = eurosTight(b.overdueCents, locale);
      tone = b.state === "late" ? "late" : "partial";
      note = fmt(d.loyers.rowLateOn, { months: shortMonths(b.lateMonths) }) + (b.dueSoonCents > 0 ? ` · ${fmt(d.loyers.rowSoonExtra, { amount: eurosTight(b.dueSoonCents, locale) })}` : "");
      noteTone = tone;
    } else if (b.owedCents > 0) {
      // Open, not yet due: said apart from what is behind, never in red.
      const next = b.tenancies.flatMap((t) => t.months).filter((x) => x.openCents > 0 && x.when !== "future").sort((x, y) => x.dueDate.localeCompare(y.dueDate))[0];
      amount = eurosTight(b.owedCents, locale);
      tone = b.state === "partial" ? "partial" : "upcoming";
      note = next ? fmt(d.loyers.dueOn, { date: formatDate(next.dueDate, locale) }) : null;
    } else if (b.startsOn) {
      tone = "upcoming";
      note = fmt(d.loyers.rowStarts, { date: formatDate(b.startsOn, locale) });
    }
    const meta = m ? rentMeta[m.state] : rentMeta[tone];
    return {
      key: b.key,
      href: hrefFor({ vue: view, mois: month, propriete, bien: b.key }),
      title: b.title,
      sub: `${who} · ${fmt(d.loyers.rowRent, { amount: eurosTight(b.monthlyCents, locale) })}`,
      amount,
      tone,
      status: meta.label,
      statusClass: meta.color,
      note,
      noteTone,
      photoUrl: b.photoUrl,
      photoThumbUrl: b.photoThumbUrl,
      kind: b.kind,
      search: fold([b.title, b.property.address, ...b.tenancies.flatMap((t) => t.tenantNames)].join(" ")),
    };
  });

  const summary = bookSummary(books, periods, TODAY, month);
  const evolution = collectionByMonth(periods, TODAY);
  const collectedPct = summary.expectedCents > 0 ? Math.round((summary.collectedCents / summary.expectedCents) * 100) : 0;
  const monthOptions: MonthOption[] = [
    { value: "", label: d.loyers.monthAll, href: hrefFor({ vue: view, propriete }) },
    ...monthsAsked.map((m) => ({ value: m, label: formatMonth(m, locale), href: hrefFor({ vue: view, mois: m, propriete }) })),
  ];
  const propertyOptions: MonthOption[] = [
    { value: "", label: d.loyers.propertyAll, href: hrefFor({ vue: view, mois: month }) },
    ...properties.map(([id, name]) => ({ value: id, label: name, href: hrefFor({ vue: view, mois: month, propriete: id }) })),
  ];
  const selects: ListSelect[] = [
    { id: "propriete", label: d.loyers.propertyLabel, value: propriete ?? "", options: properties.length > 1 || propriete ? propertyOptions : [] },
    { id: "mois", label: d.loyers.monthLabel, value: month ?? "", options: monthOptions },
  ];
  const views = [
    { href: hrefFor({ mois: month, propriete }), label: d.loyers.tabAll, count: lines.length, current: view === undefined },
    { href: hrefFor({ vue: "retard", mois: month, propriete }), label: d.loyers.viewLate, count: count("retard"), current: view === "retard" },
    { href: hrefFor({ vue: "avenir", mois: month, propriete }), label: d.loyers.viewSoon, count: count("avenir"), current: view === "avenir" },
    { href: hrefFor({ vue: "payes", mois: month, propriete }), label: d.loyers.tabPaid, count: count("payes"), current: view === "payes" },
  ];

  return (
    <div className="space-y-5">
      <h1 className="sr-only">{d.loyers.title}</h1>
      {/* A read of this page failed (the shell says when the whole workspace could not be read). */}
      <DegradedNote tables={DEGRADED.filter((t) => t !== "hydration")} d={d} />

      {all.length === 0 ? (
        <section className="hero-card relative overflow-hidden rounded-[28px] px-6 py-8 text-ink sm:px-9">
          <h2 className="text-xl font-semibold">{d.loyers.emptyNoneTitle}</h2>
          <p className="mt-2 max-w-prose text-[15px] text-ink-soft">{d.loyers.emptyNoneBody}</p>
          <Link href="/app/biens/nouveau" className="tactile mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white transition hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
            {d.loyers.emptyNoneAction}
          </Link>
        </section>
      ) : (
        <>
          {/* The page's three figures, kept apart: what is behind, what is still to come, what came in. */}
          <section aria-label={d.loyers.summaryAria} className={`hero-card relative overflow-hidden rounded-[28px] px-5 py-4 text-ink sm:px-7 sm:py-5 ${explicit ? "max-xl:hidden" : ""}`}>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-6">
              <div className="flex items-baseline justify-between gap-3 sm:block">
                <dt className="text-[13px] font-medium text-ink-soft">{month ? fmt(d.loyers.sumBehindMonth, { month: formatMonth(month, locale) }) : d.loyers.sumBehind}</dt>
                <dd className={`text-2xl font-semibold tabular-nums tracking-[-0.02em] sm:mt-1 sm:text-[1.75rem] ${summary.overdueCents > 0 ? "text-red-700" : "text-emerald-700"}`}>{eurosTight(summary.overdueCents, locale)}</dd>
                <dd className="text-xs text-ink-soft max-sm:hidden">
                  {summary.booksBehind > 0 ? plural(locale, summary.booksBehind, d.loyers.sumBehindSubOne, d.loyers.sumBehindSubMany) : d.loyers.sumBehindNone}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 sm:block">
                <dt className="text-[13px] font-medium text-ink-soft">{month ? fmt(d.loyers.sumSoonMonth, { month: formatMonth(month, locale) }) : d.loyers.sumSoon}</dt>
                <dd className="text-2xl font-semibold tabular-nums tracking-[-0.02em] text-ink sm:mt-1 sm:text-[1.75rem]">{eurosTight(summary.dueSoonCents, locale)}</dd>
                <dd className="text-xs text-ink-soft max-sm:hidden">{d.loyers.sumSoonSub}</dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 sm:block">
                <dt className="text-[13px] font-medium text-ink-soft">{fmt(d.loyers.sumCollected, { month: formatMonth(summary.month, locale) })}</dt>
                <dd className="text-2xl font-semibold tabular-nums tracking-[-0.02em] text-emerald-700 sm:mt-1 sm:text-[1.75rem]">{eurosTight(summary.collectedCents, locale)}</dd>
                <dd className="w-full text-xs text-ink-soft">
                  {summary.expectedCents > 0 ? fmt(d.loyers.sumCollectedSub, { expected: eurosTight(summary.expectedCents, locale), pct: formatPct(collectedPct, locale) }) : d.loyers.sumCollectedNone}
                  {summary.expectedCents > 0 && (
                    <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/80">
                      <span className="block h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, collectedPct)}%` }} />
                    </span>
                  )}
                </dd>
              </div>
            </dl>
            {evolution.length > 1 && (
              <details className="group mt-3 border-t border-white/70 pt-2">
                <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-sm:min-h-11 [&::-webkit-details-marker]:hidden">
                  {d.loyers.evolutionTitle}
                  <Icon name="chevron-down" size={15} className="transition-transform group-open:rotate-180" />
                </summary>
                <div className="scroll-x mt-1 overflow-x-auto">
                  <table className="w-full min-w-[30rem] text-sm tabular-nums">
                    <thead>
                      <tr className="text-left text-xs font-semibold text-ink-soft">
                        <th className="py-1.5 pr-3 font-semibold">{d.loyers.colMonth}</th>
                        <th className="py-1.5 pr-3 text-right font-semibold">{d.loyers.colExpected}</th>
                        <th className="py-1.5 pr-3 text-right font-semibold">{d.loyers.colCollected}</th>
                        <th className="py-1.5 pr-3 font-semibold">{d.loyers.colRate}</th>
                        <th className="py-1.5 text-right font-semibold">{d.loyers.colStillLate}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/70">
                      {evolution.map((e) => {
                        const pct = e.expectedCents > 0 ? Math.round((e.collectedCents / e.expectedCents) * 100) : 0;
                        return (
                          <tr key={e.month}>
                            <td className="py-1.5 pr-3">
                              <Link href={hrefFor({ mois: e.month, propriete })} replace scroll={false} className="font-semibold text-brand-800 hover:underline">
                                {formatMonth(e.month, locale)}
                              </Link>
                            </td>
                            <td className="py-1.5 pr-3 text-right text-ink">{eurosTight(e.expectedCents, locale)}</td>
                            <td className="py-1.5 pr-3 text-right text-emerald-700">{eurosTight(e.collectedCents, locale)}</td>
                            <td className="py-1.5 pr-3">
                              <span className="flex items-center gap-2">
                                <span aria-hidden className="block h-1.5 w-14 overflow-hidden rounded-full bg-white/80">
                                  <span className="block h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, pct)}%` }} />
                                </span>
                                <span className="text-ink">{formatPct(pct, locale)}</span>
                              </span>
                            </td>
                            <td className={`py-1.5 text-right ${e.overdueCents > 0 ? "font-semibold text-red-700" : "text-ink-soft"}`}>{eurosTight(e.overdueCents, locale)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </section>

          <RentList
            rows={rows}
            selected={selected?.key ?? null}
            explicit={explicit}
            toolbar={<Segments label={d.loyers.tabsAria} items={views} />}
            selects={selects}
            after={
              propriete ? (
                <Link href={`/app/biens/${encodeURIComponent(propriete)}?onglet=location`} className="inline-flex min-h-10 items-center rounded-xl px-2 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-11" data-property-back>
                  {d.loyers.actUnit}
                </Link>
              ) : null
            }
            labels={{ list: d.loyers.listAria, detail: d.loyers.detailAria, search: d.loyers.searchLabel, noMatch: d.loyers.searchNoMatch }}
            empty={
              month && lines.length === 0 ? (
                d.loyers.nothingDue
              ) : (
                <>
                  {d.loyers.emptyView}{" "}
                  <Link href={hrefFor({ mois: month, propriete })} replace scroll={false} className="font-semibold text-brand-700 hover:underline">
                    {d.loyers.emptyViewAll}
                  </Link>
                </>
              )
            }
            detail={
              selected ? (
                <RentDetail key={selected.key} book={selected} demo={demo} d={d} locale={locale} sample={sample} opened={opened?.month.id ?? null} listHref={listHref} backTo={backTo} />
              ) : null
            }
          />
        </>
      )}
    </div>
  );
}
