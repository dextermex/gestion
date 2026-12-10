import Link from "next/link";
import PropertyFilter, { lotsOf, withProperty } from "@/components/gestion/PropertyFilter";
import { Badge, Card, EmptyState, PageHeader } from "@/components/pro/ui";
import { IconWell, MetaBadge } from "@/components/gestion/bits";
import { getDemo } from "@/lib/demo";
import { edlStatusMeta, formatDate } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";

/**
 * États des lieux: every EDL session of the workspace, entry to exit. Each
 * row opens its lease sheet, where the EDL lives next to the notice and the
 * key handover: an EDL is a fact about a lease, never a floating record. A
 * session whose lease has no sheet to open (a tenancy the workspace no
 * longer reads) is named without a link rather than linked to nothing.
 */
export default async function EdlPage({ searchParams }: { searchParams: Promise<{ bien?: string }> }) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const { EDLS: everyEdl, LEASES, ENDED_LEASES, PROPERTIES, UNITS, generatedFor } = await getDemo();
  // Narrowed to a property (`?bien=`): the inventories of its lots' tenancies.
  const property = PROPERTIES.find((p) => p.id === params.bien) ?? null;
  const lots = lotsOf(UNITS, property?.id ?? null);
  const unitOfLease = (leaseId: string) => LEASES.find((l) => l.id === leaseId)?.unitId ?? ENDED_LEASES.find((l) => l.id === leaseId)?.unitId ?? null;
  const EDLS = lots ? everyEdl.filter((e) => lots.has(unitOfLease(e.leaseId) ?? "")) : everyEdl;
  const filter = <PropertyFilter d={d} properties={PROPERTIES} current={property?.id ?? null} hrefFor={(id) => withProperty("/app/edl", {}, id)} propertyTab="location" />;

  if (everyEdl.length === 0)
    return (
      <div>
        <PageHeader title={d.edl.title} subtitle={d.edl.subtitle} />
        <EmptyState title={fmt(d.common.emptyTitle, { section: d.hubs.edl })} body={d.common.emptyBody} />
      </div>
    );

  const statusMeta = edlStatusMeta(d);
  const sheets = new Set(LEASES.map((l) => l.id));
  const KIND: Record<string, string> = {
    entry: d.baux.edlKindEntry,
    intermediate: d.baux.edlKindIntermediate,
    exit: d.baux.edlKindExit,
  };
  const rows = [...EDLS].sort((a, b) =>
    (a.completedAt ?? a.scheduledAt ?? "") < (b.completedAt ?? b.scheduledAt ?? "") ? 1 : -1,
  );

  return (
    <div>
      <PageHeader title={d.edl.title} subtitle={d.edl.subtitle} />
      {filter}

      <Card className="overflow-hidden">
        <div className="table-scroll table-stack">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-sand-100 bg-sand-50/60 text-left text-xs uppercase tracking-wide text-ink-soft">
                <th className="px-4 py-2.5 font-semibold">{d.edl.colUnit}</th>
                <th className="px-3 py-2.5 font-semibold">{d.edl.colKind}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{d.edl.colDate}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{d.edl.colContent}</th>
                <th className="px-4 py-2.5 text-right font-semibold">{d.edl.colStatus}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="border-b border-sand-50 last:border-0 hover:bg-sand-50/50">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-3.5">
                    <IconWell name={e.kind === "exit" ? "arrow-out" : e.kind === "entry" ? "arrow-in" : "camera"} tone={e.status === "draft" ? "quiet" : "brand"} />
                    {sheets.has(e.leaseId) ? (
                      <Link
                        href={`/app/baux/${e.leaseId}?onglet=edl`}
                        className="font-semibold text-ink hover:text-brand-700"
                      >
                        {e.unitLabel || d.common.none}
                      </Link>
                    ) : (
                      <span className="font-semibold text-ink">{e.unitLabel || d.common.none}</span>
                    )}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft" data-label={d.edl.colKind}>{KIND[e.kind]}</td>
                  <td className="px-3 py-3 text-right text-xs tabular-nums text-ink" data-label={d.edl.colDate}>
                    {e.completedAt
                      ? formatDate(e.completedAt, locale)
                      : e.scheduledAt
                        ? fmt(d.baux.edlScheduled, { date: formatDate(e.scheduledAt, locale) })
                        : d.common.none}
                  </td>
                  <td className="px-3 py-3 text-right text-xs tabular-nums text-ink-soft" data-label={d.edl.colContent}>
                    {e.itemsCount > 0 ? fmt(d.baux.edlItems, { items: e.itemsCount, photos: e.photosCount }) : d.common.none}
                  </td>
                  <td className="px-4 py-3 text-right" data-label={d.edl.colStatus}>
                    <span className="inline-flex items-center gap-1.5 max-sm:flex-wrap max-sm:justify-end">
                      {(() => {
                        const report = generatedFor("edl_report", e.id);
                        return report ? (
                          <a
                            href={`/api/documents/${encodeURIComponent(report.documentId)}/fichier`}
                            className="text-xs font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center"
                            data-edl-report={e.id}
                          >
                            {d.baux.edlReport}
                          </a>
                        ) : null;
                      })()}
                      {e.hashSealed && <Badge className="bg-brand-50 text-brand-800">{d.baux.edlSealed}</Badge>}
                      <MetaBadge meta={statusMeta[e.status]} />
                    </span>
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
