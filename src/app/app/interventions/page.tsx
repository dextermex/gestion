import Link from "next/link";
import { Badge, Card, EmptyState, PageHeader } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { MetaBadge, Panel } from "@/components/gestion/bits";
import HeroCreate from "@/components/gestion/HeroCreate";
import InterventionSheet from "@/components/gestion/InterventionSheet";
import QuerySelect from "@/components/gestion/QuerySelect";
import { getDemo, isSampleData } from "@/lib/demo";
import { euros, formatDate, requestStatusMeta, ticketSeverityMeta, ticketStatusMeta, workOrderStatusMeta } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { isTicketClosed } from "@/lib/gestion/interventions";
import { isIntervention, isRequestOpen, requestStatusOf } from "@/lib/portal/types";
import { dayKey } from "@/lib/portal/format";

/**
 * Interventions: the work of the workspace. Tickets raised at the desk,
 * by an owner or by an inventory defect are interventions from the start;
 * a tenant's request joins them once the owner decides it needs one
 * (Messages, "Créer une intervention"). The row data is the same
 * collection the dashboard and workflows read. Each row opens its sheet,
 * where the work order moves along its ladder and the ticket follows.
 *
 * The section at its portfolio level: every intervention, the urgent and
 * the soonest due first, with its cost; the tenants' requests still waiting
 * for a decision above them (each opens in its conversation, where it is
 * answered or made an intervention); a property filter (`?bien=`), which a
 * property's own Interventions tab links to; and "Nouvelle intervention",
 * on the property the list is narrowed to.
 */
/** The order of urgency, the most pressing first. */
const SEVERITY_RANK: Record<string, number> = { emergency: 0, urgent: 1, priority: 2, routine: 3 };

