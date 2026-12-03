import Link from "next/link";
import InterventionSheet from "@/components/gestion/InterventionSheet";
import { dayKey } from "@/lib/portal/format";
import { decompteBalance } from "@/lib/gestion/charges";
import { documentsOf } from "@/lib/documents/of-property";
import { Badge, Card, EmptyState } from "@/components/pro/ui";
import { buttonClass } from "@/components/pro/button-class";
import { Icon } from "@/components/pro/icons";
import { CollapsiblePanel, LegalNote, MetaBadge, Panel } from "@/components/gestion/bits";
import InvitePanel from "@/components/gestion/InvitePanel";
import { inviteLabels, partyInvitations } from "@/lib/portal/owner";
import { isIntervention, isRequestOpen, requestStatusOf } from "@/lib/portal/types";
import RequestsDesk from "@/components/gestion/RequestsDesk";
import { buildRequestViews, messagesLabels } from "@/lib/gestion/request-views";
import DraftDossierActions from "@/components/gestion/DraftDossier";
import StandingBlock from "@/components/gestion/Standing";
import RentDetail from "@/components/gestion/RentDetail";
import { buildRentBook } from "@/lib/gestion/rent-book";
import { standingText } from "@/lib/gestion/standing-view";
import { dossierOf } from "@/lib/gestion/dossier";
import type { DemoData } from "@/lib/demo";
import { isLettable, occupancyOf, type PropertyCard, type UnitLine } from "@/lib/gestion/portfolio";
import type { Dict } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/config";
import {
  METER_UNITS,
  depositStatusMeta,
  edlStatusMeta,
  euros,
  eurosWhole,
  formatDate,
  formatMonth,
  formatNumber,
  rentStatusMeta,
  workOrderStatusMeta,
  chargePeriodStatusMeta,
  deadlineStatusMeta,
  ticketSeverityMeta,
  ticketStatusMeta,
  inviteStateMeta,
  requestStatusMeta,
} from "@/lib/types";
import { fmt, ordinalDay, plural } from "@/lib/i18n/config";
import {
  cpeExpiryDeadline,
  deadlineStatus,
  licenceExpiryDeadline,
  syndicMandateDeadline,
  vacancyClock,
} from "@/domain/compliance/deadlines";
import { computeCapitalInvesti, proposeResidentialAdjustment } from "@/domain/indexation/engine";
import { billDay, unpaidBills, yearResult } from "@/domain/finance/overview";
import { isTicketClosed } from "@/lib/gestion/interventions";
import BillRow from "@/components/gestion/BillRow";
import BillUpload from "@/components/gestion/BillUpload";
import HeroCreate from "@/components/gestion/HeroCreate";
import ActiveTabInView from "@/components/gestion/ActiveTabInView";
import DocumentUpload from "@/components/gestion/DocumentUpload";
import { documentClassLabels } from "@/lib/documents/class-labels";
import { recognitionConfigured } from "@/lib/documents/recognition";
import { Row, Rows as FlatRows, Section } from "@/components/gestion/Hero";

/**
 * The lenses of a property sheet, shared by three pages: a home (one lot),
 * a building (many lots, read as a whole) and one lot of a building (read
 * as a sheet of its own). A card decides the scope: `lotCard()` cuts a
 * building down to one lot, and every lookup below narrows to that lot's
 * units. Nothing is copied; a tab is a lens on the same rows.
 */

export const TABS = ["apercu", "lots", "location", "finances", "technique", "interventions", "documents", "historique"] as const;
export type Tab = (typeof TABS)[number];

export function tabLabel(d: Dict, t: Tab): string {
  return {
    apercu: d.bien.tabOverview,
    lots: d.bien.tabLots,
    location: d.bien.tabRental,
    finances: d.bien.tabFinances,
    technique: d.bien.tabTechnical,
    interventions: d.bien.tabInterventions,
    documents: d.bien.tabDocuments,
    historique: d.bien.tabHistory,
  }[t];
}

/**
 * The tab row: lenses on one object, never separate records. A change of
 * tab replaces the history entry instead of adding one: the address still
 * names the tab (a reload, a shared link land on it), and the browser's
 * back button leaves the sheet in one move instead of walking back through
 * every tab that was looked at.
 */
export function TabBar({ base, visible, tab, d }: { base: string; visible: readonly Tab[]; tab: Tab; d: Dict }) {
  const href = (t: Tab) => (t === "apercu" ? base : `${base}?onglet=${t}`);
  return (
    <div className="scroll-x relative mb-5 flex gap-1 border-b border-sand-200">
      <ActiveTabInView />
      {visible.map((t) => (
        <Link
          key={t}
          href={href(t)}
          replace
          scroll={false}
          aria-current={t === tab ? "page" : undefined}
          className={
            "shrink-0 border-b-2 px-3 py-2.5 text-sm font-semibold transition " +
            (t === tab ? "border-brand-600 text-brand-700" : "border-transparent text-ink-soft hover:text-ink")
          }
        >
          {tabLabel(d, t)}
        </Link>
      ))}
    </div>
  );
}

/** The units a card speaks for: all of the property's, or the one lot. */
export function unitIdsOf(demo: DemoData, card: PropertyCard): Set<string> {
  if (card.scope === "lot" && card.single) return new Set([card.single.unit.id]);
  return new Set(demo.UNITS.filter((u) => u.propertyId === card.property.id).map((u) => u.id));
}

/* ------------------------------ small pieces ------------------------------ */

