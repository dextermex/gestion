"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { Icon } from "@/components/pro/icons";
import PropertyPhoto from "@/components/gestion/PropertyPhoto";
import type { PropertyKind } from "@/lib/gestion/portfolio";
import { useMediaQuery } from "@/lib/hooks";
import { fmt } from "@/lib/i18n/config";
import { fold } from "@/lib/fold";

/** One lot's line, worded and coloured on the server; the browser only lists, filters and selects. */
export interface RentRow {
  key: string;
  /** The address that selects it, the view and the month kept. */
  href: string;
  title: string;
  /** The tenants and the monthly rent ("Ana Santos · 2.240 €/mois"). */
  sub: string;
  /** What is left to pay, as the line counts it; null when nothing is. */
  amount: string | null;
  tone: "late" | "partial" | "upcoming" | "paid";
  /** The state in a word ("En retard"). */
  status: string;
  /** What the state concerns, on a line of its own ("Retard sur juil., août", "Échéance le 5 déc."). */
  note: string | null;
  noteTone: "late" | "partial" | "soft";
  /** The badge's colours, from the status colour map. */
  statusClass: string;
  photoUrl: string | null;
  photoThumbUrl: string | null;
  kind: PropertyKind;
  /** The words a search matches: lot, property, address, tenants, folded to plain lower case. */
  search: string;
}

export interface MonthOption {
  /** What the address names ("2026-07", a property's id), or "" for everything. */
  value: string;
  label: string;
  href: string;
}

/** A filter of the list as a menu: the month, the property. */
export interface ListSelect {
  id: string;
  /** What it filters, for a reader that does not see the layout. */
  label: string;
  value: string;
  options: MonthOption[];
}

export interface RentListLabels {
  list: string;
  detail: string;
  search: string;
  /** "Aucun bien ne correspond à « {q} »." */
  noMatch: string;
}

/** Side by side from here; below it the list and a lot's history are two screens. */
const WIDE = "(min-width: 1280px)";
/** A search field is worth its place once the list no longer fits on a screen. */
const SEARCH_FROM = 8;
const AMOUNT: Record<RentRow["tone"], string> = { late: "text-red-700", partial: "text-orange-700", upcoming: "text-ink", paid: "text-emerald-700" };
const NOTE: Record<RentRow["noteTone"], string> = { late: "font-medium text-red-700", partial: "font-medium text-orange-700", soft: "text-ink-soft" };


/**
 * Loyers' list, one line per lot, and the selected lot's history beside it.
 *
 * Choosing a lot is an address (`?bien=`), so a reload, a shared link and the
 * back button all keep it. On a wide screen the choice replaces the address
 * (the list stays where it is, back leaves the page in one press); on a phone
 * the history is a screen of its own, pushed, so the back gesture returns to
 * the list.
 */
