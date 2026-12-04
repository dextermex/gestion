import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import PropertyPhoto from "@/components/gestion/PropertyPhoto";
import ModifyMenu from "@/components/gestion/ModifyMenu";
import CoverAdd from "@/components/gestion/CoverAdd";
import { propertyMenu } from "@/lib/gestion/property-menu";
import { dossierOf } from "@/lib/gestion/dossier";
import { getDatasetId, getDemo } from "@/lib/demo";
import { buildPortfolio, findCard, isLettable, lotCard } from "@/lib/gestion/portfolio";
import { lotNeighbours } from "@/lib/gestion/building";
import { euros, eurosWhole, formatDate } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt, plural } from "@/lib/i18n/config";
import {
  Documents,
  HeroStat,
  History,
  Interventions,
  OccupancyPill,
  OwedStat,
  Overview,
  PropertyFinances,
  Rental,
  TabBar,
  Technical,
  modifyLabels,
  type Tab,
} from "../../sheet";

/**
 * One lot of a building, as a sheet of its own: the same lenses as a home
 * (its tenancy, its rent, its inventory, its documents, its history), read
 * from the same rows, cut down to this lot. The building's page is one
 * click up; the tenancy on this lot follows the same lifecycle as anywhere
 * else, because it is the same lifecycle.
 */

const KIND_LABEL: Record<string, keyof import("@/lib/i18n").Dict["bien"]> = {
  dwelling: "lotKindApartment",
  commercial: "lotKindCommercial",
  office: "lotKindOffice",
  parking: "lotKindParking",
  cellar: "lotKindCellar",
  other: "lotKindOther",
};