export function Rows({ items }: { items: Array<{ k: string; v: React.ReactNode }> }) {
  return (
    <dl className="divide-y divide-sand-100">
      {items.map((r) => (
        <div key={r.k} className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
          <dt className="text-sm text-ink-soft">{r.k}</dt>
          <dd className="text-right text-sm font-semibold text-ink">{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The one thing a free lot offers, by what it holds: a dossier in
 * preparation is resumed (never doubled), a lot that had a tenant before
 * takes a new one, a lot that never had one takes its first. A lot that is
 * let offers nothing here: its tenancy has its own actions.
 */
export function LotAction({ line, demo, d, className = "" }: { line: UnitLine; demo: DemoData; d: Dict; className?: string }) {
  if (!line.vacant || !isLettable(line.unit)) return null;
  const draft = line.drafts[line.drafts.length - 1];
  const hadTenant = demo.LEASES.some((l) => l.unitId === line.unit.id && l.status === "ended");
  const href = draft
    ? `/app/biens/locataire?bail=${encodeURIComponent(draft.id)}`
    : `/app/biens/locataire?lot=${encodeURIComponent(line.unit.id)}`;
  const label = draft ? d.bien.resumeDossier : hadTenant ? d.bien.addNewTenant : d.bien.addTenant;
  return (
    <Link
      href={href}
      className={buttonClass("primary", "md", `tactile max-sm:w-full ${className}`)}
    >
      {!draft && <Icon name="plus" size={15} />}
      {label}
    </Link>
  );
}

/**
 * Dossiers in preparation on this property. They are said as such rather
 * than hidden: the lot is free, nothing is owed, and the owner can see how
 * far each one got ("3/9 étapes"), resume it at its first incomplete step,
 * activate it once it names someone and a rent, or discard it. Nothing is
 * shown when there is none.
 */
export function DraftDossiers({
  card,
  demo,
  d,
  locale,
  real,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
  real: boolean;
}) {
  // A dossier beside a running tenancy predates the one-dossier rule: it is
  // said to be obsolete, and can only be abandoned.
  const drafts = card.lots.flatMap((line) => line.drafts.map((lease) => ({ lease, unit: line.unit, obsolete: !line.vacant })));
  if (drafts.length === 0) return null;
  return (
    <Panel title={d.bien.draftDossierTitle}>
      <p className="text-sm leading-relaxed text-ink-soft">{d.bien.draftDossierBody}</p>
      <ul className="mt-3 divide-y divide-sand-100">
        {drafts.map(({ lease, unit, obsolete }) => {
          const progress = dossierOf(demo, lease);
          return (
            <li key={lease.id} className="py-3.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-ink">
                    {demo.leaseTenantNames(lease).join(", ") || d.common.none}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-soft">
                    {unit.label}
                    {" \u00b7 "}
                    {fmt(d.biens.perMonth, { amount: eurosWhole(lease.rentCents + lease.chargesCents, locale) })}
                    {" \u00b7 "}
                    {d.location.startDate} {formatDate(lease.startDate, locale)}
                  </p>
                  <p className="mt-1.5 font-display text-sm font-bold tabular-nums text-amber-800">
                    {fmt(d.bien.draftProgress, { done: progress.done, total: progress.total })}
                  </p>
                </div>
                <Badge className="bg-amber-100 text-amber-800">{d.status.lease.draft}</Badge>
              </div>
              <DraftDossierActions
                leaseId={lease.id}
                propertyId={card.property.id}
                unitId={unit.id}
                real={real}
                ready={progress.ready}
                obsolete={obsolete}
                labels={{
                  resume: d.bien.draftResume,
                  activate: d.bien.draftActivate,
                  activateIncomplete: d.bien.draftActivateIncomplete,
                  obsolete: d.bien.draftObsolete,
                  discard: d.bien.draftDiscard,
                  discardConfirm: d.bien.draftDiscardConfirm,
                  confirm: d.bien.draftConfirm,
                  cancel: d.common.cancel,
                  activateFailed: d.bien.draftActivateFailed,
                  discardBlocked: d.bien.draftDiscardBlocked,
                  failed: d.modify.failed,
                }}
              />
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** This month's rent in one line ("Loyer de août 2026 : Payé"): what the standing says under "up to date". */
export function monthLine(line: UnitLine, d: Dict, locale: Locale): string {
  if (!line.period || !line.status) return d.bien.noLedgerYet;
  return fmt(d.bien.rentOfMonth, { month: formatMonth(line.period.period, locale), status: rentStatusMeta(d)[line.status].label });
}

/* --------------------------------- tabs ---------------------------------- */

export function Overview({
  card,
  demo,
  d,
  locale,
  real,
  base,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
  real: boolean;
  /** The sheet's own address, when it is not the property's (a lot's): "see all" opens this sheet's tabs. */
  base?: string;
}) {
  const sheet = base ?? `/app/biens/${card.property.id}`;
  const p = card.property;
  const single = card.single;
  // Everyone on the lease, not the first name standing for all.
  const tenants = single?.lease
    ? single.lease.tenantContactIds.map((id) => demo.contactById(id)).filter((c) => c !== undefined)
    : [];
  // The tenancy's conversation: the thread when one was started, else a first word to it while the tenancy runs.
  const lease = single?.lease;
  const thread = lease ? demo.CONVERSATIONS.find((c) => c.scopeType === "lease" && c.scopeId === lease.id) : undefined;
  const writeHref = thread
    ? `/app/messages?fil=${encodeURIComponent(thread.id)}`
    : lease && (lease.status === "active" || lease.status === "notice")
      ? `/app/messages?fil=${encodeURIComponent(`lease:${lease.id}`)}`
      : null;
  // What is still open on the property; the closed ones are in its Interventions tab.
  const open = ticketsFor(demo, card).filter((t) => !isTicketClosed(t.status));
  const tMeta = ticketStatusMeta(d);

  // The overview keeps to what needs the owner now: the rent, the people, what is open.
  // The facts (surface, rooms, address) are in the head above; the cadastre, the energy
  // certificate and the year built in Technique; the money in Finances; the papers in Documents.
  // Each panel keeps its own height: a short one is not stretched into an empty card.
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      {single && !single.vacant ? (
        <Panel
          title={d.bien.rentStatus}
          action={
            // The payments are on this property's own Location tab, beside its lease: no need to leave it for the portfolio's list.
            <Link href={`${sheet}?onglet=location`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.bien.seePayments}
            </Link>
          }
        >
          <StandingBlock standing={single.standing!} leaseId={single.lease!.id} d={d} locale={locale} quiet={monthLine(single, d, locale)} />
        </Panel>
      ) : single ? (
        <Panel title={d.bien.rentStatus}>
          <div className="py-2 text-center">
            <p className="font-display text-base font-bold text-ink">{d.bien.vacantTitle}</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-ink-soft">{d.bien.vacantBody}</p>
            <LotAction line={single} demo={demo} d={d} className="mt-3.5" />
          </div>
        </Panel>
      ) : (
        // A building has no single tenancy to report: what its owner wants to
        // know is how the month is going across its lots.
        <Panel
          title={d.bien.rentStatus}
          action={
            <Link href={`/app/biens/${p.id}?onglet=lots`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.bien.tabLots}
            </Link>
          }
        >
          <Rows
            items={[
              ...(card.mix.paid
                ? [{ k: d.status.rent.paid, v: plural(locale, card.mix.paid, d.biens.mixPaidOne, d.biens.mixPaidMany) }]
                : []),
              ...(card.nextDue ? [{ k: d.bien.nextDue, v: formatDate(card.nextDue, locale) }] : []),
            ]}
          />
          {/* What is unpaid past its due date, lot by lot and every month together: each line opens that lot's tenancy. */}
          {card.owed.overdueCents > 0 && (
            <div className="mt-4 border-t border-sand-100 pt-3.5" data-owed-by-lot>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{d.bien.owedByLot}</p>
                <p className="font-display text-base font-bold tabular-nums text-red-800">{euros(card.owed.overdueCents, locale)}</p>
              </div>
              <ul className="mt-1 divide-y divide-sand-100">
                {card.lots
                  .filter((l) => (l.standing?.overdueCents ?? 0) > 0)
                  .sort((a, b) => b.standing!.overdueCents - a.standing!.overdueCents)
                  .map((l) => (
                    <li key={l.unit.id}>
                      <Link
                        href={`/app/biens/${p.id}/lots/${l.unit.id}?onglet=location`}
                        className="group flex min-h-12 items-center justify-between gap-3 rounded-xl px-1 py-2.5 transition hover:bg-sand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-ink">
                            {l.unit.label}
                            {l.tenantNames.length > 0 && ` \u00b7 ${l.tenantNames.join(", ")}`}
                          </span>
                          <span className="block text-xs text-ink-soft">{standingText(l.standing, d, locale).short}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="text-sm font-bold tabular-nums text-red-800">{euros(l.standing!.overdueCents, locale)}</span>
                          <Icon name="chevron-right" size={15} className="text-ink-soft/70 transition group-hover:text-brand-700" />
                        </span>
                      </Link>
                    </li>
                  ))}
              </ul>
              {/* The portfolio's view of the same rents, narrowed to this building. */}
              <p className="mt-2 text-sm">
                <Link href={`/app/loyers?propriete=${encodeURIComponent(p.id)}&vue=retard`} className="font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                  {d.loyers.actSection}
                </Link>
              </p>
            </div>
          )}
        </Panel>
      )}

      <DraftDossiers card={card} demo={demo} d={d} locale={locale} real={real} />

      {tenants.length > 0 && (
        <Panel
          title={tenants.length > 1 ? d.bien.currentTenants : d.bien.currentTenant}
          action={
            // Their conversation, one tap away (the names open their profiles).
            writeHref ? (
              <Link href={writeHref} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                {tenants.length > 1 ? d.bien.writeTenants : d.loyers.actWrite}
              </Link>
            ) : undefined
          }
        >
          <ul className="space-y-3">
            {tenants.map((tenant) => (
              <li key={tenant.id}>
                <Link href={`/app/contacts/${tenant.id}`} className="font-display text-base font-bold text-ink hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                  {tenant.name}
                </Link>
                <ul className="mt-1.5 space-y-1 text-sm text-ink-soft">
                  {/* Written to or called from here: the address and the number are links. */}
                  {tenant.email && (
                    <li>
                      <a href={`mailto:${tenant.email}`} className="inline-flex items-center gap-2 [overflow-wrap:anywhere] hover:text-brand-700 hover:underline max-sm:min-h-10">
                        <Icon name="mail" size={14} className="shrink-0" /> {tenant.email}
                      </a>
                    </li>
                  )}
                  {tenant.phone && (
                    <li>
                      <a href={`tel:${tenant.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-2 hover:text-brand-700 hover:underline max-sm:min-h-10">
                        <Icon name="phone" size={14} className="shrink-0" /> {tenant.phone}
                      </a>
                    </li>
                  )}
                </ul>
              </li>
            ))}
          </ul>
          {single!.lease!.endDate && (
            <p className="mt-3 flex items-center gap-2 border-t border-sand-100 pt-3 text-sm text-ink-soft">
              <Icon name="contract" size={14} />
              {fmt(d.bien.leaseEnds, { date: formatDate(single!.lease!.endDate, locale) })}
            </p>
          )}
        </Panel>
      )}

      {open.length > 0 && (
        <Panel
          title={d.bien.openInterventions}
          action={
            <Link href={`${sheet}?onglet=interventions`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.bien.seeAll}
            </Link>
          }
        >
          <ul className="divide-y divide-sand-100">
            {open.slice(0, 3).map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{t.title}</span>
                  <span className="block text-xs text-ink-soft">{formatDate(t.createdAt, locale)}</span>
                </span>
                <MetaBadge meta={tMeta[t.status]} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

/**
 * The property's money: the year so far (rent received, other receipts, expenses, the result),
 * the bills still to pay and the year's settled ones, with a bill entered or paid on the spot.
 * Finances' own engines (`yearResult`, `unpaidBills`) and rows (`BillRow`) on this property's
 * own records, so the figures are the ones Finances shows once filtered to it, and a bill paid
 * here is paid there. Finances keeps what a portfolio needs: the months, the categories, the
 * comparisons between properties and the books ("Voir dans Finances").
 */
export function PropertyFinances({ card, demo, d, locale, real, base }: { card: PropertyCard; demo: DemoData; d: Dict; locale: Locale; real: boolean; base?: string }) {
  const units = unitIdsOf(demo, card);
  const lot = card.scope === "lot" ? (card.single?.unit ?? null) : null;
  const leaseIds = new Set(demo.LEASES.filter((l) => units.has(l.unitId)).map((l) => l.id));
  const periods = demo.RENT_PERIODS.filter((rp) => leaseIds.has(rp.leaseId));
  // A lot's own bills on a lot's sheet; the whole property's on the property's.
  const bills = demo.BILLS.filter((b) => (lot ? b.unitId !== null && units.has(b.unitId) : b.propertyId === card.property.id));
  const today = demo.TODAY;
  const year = today.slice(0, 4);
  const r = yearResult(periods, bills, year, today.slice(0, 7));
  const toPay = unpaidBills(bills, today);
  const toPayCents = toPay.reduce((a, b) => a + b.amountCents, 0);
  // The year's settled operations, newest first; what is still to pay is listed once, above.
  const settled = bills.filter((b) => billDay(b).slice(0, 4) === year && !(b.direction === "expense" && b.paidOn === null)).sort((a, b) => billDay(b).localeCompare(billDay(a)));
  const SHOWN = 5;
  const href = `/app/finance?bien=${encodeURIComponent(card.property.id)}`;
  const seeLabel = lot ? fmt(d.bien.financeSeeProperty, { property: card.property.name }) : d.bien.financeSee;
  const suppliers = demo.CONTACTS.filter((c) => c.roles.some((role) => role === "artisan" || role === "supplier" || role === "syndic")).map((c) => ({ id: c.id, name: c.name }));
  const unitOptions = demo.UNITS.filter((u) => u.propertyId === card.property.id).map((u) => ({ id: u.id, label: u.label }));
  const sampleNote = real ? null : fmt(d.shell.sampleBanner, { cabinet: demo.ORG.shortName });
  // The service-charge statements of its lots' tenancies (ended ones too), the newest year first: what Charges locatives lists for it.
  const endedOnLots = new Set(demo.ENDED_LEASES.filter((l) => l.unitId !== undefined && units.has(l.unitId)).map((l) => l.id));
  const statements = demo.CHARGE_PERIODS.filter((cp) => leaseIds.has(cp.leaseId) || endedOnLots.has(cp.leaseId)).sort((a, b) => b.year - a.year);
  const statementMeta = chargePeriodStatusMeta(d);
  const statementUnit = (leaseId: string) => {
    const live = demo.LEASES.find((l) => l.id === leaseId);
    return live ? (demo.UNITS.find((u) => u.id === live.unitId)?.label ?? "") : (demo.ENDED_LEASES.find((l) => l.id === leaseId)?.label ?? "");
  };
  const nothing = r.rentCents === 0 && r.otherIncomeCents === 0 && r.expenseCents === 0 && toPay.length === 0 && settled.length === 0 && statements.length === 0;
  const add = (
    <BillUpload
      d={d}
      inbox={demo.ORG.billInbox}
      suppliers={suppliers}
      unitOptions={unitOptions}
      ocr={null}
      writable={real}
      sampleNote={sampleNote}
      property={{ id: card.property.id, name: card.property.name }}
      defaultUnitId={lot?.id ?? ""}
      returnTo={`${base ?? `/app/biens/${card.property.id}`}?onglet=finances`}
    />
  );
  if (nothing) {
    return (
      <div className="space-y-4" data-property-finances>
        <EmptyState icon="euro" title={fmt(d.bien.financeTitle, { year })} body={d.bien.financeNone} />
        <div className="flex justify-center">{add}</div>
      </div>
    );
  }
  return (
    <div className="space-y-7" data-property-finances>
      <Panel
        title={fmt(d.bien.financeTitle, { year })}
        action={
          <Link href={href} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
            {seeLabel}
          </Link>
        }
      >
        <Rows
          items={[
            { k: d.bien.financeRent, v: euros(r.rentCents, locale) },
            ...(r.otherIncomeCents > 0 ? [{ k: d.bien.financeOther, v: euros(r.otherIncomeCents, locale) }] : []),
            { k: d.bien.financeExpenses, v: euros(r.expenseCents, locale) },
            {
              k: d.bien.financeResult,
              v: <span className={`font-display text-base font-bold tabular-nums ${r.resultCents < 0 ? "text-red-700" : "text-emerald-700"}`}>{euros(r.resultCents, locale)}</span>,
            },
          ]}
        />
      </Panel>

      <Section
        title={toPay.length > 0 ? `${d.finance.toPay} · ${euros(toPayCents, locale)}` : d.finance.toPay}
        action={add}
      >
        {toPay.length === 0 ? (
          <p className="px-1 text-sm text-ink-soft">{d.finance.toPayNone}</p>
        ) : (
          <FlatRows>
            {toPay.map((b) => (
              <BillRow key={b.id} bill={b} today={today} locale={locale} d={d} writable={real} />
            ))}
          </FlatRows>
        )}
      </Section>

      {statements.length > 0 && (
        <Section
          title={d.hubs.statements}
          action={
            <Link href={`/app/charges?bien=${encodeURIComponent(card.property.id)}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.bien.seeStatements}
            </Link>
          }
        >
          <FlatRows>
            {statements.map((cp) => {
              const due = decompteBalance(cp.actualCents, cp.advancesBilledCents);
              return (
                <Row
                  key={cp.id}
                  href={`/app/charges?periode=${encodeURIComponent(cp.id)}&bien=${encodeURIComponent(card.property.id)}`}
                  icon="documents"
                  title={fmt(d.charges.decompteTitle, { year: cp.year, unit: statementUnit(cp.leaseId) })}
                  sub={statementMeta[cp.status].label}
                  right={`${due > 0 ? "+" : due < 0 ? "−" : ""} ${euros(Math.abs(due), locale)}`.trim()}
                  rightTone={due > 0 ? "late" : due < 0 ? "in" : "plain"}
                />
              );
            })}
          </FlatRows>
        </Section>
      )}

      {settled.length > 0 && (
        <Section
          title={fmt(d.bien.financeSettled, { year })}
          action={
            settled.length > SHOWN ? (
              <Link href={`${href}&vue=charges`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                {seeLabel}
              </Link>
            ) : undefined
          }
        >
          <FlatRows>
            {settled.slice(0, SHOWN).map((b) => (
              <BillRow key={b.id} bill={b} today={today} locale={locale} d={d} writable={real} />
            ))}
          </FlatRows>
        </Section>
      )}
    </div>
  );
}

/** A summary's way to its full section of the lease, in Baux. */
function SectionLink({ href, label }: { href: string; label: string }) {
  return (
    <p className="mt-3 text-sm">
      <Link href={href} className="font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
        {label}
      </Link>
    </p>
  );
}

export function Rental({
  card,
  demo,
  d,
  locale,
  real,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
  real: boolean;
}) {
  const live = card.lots.filter((l) => !l.vacant);
  if (live.length === 0) {
    const first = card.lots[0];
    return (
      <div className="space-y-5">
        <EmptyState
          icon="key"
          title={d.bien.vacantTitle}
          body={d.bien.vacantBody}
          action={first ? <LotAction line={first} demo={demo} d={d} /> : undefined}
        />
        <DraftDossiers card={card} demo={demo} d={d} locale={locale} real={real} />
      </div>
    );
  }
  const depMeta = depositStatusMeta(d);
  const edlMeta = edlStatusMeta(d);
  const books = buildRentBook(demo);
  /** This tab's own address, for the papers' controls. */
  const sheetHref = (line: UnitLine) => (card.scope === "lot" ? `/app/biens/${card.property.id}/lots/${line.unit.id}?onglet=location` : `/app/biens/${card.property.id}?onglet=location`);
  /** Loyers, filtered to this property, the lot chosen. */
  const loyersHref = (line: UnitLine) => `/app/loyers?propriete=${encodeURIComponent(card.property.id)}&bien=${encodeURIComponent(line.unit.id)}`;

  return (
    <div className="space-y-5">
      {live.map((line) => {
        const lease = line.lease!;
        const book = books.find((b) => b.key === line.unit.id && b.lease.id === lease.id) ?? null;
        const deposit = demo.DEPOSITS.find((x) => x.leaseId === lease.id) ?? null;
        const edls = demo.EDLS.filter((e) => e.leaseId === lease.id);
        const policies = demo.INSURANCES.filter((i) => i.leaseId === lease.id);
        const payers = demo.IBAN_BINDINGS.filter((b) => b.leaseId === lease.id);

        // The indexation engine already knows everything it needs; the owner
        // should not have to go and ask a separate screen.
        const capital = computeCapitalInvesti(lease.capitalComponents, demo.TODAY);
        const proposal =
          lease.type === "residential" && lease.capitalComponents.length > 0
            ? proposeResidentialAdjustment({
                currentMonthlyRent: lease.rentCents,
                lastAdjustmentDate: lease.lastAdjustmentOn,
                leaseStartDate: lease.startDate,
                proposedDate: demo.TODAY,
                capital,
              })
            : null;

        return (
          <section key={lease.id} className="space-y-5">
            <Panel
              title={fmt(d.bien.rentalOf, { unit: line.unit.label })}
              action={
                <Link href={`/app/baux/${lease.id}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                  {d.bien.openRental}
                </Link>
              }
            >
              {/* The rent, as Loyers shows it: the same history, the same figures and the same
                  actions (payment, reminders, papers), so nothing routine needs another screen. */}
              {book ? (
                <RentDetail
                  mode="embedded"
                  book={book}
                  demo={demo}
                  d={d}
                  locale={locale}
                  sample={!real}
                  opened={null}
                  listHref={loyersHref(line)}
                  backTo={sheetHref(line)}
                  sectionHref={loyersHref(line)}
                />
              ) : (
                <p className="text-sm text-ink-soft">{d.bien.noLedgerYet}</p>
              )}
              <div className="mt-5 border-t border-sand-100 pt-3">
                {/* What the figures above do not already say: who, the day it is due, the reference a transfer carries. */}
                <Rows
                  items={[
                    { k: d.bien.tenant, v: line.tenantNames.join(", ") },
                    { k: d.bien.dueDay, v: fmt(d.bien.dueDayValue, { n: ordinalDay(locale, lease.paymentDay) }) },
                    { k: d.bien.reference, v: lease.rfReference || d.common.none },
                  ]}
                />
              </div>
              <p className="mt-2 text-sm">
                <Link href={`/app/baux/${lease.id}?onglet=loyer`} className="font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                  {d.baux.paymentsTitle}
                </Link>
              </p>
              {/* Every running tenancy ends the same way: through the guided
                  departure, resumable where it stands. */}
              <div className="mt-5 flex flex-col gap-2.5 border-t border-sand-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm tabular-nums text-ink-soft">
                  {lease.status === "notice" && lease.endDate
                    ? fmt(d.bien.departurePlanned, { date: formatDate(lease.endDate, locale) })
                    : lease.departure
                      ? fmt(d.bien.departureInProgress, { done: Math.max(0, lease.departure.step - 1), total: 7 })
                      : ""}
                </p>
                <Link
                  href={`/app/biens/depart?bail=${lease.id}`}
                  className={buttonClass("secondary", "sm")}
                >
                  {lease.status === "notice" && lease.endDate ? d.bien.departureChange : lease.departure ? d.bien.departureResume : d.modify.departure}
                </Link>
              </div>
              <InvitePanel
                compact
                leaseId={lease.id}
                sample={!real}
                parties={partyInvitations(demo, lease, d, locale, !real)}
                labels={inviteLabels(d)}
                stateMeta={inviteStateMeta(d)}
              />
            </Panel>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <CollapsiblePanel title={d.bien.payerAccounts}>
                {payers.length === 0 ? (
                  <p className="text-sm text-ink-soft">{d.bien.noPayer}</p>
                ) : (
                  <ul className="space-y-1.5">
                    {payers.map((b) => (
                      <li key={b.payerIban} className="font-mono text-sm tabular-nums text-ink">
                        {b.payerIban}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2.5 text-xs leading-relaxed text-ink-soft">{d.bien.payerHint}</p>
              </CollapsiblePanel>

              <CollapsiblePanel title={d.hubs.deposits}>
                {deposit ? (
                  <Rows
                    items={[
                      { k: d.bien.depositAmount, v: euros(deposit.amountCents, locale) },
                      { k: d.bien.depositForm, v: d.status.depositForm[deposit.form] },
                      { k: d.bien.depositState, v: <MetaBadge meta={depMeta[deposit.status]} /> },
                    ]}
                  />
                ) : (
                  <p className="text-sm text-ink-soft">{d.bien.noDeposit}</p>
                )}
                <SectionLink href={`/app/baux/${lease.id}?onglet=garantie`} label={d.bien.openRental} />
              </CollapsiblePanel>

              <CollapsiblePanel title={d.hubs.indexation}>
                {proposal ? (
                  proposal.allowed ? (
                    <div className="rounded-xl bg-amber-50 p-3.5">
                      <p className="font-display text-sm font-bold text-ink">
                        {fmt(d.bien.indexationPossible, { tenant: line.tenantNames.join(", ") })}
                      </p>
                      <p className="mt-1 text-sm tabular-nums text-ink-soft">
                        {fmt(d.bien.indexationFromTo, {
                          from: euros(proposal.currentMonthlyRent, locale),
                          to: euros(proposal.proposedMonthlyRent, locale),
                        })}
                      </p>
                      <Link
                        href={`/app/baux/${lease.id}?onglet=indexation`}
                        className="mt-2 inline-block text-sm font-semibold text-brand-700 hover:underline"
                      >
                        {d.bien.indexationReview}
                      </Link>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-soft">
                      {proposal.nextAllowedDate
                        ? fmt(d.indexation.decisionLocked, {
                            date: formatDate(proposal.nextAllowedDate, locale),
                          })
                        : d.bien.indexationNone}
                    </p>
                  )
                ) : (
                  <p className="text-sm text-ink-soft">{d.bien.indexationNone}</p>
                )}
                {!proposal?.allowed && <SectionLink href={`/app/baux/${lease.id}?onglet=indexation`} label={d.bien.openRental} />}
              </CollapsiblePanel>

              <CollapsiblePanel title={d.hubs.edl}>
                {edls.length === 0 ? (
                  <p className="text-sm text-ink-soft">{d.bien.noEdl}</p>
                ) : (
                  <ul className="divide-y divide-sand-100">
                    {edls.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                        <span className="text-sm text-ink">
                          {e.kind === "entry"
                            ? d.baux.edlKindEntry
                            : e.kind === "exit"
                              ? d.baux.edlKindExit
                              : d.baux.edlKindIntermediate}
                        </span>
                        <MetaBadge meta={edlMeta[e.status]} />
                      </li>
                    ))}
                  </ul>
                )}
                <SectionLink href={`/app/baux/${lease.id}?onglet=edl`} label={d.bien.openRental} />
              </CollapsiblePanel>

              {policies.length > 0 && (
                <CollapsiblePanel title={d.hubs.assurances}>
                  <ul className="divide-y divide-sand-100">
                    {policies.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-ink">{i.provider}</span>
                          <span className="block text-xs text-ink-soft">{d.status.insuranceKind[i.kind]}</span>
                        </span>
                        <span className="text-sm tabular-nums text-ink-soft">
                          {i.expiresOn ? formatDate(i.expiresOn, locale) : d.common.none}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CollapsiblePanel>
              )}
            </div>
          </section>
        );
      })}
      <DraftDossiers card={card} demo={demo} d={d} locale={locale} real={real} />
      <LegalNote>{d.bien.rentalLegal}</LegalNote>
    </div>
  );
}

export function Technical({
  card,
  demo,
  d,
  locale,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
}) {
  const p = card.property;
  const meters = demo.METERS.filter(
    (m) => m.propertyId === p.id && (card.scope === "property" || m.unitId === null || m.unitId === card.single?.unit.id),
  );
  const policies = demo.INSURANCES.filter((i) => i.propertyId === p.id);
  // A certificate whose issue date was never recorded has no expiry to compute.
  const cpe = p.cpeIssuedOn ? cpeExpiryDeadline(p.name, p.cpeIssuedOn) : null;
  const cpeState = cpe ? deadlineStatus(cpe, demo.TODAY) : null;
  const syndic = p.syndicMandateStart ? syndicMandateDeadline(p.syndicName ?? "", p.syndicMandateStart) : null;
  const unitLabel = (id: string | null) =>
    id ? demo.UNITS.find((u) => u.id === id)?.label ?? d.biens.metersCommon : d.biens.metersCommon;
  // A policy's expiry in words, by the rule Assurances reads it with.
  const expiryMeta = deadlineStatusMeta(d);
  // Who owns it, each a way to their contact sheet.
  const owners = p.ownerContactIds.map((id) => demo.CONTACTS.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => Boolean(c));
  const sectionLink = (href: string, label: string) => (
    <Link href={href} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
      {label}
    </Link>
  );

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Panel
        title={d.bien.energyTitle}
        action={
          // Every legal date of this property (certificate, syndic, assemblies, declarations) in one calendar, narrowed to it.
          <Link href={`/app/conformite?bien=${encodeURIComponent(p.id)}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
            {d.bien.seeDeadlines}
          </Link>
        }
      >
        <Rows
          items={[
            {
              k: d.biens.cpeRow,
              v: p.energyClass && !cpe ? (
                <Badge className="bg-amber-100 text-amber-800">{fmt(d.biens.cpeBadgeUndated, { cls: p.energyClass })}</Badge>
              ) : p.energyClass && cpe ? (
                <Badge
                  className={
                    cpeState === "overdue"
                      ? "bg-red-100 text-red-700"
                      : cpeState === "due_soon"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-800"
                  }
                >
                  {fmt(d.biens.cpeBadge, { cls: p.energyClass, date: formatDate(cpe.dueAt, locale) })}
                </Badge>
              ) : (
                d.biens.cpeMissing
              ),
            },
            {
              k: d.biens.smokeRow,
              v: p.smokeDetectorsConfirmed ? d.biens.smokeOk : d.biens.smokeKo,
            },
            ...(p.constructionYear ? [{ k: d.biens.construction, v: String(p.constructionYear) }] : []),
            ...(p.completionDate
              ? [{ k: d.biens.completion, v: formatDate(p.completionDate, locale) }]
              : []),
          ]}
        />
      </Panel>

      <Panel title={d.biens.metersTitle} action={sectionLink(`/app/compteurs?bien=${encodeURIComponent(p.id)}`, d.bien.seeMeters)}>
        {meters.length === 0 ? (
          <p className="text-sm text-ink-soft">{d.biens.metersNone}</p>
        ) : (
          <ul className="divide-y divide-sand-100">
            {meters.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">
                    {d.status.meter[m.kind]} · {unitLabel(m.unitId)}
                  </span>
                  <span className="block truncate text-xs text-ink-soft">{m.serial}</span>
                </span>
                {m.lastReading ? (
                  <span className="shrink-0 text-right text-sm tabular-nums text-ink-soft">
                    {formatNumber(m.lastReading.value, locale)} {METER_UNITS[m.kind]}
                    <span className="block text-xs">{formatDate(m.lastReading.date, locale)}</span>
                  </span>
                ) : (
                  <span className="shrink-0 text-sm text-ink-soft">{d.compteurs.toRead}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={d.hubs.assurances} action={sectionLink(`/app/assurances?bien=${encodeURIComponent(p.id)}`, d.bien.seeInsurance)}>
        {policies.length === 0 ? (
          <p className="text-sm text-ink-soft">{d.bien.noInsurance}</p>
        ) : (
          <ul className="divide-y divide-sand-100">
            {policies.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">{i.provider}</span>
                  <span className="block truncate text-xs text-ink-soft">
                    {d.status.insuranceKind[i.kind]}
                    {i.policyNumber ? ` · ${i.policyNumber}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right text-sm tabular-nums text-ink-soft">
                  {i.premiumCents > 0 ? euros(i.premiumCents, locale) : ""}
                  {i.expiresOn && (
                    <span className="mt-0.5 flex items-center justify-end gap-1.5 text-xs">
                      {formatDate(i.expiresOn, locale)}
                      <MetaBadge meta={expiryMeta[deadlineStatus(licenceExpiryDeadline(i.provider, i.expiresOn, i.policyNumber), demo.TODAY)]} />
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={d.bien.cadastreTitle}>
        <Rows
          items={[
            { k: d.biens.type, v: p.type || d.common.none },
            {
              k: d.bien.owners,
              v:
                owners.length === 0
                  ? d.common.none
                  : owners.map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && ", "}
                        <Link href={`/app/contacts/${encodeURIComponent(c.id)}`} className="text-brand-700 hover:underline">
                          {c.name}
                        </Link>
                      </span>
                    )),
            },
            { k: d.bien.cadastral, v: p.cadastralRef || d.common.none },
            { k: d.bien.commune, v: p.commune || d.common.none },
            { k: d.biens.copro, v: p.isCopropriete ? d.common.yes : d.common.none },
            ...(p.syndicName ? [{ k: d.biens.syndic, v: p.syndicName }] : []),
            ...(syndic
              ? [{ k: d.biens.mandateEnd, v: formatDate(syndic.dueAt, locale) }]
              : []),
          ]}
        />
        {p.isCopropriete && <LegalNote>{d.biens.coproLegal}</LegalNote>}
      </Panel>
    </div>
  );
}

export function Interventions({
  card,
  demo,
  d,
  locale,
  real = false,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
  real?: boolean;
}) {
  const tickets = ticketsFor(demo, card);
  const sMeta = ticketStatusMeta(d);
  const vMeta = ticketSeverityMeta(d);
  // Each opens on the same sheet as in Interventions: the work order, its artisan, its date, its closing.
  const woMeta = workOrderStatusMeta(d);
  const artisans = demo.CONTACTS.filter((c) => c.roles.includes("artisan")).map((c) => ({ id: c.id, name: c.name }));
  const sheetLabels = { ...d.interventions, close: d.common.close, datePlaceholder: d.loyers.datePlaceholder };
  const sampleNote = real ? null : fmt(d.shell.sampleBanner, { cabinet: demo.ORG.shortName });
  // Asked for here, an intervention is this property's: on this lot, or on one of the building's.
  const lot = card.single?.unit.id;
  const add = (
    <HeroCreate
      kind="ticket"
      unitId={lot}
      propertyId={card.property.id}
      className="ui-button inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
    >
      <Icon name="plus" size={16} />
      {d.interventions.add}
    </HeroCreate>
  );
  // A tenant's request on one of its lots that still waits for a decision: decided here, on the
  // same desk and with the same actions as in Interventions; once settled it lives there and in
  // its conversation, so the tab stays a list of work.
  const unitIds = unitIdsOf(demo, card);
  const waiting = demo.TICKETS.filter((t) => unitIds.has(t.unitId) && !isIntervention(t) && isRequestOpen(requestStatusOf(t.status)));
  const desk =
    waiting.length > 0 ? (
      <RequestsDesk
        requests={buildRequestViews(demo, d, locale, waiting)}
        statusMeta={requestStatusMeta(d)}
        labels={messagesLabels(d)}
        title={d.interventions.requestsTitle}
        lead={d.interventions.requestsLead}
        writable={real}
        sampleNote={sampleNote}
      />
    ) : null;
  if (tickets.length === 0) {
    const empty = <EmptyState icon="tasks" title={d.bien.noInterventionsTitle} body={d.bien.noInterventionsBody} action={add} />;
    return desk ? (
      <div>
        {desk}
        {empty}
      </div>
    ) : (
      empty
    );
  }
  return (
    <div>
      {desk}
      <Panel
        title={d.hubs.interventions}
        action={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {/* The section, narrowed to this property: priorities, costs and deadlines across its lots. */}
            <Link href={`/app/interventions?bien=${encodeURIComponent(card.property.id)}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.bien.allInterventions}
            </Link>
            {add}
          </div>
        }
      >
        <ul className="divide-y divide-sand-100">
          {tickets.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{t.title}</span>
                <span className="block text-xs text-ink-soft">
                  {t.ref} · {formatDate(t.createdAt, locale)}
                </span>
              </span>
              <MetaBadge meta={vMeta[t.severity]} />
              <MetaBadge meta={sMeta[t.status]} />
              <InterventionSheet
                ticket={{ id: t.id, ref: t.ref, title: t.title, unitLabel: t.unitLabel, closed: isTicketClosed(t.status), workOrder: t.workOrder, waiting: t.status === "pending_tenant", dueOn: t.slaDueAt ? dayKey(t.slaDueAt) : null }}
                ticketMeta={sMeta[t.status]}
                workOrderMeta={t.workOrder ? woMeta[t.workOrder.status] : null}
                artisans={artisans}
                todayISO={demo.TODAY}
                locale={locale}
                writable={real}
                sampleNote={sampleNote}
                labels={sheetLabels}
              />
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

export function Documents({
  card,
  demo,
  d,
  locale,
  real = false,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
  real?: boolean;
}) {
  const docs = documentsFor(demo, card);
  // Added here, a piece is this property's: a lot's goes on its tenancy in force (its tenants may then read it), the rest on the property.
  const lease = card.scope === "lot" ? card.single?.lease : undefined;
  const cls = documentClassLabels(d);
  const add = (
    <DocumentUpload
      classes={Object.keys(cls).map((value) => ({ value, label: cls[value] }))}
      properties={demo.PROPERTIES.map((p) => ({ id: p.id, label: p.name }))}
      leases={demo.LEASES.filter((l) => l.status !== "draft").map((l) => ({ id: l.id, label: [demo.leaseUnitLabel(l), demo.leaseTenantNames(l).filter(Boolean).join(", ")].filter(Boolean).join(" · ") }))}
      writable={real}
      sampleNote={real ? null : fmt(d.shell.sampleBanner, { cabinet: demo.ORG.shortName })}
      labels={{ ...d.documents, close: d.common.close }}
      recognition={recognitionConfigured()}
      locale={locale}
      defaultRelated={lease ? `lease:${lease.id}` : `property:${card.property.id}`}
    />
  );
  if (docs.length === 0) {
    return <EmptyState icon="documents" title={d.bien.noDocumentsTitle} body={d.bien.noDocumentsBody} action={add} />;
  }
  return (
    <Panel
      title={d.hubs.library}
      action={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* The register narrowed to this property: the same pieces, searched and filed by class. */}
          <Link href={`/app/documents?bien=${encodeURIComponent(card.property.id)}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
            {d.bien.allDocuments}
          </Link>
          {add}
        </div>
      }
    >
      <ul className="divide-y divide-sand-100">
        {docs.map((doc) => (
          <li key={doc.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3 first:pt-0 last:pb-0">
            <Icon name="documents" size={16} className="shrink-0 text-ink-soft" />
            <span className="min-w-0 flex-1">
              {/* The name opens the file, as in the register. */}
              {doc.hasFile ? (
                <a href={`/api/documents/${encodeURIComponent(doc.id)}/fichier`} className="block truncate text-sm font-semibold text-brand-700 hover:underline" data-document-file={doc.id}>
                  {doc.name}
                </a>
              ) : (
                <span className="block truncate text-sm font-semibold text-ink">{doc.name}</span>
              )}
              <span className="block truncate text-xs text-ink-soft">
                {[doc.relatedLabel, formatDate(doc.createdAt, locale)].filter(Boolean).join(" · ")}
              </span>
            </span>
            {doc.sealed && <Badge className="bg-sand-100 text-ink-soft">{d.documents.sealedAria}</Badge>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function History({
  card,
  demo,
  d,
  locale,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
}) {
  // The property's memory. Every tenancy it has ever had, numbered in the
  // order they began and shown newest first, each one whole: its own tenant,
  // its own rent, its own payments, its own inventory. Two tenancies are
  // never merged into one story, which is the point of numbering them.
  const unitIds = unitIdsOf(demo, card);
  const rentals = demo.LEASES.filter((l) => unitIds.has(l.unitId) && l.status !== "draft")
    .slice()
    .sort((a, b) => (a.startDate < b.startDate ? -1 : 1))
    .map((lease, i) => {
      const periods = demo.RENT_PERIODS.filter((rp) => rp.leaseId === lease.id);
      const received = periods.reduce((a, rp) => a + rp.allocatedCents, 0);
      const open = periods.reduce((a, rp) => a + Math.max(0, rp.totalCents - rp.allocatedCents), 0);
      return {
        lease,
        number: i + 1,
        unitLabel: demo.UNITS.find((u) => u.id === lease.unitId)?.label ?? "",
        tenants: demo.leaseTenantNames(lease).join(", "),
        periods: periods.length,
        received,
        open,
        deposit: demo.DEPOSITS.find((x) => x.leaseId === lease.id) ?? null,
        edls: demo.EDLS.filter((e) => e.leaseId === lease.id).length,
        live: lease.status === "active" || lease.status === "notice",
      };
    })
    .reverse();

  const vacancies = card.lots
    .filter((l) => l.vacant && l.unit.vacantSince)
    .map((l) => ({ unit: l.unit, clock: vacancyClock(l.unit.label, l.unit.vacantSince!, demo.TODAY) }));

  if (rentals.length === 0 && vacancies.length === 0) {
    return <EmptyState icon="clock" title={d.bien.noHistoryTitle} body={d.bien.noHistoryBody} />;
  }

  return (
    <div className="space-y-5">
      {vacancies.length > 0 && (
        <Panel title={d.bien.vacancyTitle}>
          <ul className="divide-y divide-sand-100">
            {vacancies.map((v) => (
              <li key={v.unit.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="text-sm font-semibold text-ink">{v.unit.label}</span>
                <span className="text-sm text-ink-soft">
                  {fmt(d.biens.unitVacantSince, {
                    date: formatDate(v.unit.vacantSince!, locale),
                    months: v.clock.monthsVacant,
                  })}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {rentals.length > 0 && (
        <Panel
          title={d.bien.rentalsTitle}
          action={
            <Link href={`/app/baux?bien=${encodeURIComponent(card.property.id)}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.bien.openRental}
            </Link>
          }
        >
          <ul className="space-y-3">
            {rentals.map((r) => (
              <li
                key={r.lease.id}
                className={
                  "rounded-xl border p-4 " +
                  (r.live ? "border-brand-100 bg-brand-50/40" : "border-sand-200 bg-white")
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-ink">
                      {fmt(d.bien.rentalNumber, { n: r.number })}{" \u00b7 "}{r.tenants || d.common.none}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {r.unitLabel}{" \u00b7 "}{formatDate(r.lease.startDate, locale)}
                      {r.lease.endDate ? ` \u00b7 ${formatDate(r.lease.endDate, locale)}` : ""}
                    </p>
                  </div>
                  <Badge className={r.live ? "bg-emerald-100 text-emerald-800" : "bg-sand-100 text-ink-soft"}>
                    {r.live ? d.bien.rentalLive : d.bien.rentalClosed}
                  </Badge>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
                  {[
                    { k: d.bien.monthlyTotal, v: euros(r.lease.rentCents + r.lease.chargesCents, locale) },
                    { k: d.bien.periodsCount, v: String(r.periods) },
                    { k: d.bien.received, v: euros(r.received, locale) },
                    ...(r.open > 0 ? [{ k: d.bien.stillOpen, v: euros(r.open, locale) }] : []),
                    ...(r.edls > 0 ? [{ k: d.hubs.edl, v: String(r.edls) }] : []),
                  ].map((x) => (
                    <div key={x.k}>
                      <dt className="text-xs uppercase tracking-wide text-ink-soft">{x.k}</dt>
                      <dd className="text-sm font-semibold tabular-nums text-ink">{x.v}</dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <Link href={`/app/baux/${r.lease.id}`} className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
                    {r.live ? d.bien.openRental : d.bien.consult}
                  </Link>
                  {!r.live && (
                    <Link
                      href={`/app/baux/${r.lease.id}?onglet=contrat`}
                      className="text-sm font-semibold text-ink-soft hover:text-ink hover:underline"
                    >
                      {d.bien.correct}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <LegalNote>{d.bien.historyLegal}</LegalNote>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------ shared lookups ---------------------------- */

/** The interventions of the card's lots: a tenant request joins them once the owner opens one on it. */
export function ticketsFor(demo: DemoData, card: PropertyCard) {
  const unitIds = unitIdsOf(demo, card);
  return demo.TICKETS.filter((t) => unitIds.has(t.unitId) && isIntervention(t))
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** The card's pieces: the property's own (on a building or a single let), its lots', their tenancies' and interventions'. */
export function documentsFor(demo: DemoData, card: PropertyCard) {
  return documentsOf(demo, { propertyId: card.scope === "lot" ? null : card.property.id, unitIds: unitIdsOf(demo, card) });
}

export function OccupancyPill({ card, d }: { card: PropertyCard; d: Dict }) {
  const state = occupancyOf(card);
  if (state === "occupied") return <Badge className="bg-emerald-100 text-emerald-800">{d.biens.occupiedOne}</Badge>;
  if (state === "vacant") return <Badge className="bg-sand-100 text-ink-soft">{d.biens.vacantLabel}</Badge>;
  return <Badge className="bg-amber-100 text-amber-800">{d.biens.partiallyOccupied}</Badge>;
}

export function HeroStat({
  icon,
  label,
  value,
  sub,
  tone = "plain",
  className = "",
}: {
  icon: "user" | "euro" | "calendar" | "clock" | "alert";
  label: string;
  value: string;
  sub?: string;
  /** `late` for money behind: the label and the figure take the warning tone, the tile stays a tile. */
  tone?: "plain" | "late";
  className?: string;
}) {
  const late = tone === "late";
  return (
    <Card className={`p-3.5 ${className}`}>
      <p className={"flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide " + (late ? "text-red-700" : "text-ink-soft")}>
        <Icon name={icon} size={13} />
        {label}
      </p>
      <p className={"mt-1 truncate font-display text-sm font-bold tabular-nums " + (late ? "text-red-800" : "text-ink")}>{value}</p>
      {sub && <p className="mt-0.5 text-xs leading-snug tabular-nums text-ink-soft">{sub}</p>}
    </Card>
  );
}

/**
 * The tile that answers "does this tenant owe me anything". Behind: the
 * amount, every month together, and how many rents it covers. Up to date:
 * this month's status as before, with "nothing late" under it. A free lot
 * has no tenancy to speak of.
 */
export function OwedStat({ line, d, locale }: { line: UnitLine; d: Dict; locale: Locale }) {
  const text = standingText(line.standing, d, locale);
  // On a phone what is owed is the first figure, above the fold (the others follow in their order).
  if (text.behind) return <HeroStat icon="alert" label={d.bien.owed} value={text.amount} sub={text.short} tone="late" className="max-sm:order-first" />;
  return (
    <HeroStat
      icon="calendar"
      label={d.bien.thisMonth}
      value={line.status ? rentStatusMeta(d)[line.status].label : d.common.none}
      sub={line.standing ? text.short : undefined}
      className="max-sm:order-first"
    />
  );
}

/** The handful of strings the editors own, rather than the page. */
export function modifyLabels(d: Dict) {
  return {
    trigger: d.modify.trigger,
    cancel: d.common.cancel,
    close: d.common.close,
    save: d.common.save,
    saved: d.modify.saved,
    failed: d.modify.failed,
    emailTaken: d.modify.emailTaken,
    schemaOutdated: d.modify.schemaOutdated,
    datePlaceholder: d.loyers.datePlaceholder,
    photoCurrent: d.modify.photoCurrent,
    photoChoose: d.modify.photoChoose,
    photoRemove: d.modify.photoRemove,
    photoNone: d.modify.photoNone,
    payerAdd: d.modify.payerAdd,
    payerIban: d.location.payerIban,
    payerNone: d.modify.payerNone,
    payerHint: d.location.payerHint,
    remove: d.modify.remove,
    indexApply: d.modify.indexApply,
    indexBlocked: d.modify.indexBlocked,
    indexFrom: d.modify.indexTo,
    indexTo: d.modify.indexTo,
    archiveConfirm: d.modify.archive,
    archiveBody: d.modify.archiveBody,
    archiveBlocked: d.modify.archiveBlocked,
    archiveDo: d.modify.archiveDo,
  };
}
