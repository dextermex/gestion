import Link from "next/link";
import { Card, EmptyState, PageHeader } from "@/components/pro/ui";
import { MetaBadge, Pagination } from "@/components/gestion/bits";
import ListTools from "@/components/gestion/ListTools";
import { ChipLink } from "@/components/gestion/filters";
import QuerySelect from "@/components/gestion/QuerySelect";
import { getDemo } from "@/lib/demo";
import type { LeaseStatus } from "@/lib/types";
import { euros, formatDate, leaseStatusMeta, leaseTypeMeta } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { leaseStanding } from "@/lib/gestion/ledger";
import { eurosTight } from "@/lib/gestion/standing-view";
import { leaseAhead, type LeaseAhead } from "@/lib/gestion/lease-ahead";
import { fmt } from "@/lib/i18n/config";
import { fold } from "@/lib/fold";
import { pageRequest } from "@/lib/demo/scope";
import { TOOLS_FROM, addressOf, byLabel, matchesAll, paginate, queryWords, sortOf } from "@/lib/gestion/volume";
import type { DemoRentPeriod } from "@/lib/demo/data";

const STATUS_PARAM: Record<string, LeaseStatus> = {
  actifs: "active",
  preavis: "notice",
  brouillons: "draft",
};
/** The view of what comes next: the tenancies with an end or an indexation inside the window, nearest first. */
const AHEAD_PARAM = "avenir";
/** The orders the list can take (`?tri=`): the lot's label by default, as a register is read. */
const SORTS = ["bien", "locataire", "loyer", "debut", "retard"] as const;

