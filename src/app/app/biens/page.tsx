import Link from "next/link";
import { Badge, Card, EmptyState, PageHeader } from "@/components/pro/ui";
import { buttonClass } from "@/components/pro/button-class";
import { Icon } from "@/components/pro/icons";
import { ChipLink } from "@/components/gestion/filters";
import { Pagination } from "@/components/gestion/bits";
import ListTools from "@/components/gestion/ListTools";
import PropertyPhoto from "@/components/gestion/PropertyPhoto";
import { dossierOf } from "@/lib/gestion/dossier";
import { propertyGlances, type PropertyGlance } from "@/lib/gestion/property-glance";
import { workspaceScore } from "@/lib/gestion/score-view";
import { eurosTight, standingText } from "@/lib/gestion/standing-view";
import { getDemo } from "@/lib/demo";
import type { DemoData } from "@/lib/demo";
import {
  buildPortfolio,
  occupancyOf,
  portfolioTotals,
  propertyHay,
  type PropertyCard,
  type PropertyKind,
  type UnitLine,
} from "@/lib/gestion/portfolio";
import { euros, eurosWhole, formatDate, formatMonth, formatNumber, formatPct, rentStatusMeta } from "@/lib/types";
import { fold } from "@/lib/fold";
import { pageRequest } from "@/lib/demo/scope";
import { CARDS_PAGE, TOOLS_FROM, addressOf, byLabel, matchesAll, paginate, queryWords, sortOf } from "@/lib/gestion/volume";
import { getI18n } from "@/lib/i18n";
import { fmt, plural, type Locale } from "@/lib/i18n/config";
import type { Dict } from "@/lib/i18n";

/**
 * Biens — the portfolio, read in a few seconds.
 *
 * One card per property, photograph first, and underneath only what tells an
 * owner whether that property is fine this month: who lives there, what it
 * brings in, whether the rent arrived. Everything technical waits on the
 * property page. The figures come from the portfolio projection, so a sample
 * cabinet and a real account compute the same way.
 */

/** The orders the portfolio can take (`?tri=`): as recorded by default. */
const SORTS = ["ajout", "nom", "lots", "vacants", "loyer", "retard"] as const;
/** Dossiers in preparation named on a building's card before the rest is counted. */
const DRAFTS_SHOWN = 2;

const KIND_PARAM: Record<string, PropertyKind> = {
  immeubles: "building",
  maisons: "house",
  appartements: "apartment",
  commerciaux: "commercial",
};

function kindLabel(d: Dict, kind: PropertyKind): string {
  return {
    building: d.biens.kindBuilding,
    house: d.biens.kindHouse,
    apartment: d.biens.kindApartment,
    commercial: d.biens.kindCommercial,
  }[kind];
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-lg bg-sand-100 px-2 py-0.5 text-xs font-semibold text-ink-soft">{children}</span>
  );
}

function OccupancyBadge({ card, d }: { card: PropertyCard; d: Dict }) {
  const state = occupancyOf(card);
  if (state === "occupied") return <Badge className="bg-emerald-100 text-emerald-800">{d.biens.occupiedOne}</Badge>;
  if (state === "vacant") return <Badge className="bg-sand-100 text-ink-soft">{d.biens.vacantLabel}</Badge>;
  return <Badge className="bg-amber-100 text-amber-800">{d.biens.partiallyOccupied}</Badge>;
}

/** The single tenancy: tenant, rent, and whether this month arrived. */
/**
 * Three small tiles under the tenancy: the file's open points, the
 * interventions under way, the pieces on record. A tile takes a colour only
 * when it asks for something.
 */
