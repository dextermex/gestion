import { Badge, Card } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import ModifyMenu from "@/components/gestion/ModifyMenu";
import CoverAdd from "@/components/gestion/CoverAdd";
import BackLink from "@/components/gestion/BackLink";
import PropertyPhoto from "@/components/gestion/PropertyPhoto";
import PhotoViewer from "@/components/gestion/PhotoViewer";
import LotGrid, { type LotCardView } from "@/components/gestion/LotGrid";
import LotCreate from "@/components/gestion/LotCreate";
import { lotSeriesLabels } from "@/lib/gestion/lot-series-labels";
import { lotGridLabels } from "@/lib/gestion/lot-grid-labels";
import { propertyMenu } from "@/lib/gestion/property-menu";
import { dossierOf } from "@/lib/gestion/dossier";
import { buildingStats, floorRank, lotFamilyCounts, lotFamilyOf, sortedUnits, unitComposition, type LotState } from "@/lib/gestion/building";
import { isLettable, unitCover, type PropertyCard } from "@/lib/gestion/portfolio";
import type { DemoData } from "@/lib/demo";
import type { Dict } from "@/lib/i18n";
import { INTL_LOCALE, fmt, plural, type Locale } from "@/lib/i18n/config";
import { eurosWhole, rentStatusMeta } from "@/lib/types";
import { eurosTight, standingText } from "@/lib/gestion/standing-view";
import { Documents, History, Interventions, Overview, PropertyFinances, TabBar, Technical, modifyLabels, type Tab } from "./sheet";

/**
 * A building's page: the photograph, the name, four figures that say how
 * the building is doing, and its lots as cards. Every figure is derived
 * from the lots and their tenancies through the portfolio projection, the
 * same one the Biens cards use, so the building can never disagree with
 * its own lots. A lot opens as a sheet of its own; the tenancy lives there.
 */
export const BUILDING_TABS: readonly Tab[] = ["apercu", "lots", "finances", "technique", "interventions", "documents", "historique"];

const KIND_LABEL: Record<string, (d: Dict) => string> = {
  dwelling: (d) => d.bien.lotKindApartment,
  commercial: (d) => d.bien.lotKindCommercial,
  office: (d) => d.bien.lotKindOffice,
  parking: (d) => d.bien.lotKindParking,
  cellar: (d) => d.bien.lotKindCellar,
  other: (d) => d.bien.lotKindOther,
};

const COMPOSITION: Record<string, (d: Dict) => [string, string]> = {
  dwelling: (d) => [d.bien.unitsDwellingOne, d.bien.unitsDwellingMany],
  commercial: (d) => [d.bien.unitsCommercialOne, d.bien.unitsCommercialMany],
  office: (d) => [d.bien.unitsOfficeOne, d.bien.unitsOfficeMany],
  parking: (d) => [d.bien.unitsParkingOne, d.bien.unitsParkingMany],
  cellar: (d) => [d.bien.unitsCellarOne, d.bien.unitsCellarMany],
  other: (d) => [d.bien.unitsOtherOne, d.bien.unitsOtherMany],
};

/** The lots as the grid shows them, computed here so the client only renders. */
export function lotViews(card: PropertyCard, demo: DemoData, d: Dict, locale: Locale): LotCardView[] {
  const meta = rentStatusMeta(d);
  const owedBadge = (standing: Parameters<typeof standingText>[0]) => {
    const text = standingText(standing, d, locale);
    return text.behind ? { label: text.badge, color: meta.late.color } : null;
  };
  const lines = new Map(card.lots.map((l) => [l.unit.id, l]));
  return sortedUnits(card).map((unit) => {
    const line = lines.get(unit.id) ?? null;
    const draft = line && line.vacant ? line.drafts[line.drafts.length - 1] : undefined;
    const progress = draft ? dossierOf(demo, draft) : null;
    const state: LotState = !isLettable(unit) ? "annex" : line && line.lease && !line.vacant ? ((line.standing?.overdueCents ?? 0) > 0 ? "behind" : "let") : draft ? "draft" : "vacant";
    return {
      id: unit.id,
      href: `/app/biens/${card.property.id}/lots/${unit.id}`,
      label: unit.label,
      family: lotFamilyOf(unit),
      kindLabel: (KIND_LABEL[unit.kind] ?? KIND_LABEL.other)(d),
      kind: unit.kind === "commercial" || unit.kind === "office" ? "commercial" : "apartment",
      cover: unitCover(card.cover, unit),
      photoUrl: unit.photoUrl ?? card.property.photoUrl ?? null,
      photoThumbUrl: (unit.photoUrl ? unit.photoThumbUrl : card.property.photoThumbUrl) ?? null,
      floor: unit.floor && unit.floor !== "—" ? unit.floor : "",
      areaLabel: unit.areaSqm > 0 ? fmt(d.biens.sqm, { n: unit.areaSqm }) : "",
      bedroomsLabel: unit.bedrooms ? plural(locale, unit.bedrooms, d.biens.bedroomOne, d.biens.bedroomMany) : "",
      tenant: line ? line.tenantNames.join(", ") : "",
      draftLabel: progress ? fmt(d.biens.draftProgress, { done: progress.done, total: progress.total }) : "",
      rentLabel: line && line.lease ? fmt(d.biens.perMonth, { amount: eurosWhole(line.monthlyCents, locale) }) : "",
      // A lot that is behind says how much, every month together: the month's status alone hides the months before it.
      status: owedBadge(line?.standing ?? null) ?? (line?.status ? { label: meta[line.status].label, color: meta[line.status].color } : null),
      lettable: isLettable(unit),
      state,
      floorRank: floorRank(unit.floor),
      areaSqm: unit.areaSqm > 0 ? unit.areaSqm : 0,
      monthlyCents: line && line.lease ? line.monthlyCents : 0,
      owedCents: line?.standing?.overdueCents ?? 0,
    };
  });
}

