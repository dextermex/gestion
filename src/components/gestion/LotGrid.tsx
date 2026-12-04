"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Badge, Card, Select } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import PropertyPhoto from "@/components/gestion/PropertyPhoto";
import type { PropertyKind } from "@/lib/gestion/portfolio";
import type { Cover } from "@/lib/gestion/cover";
import { NO_FLOOR, lotTotals, type LotFamily, type LotState } from "@/lib/gestion/building";
import { chipClass, chipCountClass } from "@/components/gestion/filters";
import { fold } from "@/lib/fold";
import { byLabel, matchesAll, queryWords } from "@/lib/gestion/volume";
import { NUMBER_LOCALE, fmt, plural, type Locale } from "@/lib/i18n/config";
import { eurosWhole } from "@/lib/types";

/**
 * The lots of a building, photograph first, the way Biens shows properties.
 * Each card says what an owner wants to know before opening the lot: who
 * lives there, what it brings in, whether this month's rent arrived.
 *
 * A building of eight lots and one of three hundred read through the same
 * screen. What changes with size is how much is on it at once: past a few
 * dozen lots they are grouped by floor, each floor saying how many of its
 * lots are let; a filter keeps the lots in one state (free, late, a dossier
 * in preparation); the order can follow the floor, the label, the rent, what
 * is owed or the area; and the lots arrive a few dozen at a time, so three
 * hundred photographs are never asked for at once. The line above the lots
 * adds up what is shown: how many, their area, their rent, what they owe.
 *
 * The filters, the search and the order live in the address, so a view can
 * be reloaded, sent to a colleague or returned to from a lot. The grid or
 * list choice stays the viewer's own, in the browser. Every figure on a card
 * was computed on the server from the same rows the lot's sheet reads; the
 * sums here add those figures up and nothing else.
 */
export interface LotCardView {
  id: string;
  href: string;
  label: string;
  family: LotFamily;
  kindLabel: string;
  kind: PropertyKind;
  /** The lot's own drawing until it has a photograph. */
  cover: Cover;
  photoUrl: string | null;
  /** The photograph at card size, when the storage rendered one. */
  photoThumbUrl?: string | null;
  floor: string;
  areaLabel: string;
  bedroomsLabel: string;
  /** Everyone on the lease; empty when the lot is free. */
  tenant: string;
  /** "Dossier en préparation · 3/9 étapes" on a free lot with a dossier. */
  draftLabel: string;
  rentLabel: string;
  /** This month's rent status on a let lot; null when nothing is let. */
  status: { label: string; color: string } | null;
  /** A parking or a cellar is listed, never let: no vacancy badge. */
  lettable: boolean;
  /** What the lot is doing today: the state filter's one question. */
  state: LotState;
  /** Where the floor stands (`floorRank`): the order of the floors and their groups. */
  floorRank: number;
  areaSqm: number;
  /** Rent and charges of the tenancy in force; 0 on a free lot. */
  monthlyCents: number;
  /** Past its due date, every month together; 0 when nothing is owed. */
  owedCents: number;
}

export type LotSort = "etage" | "nom" | "loyer" | "retard" | "surface";
export type LotStateFilter = "all" | "let" | "vacant" | "behind" | "draft";

export interface LotGridLabels {
  title: string;
  filters: Record<"all" | LotFamily, string>;
  viewAria: string;
  viewGrid: string;
  viewList: string;
  search: string;
  noMatch: string;
  vacant: string;
  colLot: string;
  colTenant: string;
  colRent: string;
  colStatus: string;
  open: string;
  /** A cell with nothing to show: the dictionary's placeholder. */
  none: string;
  stateAria: string;
  states: Record<LotStateFilter, string>;
  sortAria: string;
  sorts: Record<LotSort, string>;
  /** The switch that groups the lots by floor. */
  byFloor: string;
  /** "Étage {floor}", for a floor entered as a number. */
  floorHead: string;
  noFloor: string;
  /** "{n} occupé(s)" and "{n} libre(s)", beside a floor's name. */
  letOne: string;
  letMany: string;
  vacantOne: string;
  vacantMany: string;
  /** "{shown} sur {total} lots" */
  countShown: string;
  /** "{n} lot" and "{n} lots", for a floor. */
  lotOne: string;
  lotMany: string;
  /** "{n} m²" and "{amount}/mois": the same words as on a card. */
  sqm: string;
  perMonth: string;
  /** "{amount} en retard" */
  owed: string;
  /** "Afficher {n} lots de plus" */
  more: string;
  reset: string;
}

