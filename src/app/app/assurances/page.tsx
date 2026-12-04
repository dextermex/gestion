import Link from "next/link";
import { Card, EmptyState, PageHeader } from "@/components/pro/ui";
import PropertyFilter, { lotsOf, withProperty } from "@/components/gestion/PropertyFilter";
import { IconWell, MetaBadge } from "@/components/gestion/bits";
import type { IconName } from "@/components/pro/icons";
import AssuranceCreate from "@/components/gestion/AssuranceCreate";
import { getDatasetId, getDemo } from "@/lib/demo";
import { deadlineStatusMeta, euros, formatDate } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { deadlineStatus, licenceExpiryDeadline } from "@/domain/compliance/deadlines";

/** The symbol of each kind of policy. */
const KIND_ICON: Record<string, IconName> = {
  building: "properties",
  pno: "home",
  liability: "shield-check",
  rent_guarantee: "euro",
  pi: "id",
  other: "documents",
};

/**
 * Assurances: the workspace's insurance register. Expiry vigilance comes
 * from the same deadline engine as the compliance calendar: a policy about
 * to lapse wears the same badge language as an expiring autorisation.
 */
export default async function AssurancesPage({ searchParams }: { searchParams: Promise<{ bien?: string }> }) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const [{ INSURANCES: everyPolicy, LEASES, PROPERTIES, UNITS, TODAY, leaseUnitLabel, propertyById }, datasetId] = await Promise.all([
    getDemo(),
    getDatasetId(),
  ]);
  const real = datasetId === "real";
  const statusMeta = deadlineStatusMeta(d);
  // Narrowed to a property (`?bien=`): its own policies and those of its lots' tenancies.
  const property = PROPERTIES.find((p) => p.id === params.bien) ?? null;
  const lots = lotsOf(UNITS, property?.id ?? null);
  const INSURANCES = !property || !lots ? everyPolicy : everyPolicy.filter((i) => i.propertyId === property.id || (i.leaseId !== null && lots.has(LEASES.find((l) => l.id === i.leaseId)?.unitId ?? "")));
  const filter = <PropertyFilter d={d} properties={PROPERTIES} current={property?.id ?? null} hrefFor={(id) => withProperty("/app/assurances", {}, id)} propertyTab="technique" />;

  const scopeOf = (propertyId: string | null, leaseId: string | null): string => {
    if (propertyId) return propertyById(propertyId)?.name ?? "";
    const lease = leaseId ? LEASES.find((l) => l.id === leaseId) : undefined;
    if (lease) return leaseUnitLabel(lease);
    return d.assurances.scopeCabinet;
  };

  // Where a policy belongs, as a way there: the property's Technique tab, or the tenancy it covers.
  const scopeCell = (propertyId: string | null, leaseId: string | null) => {
    const label = scopeOf(propertyId, leaseId);
    const href = propertyId ? `/app/biens/${encodeURIComponent(propertyId)}?onglet=technique` : leaseId ? `/app/baux/${encodeURIComponent(leaseId)}` : null;
    return href ? (
      <Link href={href} className="hover:text-brand-700 hover:underline">
        {label}
      </Link>
    ) : (
      label
    );
  };

  const createAction = (
    <AssuranceCreate
      d={d}
      real={real}
      propertyOptions={PROPERTIES.map((p) => ({ id: p.id, label: p.name }))}
    />
  );

  return (
    <div>
      <PageHeader title={d.assurances.title} subtitle={d.assurances.subtitle} actions={createAction} />
      {filter}

      {INSURANCES.length === 0 ? (
        <EmptyState title={fmt(d.common.emptyTitle, { section: d.hubs.assurances })} body={d.common.emptyBody} />
      ) : (
        <Card className="overflow-hidden">
          <div className="table-scroll table-fold">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-sand-100 bg-sand-50/60 text-left text-xs uppercase tracking-wide text-ink-soft">
                  <th className="px-4 py-2.5 font-semibold">{d.assurances.colPolicy}</th>
                  <th className="px-3 py-2.5 font-semibold max-sm:hidden">{d.assurances.colScope}</th>
                  <th className="px-3 py-2.5 text-right font-semibold">{d.assurances.colPremium}</th>
                  <th className="px-4 py-2.5 text-right font-semibold">{d.assurances.colExpiry}</th>
                </tr>
              </thead>
              <tbody>
                {INSURANCES.map((ins) => {
                  const expiry = ins.expiresOn
                    ? deadlineStatus(licenceExpiryDeadline(ins.provider, ins.expiresOn, ins.policyNumber), TODAY)
                    : null;
                  return (
                    <tr key={ins.id} className="border-b border-sand-50 last:border-0 hover:bg-sand-50/50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3.5">
                          <IconWell name={KIND_ICON[ins.kind] ?? "documents"} tone={expiry === "overdue" ? "red" : expiry === "due_soon" ? "amber" : "brand"} className="max-sm:hidden" />
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">{d.status.insuranceKind[ins.kind]}</p>
                            <p className="text-xs text-ink-soft">
                              {ins.provider}
                              {ins.policyNumber ? ` · ${ins.policyNumber}` : ""}
                            </p>
                            <p className="text-xs text-ink-soft sm:hidden">{scopeCell(ins.propertyId, ins.leaseId)}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs text-ink-soft max-sm:hidden">{scopeCell(ins.propertyId, ins.leaseId)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink" data-wrap>
                        {ins.premiumCents > 0
                          ? fmt(d.assurances.perYear, { amount: euros(ins.premiumCents, locale) })
                          : d.common.none}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {ins.expiresOn && expiry ? (
                          <span className="inline-flex items-center gap-2 max-sm:flex-wrap max-sm:justify-end">
                            <span className="tabular-nums text-xs text-ink">{formatDate(ins.expiresOn, locale)}</span>
                            <MetaBadge meta={statusMeta[expiry]} />
                          </span>
                        ) : (
                          d.common.none
                        )}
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
