"use client";

import { useEffect, useRef, useState } from "react";

/** Asks the history on screen to show every month, the folded ones included. */
export const SHOW_ALL_EVENT = "morada:history-all";

/**
 * Opens one month of a lot's history and brings it into view: unfolded if it
 * waited behind "see everything", its row open on its reminders and papers.
 * The rows carry their rent period's id, so an entry of the Actions menu (or
 * an address naming the month) lands on the right one.
 */
export function showMonth(periodId: string): void {
  const row = document.getElementById(periodId);
  if (!row) return;
  if (row.hasAttribute("data-extra")) {
    row.closest("[data-history]")?.setAttribute("data-all", "");
    window.dispatchEvent(new Event(SHOW_ALL_EVENT));
  }
  const details = row.querySelector("details");
  if (details) details.open = true;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  row.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
}

/**
 * The history shows the latest months and every month still open; the rest
 * waits behind this button. It folds and unfolds the list it sits in (marked
 * `data-history`), whose folded rows carry `data-extra`.
 */
export default function HistoryMore({ more, less }: { more: string; less: string }) {
  const [all, setAll] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.closest("[data-history]")?.toggleAttribute("data-all", all);
  }, [all]);
  useEffect(() => {
    const on = () => setAll(true);
    window.addEventListener(SHOW_ALL_EVENT, on);
    return () => window.removeEventListener(SHOW_ALL_EVENT, on);
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded={all}
      onClick={() => setAll((v) => !v)}
      className="tactile mt-3 inline-flex min-h-10 items-center rounded-xl border border-sand-200 bg-white px-3.5 text-sm font-semibold text-brand-800 transition hover:border-brand-200 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-sm:min-h-11"
    >
      {all ? less : more}
    </button>
  );
}