export default function RentList({
  rows,
  selected,
  explicit,
  toolbar,
  after,
  selects,
  labels,
  empty,
  detail,
}: {
  rows: RentRow[];
  /** The lot whose history is on screen. */
  selected: string | null;
  /** The address names it (or one of its months): on a phone, the history is what shows. */
  explicit: boolean;
  /** The views (segments), drawn on the server. */
  toolbar: ReactNode;
  /** Beside the selects: the way back to the property the list is narrowed to. */
  after?: ReactNode;
  /** The month and the property, as menus; a menu with one choice is not drawn. */
  selects: ListSelect[];
  labels: RentListLabels;
  /** What the list says when the view holds nothing. */
  empty: ReactNode;
  detail: ReactNode;
}) {
  const router = useRouter();
  const wide = useMediaQuery(WIDE);
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const f = fold(q.trim());
    return f ? rows.filter((r) => r.search.includes(f)) : rows;
  }, [rows, q]);
  // The line answers the press at once; the history follows when the server has drawn it.
  const current = pending && picked ? picked : selected;

  const pick = (ev: MouseEvent<HTMLAnchorElement>, row: RentRow) => {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    setPicked(row.key);
    start(() => {
      if (wide) router.replace(row.href, { scroll: false });
      else router.push(row.href);
    });
  };
  const choose = (select: ListSelect, value: string) => {
    const to = select.options.find((m) => m.value === value);
    if (to) start(() => router.replace(to.href, { scroll: false }));
  };

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <section aria-label={labels.list} className={"min-w-0" + (explicit ? " max-xl:hidden" : "")}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="min-w-0 max-w-full">{toolbar}</div>
          {selects
            .filter((sel) => sel.options.length > 1)
            .map((sel) => (
              <label key={sel.id} className="relative inline-flex shrink-0">
                <span className="sr-only">{sel.label}</span>
                <select
                  value={sel.value}
                  onChange={(e) => choose(sel, e.target.value)}
                  data-list-select={sel.id}
                  className="tactile min-h-10 max-w-[14rem] cursor-pointer appearance-none truncate rounded-xl border border-sand-200/80 bg-white/80 py-1.5 pl-3.5 pr-9 text-sm font-semibold text-ink transition hover:border-brand-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-sm:min-h-11 max-sm:text-base"
                >
                  {sel.options.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft" />
              </label>
            ))}
          {after}
        </div>
        {rows.length > SEARCH_FROM && (
          <label className="relative mb-3 block">
            <span className="sr-only">{labels.search}</span>
            <Icon name="search" size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={labels.search}
              autoComplete="off"
              className="min-h-11 w-full rounded-2xl border border-sand-200/80 bg-white/80 pl-10 pr-3 text-base text-ink placeholder:text-ink-soft/80 focus-visible:border-brand-300 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-600"
            />
          </label>
        )}
        {shown.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-sand-300 bg-white/60 px-5 py-6 text-sm text-ink-soft">{q.trim() ? fmt(labels.noMatch, { q: q.trim() }) : empty}</div>
        ) : (
          <ul className="divide-y divide-sand-200/80 overflow-hidden rounded-3xl border border-sand-200/80 bg-white/80">
            {shown.map((row) => {
              const on = row.key === current;
              return (
                <li key={row.key}>
                  <Link
                    href={row.href}
                    prefetch={false}
                    onClick={(e) => pick(e, row)}
                    aria-current={on ? "true" : undefined}
                    data-rent-row={row.key}
                    className={
                      "flex min-h-[4.5rem] items-center gap-3 px-4 py-3 transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 " +
                      (on ? "bg-brand-50 xl:shadow-[inset_3px_0_0_var(--color-brand-600)]" : "hover:bg-brand-50/50")
                    }
                  >
                    <span aria-hidden className="block h-11 w-11 shrink-0 overflow-hidden rounded-xl">
                      <PropertyPhoto url={row.photoUrl} thumbUrl={row.photoThumbUrl} kind={row.kind} alt="" rounded="rounded-xl" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-[15px] font-semibold text-ink">{row.title}</span>
                        {row.amount && <span className={`shrink-0 text-[15px] font-semibold tabular-nums ${AMOUNT[row.tone]}`}>{row.amount}</span>}
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-[13px] text-ink-soft">{row.sub}</span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${row.statusClass}`}>{row.status}</span>
                      </span>
                      {row.note && <span className={`mt-0.5 block truncate text-xs ${NOTE[row.noteTone]}`}>{row.note}</span>}
                    </span>
                    <Icon name="chevron-right" size={16} className="shrink-0 text-ink-soft/70 xl:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {detail && (
        <section
          aria-label={labels.detail}
          aria-busy={pending || undefined}
          className={
            "min-w-0 transition-opacity duration-200 xl:sticky xl:top-[calc(var(--bar-h)+1rem)] xl:max-h-[calc(100dvh-var(--bar-h)-2rem)] xl:overflow-y-auto xl:overscroll-contain " +
            (explicit ? "" : "max-xl:hidden ") +
            (pending ? "opacity-60" : "")
          }
        >
          {detail}
        </section>
      )}
    </div>
  );
}