const VIEW_KEY = "morada_lots_view";
const FAMILIES: readonly ("all" | LotFamily)[] = ["all", "apartments", "commercial", "parking", "other"];
const STATES: readonly LotStateFilter[] = ["all", "let", "vacant", "behind", "draft"];
const SORTS: readonly LotSort[] = ["etage", "nom", "loyer", "retard", "surface"];
/** How many lots arrive at once, and with each "show more". */
export const LOTS_PAGE = 48;
/** Past this many lots the second line appears: the states, the order, the floors, the sums. */
export const LOTS_ORGANISE_FROM = 8;
/** From this many lots a building opens grouped by floor. */
export const GROUP_FROM = 24;

const inState = (lot: LotCardView, state: LotStateFilter): boolean =>
  state === "all" ? true : state === "let" ? lot.state === "let" || lot.state === "behind" : state === "vacant" ? lot.state === "vacant" || lot.state === "draft" : lot.state === state;

const ORDER: Record<LotSort, (a: LotCardView, b: LotCardView) => number> = {
  etage: (a, b) => b.floorRank - a.floorRank || byLabel(a.label, b.label),
  nom: (a, b) => byLabel(a.label, b.label),
  loyer: (a, b) => b.monthlyCents - a.monthlyCents || byLabel(a.label, b.label),
  retard: (a, b) => b.owedCents - a.owedCents || byLabel(a.label, b.label),
  surface: (a, b) => b.areaSqm - a.areaSqm || byLabel(a.label, b.label),
};

const oneOf = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(value ?? "") ? (value as T) : fallback);

/** What a set of lots adds up to, in words: "1 240 m² · 38 400 €/mois · 2 150 € en retard". */
function sumsText(lots: readonly LotCardView[], labels: LotGridLabels, locale: Locale): string {
  const t = lotTotals(lots);
  const area = new Intl.NumberFormat(NUMBER_LOCALE[locale], { maximumFractionDigits: 1 }).format(t.areaSqm);
  return [t.areaSqm > 0 ? fmt(labels.sqm, { n: area }) : "", t.monthlyCents > 0 ? fmt(labels.perMonth, { amount: eurosWhole(t.monthlyCents, locale) }) : "", t.owedCents > 0 ? fmt(labels.owed, { amount: eurosWhole(t.owedCents, locale) }) : ""]
    .filter(Boolean)
    .join(" · ");
}

function LotCardItem({ l, labels }: { l: LotCardView; labels: LotGridLabels }) {
  return (
    <li>
      <Link href={l.href} className="group block h-full">
        <Card className="flex h-full flex-col overflow-hidden p-0 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5 group-hover:border-brand-100 group-hover:shadow-md motion-reduce:group-hover:translate-y-0">
          <div className="relative aspect-[16/10] w-full overflow-hidden">
            <PropertyPhoto url={l.photoUrl} thumbUrl={l.photoThumbUrl} kind={l.kind} cover={l.cover} plate alt={l.label} rounded="" />
            {l.status ? (
              <Badge className={`absolute right-2.5 top-2.5 shadow-sm ${l.status.color}`}>{l.status.label}</Badge>
            ) : l.lettable ? (
              <Badge className="absolute right-2.5 top-2.5 bg-white text-ink shadow-sm">{labels.vacant}</Badge>
            ) : null}
          </div>
          <div className="flex flex-1 flex-col p-4">
            <h3 className="truncate font-display text-base font-bold text-ink group-hover:text-brand-700">{l.label}</h3>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
              {l.floor && (
                <span className="flex items-center gap-1">
                  <Icon name="trending-up" size={13} />
                  {l.floor}
                </span>
              )}
              {l.areaLabel && (
                <span className="flex items-center gap-1">
                  <Icon name="properties" size={13} />
                  {l.areaLabel}
                </span>
              )}
              {l.bedroomsLabel && (
                <span className="flex items-center gap-1">
                  <Icon name="key" size={13} />
                  {l.bedroomsLabel}
                </span>
              )}
            </p>
            <p className="mt-3 flex items-center gap-1.5 truncate text-sm text-ink">
              <Icon name="user" size={14} className="shrink-0 text-ink-soft" />
              <span className="truncate">{l.tenant || l.draftLabel || labels.none}</span>
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm tabular-nums text-ink">
              <Icon name="calendar" size={14} className="shrink-0 text-ink-soft" />
              {l.rentLabel || labels.none}
            </p>
            <div className="mt-auto flex items-center justify-between pt-3">
              <span className="rounded-lg bg-sand-100 px-2 py-0.5 text-xs font-semibold text-ink-soft">{l.kindLabel}</span>
              <Icon name="chevron-right" size={16} className="text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-brand-700" />
            </div>
          </div>
        </Card>
      </Link>
    </li>
  );
}

