import Link from "next/link";
import { documentsOf } from "@/lib/documents/of-property";
import { notFound } from "next/navigation";
import { Badge, Card, PageHeader } from "@/components/pro/ui";
import { LegalNote, MetaBadge, Panel } from "@/components/gestion/bits";
import InvitePanel from "@/components/gestion/InvitePanel";
import GenerateDocument from "@/components/gestion/GenerateDocument";
import PaymentsPanel from "@/components/gestion/PaymentsPanel";
import LeaseParties from "@/components/gestion/LeaseParties";
import PeriodAdjust from "@/components/gestion/PeriodAdjust";
import StandingBlock from "@/components/gestion/Standing";
import BackLink from "@/components/gestion/BackLink";
import { leaseStanding } from "@/lib/gestion/ledger";
import { monthShare, prorate } from "@/domain/lease/prorata";
import { getDemo, isSampleData } from "@/lib/demo";
import { inviteLabels, partyInvitations } from "@/lib/portal/owner";
import {
  depositFormLabels,
  depositStatusMeta,
  edlStatusMeta,
  euros,
  formatDate,
  formatMonth,
  formatPct,
  inviteStateMeta,
  leaseStatusMeta,
  leaseTypeMeta,
  rentStatusMeta,
} from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { leaseIssueText, settlementNotes } from "@/lib/i18n/engine";
import { existingOf, generateLabels, shortSha } from "@/lib/documents/labels";
import { commercialRenewalCalendar, validateLeaseDraft } from "@/domain/lease/rules";
import { computeCapitalInvesti, checkRentCeiling } from "@/domain/indexation/engine";
import { computeSettlement } from "@/domain/deposits/settlement";
import { rentVat } from "@/domain/fiscal/vat";
import { getParamValue } from "@/domain/legal/params";
import { buttonClass } from "@/components/pro/button-class";

// No generateStaticParams: the page reads the locale cookie, so it must be
// request-rendered — a build-time prerender would bake one language in.

/**
 * The lease sheet: the hero screen of the product. One object, one door —
 * the rent ledger, the contract pack, the deposit, the indexation clock,
 * the EDLs and the tenant's threads are walls of the same room, not pages
 * scattered across the app. The header and vital signs stay put; the tabs
 * switch what is under them.
 */

const TABS = ["loyer", "contrat", "garantie", "indexation", "edl", "messages"] as const;
type Tab = (typeof TABS)[number];