export default async function LotPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; unitId: string }>;
  searchParams: Promise<{ onglet?: string }>;
}) {
  const [{ id, unitId }, { onglet }] = await Promise.all([params, searchParams]);
  const { locale, d } = await getI18n();
  const [demo, datasetId] = await Promise.all([getDemo({ propertyId: id }), getDatasetId()]);
  const real = datasetId === "real";
  const building = findCard(buildPortfolio(demo), id);
  if (!building) notFound();
  const card = lotCard(building, unitId, demo.TODAY);
  if (!card || !card.single) notFound();
  const line = card.single;
  const unit = line.unit;
  const p = card.property;
  const lettable = isLettable(unit);

  const visible: readonly Tab[] = lettable
    ? ["apercu", "location", "finances", "technique", "interventions", "documents", "historique"]
    : ["apercu", "finances", "technique", "interventions", "documents", "historique"];
  const tab: Tab = (visible as readonly string[]).includes(onglet ?? "") ? (onglet as Tab) : "apercu";
  const base = `/app/biens/${p.id}/lots/${unit.id}`;
  const menu = propertyMenu(card, demo, d, locale);
  const draft = line.vacant && line.drafts.length > 0 ? dossierOf(demo, line.drafts[line.drafts.length - 1]) : null;
  const kindLabel = d.bien[KIND_LABEL[unit.kind] ?? "lotKindOther"] as string;
  // The lot before and the lot after, in the Lots tab's own order, the tab kept: a building is walked lot by lot.
  const around = lotNeighbours(building, unit.id);
  const lotHref = (otherId: string) => `/app/biens/${p.id}/lots/${otherId}${tab === "apercu" ? "" : `?onglet=${tab}`}`;
  const stepClass = "inline-flex min-h-9 items-center gap-1 rounded-full border border-sand-200 bg-white px-3 text-xs font-semibold text-ink shadow-sm transition hover:border-brand-300 hover:text-brand-700 max-sm:min-h-11";

  const headline = [
    unit.areaSqm > 0 ? fmt(d.biens.sqm, { n: unit.areaSqm }) : "",
    unit.rooms > 0 ? plural(locale, unit.rooms, d.biens.roomOne, d.biens.roomMany) : "",
    unit.bedrooms ? plural(locale, unit.bedrooms, d.biens.bedroomOne, d.biens.bedroomMany) : "",
    unit.floor && unit.floor !== "—" ? unit.floor : "",
  ].filter(Boolean);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
        <Link href="/app/biens" className="text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">
          {d.biens.title}
        </Link>
        <span className="text-ink-soft" aria-hidden>
          ›
        </span>
        <Link href={`/app/biens/${p.id}?onglet=lots`} className="text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">
          {p.name}
        </Link>
        <span className="text-ink-soft" aria-hidden>
          ›
        </span>
        <span className="text-ink">{unit.label}</span>
        {around && around.total > 1 && (
          <nav className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:justify-between" aria-label={d.volume.lotNavAria} data-lot-nav>
            {around.previous ? (
              <Link href={lotHref(around.previous.id)} className={stepClass} title={around.previous.label} rel="prev">
                <Icon name="chevron-left" size={14} />
                <span className="max-w-28 truncate">{around.previous.label}</span>
              </Link>
            ) : (
              <span />
            )}
            <span className="text-xs font-semibold tabular-nums text-ink-soft">{fmt(d.volume.lotPosition, { n: around.index + 1, total: around.total })}</span>
            {around.next ? (
              <Link href={lotHref(around.next.id)} className={stepClass} title={around.next.label} rel="next">
                <span className="max-w-28 truncate">{around.next.label}</span>
                <Icon name="chevron-right" size={14} />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </div>

      {/* On a phone: the facts first, one full-width Modifier, the figures with what is owed leading, then the photograph as a wide strip when there is one (e2e/tests/property-phone.spec.ts). */}
      <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className={`aspect-[4/3] w-full overflow-hidden rounded-2xl max-sm:order-last max-sm:aspect-[16/9] relative ${(unit.photoUrl ?? p.photoUrl) ? "" : "max-sm:hidden"}`} data-cover>
          <PropertyPhoto
            url={unit.photoUrl ?? p.photoUrl}
            kind={unit.kind === "commercial" || unit.kind === "office" ? "commercial" : "apartment"}
            cover={card.cover}
            plate
            alt={fmt(d.biens.photoAlt, { property: `${unit.label} · ${p.name}` })}
            rounded="rounded-2xl"
          />
          {!(unit.photoUrl ?? p.photoUrl) && <CoverAdd propertyId={p.id} unitId={unit.id} labels={{ add: d.modify.coverAdd, sending: d.modify.coverSending, failed: d.modify.failed }} />}
        </div>
        <div className="@container min-w-0 max-sm:flex max-sm:flex-col">
          <div className="flex flex-wrap items-center gap-2 max-sm:order-1">
            <Badge className="bg-brand-100 text-brand-800">{d.bien.badgeLot}</Badge>
            <Badge>{kindLabel}</Badge>
            {lettable && <OccupancyPill card={card} d={d} />}
          </div>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3 max-sm:contents">
            <h1 className="min-w-0 font-display text-2xl font-bold tracking-tight text-ink max-sm:order-2 max-sm:mt-2 sm:text-3xl">{unit.label}</h1>
            <div className="max-sm:order-5 max-sm:mt-4">
              <ModifyMenu groups={menu.groups} labels={modifyLabels(d)} />
            </div>
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-soft max-sm:order-3">
            <Icon name="pin" size={15} className="shrink-0" />
            {p.name} · {p.address}
          </p>
          {headline.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 max-sm:order-4">
              {headline.map((h) => (
                <span key={h} className="rounded-lg bg-sand-100 px-2.5 py-1 text-xs font-semibold text-ink-soft">
                  {h}
                </span>
              ))}
            </div>
          )}

          {lettable && (
            <div className="mt-4 grid grid-cols-2 gap-3 max-sm:order-6 @3xl:grid-cols-4">
              <HeroStat
                icon="user"
                label={d.bien.tenant}
                value={line.vacant ? d.biens.noTenant : line.tenantNames.join(", ")}
                sub={
                  line.vacant
                    ? draft
                      ? fmt(d.biens.draftProgress, { done: draft.done, total: draft.total })
                      : undefined
                    : fmt(d.bien.tenantSince, { date: formatDate(line.lease!.startDate, locale) })
                }
              />
              <HeroStat
                icon="euro"
                label={d.bien.monthlyTotal}
                value={fmt(d.biens.perMonth, { amount: eurosWhole(line.monthlyCents, locale) })}
                sub={!line.vacant ? `${euros(line.lease!.rentCents, locale)} + ${euros(line.lease!.chargesCents, locale)}` : undefined}
              />
              {/* What the tenant owes, every month together; this month's status when nothing is behind. */}
              <OwedStat line={line} d={d} locale={locale} />
              <HeroStat icon="clock" label={d.bien.nextDue} value={card.nextDue ? formatDate(card.nextDue, locale) : d.common.none} />
            </div>
          )}
        </div>
      </div>

      <TabBar base={base} visible={visible} tab={tab} d={d} />

      {tab === "apercu" && <Overview card={card} demo={demo} d={d} locale={locale} real={real} base={base} />}
      {tab === "location" && lettable && <Rental card={card} demo={demo} d={d} locale={locale} real={real} />}
      {tab === "finances" && <PropertyFinances card={card} demo={demo} d={d} locale={locale} real={real} base={base} />}
      {tab === "technique" && <Technical card={card} demo={demo} d={d} locale={locale} />}
      {tab === "interventions" && <Interventions card={card} demo={demo} d={d} locale={locale} real={real} />}
      {tab === "documents" && <Documents card={card} demo={demo} d={d} locale={locale} real={real} />}
      {tab === "historique" && <History card={card} demo={demo} d={d} locale={locale} />}
    </div>
  );
}
