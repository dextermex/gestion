import Link from "next/link";
import { Card, EmptyState, PageHeader } from "@/components/pro/ui";
import { MetaBadge } from "@/components/gestion/bits";
import { ChipLink } from "@/components/gestion/filters";
import { getDemo } from "@/lib/demo";
import type { LeaseStatus } from "@/lib/types";
import { euros, formatDate, leaseStatusMeta, leaseTypeMeta } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { leaseStanding } from "@/lib/gestion/ledger";
import { eurosTight } from "@/lib/gestion/standing-view";

const STATUS_PARAM: Record<string, LeaseStatus> = {
  actifs: "active",
  preavis: "notice",
  brouillons: "draft",
};

export default async function BauxPage({
  searchParams,
}: {
  searchParams: Promise<{ statut?: string }>;
}) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const { LEASES, LEASE_CREDITS, RENT_PERIODS, TODAY, UNITS, leaseTenantNames, leaseUnitLabel } = await getDemo();
  const statusMeta = leaseStatusMeta(d);
  const typeMeta = leaseTypeMeta(d);

  const all = LEASES.filter((l) => l.status !== "ended");
  const statusFilter = STATUS_PARAM[params.statut ?? ""];
  const rows = statusFilter ? all.filter((l) => l.status === statusFilter) : all;

  const occupied = new Set(
    LEASES.filter((l) => l.status === "active" || l.status === "notice").map((l) => l.unitId),
  );
  const vacantUnits = UNITS.filter((u) => u.kind !== "parking" && !occupied.has(u.id)).length;

  const cards: Array<{ slug?: string; label: string; value: number }> = [
    { label: d.baux.cardAll, value: all.length },
    { slug: "actifs", label: d.baux.cardActive, value: all.filter((l) => l.status === "active").length },
    { slug: "preavis", label: d.baux.cardNotice, value: all.filter((l) => l.status === "notice").length },
    { slug: "brouillons", label: d.baux.cardDraft, value: all.filter((l) => l.status === "draft").length },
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
            href={c.slug ? `/app/baux?statut=${c.slug}` : "/app/baux"}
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
                <tr className="border-b border-sand-100 bg-sand-50/60 text-left text-[11px] uppercase tracking-wide text-ink-soft">
                  <th className="px-4 py-2.5 font-semibold">{d.baux.colUnit}</th>
                  <th className="px-3 py-2.5 font-semibold">{d.baux.colType}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colRent}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colCharges}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colStart}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colDeposit}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.baux.colOwed}</th>
                  <th className="px-4 py-2.5 text-right font-semibold">{d.baux.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  // Past its due dates, every month together: the same reading as Loyers and the property.
                  const owedCents = leaseStanding(l.id, RENT_PERIODS, TODAY, LEASE_CREDITS[l.id] ?? 0).overdueCents;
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
                      <td className="px-3 py-3 text-right tabular-nums text-ink" data-label={d.baux.colRent}>{euros(l.rentCents, locale)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink-soft" data-label={d.baux.colCharges}>{euros(l.chargesCents, locale)}</td>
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
    </div>
  );
}
