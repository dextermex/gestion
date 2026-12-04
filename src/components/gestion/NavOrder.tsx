"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/pro/ui";
import { Icon, type IconName } from "@/components/pro/icons";
import { ApiProblemNote, useApiProblems } from "@/components/gestion/ApiErrors";
import type { ApiProblem } from "@/lib/api-errors";
import { callJson } from "@/components/gestion/call";
import { fmt } from "@/lib/i18n/config";
import { NAV_ALWAYS, moveInGroup, placeInGroup, orderGroup, type NavPrefs } from "@/lib/gestion/nav-prefs";

/**
 * The menu, arranged by the person who uses it.
 *
 * Each group of the rail is a list: an entry moves up or down inside its
 * group and can be hidden, except the few that are always shown. Nothing
 * changes until "Enregistrer": the choice is then written on the account and
 * the rail redraws from it. Buttons, not dragging: they work the same with a
 * finger, a mouse and a keyboard, and each one says what it does.
 */
export interface NavOrderEntry {
  href: string;
  label: string;
  icon: IconName;
}

export interface NavOrderGroup {
  /** The group's heading; empty for the overview, which stands alone. */
  heading: string;
  entries: NavOrderEntry[];
}

export interface NavOrderLabels {
  up: string;
  down: string;
  hide: string;
  show: string;
  always: string;
  hidden: string;
  save: string;
  saved: string;
  reset: string;
  failed: string;
}

const BACK = "/app/reglages/navigation";

/** The handle a row is dragged by: six dots, no word. */
function Grip() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden className="nav-order-grip">
      {[2, 8, 14].map((y) => (
        <g key={y}>
          <circle cx="2" cy={y} r="1.4" fill="currentColor" />
          <circle cx="8" cy={y} r="1.4" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}

export default function NavOrder({ groups, initial, writable, sampleNote, labels }: { groups: NavOrderGroup[]; initial: NavPrefs; writable: boolean; sampleNote: string | null; labels: NavOrderLabels }) {
  const router = useRouter();
  const problems = useApiProblems();
  // Each group's addresses in the person's order; the stored order names them all once it has been saved.
  const [orders, setOrders] = useState<string[][]>(() => groups.map((g) => orderGroup(g.entries, initial.order).map((e) => e.href)));
  const [hidden, setHidden] = useState<string[]>(initial.hidden);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const byHref = useMemo(() => new Map(groups.flatMap((g) => g.entries).map((e) => [e.href, e])), [groups]);
  const designed = useMemo(() => groups.map((g) => g.entries.map((e) => e.href)), [groups]);
  const changed = hidden.length > 0 || orders.some((o, i) => o.join("|") !== designed[i].join("|"));

  // The entry being dragged and the one it is over: a drop inside its own group only.
  const [drag, setDrag] = useState<{ group: number; href: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const touch = () => {
    setNote(null);
    setProblem(null);
  };
  const move = (group: number, href: string, by: -1 | 1) => {
    touch();
    setOrders((all) => all.map((o, i) => (i === group ? moveInGroup(o, href, by) : o)));
  };
  const drop = (group: number, onto: string) => {
    if (drag && drag.group === group) {
      touch();
      setOrders((all) => all.map((o, i) => (i === group ? placeInGroup(o, drag.href, onto) : o)));
    }
    setDrag(null);
    setOver(null);
  };
  const toggle = (href: string) => {
    touch();
    setHidden((h) => (h.includes(href) ? h.filter((x) => x !== href) : [...h, href]));
  };

  const send = async (order: string[], hide: string[]) => {
    touch();
    if (!writable) {
      setNote(sampleNote ?? "");
      return;
    }
    setBusy(true);
    try {
      const res = await callJson("/api/navigation", "PATCH", { order, hidden: hide }, BACK);
      if (!res) return;
      if (res.ok) {
        setNote(labels.saved);
        router.refresh();
      } else setProblem(problems.of(res.status, res.payload, { fallback: labels.failed }));
    } catch {
      setProblem(problems.network({ fallback: labels.failed }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-nav-order>
      <div className="flex flex-col gap-4">
        {groups.map((g, gi) => (
          <section key={g.heading || "top"} aria-label={g.heading || undefined}>
            <div className="set-card">
              {g.heading && (
                <div className="set-card-head">
                  <h2 className="set-card-title">{g.heading}</h2>
                </div>
              )}
              <ul className="set-rows">
                {orders[gi].map((href, index) => {
                  const entry = byHref.get(href);
                  if (!entry) return null;
                  const always = NAV_ALWAYS.includes(href);
                  const off = hidden.includes(href);
                  const single = orders[gi].length < 2;
                  return (
                    <li
                      key={href}
                      className={"nav-order-row flex items-center gap-3 px-4 py-2.5" + (drag?.href === href ? " is-dragged" : "") + (over === href && drag?.href !== href ? " is-over" : "")}
                      data-nav-entry={href}
                      data-nav-hidden={off || undefined}
                      draggable={!single && !busy}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", href);
                        setDrag({ group: gi, href });
                      }}
                      onDragOver={(e) => {
                        if (drag?.group !== gi) return;
                        e.preventDefault();
                        if (over !== href) setOver(href);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        drop(gi, href);
                      }}
                      onDragEnd={() => {
                        setDrag(null);
                        setOver(null);
                      }}
                    >
                      {!single && <Grip />}
                      <span className={"flex h-9 w-9 shrink-0 items-center justify-center rounded-xl " + (off ? "bg-sand-100 text-ink-soft" : "bg-brand-50 text-brand-700")}>
                        <Icon name={entry.icon} size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={"block truncate text-[15px] font-semibold " + (off ? "text-ink-soft" : "text-ink")}>{entry.label}</span>
                        {(always || off) && <span className="block text-xs text-ink-soft">{always ? labels.always : labels.hidden}</span>}
                      </span>
                      {!single && (
                        <span className="flex shrink-0 items-center">
                          <button
                            type="button"
                            className="tactile flex h-11 w-10 items-center justify-center rounded-lg text-ink-soft transition hover:bg-sand-50 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-30"
                            aria-label={fmt(labels.up, { name: entry.label })}
                            disabled={index === 0 || busy}
                            onClick={() => move(gi, href, -1)}
                          >
                            <Icon name="chevron-down" size={16} className="rotate-180" />
                          </button>
                          <button
                            type="button"
                            className="tactile flex h-11 w-10 items-center justify-center rounded-lg text-ink-soft transition hover:bg-sand-50 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-30"
                            aria-label={fmt(labels.down, { name: entry.label })}
                            disabled={index === orders[gi].length - 1 || busy}
                            onClick={() => move(gi, href, 1)}
                          >
                            <Icon name="chevron-down" size={16} />
                          </button>
                        </span>
                      )}
                      {always ? (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center text-ink-soft/50" aria-hidden="true">
                          <Icon name="lock" size={16} />
                        </span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={!off}
                          aria-label={fmt(off ? labels.show : labels.hide, { name: entry.label })}
                          disabled={busy}
                          onClick={() => toggle(href)}
                          className={"nav-order-switch tactile shrink-0 " + (off ? "" : "is-on")}
                        >
                          <span />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button loading={busy} onClick={() => send(orders.flat(), hidden)}>
          {labels.save}
        </Button>
        {changed && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setOrders(designed);
              setHidden([]);
              void send([], []);
            }}
          >
            {labels.reset}
          </Button>
        )}
        {note && (
          <p role="status" className="text-xs font-semibold text-emerald-800">
            {note}
          </p>
        )}
        <ApiProblemNote problem={problem} className="text-xs font-semibold text-red-700" />
      </div>
    </div>
  );
}