export default async function BailDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ onglet?: string }>;
}) {
  const [{ id }, { onglet }] = await Promise.all([params, searchParams]);
  const sample = await isSampleData();
  const tab: Tab = (TABS as readonly string[]).includes(onglet ?? "") ? (onglet as Tab) : "loyer";
  const { locale, d } = await getI18n();
  const {
    CONVERSATIONS,
    DEPOSITS,
    DOCUMENTS,
    EDLS,
    INVITES,
    LEASES,
    CONTACTS,
    LEASE_CREDITS,
    LEASE_PARTIES,
    ORG,
    PAYMENTS,
    RENT_PERIODS,
    TICKETS,
    TODAY,
    contactById,
    generatedFor,
    leaseById,
    leaseTenantNames,
    leaseUnitLabel,
    propertyById,
    unitById,
  } = await getDemo({ leaseId: id });
  const lease = LEASES.find((l) => l.id === id);
  if (!lease) notFound();
  const l = leaseById(id);
  const unit = unitById(l.unitId);
  const property = propertyById(unit.propertyId);
  /** A tenancy section's way to its portfolio section, narrowed to this property, worded as everywhere else. */
  const sectionLink = (href: string, label: string) => (
    <Link href={href} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
      {label}
    </Link>
  );
  const unitLabel = leaseUnitLabel(l);
  const unitShort = unitLabel.split(" · ")[0];

  const deposit = DEPOSITS.find((x) => x.leaseId === l.id);
  const credit = LEASE_CREDITS[l.id] ?? 0;
  const periods = RENT_PERIODS.filter((rp) => rp.leaseId === l.id).slice(-12).reverse();
  // What the tenancy owes today, every month together (the credit is said with the payments, below).
  const standing = leaseStanding(l.id, RENT_PERIODS, TODAY);
  const showStanding = l.status === "active" || l.status === "notice" || standing.overdueCents > 0;
  const edls = EDLS.filter((e) => e.leaseId === l.id);
  // The tenancy's pieces: its own, its interventions' and its lot's (src/lib/documents/of-property.ts).
  const docs = documentsOf({ DOCUMENTS, LEASES, ENDED_LEASES: [], TICKETS }, { propertyId: unit.propertyId, unitIds: new Set([l.unitId]), leaseId: l.id });
  // The lease's threads: its own, those of its tenants' requests, and (for
  // threads that only carry a human label) the ones naming its unit. A miss
  // only means the tab shows its empty state.
  const requestIds = new Set(TICKETS.filter((t) => t.leaseId === l.id).map((t) => t.id));
  const threads = CONVERSATIONS.filter(
    (c) =>
      (c.scopeType === "lease" && c.scopeId === l.id) ||
      (c.scopeType === "ticket" && c.scopeId !== null && requestIds.has(c.scopeId)) ||
      (c.scopeId === null && unitShort.length >= 3 && c.scopeLabel.includes(unitShort)),
  );

  // "Ouvrir la messagerie" opens this tenancy's own conversation: the one it has, or the one the desk's
  // first word will create (Messages offers that for a running lease); otherwise the inbox.
  const ownThread = threads.find((c) => c.scopeType === "lease" && c.scopeId === l.id);
  const messagesHref = ownThread
    ? `/app/messages?fil=${encodeURIComponent(ownThread.id)}`
    : l.status === "active" || l.status === "notice"
      ? `/app/messages?fil=${encodeURIComponent(`lease:${l.id}`)}`
      : "/app/messages";

  const rentMeta = rentStatusMeta(d);
  const depositForms = depositFormLabels(d);
  const sampleNote = sample ? fmt(d.shell.sampleBanner, { cabinet: ORG.shortName }) : null;
  const docLabels = generateLabels(d);
  const docBack = `/app/baux/${l.id}?onglet=contrat`;
  const kindLabels = d.documents.kindLabels as Record<string, string>;

  // ── Rule pack, computed live ──
  const issues = validateLeaseDraft(
    {
      type: l.type,
      startDate: l.startDate,
      endDate: l.endDate,
      monthlyRent: l.rentCents,
      monthlyCharges: l.chargesCents,
      depositMonths: l.depositMonths,
      depositForm: l.depositForm,
      mentions: {
        parties_identity: "ok",
        property_designation: "ok",
        lease_start_date: "ok",
        duration_or_indefinite: "ok",
        rent_amount: "ok",
        charges_regime: "ok",
        deposit_terms: "ok",
        capital_investi_declaration: l.capitalComponents.length > 0 || l.type === "commercial" ? "ok" : "",
      },
      hasCpiEscalationClause: l.type === "residential" ? false : Boolean(l.indexationClause),
      furnished: unit.furnished,
      furnitureSupplement: l.furnitureSupplementCents || undefined,
      furnitureInvoiceTotal: l.furnitureInvoiceTotalCents || undefined,
      colocation: l.colocation,
      pacteColocationAttached: l.colocation ? true : undefined,
    },
    TODAY,
  );
  // Superset of template vars — each issue template picks the ones it uses.
  const issueVars = {
    months: l.depositMonths,
    max: getParamValue(
      l.type === "residential" ? "residential.deposit_max_months" : "commercial.deposit_max_months",
      TODAY,
    ),
    date: l.endDate ? formatDate(l.endDate, locale) : d.common.none,
  };

  const capital =
    l.type === "residential" && l.capitalComponents.length > 0
      ? computeCapitalInvesti(l.capitalComponents, TODAY)
      : null;
  const ceiling = capital
    ? checkRentCeiling(l.rentCents, capital, l.colocation ? { colocationCombinedRents: l.rentCents } : {})
    : null;

  const renewal =
    l.type === "commercial" && l.endDate ? commercialRenewalCalendar(l.startDate, l.endDate) : null;

  // The VAT on today's rent: the option counts from the day it takes effect, never from a fixed date.
  const vatLine = rentVat(
    l.rentCents + l.chargesCents,
    l.vatRegime,
    TODAY,
    l.vatOption?.effectiveFrom ?? null,
  );

  // ── Deposit settlement, when a restitution is running ──
  const settlementInput =
    deposit && deposit.status !== "held"
      ? {
          depositAmount: deposit.amountCents,
          depositForm: deposit.form,
          monthlyRent: l.rentCents,
          keyHandoverDate: deposit.keyHandoverOn ?? TODAY,
          decompteIssuedAt: deposit.decompteIssuedOn ?? null,
          entryEdlExists: deposit.entryEdlExists,
          deductions: deposit.deductions.map((x) => ({
            id: x.id,
            kind: x.kind,
            label: x.label,
            amount: x.amountCents,
            justificationDocRef: x.justificationDocRef,
            justifiedAt: x.justifiedAt,
            edlItemRef: x.edlItemRef,
          })),
          miseEnDemeureArDate: deposit.miseEnDemeureArOn ?? null,
          releasedFirstTranche: deposit.releasedFirstTrancheCents,
          releasedBalance: deposit.releasedBalanceCents,
          asOf: TODAY,
        }
      : null;
  const settlement = settlementInput ? computeSettlement(settlementInput) : null;
  const settlementWarnings =
    settlementInput && settlement ? settlementNotes(d, locale, settlementInput, settlement) : [];

  const LINE_STATUS: Record<string, { label: string; color: string }> = {
    justified: { label: d.garanties.lineJustified, color: "bg-emerald-100 text-emerald-800" },
    pending: { label: d.garanties.linePending, color: "bg-amber-100 text-amber-800" },
    expired_forfeited: { label: d.garanties.lineForfeited, color: "bg-red-100 text-red-700" },
    blocked_no_entry_edl: { label: d.garanties.lineBlocked, color: "bg-red-100 text-red-700" },
  };

  const EDL_KIND: Record<string, string> = {
    entry: d.baux.edlKindEntry,
    intermediate: d.baux.edlKindIntermediate,
    exit: d.baux.edlKindExit,
  };
  const edlMeta = edlStatusMeta(d);
  const depositMeta = depositStatusMeta(d);

  const tabHref = (t: Tab) => (t === "loyer" ? `/app/baux/${l.id}` : `/app/baux/${l.id}?onglet=${t}`);
  const tabLabels: Record<Tab, string> = {
    loyer: d.baux.tabLoyer,
    contrat: d.baux.tabContrat,
    garantie: d.baux.tabGarantie,
    indexation: d.baux.tabIndexation,
    edl: d.baux.tabEdl,
    messages: d.baux.tabMessages,
  };

  return (
    <div>
      <div className="mb-2">
        <BackLink href="/app/baux" label={d.baux.backToList} backLabel={d.common.back} />
      </div>
      <PageHeader
        title={unitLabel}
        subtitle={`${leaseTenantNames(l).join(", ")} · ${fmt(d.baux.since, { date: formatDate(l.startDate, locale) })}${
          l.endDate ? ` · ${fmt(d.baux.until, { date: formatDate(l.endDate, locale) })}` : ` · ${d.baux.indefinite}`
        }`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* The property's own Location tab: the tenancy in its simple form, beside everything else of the property. */}
            <Link
              href={`/app/biens/${encodeURIComponent(property.id)}?onglet=location&lot=${encodeURIComponent(unit.id)}`}
              className="inline-flex min-h-9 items-center rounded-xl px-2 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-11"
            >
              {d.loyers.actUnit}
            </Link>
            <MetaBadge meta={leaseTypeMeta(d)[l.type]} />
            <MetaBadge meta={leaseStatusMeta(d)[l.status]} />
            {(l.status === "active" || l.status === "notice") && (
              <Link
                href={`/app/biens/depart?bail=${l.id}`}
                className={buttonClass("secondary", "sm")}
              >
                {l.departure ? d.bien.departureResume : d.modify.departure}
              </Link>
            )}
          </div>
        }
      />

      {/* The vital signs stay put; the tabs below switch the detail. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{d.baux.kpiRent}</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-ink">
            {euros(l.rentCents, locale)}
          </p>
          <p className="mt-0.5 text-xs text-ink-soft">
            {fmt(d.baux.kpiRentSub, {
              amount: euros(l.chargesCents, locale),
              regime: l.chargesRegime === "advances" ? d.baux.regimeAdvances : d.baux.regimeForfait,
            })}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{d.baux.kpiVat}</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-ink">
            {vatLine.vatRatePct > 0 ? formatPct(vatLine.vatRatePct, locale) : d.baux.vatExempt}
          </p>
          <p className="mt-0.5 truncate text-xs text-ink-soft" title={vatLine.exemptionMention ?? undefined}>
            {vatLine.vatRatePct > 0
              ? fmt(d.baux.vatAmountSub, { amount: euros(vatLine.vat, locale) })
              : d.baux.vatExemptSub}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{d.baux.kpiDeposit}</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-ink">
            {l.depositMonths} {d.common.months}
          </p>
          <p className="mt-0.5 text-xs text-ink-soft">
            {depositForms[l.depositForm]}
            {deposit ? ` · ${euros(deposit.amountCents, locale)}` : ""}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{d.baux.kpiRf}</p>
          <p className="mt-1 break-all font-display text-lg font-bold tabular-nums text-brand-800">{l.rfReference}</p>
          <p className="mt-0.5 text-xs text-ink-soft">{d.baux.kpiRfSub}</p>
        </Card>
      </div>

      <nav
        aria-label={d.baux.tabsAria}
        className="scroll-x mt-6 mb-5 flex gap-0.5 border-b border-sand-200"
      >
        {/* A change of tab replaces the history entry: "back" leaves the sheet in one move. */}
        {TABS.map((t) => (
          <Link
            key={t}
            href={tabHref(t)}
            replace
            scroll={false}
            aria-current={t === tab ? "page" : undefined}
            className={
              "tactile -mb-px inline-flex items-center whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 max-sm:min-h-11 " +
              (t === tab
                ? "border-brand-600 font-semibold text-brand-800"
                : "border-transparent font-medium text-ink-soft hover:border-sand-300 hover:text-ink")
            }
          >
            {tabLabels[t]}
          </Link>
        ))}
      </nav>

      {/* ── Loyer & paiements ── */}
      {tab === "loyer" && (
        <div className="grid grid-cols-1 items-start gap-5">
          <Panel
            title={d.baux.periodsTitle}
            action={
              <Link href={`/app/loyers?propriete=${encodeURIComponent(unit.propertyId)}&bien=${encodeURIComponent(l.unitId)}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                {d.hubs.collections}
              </Link>
            }
          >
            {l.rentChange && (
              <p className="mb-3 rounded-xl bg-sky-50 px-3.5 py-2.5 text-sm text-sky-900" data-rent-change>
                {fmt(d.baux.rentChangeLine, { rent: euros(l.rentChange.rentCents, locale), charges: euros(l.rentChange.chargesCents, locale), month: formatMonth(l.rentChange.from.slice(0, 7), locale) })}
              </p>
            )}
            {showStanding && (
              <div className="mb-4">
                <StandingBlock standing={standing} leaseId={l.id} d={d} locale={locale} />
              </div>
            )}
            <ul className="divide-y divide-sand-100">
              {periods.map((rp) => {
                // A month nothing was paid on can be set by hand; the first and last month of the tenancy, to their days.
                const share = monthShare(rp.period, l.startDate, l.endDate);
                const adjustable = !sample && rp.allocatedCents === 0 && rp.status !== "written_off" && rp.status !== "paid";
                return (
                  <li key={rp.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm" data-period={rp.id}>
                    <p className="min-w-0 flex-1 text-ink">
                      {formatMonth(rp.period, locale)}
                      {/* A month part-paid says what is left of it. */}
                      {rp.status !== "written_off" && rp.allocatedCents > 0 && rp.allocatedCents < rp.totalCents && (
                        <span className="block text-xs tabular-nums text-ink-soft">
                          {fmt(d.loyers.partialOf, { open: euros(rp.totalCents - rp.allocatedCents, locale), total: euros(rp.totalCents, locale) })}
                        </span>
                      )}
                    </p>
                    <p className="tabular-nums text-ink">{euros(rp.totalCents, locale)}</p>
                    <MetaBadge meta={rentMeta[rp.status]} />
                    {adjustable && (
                      <PeriodAdjust
                        leaseId={l.id}
                        periodId={rp.id}
                        rent={(rp.rentCents / 100).toFixed(2).replace(".", ",")}
                        charges={(rp.chargesCents / 100).toFixed(2).replace(".", ",")}
                        prorata={share ? fmt(d.baux.periodProrata, { days: share.days, total: share.daysInMonth, amount: euros(prorate(rp.rentCents, share) + prorate(rp.chargesCents, share) + rp.vatCents, locale) }) : null}
                        labels={{
                          adjust: d.baux.periodAdjust,
                          rent: d.location.rent,
                          charges: d.location.charges,
                          reason: d.baux.periodReason,
                          save: d.baux.periodSave,
                          cancel: d.common.cancel,
                          failed: d.baux.periodAdjustFailed,
                          paid: d.baux.periodPaid,
                          already: d.baux.periodAlready,
                          invalid: d.baux.periodInvalid,
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
          {/* What was received, payment by payment: the one place a mistake is corrected. */}
          <section id="paiements" className="min-w-0 scroll-mt-24">
          <Panel title={d.baux.paymentsTitle}>
            {credit > 0 && (
              <p className="mb-3 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900" data-lease-credit>
                {fmt(d.baux.creditLine, { amount: euros(credit, locale) })}
              </p>
            )}
            <PaymentsPanel
              real={!sample}
              rows={PAYMENTS.filter((p) => p.leaseId === l.id).map((p) => ({
                id: p.id,
                date: formatDate(p.receivedOn, locale),
                amount: euros(p.amountCents, locale),
                origin: p.fromBank ? d.baux.paymentFromBank : d.baux.paymentManual,
                credit: !p.cancelledOn && p.amountCents > p.allocatedCents ? fmt(d.baux.paymentUnallocated, { amount: euros(p.amountCents - p.allocatedCents, locale) }) : null,
                cancelled: p.cancelledOn ? fmt(d.baux.paymentCancelledOn, { date: formatDate(p.cancelledOn, locale) }) : null,
                note: p.note,
              }))}
              labels={{
                empty: d.baux.paymentsEmpty,
                cancel: d.baux.paymentCancel,
                cancelTitle: d.baux.paymentCancelTitle,
                cancelBody: d.baux.paymentCancelBody,
                cancelReason: d.baux.paymentCancelReason,
                cancelDo: d.baux.paymentCancelDo,
                cancelKeep: d.baux.paymentCancelKeep,
                cancelFailed: d.baux.paymentCancelFailed,
                receiptIssued: d.baux.paymentReceiptIssued,
              }}
            />
          </Panel>
          </section>
        </div>
      )}

      {/* ── Contrat & documents ── */}
      {tab === "contrat" && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <Panel title={d.baux.complianceTitle}>
            {issues.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                <svg className="h-5 w-5 shrink-0 text-emerald-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
                </svg>
                <p className="text-sm font-semibold text-emerald-800">
                  {fmt(d.baux.compliancePass, {
                    pack: l.type === "residential" ? d.baux.packResidential : d.baux.packCommercial,
                  })}
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {issues.map((i) => (
                  <li
                    key={i.code}
                    className={
                      "rounded-xl border px-4 py-3 text-sm " +
                      (i.severity === "blocking"
                        ? "border-red-200 bg-red-50 text-red-700"
                        : "border-amber-200 bg-amber-50 text-amber-800")
                    }
                  >
                    <p className="font-semibold">{leaseIssueText(d, i.code, issueVars, i.message)}</p>
                    <p className="mt-0.5 text-xs">{i.legalBasis}</p>
                  </li>
                ))}
              </ul>
            )}

            {l.type === "residential" && (
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center justify-between gap-3">
                  <span className="text-ink-soft">{d.baux.checkMentions}</span>
                  <Badge className="bg-emerald-100 text-emerald-800">{d.baux.checkMentionsOk}</Badge>
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span className="text-ink-soft">{d.baux.checkCpi}</span>
                  <Badge className="bg-emerald-100 text-emerald-800">{d.baux.checkCpiOk}</Badge>
                </li>
                {l.colocation && (
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">{d.baux.checkPacte}</span>
                    <Badge className="bg-emerald-100 text-emerald-800">{d.baux.checkPacteOk}</Badge>
                  </li>
                )}
              </ul>
            )}
          </Panel>

          <div className="flex flex-col gap-5">
            {renewal && (
              <Panel title={d.baux.commercialTitle}>
                <ul className="space-y-2.5 text-sm">
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">{d.baux.commercialRenewal}</span>
                    <span className="font-semibold tabular-nums text-ink">
                      {fmt(d.baux.commercialRenewalBefore, { date: formatDate(renewal.renewalRequestDeadline, locale) })}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">{d.baux.commercialIndemnity}</span>
                    <span className="font-semibold tabular-nums text-ink">
                      {fmt(d.baux.commercialFrom, { date: formatDate(renewal.evictionIndemnityFrom, locale) })}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">{d.baux.commercialPreemption}</span>
                    <span className="font-semibold tabular-nums text-ink">
                      {fmt(d.baux.commercialFrom, { date: formatDate(renewal.preemptionFrom, locale) })}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">{d.baux.commercialPasDePorte}</span>
                    <Badge className="bg-emerald-100 text-emerald-800">{d.baux.commercialPasDePorteVoid}</Badge>
                  </li>
                </ul>
                {l.vatOption && (
                  <div className="mt-4 rounded-xl bg-sand-50 px-4 py-3 text-xs leading-relaxed text-ink-soft">
                    <p className="font-semibold text-ink">{d.baux.vatOptionTitle}</p>
                    <p className="mt-0.5">
                      {fmt(d.baux.vatOptionBody, {
                        ref: l.vatOption.aedApprovalRef,
                        decision: formatDate(l.vatOption.decisionDate, locale),
                        effective: formatDate(l.vatOption.effectiveFrom, locale),
                        ratio: l.vatOption.tenantDeductionRatioPct,
                      })}
                    </p>
                  </div>
                )}
              </Panel>
            )}

            <Panel title={d.baux.partiesTitle}>
              {/* Everyone on the tenancy, dated; while it runs, people join and leave here, and access to the space is taken back. */}
              <LeaseParties
                leaseId={l.id}
                writable={!sample}
                live={l.status === "active" || l.status === "notice"}
                today={TODAY}
                rows={LEASE_PARTIES.filter((p) => p.leaseId === l.id)
                  .sort((a, b) => Number(a.role === "guarantor") - Number(b.role === "guarantor") || String(a.movedInOn ?? "").localeCompare(String(b.movedInOn ?? "")))
                  .map((p) => {
                    const c = contactById(p.contactId);
                    const left = p.movedOutOn !== null && p.movedOutOn <= TODAY;
                    return {
                      id: p.id,
                      contactId: c.id,
                      name: c.name,
                      href: `/app/contacts/${c.id}`,
                      email: c.email,
                      phone: c.phone,
                      roleLabel: p.role === "guarantor" ? d.baux.partyGuarantor : l.colocation ? d.baux.partyColoc : d.baux.partyTenant,
                      datesLabel: p.movedOutOn
                        ? fmt(d.baux.partyBetween, { from: p.movedInOn ? formatDate(p.movedInOn, locale) : formatDate(l.startDate, locale), to: formatDate(p.movedOutOn, locale) })
                        : fmt(d.baux.partySince, { date: formatDate(p.movedInOn ?? l.startDate, locale) }),
                      present: !left && p.movedOutOn === null,
                      portalLinked: c.portalLinked === true,
                    };
                  })}
                candidates={CONTACTS.filter((c) => !LEASE_PARTIES.some((p) => p.leaseId === l.id && p.contactId === c.id && p.movedOutOn === null))
                  .map((c) => ({ id: c.id, label: c.email ? `${c.name} · ${c.email}` : c.name }))
                  .sort((a, b) => a.label.localeCompare(b.label))}
                labels={{
                  linked: d.baux.partyLinked,
                  moveOut: d.baux.partyMoveOut,
                  moveOutOn: d.baux.partyMoveOutOn,
                  moveOutDo: d.baux.partyMoveOutDo,
                  keep: d.baux.partyKeep,
                  lastTenant: d.baux.partyLastTenant,
                  failed: d.baux.partyFailed,
                  access: d.baux.partyAccess,
                  accessBody: d.baux.partyAccessBody,
                  accessDo: d.baux.partyAccessDo,
                  add: d.baux.partyAdd,
                  addContact: d.baux.partyAddContact,
                  addRole: d.baux.partyAddRole,
                  roleTenant: d.baux.partyTenant,
                  roleGuarantor: d.baux.partyGuarantor,
                  addOn: d.baux.partyAddOn,
                  addDo: d.baux.partyAddDo,
                  pick: d.baux.partyPick,
                  already: d.baux.partyAlready,
                  invalid: d.baux.partyInvalid,
                  noCandidate: d.baux.partyNoCandidate,
                }}
              />
              <p className="mt-3 text-xs text-ink-soft">
                {property.name} · {property.address} · {fmt(d.baux.cadastralRef, { ref: property.cadastralRef })}
              </p>
            </Panel>

            {/* The tenant's own space: one invitation per party, its state read
                from the same rows the tenant's acceptance writes. */}
            {/* The anchor the setup card's "invite a tenant" step opens at (src/lib/gestion/setup.ts). */}
            <div id="espace-locataire" className="min-w-0 scroll-mt-24">
              <InvitePanel
                leaseId={l.id}
                sample={sample}
                parties={partyInvitations({ INVITES, TODAY, contactById }, l, d, locale, sample)}
                labels={inviteLabels(d)}
                stateMeta={inviteStateMeta(d)}
              />
            </div>

            <Panel
              title={d.baux.docsTitle}
              action={
                <Link href={`/app/documents?bien=${encodeURIComponent(unit.propertyId)}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                  {d.hubs.library}
                </Link>
              }
            >
              {/* The lease's own paper, produced from its rows: the contract
                  and the housing certificate the tenant asks for. */}
              <div className="mb-3 flex flex-col gap-2" data-lease-documents>
                <GenerateDocument
                  kind="lease_contract"
                  sourceId={l.id}
                  label={d.baux.docContract}
                  existing={existingOf(generatedFor("lease_contract", l.id), d, locale)}
                  writable={!sample}
                  sampleNote={sampleNote}
                  labels={docLabels}
                  backTo={docBack}
                />
                <GenerateDocument
                  kind="housing_certificate"
                  sourceId={l.id}
                  label={d.baux.docCertificate}
                  existing={existingOf(generatedFor("housing_certificate", l.id), d, locale)}
                  writable={!sample}
                  sampleNote={sampleNote}
                  labels={docLabels}
                  backTo={docBack}
                />
              </div>
              {docs.length === 0 ? (
                <p className="text-sm text-ink-soft">{d.baux.docsNone}</p>
              ) : (
                <ul className="divide-y divide-sand-100">
                  {docs.map((doc) => (
                    <li key={doc.id} className="flex items-center gap-3 py-2.5 text-sm" data-lease-document={doc.id}>
                      <div className="min-w-0 flex-1">
                        {doc.hasFile ? (
                          <a href={`/api/documents/${encodeURIComponent(doc.id)}/fichier`} className="block truncate text-ink hover:text-brand-700 hover:underline" title={doc.name}>
                            {doc.name}
                          </a>
                        ) : (
                          <p className="truncate text-ink" title={doc.name}>
                            {doc.name}
                          </p>
                        )}
                        {(doc.kind || (doc.sealed && doc.sha256)) && (
                          <p className="truncate text-xs tabular-nums text-ink-soft" title={doc.sha256 ?? undefined}>
                            {doc.kind ? kindLabels[doc.kind] ?? doc.kind : ""}
                            {doc.kind && doc.sealed && doc.sha256 ? " · " : ""}
                            {doc.sealed && doc.sha256 ? `${d.documents.fingerprint} ${shortSha(doc.sha256)}` : ""}
                          </p>
                        )}
                      </div>
                      {doc.sealed && (
                        <Badge className="bg-brand-50 text-brand-800">{d.baux.edlSealed}</Badge>
                      )}
                      <p className="shrink-0 text-xs tabular-nums text-ink-soft">
                        {formatDate(doc.createdAt, locale)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}

      {/* ── Garantie ── */}
      {tab === "garantie" && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          {!deposit ? (
            <Panel title={d.baux.tabGarantie} action={sectionLink(`/app/garanties?bien=${encodeURIComponent(unit.propertyId)}`, d.bien.seeDeposits)}>
              <p className="text-sm text-ink-soft">{d.baux.garantieNone}</p>
            </Panel>
          ) : (
            <Panel title={d.garanties.deposit} action={sectionLink(`/app/garanties?bien=${encodeURIComponent(unit.propertyId)}`, d.bien.seeDeposits)}>
              <ul className="space-y-2.5 text-sm">
                <li className="flex items-center justify-between gap-3">
                  <span className="text-ink-soft">{d.garanties.deposit}</span>
                  <span className="font-semibold tabular-nums text-ink">
                    {depositForms[deposit.form]} · {euros(deposit.amountCents, locale)}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span className="text-ink-soft">{d.baux.colStatus}</span>
                  <MetaBadge meta={depositMeta[deposit.status]} />
                </li>
                {deposit.keyHandoverOn && (
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">
                      {fmt(d.garanties.keysReturned, { date: formatDate(deposit.keyHandoverOn, locale) })}
                    </span>
                  </li>
                )}
              </ul>
              {settlement && (
                <ul className="mt-4 space-y-2.5 border-t border-sand-100 pt-4 text-sm">
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">{d.garanties.validRetentions}</span>
                    <span className="font-semibold tabular-nums text-ink">
                      {euros(settlement.totalRetained, locale)}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-ink-soft">{d.garanties.dueToTenant}</span>
                    <span className="font-semibold tabular-nums text-brand-800">
                      {euros(settlement.outstandingToTenant, locale)}
                    </span>
                  </li>
                </ul>
              )}
              <LegalNote>{d.garanties.legal}</LegalNote>
            </Panel>
          )}

          {deposit && settlement && (
            <Panel title={fmt(d.garanties.settlementTitle, { label: unitShort })}>
              <ul className="space-y-2">
                {settlement.lines.map((line) => (
                  <li key={line.id} className="rounded-xl border border-sand-200 px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 flex-1 font-semibold text-ink">{line.label}</p>
                      <p className="tabular-nums text-ink">{euros(line.amount, locale)}</p>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <p className="text-xs text-ink-soft">
                        {line.justificationDocRef
                          ? fmt(d.garanties.lineDoc, { ref: line.justificationDocRef })
                          : d.garanties.linePending}
                      </p>
                      {LINE_STATUS[line.status] && (
                        <Badge className={LINE_STATUS[line.status].color}>{LINE_STATUS[line.status].label}</Badge>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {settlementWarnings.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {settlementWarnings.map((w) => (
                    <li key={w} className="rounded-xl bg-amber-50 px-4 py-2.5 text-xs leading-relaxed text-amber-800">
                      {w}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>
      )}

      {/* ── Indexation ── */}
      {tab === "indexation" && (
        // One panel, at a reading width: the portfolio view is its section, one link away.
        <div className="max-w-3xl">
          <Panel title={d.baux.tabIndexation} action={sectionLink(`/app/indexation?bien=${encodeURIComponent(unit.propertyId)}`, d.bien.seeIndexation)}>
            {ceiling && (
              <ul className="space-y-2.5 text-sm">
                <li className="flex items-center justify-between gap-3">
                  <span className="text-ink-soft">
                    {d.baux.checkCeiling}
                    {l.colocation ? ` ${d.baux.checkCeilingColoc}` : ""}
                  </span>
                  <Badge className={ceiling.compliant ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}>
                    {ceiling.compliant
                      ? fmt(d.baux.ceilingOk, { amount: euros(ceiling.monthlyCeiling, locale) })
                      : fmt(d.baux.ceilingOver, { amount: euros(ceiling.excess, locale) })}
                  </Badge>
                </li>
              </ul>
            )}
            {l.type === "commercial" && (
              <p className="text-sm leading-relaxed text-ink-soft">
                {l.indexationClause ? d.baux.indexClauseCommercial : d.baux.indexClauseNone}
              </p>
            )}
            {capital && (
              <LegalNote>
                {fmt(d.baux.capitalLegal, {
                  total: euros(capital.revaluedTotal, locale),
                  monthly: euros(capital.monthlyRentCeiling, locale),
                  ref: capital.tableProvenance.circularRef,
                })}
                {capital.tableProvenance.status === "uncertain" && d.baux.capitalUncertain}
              </LegalNote>
            )}
            {!ceiling && l.type === "residential" && (
              <p className="text-sm text-ink-soft">{d.baux.indexNoCapital}</p>
            )}
          </Panel>
        </div>
      )}

      {/* ── EDL & entrées/sorties ── */}
      {tab === "edl" && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <Panel title={d.baux.edlTitle} action={sectionLink(`/app/edl?bien=${encodeURIComponent(unit.propertyId)}`, d.bien.seeEdl)}>
            {edls.length === 0 ? (
              <p className="text-sm text-ink-soft">{d.baux.edlNone}</p>
            ) : (
              <ul className="divide-y divide-sand-100">
                {edls.map((e) => (
                  <li key={e.id} className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-ink">{EDL_KIND[e.kind]}</p>
                      <MetaBadge meta={edlMeta[e.status]} />
                    </div>
                    <p className="mt-1 text-xs text-ink-soft">
                      {e.completedAt
                        ? fmt(d.baux.edlDone, { date: formatDate(e.completedAt, locale) })
                        : e.scheduledAt
                          ? fmt(d.baux.edlScheduled, { date: formatDate(e.scheduledAt, locale) })
                          : d.common.none}
                      {e.itemsCount > 0 &&
                        ` · ${fmt(d.baux.edlItems, { items: e.itemsCount, photos: e.photosCount })}`}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {e.hashSealed && <Badge className="bg-brand-50 text-brand-800">{d.baux.edlSealed}</Badge>}
                      {(() => {
                        const report = generatedFor("edl_report", e.id);
                        return report ? (
                          <a
                            href={`/api/documents/${encodeURIComponent(report.documentId)}/fichier`}
                            className="text-xs font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center"
                            data-edl-report={e.id}
                          >
                            {d.baux.edlReport} · {report.name}
                          </a>
                        ) : e.hashSealed && !sample ? (
                          <GenerateDocument
                            kind="edl_report"
                            sourceId={e.id}
                            label={d.baux.edlReport}
                            existing={null}
                            writable={!sample}
                            sampleNote={sampleNote}
                            labels={docLabels}
                            backTo={`/app/baux/${l.id}?onglet=edl`}
                            compact
                          />
                        ) : null;
                      })()}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {l.noticeInfo && (
            <Panel title={d.baux.moveTitle}>
              <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
                <p className="text-sm font-semibold text-orange-800">
                  {fmt(d.baux.noticeTitle, {
                    who: l.noticeInfo.direction === "tenant" ? d.baux.noticeTenant : d.baux.noticeLandlord,
                    date: formatDate(l.noticeInfo.arReceivedOn, locale),
                  })}
                </p>
                <p className="mt-0.5 text-xs text-orange-800">
                  {fmt(d.baux.noticeEarliestEnd, { date: formatDate(l.noticeInfo.earliestEnd, locale) })}
                </p>
              </div>
            </Panel>
          )}
        </div>
      )}

      {/* ── Messages du locataire ── */}
      {tab === "messages" && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <Panel
            title={d.baux.tabMessages}
            action={
              <Link href={messagesHref} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                {d.baux.msgsOpen}
              </Link>
            }
          >
            {threads.length === 0 ? (
              <p className="text-sm text-ink-soft">{d.baux.msgsNone}</p>
            ) : (
              <ul className="divide-y divide-sand-100">
                {threads.map((c) => {
                  const last = c.messages[c.messages.length - 1];
                  return (
                    <li key={c.id}>
                      {/* The whole row opens the conversation: the subject and the last word shown under it. */}
                      <Link
                        href={`/app/messages?fil=${encodeURIComponent(c.id)}`}
                        className="group -mx-2 block rounded-xl px-2 py-3 transition hover:bg-sand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                        data-thread-link={c.id}
                      >
                        <span className="flex items-center justify-between gap-3">
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink group-hover:text-brand-700">{c.subject}</span>
                          {c.unread > 0 && (
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-600 px-1.5 text-xs font-bold tabular-nums text-white">
                              {c.unread}
                            </span>
                          )}
                        </span>
                        {last && (
                          <span className="mt-0.5 block truncate text-xs text-ink-soft">
                            {fmt(d.baux.lastMessage, { from: last.kind === "system" ? d.messages.systemSender : last.from, body: last.body })}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

        </div>
      )}
    </div>
  );
}