function LotRow({ l, labels }: { l: LotCardView; labels: LotGridLabels }) {
  return (
    <li>
      <Link href={l.href} className="tactile grid grid-cols-[minmax(0,1fr)_1.5rem] items-center gap-x-3 gap-y-2 px-4 py-3 transition hover:bg-sand-50 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_1.5rem] sm:gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className="h-12 w-16 shrink-0 overflow-hidden rounded-lg">
            <PropertyPhoto url={l.photoUrl} thumbUrl={l.photoThumbUrl} kind={l.kind} cover={l.cover} alt="" rounded="rounded-lg" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-ink">{l.label}</span>
            <span className="block truncate text-xs text-ink-soft">{[l.kindLabel, l.floor, l.areaLabel, l.bedroomsLabel].filter(Boolean).join(" · ")}</span>
          </span>
        </span>
        {/* A phone's second line: who, how much, and the state, instead of hiding them. */}
        <span className="col-start-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink sm:hidden">
          <span className="min-w-0 truncate">{l.tenant || l.draftLabel || labels.none}</span>
          <span className="tabular-nums text-ink-soft">{l.rentLabel || labels.none}</span>
          {l.status ? <Badge className={l.status.color}>{l.status.label}</Badge> : l.lettable ? <Badge className="bg-sand-100 text-ink-soft">{labels.vacant}</Badge> : null}
        </span>
        <span className="hidden min-w-0 truncate text-sm text-ink sm:block">{l.tenant || l.draftLabel || labels.none}</span>
        <span className="hidden text-right text-sm tabular-nums text-ink sm:block">{l.rentLabel || labels.none}</span>
        <span className="hidden justify-end sm:flex">
          {l.status ? <Badge className={l.status.color}>{l.status.label}</Badge> : l.lettable ? <Badge className="bg-sand-100 text-ink-soft">{labels.vacant}</Badge> : null}
        </span>
        <Icon name="chevron-right" size={16} className="text-ink-soft max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center" />
      </Link>
    </li>
  );
}

function ListHead({ labels }: { labels: LotGridLabels }) {
  return (
    <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_1.5rem] gap-3 border-b border-sand-100 bg-sand-50/60 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-soft sm:grid">
      <span>{labels.colLot}</span>
      <span>{labels.colTenant}</span>
      <span className="text-right">{labels.colRent}</span>
      <span className="text-right">{labels.colStatus}</span>
      <span />
    </div>
  );
}

/** The lots as the chosen view lays them: cards four abreast, or rows under one head. */
function LotSet({ lots, view, labels }: { lots: LotCardView[]; view: "grid" | "list"; labels: LotGridLabels }) {
  if (view === "grid") {
    return (
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {lots.map((l) => (
          <LotCardItem key={l.id} l={l} labels={labels} />
        ))}
      </ul>
    );
  }
  return (
    <Card className="overflow-hidden">
      <ListHead labels={labels} />
      <ul className="divide-y divide-sand-100">
        {lots.map((l) => (
          <LotRow key={l.id} l={l} labels={labels} />
        ))}
      </ul>
    </Card>
  );
}