function Glance({ glance, d, locale }: { glance: PropertyGlance | undefined; d: Dict; locale: Locale }) {
  if (!glance) return null;
  const t = d.biens.glance;
  const tiles: Array<{ key: string; label: string; value: string; tone: "plain" | "quiet" | "warn" | "late" }> = [
    {
      key: "compliance",
      label: t.compliance,
      value: glance.applicable === 0 ? d.common.none : glance.open === 0 ? t.complianceOk : fmt(t.complianceOpen, { n: formatNumber(glance.open, locale) }),
      tone: glance.applicable === 0 ? "quiet" : glance.late > 0 ? "late" : glance.open > 0 ? "warn" : "plain",
    },
    {
      key: "requests",
      label: t.requests,
      value: glance.requests === 0 ? t.requestsNone : fmt(t.requestsOpen, { n: formatNumber(glance.requests, locale) }),
      tone: glance.requests === 0 ? "quiet" : "plain",
    },
    {
      key: "documents",
      label: t.documents,
      value: glance.documents === 0 ? t.documentsNone : formatNumber(glance.documents, locale),
      tone: glance.documents === 0 ? "quiet" : "plain",
    },
  ];
  return (
    <dl className="property-glance" data-glance>
      {tiles.map((tile) => (
        <div key={tile.key} data-glance-tile={tile.key} data-tone={tile.tone}>
          <dt>{tile.label}</dt>
          <dd>{tile.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SingleTenancy({ line, demo, d, locale }: { line: UnitLine; demo: DemoData; d: Dict; locale: Locale }) {
  const meta = rentStatusMeta(d);
  const owed = standingText(line.standing, d, locale);
  if (line.vacant) {
    // A dossier in preparation is said as such: the lot is free, and the
    // owner can see who it names and how far it got before opening the sheet.
    const draft = line.drafts[line.drafts.length - 1];
    const progress = draft ? dossierOf(demo, draft) : null;
    return (
      <div className="mt-3 border-t border-sand-100 pt-3">
        <p className="truncate text-sm text-ink-soft">{draft ? demo.leaseTenantNames(draft).join(", ") || d.common.none : d.common.none}</p>
        <p className="mt-0.5 text-sm tabular-nums text-ink-soft">
          {progress ? fmt(d.biens.draftProgress, { done: progress.done, total: progress.total }) : d.biens.noTenant}
        </p>
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-1.5 border-t border-sand-100 pt-3">
      <p className="flex items-center gap-1.5 truncate text-sm text-ink">
        <Icon name="user" size={14} className="shrink-0 text-ink-soft" />
        {line.tenantNames.join(", ") || d.common.none}
      </p>
      <p className="flex items-center gap-1.5 text-sm tabular-nums text-ink">
        <Icon name="calendar" size={14} className="shrink-0 text-ink-soft" />
        {fmt(d.biens.perMonth, { amount: eurosWhole(line.monthlyCents, locale) })}
      </p>
      {owed.behind ? (
        // Behind on any month, this one or an earlier one: the card says how much, every month together.
        <p className="flex items-center gap-1.5 pt-0.5 text-sm" data-owed>
          <span className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-semibold tabular-nums ${meta.late.color}`}>
            <Icon name="alert" size={13} />
            {owed.badge}
          </span>
        </p>
      ) : (
        line.status && (
          <p className="flex items-center gap-1.5 pt-0.5 text-sm">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-semibold ${
                meta[line.status].color
              }`}
            >
              {line.status === "paid" && <Icon name="check" size={13} />}
              {line.status === "paid" && line.period
                ? fmt(d.biens.paidOn, { date: formatDate(line.period.dueDate, locale) })
                : meta[line.status].label}
            </span>
          </p>
        )
      )}
    </div>
  );
}

/** A building: how the month is going across its lots, in one bar. */
function BuildingTenancy({ card, demo, d, locale }: { card: PropertyCard; demo: DemoData; d: Dict; locale: Locale }) {
  // A lot with a dossier in preparation is said as such, like a single home is.
  const drafts = card.lots.flatMap((line) => (line.vacant && line.drafts.length > 0 ? [{ line, progress: dossierOf(demo, line.drafts[line.drafts.length - 1]) }] : []));
  const segments: Array<{ key: string; n: number; label: string; bar: string; dot: string }> = [
    {
      key: "paid",
      n: card.mix.paid ?? 0,
      label: plural(locale, card.mix.paid ?? 0, d.biens.mixPaidOne, d.biens.mixPaidMany),
      bar: "bg-emerald-500",
      dot: "bg-emerald-500",
    },
    {
      key: "partial",
      n: (card.mix.partial ?? 0) + (card.mix.pending ?? 0) + (card.mix.upcoming ?? 0),
      label: plural(
        locale,
        (card.mix.partial ?? 0) + (card.mix.pending ?? 0) + (card.mix.upcoming ?? 0),
        d.biens.mixPartialOne,
        d.biens.mixPartialMany,
      ),
      bar: "bg-amber-400",
      dot: "bg-amber-400",
    },
    {
      key: "late",
      n: card.mix.late ?? 0,
      label: plural(locale, card.mix.late ?? 0, d.biens.mixLateOne, d.biens.mixLateMany),
      bar: "bg-red-500",
      dot: "bg-red-500",
    },
  ];
  const total = segments.reduce((a, s) => a + s.n, 0);

  return (
    <div className="mt-3 border-t border-sand-100 pt-3">
      <p className="text-sm tabular-nums text-ink-soft">
        {plural(locale, card.occupied, d.biens.occupiedOneN, d.biens.occupiedManyN)}
        {" \u00b7 "}
        {plural(locale, card.vacant, d.biens.vacantOneN, d.biens.vacantManyN)}
      </p>
      {drafts.slice(0, DRAFTS_SHOWN).map(({ line, progress }) => (
        <p key={line.unit.id} className="mt-1 truncate text-sm tabular-nums text-ink-soft">
          {line.unit.label}
          {" \u00b7 "}
          {fmt(d.biens.draftProgress, { done: progress.done, total: progress.total })}
        </p>
      ))}
      {drafts.length > DRAFTS_SHOWN && (
        <p className="mt-1 text-sm tabular-nums text-ink-soft" data-drafts-more>
          {plural(locale, drafts.length - DRAFTS_SHOWN, d.volume.moreDraftsOne, d.volume.moreDraftsMany)}
        </p>
      )}
      {total > 0 ? (
        <>
          <p className="mt-2.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            {fmt(d.biens.rentsOf, { month: formatMonth(monthOf(card), locale) })}
          </p>
          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-sand-200" aria-hidden>
            {segments
              .filter((s) => s.n > 0)
              .map((s) => (
                <span key={s.key} className={s.bar} style={{ width: `${(s.n / total) * 100}%` }} />
              ))}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1">
            {segments
              .filter((s) => s.n > 0)
              .map((s) => (
                <li key={s.key} className="flex items-center gap-1.5 text-[12px] tabular-nums text-ink-soft">
                  <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden />
                  {s.label}
                </li>
              ))}
          </ul>
          {/* The bar counts this month's rents; this is the money behind, every month together. */}
          {card.owed.overdueCents > 0 && (
            <p className="mt-2 flex items-center gap-1.5 text-[12px] font-semibold tabular-nums text-red-700" data-owed>
              <Icon name="alert" size={13} />
              {fmt(d.bien.owedBadge, { amount: eurosTight(card.owed.overdueCents, locale) })}
            </p>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm tabular-nums text-ink">
          {fmt(d.biens.perMonth, { amount: eurosWhole(card.monthlyCents, locale) })}
        </p>
      )}
    </div>
  );
}

/** The month the card is reporting on, taken from the periods it found. */
function monthOf(card: PropertyCard): string {
  const p = card.lots.find((l) => l.period)?.period;
  return p ? p.period : "";
}

export default async function BiensPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; occupation?: string; q?: string; tri?: string; page?: string; taille?: string }>;
}) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const demo = await getDemo();
  const all = buildPortfolio(demo);

  const kindFilter = KIND_PARAM[params.type ?? ""];
  const vacantOnly = params.occupation === "vacants";
  const inView = all
    .filter((c) => (kindFilter ? c.kind === kindFilter : true))
    .filter((c) => (vacantOnly ? c.vacant > 0 : true));

  // The words of the search (a name, a street, a lot, a tenant), then the order, then one page of cards.
  const query = (params.q ?? "").trim();
  const words = queryWords(query);
  const found = words.length === 0 ? inView : inView.filter((c) => matchesAll(fold(propertyHay(c)), words));
  const sort = sortOf(params.tri, SORTS, "ajout");
  const ordered =
    sort === "ajout"
      ? found
      : [...found].sort((a, b) => {
          const byName = byLabel(a.property.name, b.property.name);
          if (sort === "lots") return b.lots.length - a.lots.length || byName;
          if (sort === "vacants") return b.vacant - a.vacant || byName;
          if (sort === "loyer") return b.monthlyCents - a.monthlyCents || byName;
          if (sort === "retard") return b.owed.overdueCents - a.owed.overdueCents || byName;
          return byName;
        });
  const { rows: filtered, paging } = paginate(ordered, pageRequest(params, CARDS_PAGE));
  // The cards' glance, read once for the whole list.
  const glances = propertyGlances(demo, workspaceScore(demo));
  const tri = sort !== "ajout" ? sort : null;

  const totals = portfolioTotals(all);

  const countOf = (k: PropertyKind) => all.filter((c) => c.kind === k).length;
  const kept = { type: params.type ?? null, occupation: vacantOnly ? "vacants" : null };
  /** A view's address: the search and the order follow, the page starts again. */
  const href = (type: string | undefined, vacant: boolean) => addressOf("/app/biens", { type, occupation: vacant ? "vacants" : null, q: query, tri });
  const pageHref = (page: number) => addressOf("/app/biens", { ...kept, q: query, tri, page: page > 1 ? page : null, taille: params.taille ?? null });
  const chips: Array<{ slug?: string; label: string; value: number }> = [
    { label: d.biens.filterAll, value: all.length },
    { slug: "immeubles", label: d.biens.filterBuilding, value: countOf("building") },
    { slug: "maisons", label: d.biens.filterHouse, value: countOf("house") },
    { slug: "appartements", label: d.biens.filterApartment, value: countOf("apartment") },
    { slug: "commerciaux", label: d.biens.filterCommercial, value: countOf("commercial") },
  ];

  const addButton = (
    <Link
      href="/app/biens/nouveau"
      className={buttonClass("primary", "md", "tactile")}
    >
      <Icon name="plus" size={16} />
      {d.biens.addProperty}
    </Link>
  );

  // The way back for a property taken off the screens: shown only when one was.
  const archivedCount = demo.ARCHIVED_PROPERTIES.length;
  const archivedLink =
    archivedCount > 0 ? (
      <p className="mt-6 text-center text-sm">
        <Link href="/app/biens/archives" className="font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
          {d.biens.archivedLink} ({archivedCount})
        </Link>
      </p>
    ) : null;

  if (all.length === 0) {
    return (
      <div>
        <PageHeader title={d.biens.title} subtitle={d.biens.subtitle} actions={addButton} />
        <EmptyState icon="properties" title={d.biens.emptyFirstTitle} body={d.biens.emptyFirstBody} action={addButton} />
        {archivedLink}
      </div>
    );
  }

  // Under each figure, what a larger portfolio is read by: its lots and area, its occupancy rate, its rent per
  // square metre. A line appears only when there is something to say (several lots, a known area).
  const several = totals.lots > totals.properties;
  const kpis: Array<{ label: string; value: string; icon: "properties" | "user" | "key" | "euro"; sub?: string }> = [
    {
      label: d.biens.kpiTotal,
      value: formatNumber(totals.properties, locale),
      icon: "properties",
      sub:
        [several ? plural(locale, totals.lots, d.biens.lotOne, d.biens.lotMany) : "", totals.areaSqm > 0 ? fmt(d.biens.sqm, { n: formatNumber(Math.round(totals.areaSqm), locale) }) : ""]
          .filter(Boolean)
          .join(" \u00b7 ") || undefined,
    },
    {
      label: d.biens.kpiOccupied,
      value: formatNumber(totals.occupied, locale),
      icon: "user",
      sub: several && totals.occupancyPct !== null ? fmt(d.volume.kpiOccupancy, { pct: formatPct(totals.occupancyPct, locale) }) : undefined,
    },
    { label: d.biens.kpiVacant, value: formatNumber(totals.vacant, locale), icon: "key" },
    {
      label: d.biens.kpiRent,
      value: eurosWhole(totals.monthlyCents, locale),
      icon: "euro",
      sub: totals.rentPerSqmCents !== null ? fmt(d.volume.kpiRentPerSqm, { amount: euros(totals.rentPerSqmCents, locale) }) : undefined,
    },
  ];

  return (
    <div>
      <PageHeader title={d.biens.title} subtitle={d.biens.subtitle} actions={addButton} />

      <div className="crm-property-stats mb-6 grid grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label} className="flex items-center gap-3 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sand-100 text-ink-soft">
              <Icon name={k.icon} size={17} />
            </span>
            <div className="min-w-0">
              <p className="font-display text-xl font-bold tabular-nums leading-tight text-ink">{k.value}</p>
              <p className="truncate text-xs text-ink-soft">{k.label}</p>
              {k.sub && (
                <p className="mt-0.5 truncate text-xs tabular-nums text-ink-soft" data-kpi-sub>
                  {k.sub}
                </p>
              )}
            </div>
          </Card>
        ))}
      </div>

      <div className="scroll-x mb-5 flex gap-2">
        {chips.map((c) => (
          <ChipLink
            key={c.label}
            href={href(c.slug, vacantOnly)}
            active={(params.type ?? "") === (c.slug ?? "")}
            count={c.value}
          >
            {c.label}
          </ChipLink>
        ))}
        <span className="my-1 w-px shrink-0 bg-sand-200" aria-hidden />
        <ChipLink href={href(params.type, !vacantOnly)} active={vacantOnly}>
          {d.biens.filterVacant}
        </ChipLink>
        {(params.type || vacantOnly) && <ChipLink href={addressOf("/app/biens", { q: query, tri })}>{d.common.resetFilters}</ChipLink>}
      </div>

      {(all.length > TOOLS_FROM || query !== "") && (
        <ListTools
          base="/app/biens"
          keep={kept}
          q={query}
          sort={{
            value: sort,
            fallback: "ajout",
            options: [
              { value: "ajout", label: d.volume.sortAdded },
              { value: "nom", label: d.volume.sortName },
              { value: "lots", label: d.volume.sortPropertyLots },
              { value: "vacants", label: d.volume.sortPropertyVacant },
              { value: "loyer", label: d.volume.sortPropertyRent },
              { value: "retard", label: d.volume.sortPropertyOwed },
            ],
          }}
          labels={{ search: d.volume.searchProperties, sort: d.volume.sortAria, reset: d.common.resetFilters }}
        />
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon="properties"
          title={d.biens.emptyTitle}
          body={d.biens.emptyBody}
          action={
            <Link href="/app/biens" className="text-sm font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">
              {d.common.resetFilters}
            </Link>
          }
        />
      ) : (
        <div className="stagger-rise grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((card) => {
            const p = card.property;
            const single = card.single;
            return (
              <Link key={p.id} href={`/app/biens/${p.id}`} className="group">
                <Card className="crm-property-card flex h-full flex-col overflow-hidden p-0 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5 group-hover:border-brand-100 group-hover:shadow-md">
                  <div className="aspect-[16/10] w-full overflow-hidden">
                    <PropertyPhoto
                      url={p.photoUrl}
                      thumbUrl={p.photoThumbUrl}
                      kind={card.kind}
                      cover={card.cover}
                      plate
                      alt={fmt(d.biens.photoAlt, { property: p.name })}
                      rounded=""
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="min-w-0 truncate font-display text-base font-bold text-ink group-hover:text-brand-700">
                        {p.name}
                      </h2>
                      <OccupancyBadge card={card} d={d} />
                    </div>
                    <p className="mt-1 flex items-center gap-1 truncate text-xs text-ink-soft">
                      <Icon name="pin" size={13} className="shrink-0" />
                      <span className="truncate">{p.address}</span>
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Chip>{kindLabel(d, card.kind)}</Chip>
                      {single ? (
                        <>
                          {single.unit.areaSqm > 0 && <Chip>{fmt(d.biens.sqm, { n: single.unit.areaSqm })}</Chip>}
                          {single.unit.bedrooms ? (
                            <Chip>{plural(locale, single.unit.bedrooms, d.biens.bedroomOne, d.biens.bedroomMany)}</Chip>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <Chip>{plural(locale, card.lots.length, d.biens.lotOne, d.biens.lotMany)}</Chip>
                          {card.areaSqm > 0 && <Chip>{fmt(d.biens.sqm, { n: formatNumber(Math.round(card.areaSqm), locale) })}</Chip>}
                        </>
                      )}
                    </div>

                    <div className="mt-auto">
                      {single ? (
                        <SingleTenancy line={single} demo={demo} d={d} locale={locale} />
                      ) : (
                        <BuildingTenancy card={card} demo={demo} d={d} locale={locale} />
                      )}
                    </div>
                    <Glance glance={glances.get(p.id)} d={d} locale={locale} />
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {filtered.length > 0 && (paging.pages > 1 || query !== "") && (
        <div className="crm-doc-foot">
          <p className="crm-bank-count" data-list-count>{fmt(d.volume.rowsShown, { from: (paging.page - 1) * paging.size + 1, to: (paging.page - 1) * paging.size + filtered.length, total: paging.total })}</p>
          <Pagination page={paging.page} pages={paging.pages} hrefFor={pageHref} labels={{ prev: d.common.pagePrev, next: d.common.pageNext, pageOf: fmt(d.common.pageOf, { page: paging.page, pages: paging.pages }) }} />
        </div>
      )}
      {archivedLink}
    </div>
  );
}