export default async function InterventionsPage({ searchParams }: { searchParams: Promise<{ bien?: string }> }) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const demo = await getDemo();
  const sample = await isSampleData();
  const property = demo.PROPERTIES.find((p) => p.id === params.bien) ?? null;
  // The lots of the property the list is narrowed to, every lot otherwise.
  const unitsOf = property ? new Set(demo.UNITS.filter((u) => u.propertyId === property.id).map((u) => u.id)) : null;
  const inScope = (t: { unitId: string }) => unitsOf === null || unitsOf.has(t.unitId);
  const TICKETS = demo.TICKETS.filter(isIntervention).filter(inScope);
  // A tenant's request nobody has decided on yet: answered, or made an intervention, from its conversation.
  const awaiting = demo.TICKETS.filter((t) => !isIntervention(t) && inScope(t) && isRequestOpen(requestStatusOf(t.status))).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const hrefFor = (bien: string | null) => (bien ? `/app/interventions?bien=${encodeURIComponent(bien)}` : "/app/interventions");
  const add = (
    <HeroCreate
      kind="ticket"
      propertyId={property?.id}
      className="ui-button inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
    >
      <Icon name="plus" size={16} />
      {d.interventions.add}
    </HeroCreate>
  );
  const filters = (demo.PROPERTIES.length > 1 || property) && (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <QuerySelect
        label={d.finance.propertyAria}
        value={property?.id ?? ""}
        options={[{ value: "", label: d.finance.allProperties, href: hrefFor(null) }, ...demo.PROPERTIES.map((p) => ({ value: p.id, label: p.name, href: hrefFor(p.id) }))]}
      />
      {/* Narrowed to one property: the way back to its own page, where its interventions sit beside everything else. */}
      {property && (
        <Link href={`/app/biens/${encodeURIComponent(property.id)}?onglet=interventions`} className="inline-flex min-h-10 items-center rounded-xl px-2 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-11">
          {d.loyers.actUnit}
        </Link>
      )}
    </div>
  );

  if (TICKETS.length === 0 && awaiting.length === 0)
    return (
      <div>
        <PageHeader title={d.interventions.title} subtitle={d.interventions.subtitle} actions={add} />
        {filters}
        <EmptyState icon="tasks" title={fmt(d.common.emptyTitle, { section: d.hubs.interventions })} body={d.common.emptyBody} action={add} />
      </div>
    );

  const severityMeta = ticketSeverityMeta(d);
  const statusMeta = ticketStatusMeta(d);
  const workOrderMeta = workOrderStatusMeta(d);
  const artisans = demo.CONTACTS.filter((c) => c.roles.includes("artisan")).map((c) => ({ id: c.id, name: c.name }));
  const sampleNote = sample ? fmt(d.shell.sampleBanner, { cabinet: demo.ORG.shortName }) : null;
  const sheetLabels = { ...d.interventions, close: d.common.close, datePlaceholder: d.loyers.datePlaceholder };
  const open = TICKETS.filter((t) => !isTicketClosed(t.status));
  const urgent = open.filter((t) => t.severity === "urgent" || t.severity === "emergency");
  const pendingTenant = open.filter((t) => t.status === "pending_tenant");
  // What is open first, the most pressing and the soonest due at the top; then what is closed, newest first.
  const rows = [...TICKETS].sort((a, b) => {
    const ca = isTicketClosed(a.status) ? 1 : 0;
    const cb = isTicketClosed(b.status) ? 1 : 0;
    if (ca !== cb) return ca - cb;
    if (ca === 0) {
      const bySeverity = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
      if (bySeverity !== 0) return bySeverity;
      const da = a.slaDueAt ?? "9999";
      const db = b.slaDueAt ?? "9999";
      if (da !== db) return da < db ? -1 : 1;
    }
    return a.createdAt < b.createdAt ? 1 : -1;
  });
  const requestMeta = requestStatusMeta(d);

  return (
    <div>
      <PageHeader title={d.interventions.title} subtitle={d.interventions.subtitle} actions={add} />
      {filters}

      {awaiting.length > 0 && (
        <Panel title={d.interventions.requestsTitle} className="mb-5">
          <p className="-mt-2 mb-3 text-sm text-ink-soft">{d.interventions.requestsLead}</p>
          <ul className="divide-y divide-sand-100" data-awaiting-requests>
            {awaiting.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/app/messages?demande=${encodeURIComponent(t.id)}`}
                  className="group flex min-h-12 items-center gap-3 rounded-xl px-1 py-2.5 transition hover:bg-sand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{t.title}</span>
                    <span className="block text-xs text-ink-soft">
                      {t.unitLabel || d.common.none} · {formatDate(t.createdAt, locale)}
                    </span>
                  </span>
                  <MetaBadge meta={requestMeta[requestStatusOf(t.status)]} />
                  <span className="hidden text-sm font-semibold text-brand-700 sm:inline">{d.interventions.requestOpen}</span>
                  <Icon name="chevron-right" size={15} className="shrink-0 text-ink-soft/70 transition group-hover:text-brand-700" />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{d.interventions.kpiOpen}</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-ink">{open.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{d.interventions.kpiUrgent}</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-red-700">
            {urgent.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
            {d.interventions.kpiPendingTenant}
          </p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums text-amber-700">
            {pendingTenant.length}
          </p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="table-scroll table-stack">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-sand-100 bg-sand-50/60 text-left text-[11px] uppercase tracking-wide text-ink-soft">
                <th className="px-4 py-2.5 font-semibold">{d.interventions.colTicket}</th>
                <th className="px-3 py-2.5 font-semibold">{d.interventions.colUnit}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{d.interventions.colSeverity}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{d.interventions.colStatus}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{d.interventions.colSla}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{d.interventions.colCost}</th>
                {/* Anchored: a visually hidden label is absolutely positioned, and would otherwise escape the scrolling table and widen the page. */}
                <th className="relative px-4 py-2.5 text-right font-semibold">
                  <span className="sr-only">{d.interventions.open}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-sand-50 last:border-0 hover:bg-sand-50/50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">{t.title}</p>
                    <p className="text-xs tabular-nums text-ink-soft">
                      {t.ref} · {formatDate(t.createdAt, locale)}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft" data-label={d.interventions.colUnit}>{t.unitLabel || d.common.none}</td>
                  <td className="px-3 py-3 text-right" data-label={d.interventions.colSeverity}>
                    <MetaBadge meta={severityMeta[t.severity]} />
                  </td>
                  <td className="px-3 py-3 text-right" data-label={d.interventions.colStatus}>
                    <MetaBadge meta={statusMeta[t.status]} />
                  </td>
                  <td className="px-3 py-3 text-right" data-label={d.interventions.colSla}>
                    {t.slaDueAt ? (
                      <span className="tabular-nums text-xs text-ink">{formatDate(t.slaDueAt, locale)}</span>
                    ) : (
                      <Badge className="bg-sand-100 text-ink-soft">{d.common.none}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-ink" data-label={d.interventions.colCost}>
                    {t.workOrder?.amountCents != null ? euros(t.workOrder.amountCents, locale) : <span className="text-ink-soft">{d.common.none}</span>}
                  </td>
                  <td className="px-4 py-3 text-right" data-actions>
                    <InterventionSheet
                      ticket={{ id: t.id, ref: t.ref, title: t.title, unitLabel: t.unitLabel, closed: isTicketClosed(t.status), workOrder: t.workOrder, waiting: t.status === "pending_tenant", dueOn: t.slaDueAt ? dayKey(t.slaDueAt) : null }}
                      ticketMeta={statusMeta[t.status]}
                      workOrderMeta={t.workOrder ? workOrderMeta[t.workOrder.status] : null}
                      artisans={artisans}
                      todayISO={demo.TODAY}
                      locale={locale}
                      writable={!sample}
                      sampleNote={sampleNote}
                      labels={sheetLabels}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