export default function LotGrid({
  lots,
  counts,
  labels,
  locale,
  action,
}: {
  lots: LotCardView[];
  counts: Record<LotFamily, number>;
  labels: LotGridLabels;
  locale: Locale;
  action?: React.ReactNode;
}) {
  const params = useSearchParams();
  const floors = useMemo(() => new Set(lots.map((l) => l.floorRank)).size, [lots]);
  const groupable = floors > 1;
  const [family, setFamily] = useState<"all" | LotFamily>(() => oneOf(params.get("famille"), FAMILIES, "all"));
  const [state, setState] = useState<LotStateFilter>(() => oneOf(params.get("etat"), STATES, "all"));
  const [sort, setSort] = useState<LotSort>(() => oneOf(params.get("tri"), SORTS, "etage"));
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [grouped, setGrouped] = useState(() => (params.get("etages") === "1" ? true : params.get("etages") === "0" ? false : lots.length >= GROUP_FROM));
  const [limit, setLimit] = useState(LOTS_PAGE);
  const [view, setView] = useState<"grid" | "list">("grid");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(VIEW_KEY);
      if (stored === "list" || stored === "grid") setView(stored);
    } catch {
      /* private browsing: the default stands */
    }
  }, []);
  const pick = (v: "grid" | "list") => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignore */
    }
  };

  // The choices go to the address a moment after they are made (a browser allows only so many writes a minute), in
  // place: no page is read again, the history gains no step, and whatever else the address holds (the tab) stays.
  const groupedByDefault = lots.length >= GROUP_FROM;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const url = new URL(window.location.href);
        const put = (key: string, value: string) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
        put("famille", family === "all" ? "" : family);
        put("etat", state === "all" ? "" : state);
        put("tri", sort === "etage" ? "" : sort);
        put("q", query.trim());
        put("etages", grouped === groupedByDefault ? "" : grouped ? "1" : "0");
        const next = `${url.pathname}${url.search}${url.hash}`;
        if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", next);
      } catch {
        /* the address could not be written: the view still works, it only cannot be linked to */
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [family, state, sort, query, grouped, groupedByDefault]);

  const hay = useMemo(() => new Map(lots.map((l) => [l.id, fold(`${l.label} ${l.tenant} ${l.draftLabel} ${l.floor} ${l.kindLabel}`)])), [lots]);
  const inFamily = useMemo(() => lots.filter((l) => family === "all" || l.family === family), [lots, family]);
  const shown = useMemo(() => {
    const words = queryWords(query);
    return inFamily.filter((l) => inState(l, state) && matchesAll(hay.get(l.id) ?? "", words)).sort(ORDER[sort]);
  }, [inFamily, state, query, sort, hay]);
  const countOf = (f: "all" | LotFamily) => (f === "all" ? lots.length : counts[f]);
  const stateCount = (s: LotStateFilter) => inFamily.filter((l) => inState(l, s)).length;
  const filtering = family !== "all" || state !== "all" || query.trim() !== "";
  const narrow = (apply: () => void) => {
    apply();
    setLimit(LOTS_PAGE);
  };

  const visible = shown.slice(0, limit);
  const rest = shown.length - visible.length;
  // By floor only while the order is the floors' own: sorted by rent, the lots are one list.
  const byFloor = grouped && groupable && sort === "etage";
  const groups = useMemo(() => {
    if (!byFloor) return [];
    const out: Array<{ rank: number; all: LotCardView[]; lots: LotCardView[] }> = [];
    const whole = new Map<number, LotCardView[]>();
    for (const l of shown) {
      const list = whole.get(l.floorRank);
      if (list) list.push(l);
      else whole.set(l.floorRank, [l]);
    }
    for (const l of visible) {
      const last = out[out.length - 1];
      if (last && last.rank === l.floorRank) last.lots.push(l);
      else out.push({ rank: l.floorRank, all: whole.get(l.floorRank) ?? [], lots: [l] });
    }
    return out;
  }, [byFloor, shown, visible]);
  const floorName = (group: { rank: number; lots: LotCardView[] }): string => {
    if (group.rank <= NO_FLOOR + 1 && !group.lots[0]?.floor) return labels.noFloor;
    const typed = group.lots[0]?.floor ?? "";
    return /^-?\d+$/.test(typed.trim()) ? fmt(labels.floorHead, { floor: typed.trim() }) : typed || labels.noFloor;
  };
  const sums = sumsText(shown, labels, locale);

  return (
    <div data-lots>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl font-bold tracking-tight text-ink">{labels.title}</h2>
        <div className="scroll-x flex gap-2">
          {FAMILIES.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => narrow(() => setFamily(f))}
              aria-pressed={family === f}
              className={chipClass(family === f)}
            >
              {labels.filters[f]}
              <span className={chipCountClass(family === f)}>{countOf(f)}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="relative block">
            <span className="sr-only">{labels.search}</span>
            <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
            <input
              type="search"
              value={query}
              onChange={(e) => narrow(() => setQuery(e.target.value))}
              placeholder={labels.search}
              className="crm-filter-control w-56 text-ink placeholder:text-ink-soft max-sm:w-full"
            />
          </label>
          <div role="group" aria-label={labels.viewAria} className="flex rounded-full border border-sand-200/80 bg-white/70 p-1">
            {(["grid", "list"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => pick(v)}
                aria-pressed={view === v}
                className={
                  "flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition max-sm:min-h-11 pointer-coarse:min-h-11 " +
                  (view === v ? "bg-brand-700 text-white shadow-sm" : "text-ink-soft hover:text-ink")
                }
              >
                {v === "grid" ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden>
                    <rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" /><rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden>
                    <path d="M5 7h14M5 12h14M5 17h14" />
                  </svg>
                )}
                {v === "grid" ? labels.viewGrid : labels.viewList}
              </button>
            ))}
          </div>
          {action}
        </div>
      </div>

      {/* The second line organises a building that no longer fits on a screen; a handful of lots needs none of it. */}
      {lots.length > LOTS_ORGANISE_FROM && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2" data-lots-organise>
          <div role="group" aria-label={labels.stateAria} className="scroll-x flex gap-2">
            {STATES.filter((s) => s === "all" || s === state || stateCount(s) > 0).map((s) => (
              <button key={s} type="button" onClick={() => narrow(() => setState(s))} aria-pressed={state === s} className={chipClass(state === s)} data-state={s}>
                {labels.states[s]}
                <span className={chipCountClass(state === s)}>{stateCount(s)}</span>
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {groupable && sort === "etage" && (
              <button type="button" onClick={() => setGrouped((g) => !g)} aria-pressed={grouped} className={chipClass(grouped)} data-by-floor>
                {labels.byFloor}
              </button>
            )}
            <Select aria-label={labels.sortAria} value={sort} onChange={(e) => narrow(() => setSort(oneOf(e.target.value, SORTS, "etage")))} className="crm-filter crm-filters-select crm-filter-control">
              {SORTS.map((o) => (
                <option key={o} value={o}>
                  {labels.sorts[o]}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}
      {lots.length > LOTS_ORGANISE_FROM && shown.length > 0 && (
        <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-ink-soft" data-lots-count aria-live="polite">
          <span className="tabular-nums">{fmt(labels.countShown, { shown: shown.length, total: lots.length })}</span>
          {sums && <span className="tabular-nums">· {sums}</span>}
          {filtering && (
            <button
              type="button"
              onClick={() =>
                narrow(() => {
                  setFamily("all");
                  setState("all");
                  setQuery("");
                })
              }
              className="font-semibold text-brand-700 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center"
            >
              {labels.reset}
            </button>
          )}
        </p>
      )}

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sand-200 bg-sand-50/50 px-6 py-12 text-center text-sm text-ink-soft">
          <p>{labels.noMatch}</p>
          {filtering && lots.length <= LOTS_ORGANISE_FROM && (
            <button
              type="button"
              onClick={() =>
                narrow(() => {
                  setFamily("all");
                  setState("all");
                  setQuery("");
                })
              }
              className="mt-2 font-semibold text-brand-700 hover:underline"
            >
              {labels.reset}
            </button>
          )}
        </div>
      ) : byFloor ? (
        <div className="space-y-6">
          {groups.map((g) => {
            const t = lotTotals(g.all);
            return (
              <section key={g.rank} aria-label={floorName(g)} data-floor={g.rank}>
                <h3 className="mb-2.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span className="font-display text-base font-bold text-ink">{floorName(g)}</span>
                  <span className="text-xs font-semibold tabular-nums text-ink-soft">
                    {[plural(locale, g.all.length, labels.lotOne, labels.lotMany), t.lettable > 0 ? `${plural(locale, t.let, labels.letOne, labels.letMany)} · ${plural(locale, t.vacant, labels.vacantOne, labels.vacantMany)}` : "", sumsText(g.all, labels, locale)].filter(Boolean).join(" · ")}
                  </span>
                </h3>
                <LotSet lots={g.lots} view={view} labels={labels} />
              </section>
            );
          })}
        </div>
      ) : (
        <LotSet lots={visible} view={view} labels={labels} />
      )}

      {rest > 0 && (
        <div className="mt-5 flex justify-center">
          <button type="button" onClick={() => setLimit((n) => n + LOTS_PAGE)} className="ui-button inline-flex min-h-10 items-center justify-center rounded-full border border-sand-200 bg-white px-4 py-2 text-sm font-semibold text-ink shadow-sm transition hover:border-brand-300 hover:text-brand-700 max-sm:min-h-11" data-lots-more>
            {fmt(labels.more, { n: Math.min(LOTS_PAGE, rest) })}
          </button>
        </div>
      )}
    </div>
  );
}