export default async function BauxPage({
  searchParams,
}: {
  searchParams: Promise<{ statut?: string; bien?: string; q?: string; tri?: string; page?: string; taille?: string }>;
}) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const { LEASES, LEASE_CREDITS, PROPERTIES, RENT_PERIODS, TODAY, UNITS, leaseTenantNames, leaseUnitLabel } = await getDemo();
  const statusMeta = leaseStatusMeta(d);
  const typeMeta = leaseTypeMeta(d);

  // The portfolio's leases, or one property's (`?bien=`), which its own page links to.
  const property = PROPERTIES.find((p) => p.id === params.bien) ?? null;
  const unitsOf = property ? new Set(UNITS.filter((u) => u.propertyId === property.id).map((u) => u.id)) : null;
  const all = LEASES.filter((l) => l.status !== "ended" && (unitsOf === null || unitsOf.has(l.unitId)));
  const aheadOf = new Map<string, LeaseAhead | null>(all.map((l) => [l.id, leaseAhead(l, TODAY)]));
  const withAhead = all.filter((l) => aheadOf.get(l.id)).sort((a, b) => aheadOf.get(a.id)!.date.localeCompare(aheadOf.get(b.id)!.date));
  const ahead = params.statut === AHEAD_PARAM;
  const statusFilter = STATUS_PARAM[params.statut ?? ""];
  const inView = ahead ? withAhead : statusFilter ? all.filter((l) => l.status === statusFilter) : all;

  // Each lease's rent periods, gathered once: what a row owes is read from its own months, not from every month of
  // the portfolio for every row.
  const periodsOf = new Map<string, DemoRentPeriod[]>();
  for (const rp of RENT_PERIODS) {
    const list = periodsOf.get(rp.leaseId);
    if (list) list.push(rp);
    else periodsOf.set(rp.leaseId, [rp]);
  }
  const owedOf = (id: string): number => leaseStanding(id, periodsOf.get(id) ?? [], TODAY, LEASE_CREDITS[id] ?? 0).overdueCents;

  // The words of the search (a lot, a property, a tenant), then the order, then one page of it.
  const query = (params.q ?? "").trim();
  const words = queryWords(query);
  const found = words.length === 0 ? inView : inView.filter((l) => matchesAll(fold(`${leaseUnitLabel(l)} ${leaseTenantNames(l).join(" ")}`), words));
  const sort = sortOf(params.tri, SORTS, "bien");
  const owedForSort = sort === "retard" ? new Map(found.map((l) => [l.id, owedOf(l.id)])) : null;
  const ordered = ahead && !params.tri
    ? found // what comes next keeps its own order: the nearest date first
    : [...found].sort((a, b) => {
        const byUnit = byLabel(leaseUnitLabel(a), leaseUnitLabel(b));
        if (sort === "locataire") return byLabel(leaseTenantNames(a).join(", "), leaseTenantNames(b).join(", ")) || byUnit;
        if (sort === "loyer") return b.rentCents + b.chargesCents - (a.rentCents + a.chargesCents) || byUnit;
        if (sort === "debut") return b.startDate.localeCompare(a.startDate) || byUnit;
        if (sort === "retard") return (owedForSort!.get(b.id) ?? 0) - (owedForSort!.get(a.id) ?? 0) || byUnit;
        return byUnit;
      });
  const { rows, paging } = paginate(ordered, pageRequest(params));
  const kept = { statut: params.statut ?? null, bien: property?.id ?? null };
  /** A view's address, the property kept; the search and the order follow, the page starts again. */
  const hrefFor = (statut: string | null, bien: string | null = property?.id ?? null) => addressOf("/app/baux", { statut, bien, q: query, tri: params.tri && sort !== "bien" ? sort : null });
  const pageHref = (page: number) => addressOf("/app/baux", { ...kept, q: query, tri: sort !== "bien" ? sort : null, page: page > 1 ? page : null, taille: params.taille ?? null });
  const aheadWords = (a: LeaseAhead): string =>
    a.kind === "ends" ? fmt(a.notice ? d.baux.aheadNotice : d.baux.aheadEnds, { date: formatDate(a.date, locale) }) : a.kind === "indexation_now" ? d.baux.aheadIndexNow : fmt(d.baux.aheadIndexFrom, { date: formatDate(a.date, locale) });

  const occupied = new Set(
    LEASES.filter((l) => l.status === "active" || l.status === "notice").map((l) => l.unitId),
  );
  const vacantUnits = UNITS.filter((u) => u.kind !== "parking" && !occupied.has(u.id)).length;

  const cards: Array<{ slug?: string; label: string; value: number }> = [
    { label: d.baux.cardAll, value: all.length },
    { slug: "actifs", label: d.baux.cardActive, value: all.filter((l) => l.status === "active").length },
    { slug: "preavis", label: d.baux.cardNotice, value: all.filter((l) => l.status === "notice").length },
    { slug: "brouillons", label: d.baux.cardDraft, value: all.filter((l) => l.status === "draft").length },
    { slug: AHEAD_PARAM, label: d.baux.cardAhead, value: withAhead.length },
  ];

  return (
    <div>
      <PageHeader title={d.baux.title} subtitle={d.baux.subtitle} />

      {/* Status filters as compact pills (the banking-page grammar); the
          vacant-lots pill is a cross-link into Biens, set apart by a rule. */}
      <div className="scroll-x mb-5 flex gap-2">
        {cards.map((c) => (
          <ChipLink
            key={c.label}
            href={hrefFor(c.slug ?? null)}
            active={(params.statut ?? "") === (c.slug ?? "")}
            count={c.value}
          >
            {c.label}
          </ChipLink>
        ))}
        <span className="my-1 w-px shrink-0 bg-sand-200" aria-hidden />
        <ChipLink href="/app/biens?occupation=vacants" count={vacantUnits} replace={false}>
          {d.baux.cardVacant}
        </ChipLink>
      </div>
      {(PROPERTIES.length > 1 || property) && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <QuerySelect
            label={d.finance.propertyAria}
            value={property?.id ?? ""}
            options={[{ value: "", label: d.finance.allProperties, href: hrefFor(params.statut ?? null, null) }, ...PROPERTIES.map((p) => ({ value: p.id, label: p.name, href: hrefFor(params.statut ?? null, p.id) }))]}
          />
          {property && (
            <Link href={`/app/biens/${encodeURIComponent(property.id)}?onglet=location`} className="inline-flex min-h-10 items-center rounded-xl px-2 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-11">
              {d.loyers.actUnit}
            </Link>
          )}
        </div>
      )}

      {(all.length > TOOLS_FROM || query !== "") && (
        <ListTools
          base="/app/baux"
          keep={kept}
          q={query}
          sort={{
            value: sort,
            fallback: "bien",
            options: [
              { value: "bien", label: d.volume.sortLeaseUnit },
              { value: "locataire", label: d.volume.sortLeaseTenant },
              { value: "loyer", label: d.volume.sortLeaseRent },
              { value: "debut", label: d.volume.sortLeaseStart },
              { value: "retard", label: d.volume.sortLeaseOwed },
            ],
          }}
          labels={{ search: d.volume.searchLeases, sort: d.volume.sortAria, reset: d.common.resetFilters }}
        />
      )}

      {all.length === 0 ? (
        // No lease at all: say so, and where one starts. The reset link below is for a filter that matched nothing.
        <EmptyState
          icon="contract"
          title={d.baux.noneTitle}
          body={d.baux.noneBody}
          action={
            <Link href="/app/biens" className="ui-button inline-flex min-h-11 items-center justify-center rounded-full bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
              {d.hubs.portfolio}
            </Link>
          }
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={d.baux.emptyTitle}
          body={d.baux.emptyBody}
          action={
            <Link href="/app/baux" className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.common.resetFilters}
            </Link>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="table-scroll table-stack">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-sand-100 bg-sand-50/60 text-left text-xs uppercase tracking-wide text-ink-soft">
                  <th className="px-4 py-2.5 font-semibold">{d.baux.colUnit}</th>
                  <th className="px-3 py-2.5 font-semibold">{d.baux.colType}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colRent}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colStart}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colDeposit}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colOwed}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colAhead}</th>
                  <th className="px-4 py-2.5 text-right font-semibold">{d.baux.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  // Past its due dates, every month together: the same reading as Loyers and the property.
                  const owedCents = owedForSort?.get(l.id) ?? owedOf(l.id);
                  return (
                    <tr key={l.id} className="border-b border-sand-50 last:border-0 hover:bg-sand-50/50">
                      <td className="px-4 py-3">
                        <Link href={`/app/baux/${l.id}`} className="font-semibold text-ink hover:text-brand-700">
                          {leaseUnitLabel(l)}
                        </Link>
                        <p className="text-xs text-ink-soft">
                          {leaseTenantNames(l).join(", ")}
                          {l.colocation && ` · ${d.baux.colocationSigned}`}
                        </p>
                      </td>
                      <td className="px-3 py-3" data-label={d.baux.colType}>
                        <MetaBadge meta={typeMeta[l.type]} />
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink" data-label={d.baux.colRent}>
                        {/* One block, the rent over its charges: on a phone the cell is a caption and one value, never three side by side. */}
                        <span className="inline-flex flex-col items-end">
                          <span>{euros(l.rentCents, locale)}</span>
                          {l.chargesCents > 0 && <span className="text-xs text-ink-soft">{fmt(d.baux.withCharges, { amount: euros(l.chargesCents, locale) })}</span>}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink-soft" data-label={d.baux.colStart}>{formatDate(l.startDate, locale)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink-soft" data-label={d.baux.colDeposit}>
                        {l.depositMonths} {d.common.months}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums" data-label={d.baux.colOwed}>
                        {owedCents > 0 ? (
                          <Link href={`/app/loyers?bien=${encodeURIComponent(l.unitId)}`} className="font-semibold text-red-700 hover:underline" data-owed>
                            {eurosTight(owedCents, locale)}
                          </Link>
                        ) : (
                          <span className="text-ink-soft">{d.common.none}</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right" data-label={d.baux.colAhead}>
                        {(() => {
                          const a = aheadOf.get(l.id);
                          if (!a) return <span className="text-ink-soft">{d.common.none}</span>;
                          // The end opens the lease (its departure is there); an indexation opens the lease's own section.
                          const href = a.kind === "ends" ? `/app/baux/${l.id}` : `/app/baux/${l.id}?onglet=indexation`;
                          return (
                            <Link href={href} className={"text-xs font-semibold hover:underline sm:whitespace-nowrap " + (a.kind === "indexation_now" ? "text-amber-800" : "text-ink")} data-ahead={a.kind}>
                              {aheadWords(a)}
                            </Link>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 text-right" data-label={d.baux.colStatus}>
                        <MetaBadge meta={statusMeta[l.status]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {rows.length > 0 && (paging.pages > 1 || query !== "") && (
        <div className="crm-doc-foot">
          <p className="crm-bank-count" data-list-count>{fmt(d.volume.rowsShown, { from: (paging.page - 1) * paging.size + 1, to: (paging.page - 1) * paging.size + rows.length, total: paging.total })}</p>
          <Pagination page={paging.page} pages={paging.pages} hrefFor={pageHref} labels={{ prev: d.common.pagePrev, next: d.common.pageNext, pageOf: fmt(d.common.pageOf, { page: paging.page, pages: paging.pages }) }} />
        </div>
      )}
    </div>
  );
}
