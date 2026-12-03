import { Fragment } from "react";
import ArrearsActions, { type ArrearsLabels } from "@/components/gestion/ArrearsActions";
import BackLink from "@/components/gestion/BackLink";
import GenerateDocument from "@/components/gestion/GenerateDocument";
import HistoryMore from "@/components/gestion/HistoryMore";
import PropertyPhoto from "@/components/gestion/PropertyPhoto";
import RentActions from "@/components/gestion/RentActions";
import { LegalNote } from "@/components/gestion/bits";
import { Step, Steps } from "@/components/gestion/Hero";
import { Icon } from "@/components/pro/icons";
import type { DemoData } from "@/lib/demo";
import type { Dict } from "@/lib/i18n";
import { fmt, plural, type Locale } from "@/lib/i18n/config";
import { euros, formatDate, formatMonth, rentStatusMeta } from "@/lib/types";
import { assessArrears, type ArrearsStage } from "@/domain/arrears/ladder";
import { existingOf, generateLabels } from "@/lib/documents/labels";
import { eurosTight, monthsInWords } from "@/lib/gestion/standing-view";
import { shownByDefault, type RentMonth, type Tenancy, type UnitBook } from "@/lib/gestion/rent-book";

type Stage = Exclude<ArrearsStage, "none">;

/**
 * One lot's rent: who, what is asked each month, where this month stands,
 * what is left in all, then every month with what was expected, what came
 * in and what is still open. Each month opens on its papers and, when it is
 * behind, on the reminder ladder the law sets, recorded step by step.
 *
 * The same history on both levels: in Loyers beside the list of every lot
 * (`page`), and inside the lot's own sheet (`embedded`), where the sheet
 * already says whose and where, so only the figures, the history and the
 * actions are drawn, and the actions lead to Loyers filtered to the property.
 * One component, one set of figures: a payment recorded on either screen is
 * read the same way by both.
 */