function KpiTile({ icon, value, label, tone = "brand", className = "" }: { icon: React.ReactNode; value: string; label: string; tone?: "brand" | "bad"; className?: string }) {
  return (
    // A narrow tile (beside the photo on a small laptop, two abreast on a phone) puts its icon above the figure, so a
    // long word ("Belegungsquote") or amount is never cut; from 11rem it sits beside it.
    <Card className={`@container p-3.5 ${className}`}>
      <div className="flex flex-col items-start gap-2 @min-[11rem]:flex-row @min-[11rem]:items-center @min-[11rem]:gap-3">
        <span className={"flex h-9 w-9 shrink-0 items-center justify-center rounded-xl " + (tone === "bad" ? "bg-red-100 text-red-700" : "bg-brand-50 text-brand-700")}>{icon}</span>
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-bold tabular-nums leading-tight text-ink">{value}</p>
          <p className="text-xs leading-snug text-ink-soft">{label}</p>
        </div>
      </div>
    </Card>
  );
}

export default function BuildingSheet({
  card,
  demo,
  d,
  locale,
  real,
  tab,
  sampleNote,
}: {
  card: PropertyCard;
  demo: DemoData;
  d: Dict;
  locale: Locale;
  real: boolean;
  tab: Tab;
  sampleNote: string | null;
}) {
  const p = card.property;
  const stats = buildingStats(card);
  const menu = propertyMenu(card, demo, d, locale);
  const parts = unitComposition(card).map(({ kind, n }) => {
    const [one, many] = (COMPOSITION[kind] ?? COMPOSITION.other)(d);
    return plural(locale, n, one, many);
  });
  const summary = parts.length > 0 ? fmt(d.bien.buildingSummary, { lots: plural(locale, stats.lots, d.biens.lotOne, d.biens.lotMany), parts: parts.join(", ") }) : "";
  const rate = stats.occupancyRate === null ? d.common.none : new Intl.NumberFormat(INTL_LOCALE[locale], { style: "percent", maximumFractionDigits: 0 }).format(stats.occupancyRate);

  return (
    <div>
      <div className="mb-3">
        <BackLink href="/app/biens" label={d.biens.backToList} backLabel={d.common.back} />
      </div>

      {/* On a phone: the facts first, one full-width Modifier, the figures with what is owed leading, then the photograph as a wide strip when there is one (e2e/tests/property-phone.spec.ts). */}
      <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className={`relative aspect-[4/3] w-full overflow-hidden rounded-2xl max-sm:order-last max-sm:aspect-[16/9] ${p.photoUrl ? "" : "max-sm:hidden"}`} data-cover>
          <PropertyPhoto url={p.photoUrl} kind="building" cover={card.cover} plate alt={fmt(d.biens.photoAlt, { property: p.name })} rounded="rounded-2xl" />
          {p.photoUrl && <PhotoViewer url={p.photoUrl} title={p.name} label={d.bien.viewPhotos} closeLabel={d.common.close} />}
          {!p.photoUrl && <CoverAdd propertyId={p.id} labels={{ add: d.modify.coverAdd, sending: d.modify.coverSending, failed: d.modify.failed }} />}
        </div>
        <div className="@container min-w-0 max-sm:flex max-sm:flex-col">
          <Badge className="bg-brand-100 text-brand-800 max-sm:self-start">
            <Icon name="properties" size={12} />
            {d.bien.badgeBuilding}
          </Badge>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3 max-sm:contents">
            <h1 className="min-w-0 font-display text-2xl font-bold tracking-tight text-ink max-sm:order-2 max-sm:mt-2 sm:text-3xl">{p.name}</h1>
            <div className="max-sm:order-5 max-sm:mt-4">
              <ModifyMenu groups={menu.groups} labels={modifyLabels(d)} />
            </div>
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-soft max-sm:order-3">
            <Icon name="pin" size={15} className="shrink-0" />
            {p.address}
          </p>
          {summary && <p className="mt-2 text-sm leading-relaxed text-ink-soft max-sm:order-4">{summary}</p>}

          <div className="mt-4 grid grid-cols-2 gap-3 max-sm:order-6 @3xl:grid-cols-4">
            <KpiTile
              icon={<Icon name="properties" size={18} />}
              value={plural(locale, stats.lots, d.biens.lotOne, d.biens.lotMany)}
              label={`${plural(locale, stats.occupied, d.biens.occupiedOneN, d.biens.occupiedManyN)} · ${plural(locale, stats.vacant, d.biens.vacantOneN, d.biens.vacantManyN)}`}
            />
            <KpiTile icon={<Icon name="team" size={18} />} value={rate} label={d.bien.kpiOccupancyRate} />
            <KpiTile icon={<Icon name="euro" size={18} />} value={eurosWhole(stats.monthlyCents, locale)} label={d.bien.kpiMonthlyRent} />
            {/* What is unpaid past its due date across the lots, every month together: the count of this month's late rents said nothing of the amount. */}
            {card.owed.overdueCents > 0 ? (
              <KpiTile
                icon={<Icon name="alert" size={18} />}
                value={eurosTight(card.owed.overdueCents, locale)}
                label={plural(locale, card.owed.tenanciesBehind, d.bien.kpiOwedOne, d.bien.kpiOwedMany)}
                tone="bad"
                className="max-sm:order-first"
              />
            ) : (
              <KpiTile icon={<Icon name="alert" size={18} />} value={String(stats.late)} label={plural(locale, stats.late, d.bien.kpiLateOne, d.bien.kpiLateMany)} tone={stats.late > 0 ? "bad" : "brand"} className="max-sm:order-first" />
            )}
          </div>
        </div>
      </div>

      <TabBar base={`/app/biens/${p.id}`} visible={BUILDING_TABS} tab={tab} d={d} />

      {tab === "apercu" && <Overview card={card} demo={demo} d={d} locale={locale} real={real} />}
      {tab === "lots" && (
        <LotGrid
          lots={lotViews(card, demo, d, locale)}
          counts={lotFamilyCounts(card)}
          labels={lotGridLabels(d, stats.lots)}
          locale={locale}
          action={
            <LotCreate
              propertyId={p.id}
              sampleNote={sampleNote}
              taken={[...card.lots.map((l) => l.unit.label), ...card.annexes.map((u) => u.label)]}
              locale={locale}
              labels={{
                open: d.bien.addLot,
                title: d.bien.addLotTitle,
                label: d.biens.wizUnitLabel,
                kind: d.biens.wizUnitKind,
                kinds: {
                  dwelling: d.bien.lotKindApartment,
                  commercial: d.bien.lotKindCommercial,
                  office: d.bien.lotKindOffice,
                  parking: d.bien.lotKindParking,
                  cellar: d.bien.lotKindCellar,
                  other: d.bien.lotKindOther,
                },
                floor: d.biens.wizFloor,
                area: d.biens.wizSurface,
                rooms: d.biens.wizRooms,
                bedrooms: d.biens.wizBedrooms,
                furnished: d.modify.furnished,
                save: d.common.save,
                cancel: d.common.cancel,
                failed: d.bien.addLotFailed,
                modeAria: d.volume.lotModeAria,
                modeOne: d.volume.lotModeOne,
                modeSeries: d.volume.lotModeSeries,
                series: lotSeriesLabels(d),
                saveSeries: d.volume.seriesSave,
                duplicate: d.volume.lotDuplicate,
                tooMany: d.volume.tooManyLots,
              }}
            />
          }
        />
      )}
      {tab === "finances" && <PropertyFinances card={card} demo={demo} d={d} locale={locale} real={real} />}
      {tab === "technique" && <Technical card={card} demo={demo} d={d} locale={locale} />}
      {tab === "interventions" && <Interventions card={card} demo={demo} d={d} locale={locale} real={real} />}
      {tab === "documents" && <Documents card={card} demo={demo} d={d} locale={locale} real={real} />}
      {tab === "historique" && <History card={card} demo={demo} d={d} locale={locale} />}
    </div>
  );
}