export default function RentDetail({
  book,
  demo,
  d,
  locale,
  sample,
  opened,
  listHref,
  backTo,
  mode = "page",
  sectionHref = null,
}: {
  book: UnitBook;
  demo: DemoData;
  d: Dict;
  locale: Locale;
  sample: boolean;
  /** The month the address opens (a reminder link), by its rent period's id. */
  opened: string | null;
  /** Where the list is, for the phone's way back. */
  listHref: string;
  /** This screen's address, for the papers' controls. */
  backTo: string;
  /** In Loyers beside the list, or inside the lot's own sheet. */
  mode?: "page" | "embedded";
  /** Inside a sheet: Loyers, filtered to this property, for everything beyond it. */
  sectionHref?: string | null;
}) {
  const { ARREARS_ACTIONS, CONVERSATIONS, ORG, REGISTERED_LETTERS, TODAY, generatedFor } = demo;
  const rentMeta = rentStatusMeta(d);
  const docLabels = generateLabels(d);
  const sampleNote = sample ? fmt(d.shell.sampleBanner, { cabinet: ORG.shortName }) : null;
  const lease = book.lease;
  const liveMonth = TODAY.slice(0, 7);

  const stageLabel: Record<Stage, string> = {
    friendly: d.legal.arrears.stageFriendly,
    formal: d.legal.arrears.stageFormal,
    mise_en_demeure: d.legal.arrears.stageMed,
    justice_dossier: d.legal.arrears.stageJustice,
  };
  const stageDescription: Record<Stage, string> = {
    friendly: d.legal.arrears.friendly,
    formal: d.legal.arrears.formal,
    mise_en_demeure: d.legal.arrears.mise_en_demeure,
    justice_dossier: d.legal.arrears.justice_dossier,
  };
  const arrearsLabels: ArrearsLabels = {
    record: d.loyers.arrearsRecord,
    doneOn: d.loyers.arrearsDoneOn,
    dispatchedOn: d.loyers.arrearsDispatchedOn,
    confirmMed: d.loyers.arrearsConfirmMed,
    arOn: d.loyers.arrearsArOn,
    saveAr: d.loyers.arrearsSaveAr,
    awaitingAr: d.loyers.arrearsAwaitingAr,
    arReceived: d.loyers.arrearsArReceived,
    medRecorded: d.loyers.arrearsMedRecorded,
    justiceRecord: d.loyers.arrearsJusticeRecord,
    justiceDone: d.loyers.arrearsJusticeDone,
    stepDone: d.loyers.arrearsStepDone,
    failed: d.loyers.arrearsFailed,
    outdated: d.loyers.arrearsOutdated,
    already: d.loyers.arrearsAlready,
    needsAr: d.loyers.arrearsNeedsAr,
    sampleConfirmed: d.loyers.arrearsConfirmed,
    datePlaceholder: d.loyers.datePlaceholder,
  };

  // The reminder ladder of a month behind: the engine drives every step, aligned
  // with law. What has been done is read from the rows (the steps recorded, the
  // registered letter and its AR date), never from a click.
  const letterById = new Map(REGISTERED_LETTERS.map((l) => [l.id, l]));
  const caseOf = (m: RentMonth) => {
    const steps = ARREARS_ACTIONS.filter((a) => a.rentPeriodId === m.id).sort((a, b) => a.executedOn.localeCompare(b.executedOn));
    const executed: Partial<Record<Stage, string>> = {};
    for (const a of steps) executed[a.stage] = a.executedOn;
    const medStep = steps.find((a) => a.stage === "mise_en_demeure");
    const letter =
      (medStep?.registeredLetterId ? letterById.get(medStep.registeredLetterId) : undefined) ??
      REGISTERED_LETTERS.find((l) => l.templateKey === "mise_en_demeure" && l.relatedType === "rent_period" && l.relatedId === m.id);
    const arDate = letter?.arReceivedOn ?? null;
    const awaitingLetter = letter && letter.status === "dispatched" && letter.dispatchedOn ? { id: letter.id, dispatchedOn: letter.dispatchedOn } : null;
    const assessment = assessArrears({ invoiceId: m.id, dueDate: m.dueDate, openAmount: m.openCents, paymentPlanActive: false, executed, miseEnDemeureArDate: arDate }, TODAY);
    // Localized notes, derived from the structured assessment, never from the engine's English internals.
    const notes: string[] = [];
    if (assessment.paused) notes.push(d.legal.arrears.notePaused);
    if (assessment.nextStep?.stage === "mise_en_demeure") notes.push(d.legal.arrears.noteMedManual);
    if (assessment.nextStep === null && !assessment.paused && assessment.daysOverdue >= 45 && !arDate) notes.push(d.legal.arrears.noteNeedAr);
    const next = assessment.nextStep && assessment.nextStep.dueFrom <= TODAY && !assessment.paused ? assessment.nextStep.stage : null;
    return { assessment, notes, steps, letter, awaitingLetter, next, actionable: Boolean(next || awaitingLetter) };
  };
  const cases = new Map(book.tenancies.flatMap((t) => t.months.filter((m) => m.overdue).map((m) => [m.id, caseOf(m)] as const)));
  const behind = book.tenancies.flatMap((t) => t.months.filter((m) => m.overdue)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const remind = behind.find((m) => cases.get(m.id)?.actionable) ?? behind[0] ?? null;

  const ownThread = CONVERSATIONS.find((c) => c.scopeType === "lease" && c.scopeId === lease.id);
  const writeHref = ownThread ? `/app/messages?fil=${encodeURIComponent(ownThread.id)}` : book.live ? `/app/messages?fil=${encodeURIComponent(`lease:${lease.id}`)}` : null;
  const unitHref = !book.property.id ? "/app/biens" : book.title === book.property.name ? `/app/biens/${book.property.id}` : `/app/biens/${book.property.id}/lots/${book.unit.id}`;

  /* ------------------------------ the three figures ------------------------------ */

  const vat = book.monthlyCents - lease.rentCents - lease.chargesCents;
  const rentSub =
    lease.chargesCents > 0 || vat > 0
      ? fmt(vat > 0 ? d.loyers.tileRentSubVat : d.loyers.tileRentSub, { rent: eurosTight(lease.rentCents, locale), charges: eurosTight(lease.chargesCents, locale), vat: eurosTight(Math.max(0, vat), locale) })
      : "";
  const cur = book.current;
  const monthTile: { value: string; tone: string; sub: string } = !cur
    ? { value: d.common.none, tone: "text-ink-soft", sub: book.startsOn ? fmt(d.loyers.firstRentOn, { date: formatDate(book.startsOn, locale) }) : book.live ? "" : d.loyers.leaseOver }
    : cur.state === "paid"
      ? { value: rentMeta.paid.label, tone: "text-emerald-700", sub: fmt(d.loyers.receivedAll, { amount: eurosTight(cur.collectedCents, locale) }) }
      : cur.state === "partial"
        ? { value: eurosTight(cur.openCents, locale), tone: "text-orange-700", sub: fmt(d.loyers.receivedOf, { collected: eurosTight(cur.collectedCents, locale), expected: eurosTight(cur.expectedCents, locale) }) }
        : cur.state === "late"
          ? { value: eurosTight(cur.openCents, locale), tone: "text-red-700", sub: fmt(d.loyers.lateSince, { date: formatDate(cur.dueDate, locale) }) }
          : cur.state === "upcoming"
            ? { value: eurosTight(cur.openCents, locale), tone: "text-ink", sub: fmt(d.loyers.dueOn, { date: formatDate(cur.dueDate, locale) }) }
            : { value: rentMeta.written_off.label, tone: "text-ink-soft", sub: "" };
  const owedTone = book.overdueCents > 0 ? (book.state === "late" ? "text-red-700" : "text-orange-700") : book.owedCents > 0 ? "text-ink" : "text-emerald-700";
  const owedLines = [
    book.lateMonths.length > 0 ? fmt(d.loyers.owedMonths, { months: monthsInWords(book.lateMonths, d, locale) }) : book.owedCents === 0 ? d.loyers.owedNothing : "",
    book.overdueCents > 0 && book.dueSoonCents > 0 ? fmt(d.loyers.owedSoonPart, { amount: eurosTight(book.dueSoonCents, locale) }) : "",
    book.formerOwedCents > 0 ? fmt(d.loyers.owedFormerPart, { amount: eurosTight(book.formerOwedCents, locale) }) : "",
    book.creditCents > 0 ? fmt(d.loyers.creditLine, { amount: eurosTight(book.creditCents, locale) }) : "",
  ].filter(Boolean);

  const leaseLine = book.startsOn
    ? fmt(d.loyers.leaseStarts, { date: formatDate(book.startsOn, locale) })
    : book.live
      ? fmt(d.loyers.leaseSince, { date: formatDate(lease.startDate, locale) })
      : fmt(d.loyers.leaseEnded, { date: lease.endDate ? formatDate(lease.endDate, locale) : d.common.none });

  /* ------------------------------ the history ------------------------------ */

  const colExpected = d.loyers.colExpected;
  const colCollected = d.loyers.colCollected;
  let hidden = 0;
  const statusOf = (m: RentMonth): string =>
    m.state === "partial"
      ? `${rentMeta.partial.label} · ${fmt(d.loyers.leftShort, { amount: eurosTight(m.openCents, locale) })}`
      : m.state === "late" || m.state === "upcoming"
        ? `${rentMeta[m.state].label} · ${eurosTight(m.openCents, locale)}`
        : rentMeta[m.state].label;
  const subOf = (m: RentMonth): { text: string; late: boolean; remind: boolean } | null => {
    if (m.overdue) {
      const c = cases.get(m.id);
      return { text: fmt(d.legal.arrears.daysLate, { n: c?.assessment.daysOverdue ?? m.daysLate }), late: true, remind: Boolean(c?.actionable) };
    }
    if (m.openCents > 0) return { text: fmt(d.loyers.dueOn, { date: formatDate(m.dueDate, locale) }), late: false, remind: false };
    if (m.when === "future") return { text: d.loyers.paidAhead, late: false, remind: false };
    return null;
  };

  const monthRow = (m: RentMonth, t: Tenancy, i: number) => {
    const shown = shownByDefault(book, t, i, m, opened);
    if (!shown) hidden += 1;
    const c = cases.get(m.id);
    const sub = subOf(m);
    return (
      <li key={m.id} id={m.id} className="scroll-mt-28" data-extra={shown ? undefined : ""} data-month={m.period}>
        <details className="group" open={m.id === opened || undefined}>
          <summary className="grid min-h-14 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 gap-y-0.5 rounded-xl px-3 py-2.5 transition hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.5fr)_1rem] [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-ink">{formatMonth(m.period, locale)}</span>
              {sub && <span className={`block text-xs ${sub.late ? "font-medium text-red-700" : "text-ink-soft"}`}>{sub.text}</span>}
              {sub?.remind && <span className="block text-xs font-semibold text-brand-700">{d.loyers.remindDue}</span>}
            </span>
            <span className="hidden text-right text-sm tabular-nums text-ink sm:block">
              <span className="sr-only">{colExpected} </span>
              {eurosTight(m.expectedCents, locale)}
            </span>
            <span className={`hidden text-right text-sm tabular-nums sm:block ${m.collectedCents > 0 ? "font-medium text-emerald-700" : "text-ink-soft"}`}>
              <span className="sr-only">{colCollected} </span>
              {eurosTight(m.collectedCents, locale)}
            </span>
            <span className="justify-self-end sm:justify-self-start">
              <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${rentMeta[m.state].color}`}>{statusOf(m)}</span>
            </span>
            <Icon name="chevron-right" size={16} className="text-ink-soft/70 transition-transform group-open:rotate-90" />
            <span className="col-span-2 text-xs tabular-nums text-ink-soft sm:hidden">
              {fmt(d.loyers.phoneLine, { expected: eurosTight(m.expectedCents, locale), collected: eurosTight(m.collectedCents, locale) })}
            </span>
          </summary>
          <div className="mx-1 mb-3 mt-1 rounded-2xl border border-sand-200/70 bg-sand-50/60 px-4 py-4">
            <p className="mb-3 text-[13px] text-ink-soft">
              {fmt(d.loyers.dueOn, { date: formatDate(m.dueDate, locale) })}
              {m.openCents > 0 && ` · ${fmt(d.legal.arrears.openAmount, { amount: euros(m.openCents, locale) })}`}
              {m.state === "partial" && ` · ${fmt(d.loyers.receivedOf, { collected: euros(m.collectedCents, locale), expected: euros(m.expectedCents, locale) })}`}
            </p>
            {c && (
              <Steps label={d.loyers.arrearsHistory}>
                {c.steps.map((a) => (
                  <Step key={a.id} state="done" title={stageLabel[a.stage]} date={formatDate(a.executedOn, locale)}>
                    {a.stage === "formal" && (
                      <div className="mt-1.5">
                        <GenerateDocument kind="arrears_formal" sourceId={a.id} label={d.loyers.docLetter} existing={existingOf(generatedFor("arrears_formal", a.id), d, locale)} writable={!sample} sampleNote={sampleNote} labels={docLabels} backTo={backTo} compact />
                      </div>
                    )}
                    {a.stage === "mise_en_demeure" && c.letter && (
                      <div className="mt-1.5">
                        <GenerateDocument kind="arrears_mise_en_demeure" sourceId={c.letter.id} label={d.loyers.docLetter} existing={existingOf(generatedFor("arrears_mise_en_demeure", c.letter.id), d, locale)} writable={!sample} sampleNote={sampleNote} labels={docLabels} backTo={backTo} compact />
                      </div>
                    )}
                  </Step>
                ))}
                {c.letter?.arReceivedOn && <Step state="done" title={d.loyers.arrearsArOn} date={formatDate(c.letter.arReceivedOn, locale)} />}
                {(c.assessment.nextStep || c.awaitingLetter) && (
                  <Step
                    state="next"
                    title={c.assessment.nextStep ? `${d.legal.arrears.nextStep} ${stageLabel[c.assessment.nextStep.stage]}` : d.loyers.arrearsArOn}
                    date={c.assessment.nextStep && c.assessment.nextStep.dueFrom > TODAY ? fmt(d.legal.arrears.fromDate, { date: formatDate(c.assessment.nextStep.dueFrom, locale) }) : undefined}
                  >
                    {c.assessment.nextStep && (
                      <p className="mt-0.5 text-[13px] text-ink-soft">
                        {stageDescription[c.assessment.nextStep.stage]}
                        {c.assessment.nextStep.requiresRegisteredLetter && ` ${d.loyers.arrearsLrar}.`}
                      </p>
                    )}
                    {c.notes.map((n) => (
                      <p key={n} className="mt-1 text-[13px] text-ink-soft">
                        {n}
                      </p>
                    ))}
                    <ArrearsActions
                      leaseId={m.leaseId}
                      rentPeriodId={m.id}
                      next={c.next}
                      awaitingLetter={c.awaitingLetter}
                      todayISO={TODAY}
                      stageLabel={c.assessment.nextStep ? stageLabel[c.assessment.nextStep.stage] : ""}
                      locale={locale}
                      writable={!sample}
                      sampleNote={null}
                      labels={arrearsLabels}
                    />
                  </Step>
                )}
              </Steps>
            )}
            <div className={`flex flex-wrap items-center gap-2 ${c ? "mt-4" : ""}`}>
              <GenerateDocument kind="rent_notice" sourceId={m.id} label={d.loyers.docNotice} existing={existingOf(generatedFor("rent_notice", m.id), d, locale)} writable={!sample} sampleNote={sampleNote} labels={docLabels} backTo={backTo} compact />
              {m.state === "paid" && (
                <GenerateDocument kind="rent_receipt" sourceId={m.id} label={d.loyers.docReceipt} existing={existingOf(generatedFor("rent_receipt", m.id), d, locale)} writable={!sample} sampleNote={sampleNote} labels={docLabels} backTo={backTo} compact />
              )}
            </div>
          </div>
        </details>
      </li>
    );
  };

  const tenancyHead = (t: Tenancy) =>
    t.lease.endDate
      ? fmt(d.loyers.formerLease, { names: t.tenantNames.join(", ") || d.common.none, from: formatDate(t.lease.startDate, locale), to: formatDate(t.lease.endDate, locale) })
      : fmt(d.loyers.otherLease, { names: t.tenantNames.join(", ") || d.common.none, from: formatDate(t.lease.startDate, locale) });

  const history = book.tenancies.map((t, ti) => {
    const rows = t.months.map((m, i) => monthRow(m, t, i));
    const anyShown = t.months.some((m, i) => shownByDefault(book, t, i, m, opened));
    if (rows.length === 0) return null;
    return (
      <Fragment key={t.lease.id}>
        {ti > 0 && (
          <h4 data-extra={anyShown ? undefined : ""} className="mt-4 px-3 pb-1 text-xs font-semibold text-ink-soft">
            {tenancyHead(t)}
          </h4>
        )}
        <ol className="divide-y divide-sand-200/70">{rows}</ol>
      </Fragment>
    );
  });

  const actionLabels = { trigger: d.loyers.actions, close: d.common.close, pay: d.loyers.actPay, remind: d.loyers.actRemind, papers: d.loyers.actPapers, lease: d.loyers.openLease, write: d.loyers.actWrite, unit: d.loyers.actUnit, section: d.loyers.actSection };
  const actions = (
    <RentActions
      leaseId={lease.id}
      remindPeriodId={remind?.id ?? null}
      papersPeriodId={cur?.id ?? book.tenancies[0]?.months[0]?.id ?? null}
      leaseHref={`/app/baux/${lease.id}`}
      writeHref={writeHref}
      unitHref={mode === "page" ? unitHref : null}
      sectionHref={mode === "embedded" ? sectionHref : null}
      labels={actionLabels}
    />
  );
  const embedded = mode === "embedded";

  return (
    <div className={embedded ? "" : "ui-card rounded-[28px] border border-sand-200/80 bg-white/85 p-4 sm:p-6"} data-rent-detail={book.key}>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold text-ink">{d.loyers.rentTitle}</h3>
          {actions}
        </div>
      ) : (
        <>
          <div className="mb-3 xl:hidden">
            <BackLink href={listHref} label={d.loyers.backToList} backLabel={d.common.back} />
          </div>
          <header className="flex items-start gap-4 max-sm:flex-col max-sm:gap-3">
            <span aria-hidden className="block h-16 w-16 shrink-0 overflow-hidden rounded-2xl max-sm:hidden">
              <PropertyPhoto url={book.photoUrl} thumbUrl={book.photoThumbUrl} kind={book.kind} cover={book.cover} alt="" rounded="rounded-2xl" />
            </span>
            <div className="min-w-0 flex-1 max-sm:w-full">
              <h2 className="text-xl font-semibold leading-tight tracking-[-0.01em] text-ink">{book.title}</h2>
              <p className="mt-0.5 text-sm text-ink-soft">{book.property.address}</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink">
                <Icon name="user" size={15} className="shrink-0 text-ink-soft" />
                <span className="font-medium">{book.tenantNames.join(", ") || d.common.none}</span>
                {!book.live && <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-semibold text-neutral-700">{d.loyers.formerTenant}</span>}
              </p>
              <p className="mt-0.5 text-sm text-ink-soft">{leaseLine}</p>
            </div>
            {actions}
          </header>
        </>
      )}

      <dl className="mt-5 grid grid-cols-1 divide-y divide-sand-200/70 rounded-2xl border border-sand-200/70 bg-white/70 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 px-4 py-3 sm:block">
          <dt className="text-[13px] font-medium text-ink-soft">{d.loyers.tileRent}</dt>
          <dd className="text-right text-lg font-semibold tabular-nums text-ink sm:mt-0.5 sm:text-left sm:text-xl">{eurosTight(book.monthlyCents, locale)}</dd>
          {rentSub && <dd className="col-span-2 text-xs text-ink-soft">{rentSub}</dd>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 px-4 py-3 sm:block">
          <dt className="text-[13px] font-medium text-ink-soft">{fmt(d.loyers.tileMonth, { month: formatMonth(liveMonth, locale) })}</dt>
          <dd className={`text-right text-lg font-semibold tabular-nums sm:mt-0.5 sm:text-left sm:text-xl ${monthTile.tone}`}>{monthTile.value}</dd>
          {monthTile.sub && <dd className="col-span-2 text-xs text-ink-soft">{monthTile.sub}</dd>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 px-4 py-3 sm:block">
          <dt className="text-[13px] font-medium text-ink-soft">{d.loyers.tileOwed}</dt>
          <dd className={`text-right text-lg font-semibold tabular-nums sm:mt-0.5 sm:text-left sm:text-xl ${owedTone}`}>{eurosTight(book.owedCents, locale)}</dd>
          {owedLines.map((line) => (
            <dd key={line} className="col-span-2 text-xs text-ink-soft">
              {line}
            </dd>
          ))}
        </div>
      </dl>

      <section className="mt-6" aria-labelledby={`h-${book.key}`}>
        <h3 id={`h-${book.key}`} className="px-1 text-[15px] font-semibold text-ink">
          {d.loyers.historyTitle}
        </h3>
        <div data-history className="mt-2 [&:not([data-all])_[data-extra]]:hidden">
          <div aria-hidden className="hidden grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.5fr)_1rem] gap-x-3 border-b border-sand-200/70 px-3 pb-2 text-xs font-semibold text-ink-soft sm:grid">
            <span>{d.loyers.colMonth}</span>
            <span className="text-right">{colExpected}</span>
            <span className="text-right">{colCollected}</span>
            <span>{d.loyers.colStatus}</span>
            <span />
          </div>
          {book.tenancies.every((t) => t.months.length === 0) ? (
            <p className="px-3 py-4 text-sm text-ink-soft">{book.startsOn ? fmt(d.loyers.firstRentOn, { date: formatDate(book.startsOn, locale) }) : d.loyers.noMonths}</p>
          ) : (
            history
          )}
          {hidden > 0 && <HistoryMore more={plural(locale, hidden, d.loyers.historyMoreOne, d.loyers.historyMoreMany)} less={d.loyers.historyLess} />}
        </div>
      </section>
      {book.overdueCents > 0 && <LegalNote>{d.loyers.arrearsLegal}</LegalNote>}
    </div>
  );
}
