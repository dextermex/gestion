"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/pro/icons";
import { Modal } from "@/components/pro/ui";
import { useDismiss } from "@/lib/useDismiss";
import { PHONE_SHEET_QUERY, useMediaQuery } from "@/lib/hooks";
import { CREATE_EVENT, type CreateDetail } from "@/components/gestion/HeroCreate";
import { showMonth } from "@/components/gestion/HistoryMore";

export interface RentActionsLabels {
  trigger: string;
  close: string;
  pay: string;
  remind: string;
  papers: string;
  lease: string;
  write: string;
  unit: string;
  /** Loyers, filtered to this property (on a property's own sheet). */
  section: string;
}

type Entry = { id: string; label: string; icon: IconName } & ({ href: string } | { run: () => void });

/**
 * What can be done for one lot's rent, behind one button.
 *
 * The rent screen keeps its list and its history plain: recording a payment,
 * reminding, the month's papers, the lease, the tenant's thread and the lot
 * all live here. Nothing moved out of reach: the reminder ladder and the
 * papers still sit inside each month's row, and these entries open that row.
 * On a phone the entries come up as a sheet from the foot of the screen.
 */
export default function RentActions({
  leaseId,
  remindPeriodId,
  papersPeriodId,
  leaseHref,
  writeHref,
  unitHref,
  sectionHref = null,
  labels,
}: {
  leaseId: string;
  /** The month whose reminders are due first; absent when nothing is behind. */
  remindPeriodId: string | null;
  /** The month whose notice and receipt the papers entry opens (the current one). */
  papersPeriodId: string | null;
  leaseHref: string;
  writeHref: string | null;
  /** The lot's sheet; absent on that sheet itself. */
  unitHref: string | null;
  /** Loyers filtered to the property; present on the property's own sheet. */
  sectionHref?: string | null;
  labels: RentActionsLabels;
}) {
  const [open, setOpen] = useState(false);
  const sheet = useMediaQuery(PHONE_SHEET_QUERY);
  const wrapRef = useDismiss<HTMLDivElement>(open && !sheet, () => setOpen(false));
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const entries: Entry[] = [
    {
      id: "pay",
      label: labels.pay,
      icon: "plus",
      run: () => window.dispatchEvent(new CustomEvent<CreateDetail>(CREATE_EVENT, { detail: { kind: "payment", leaseId } })),
    },
    ...(remindPeriodId ? [{ id: "remind", label: labels.remind, icon: "alert" as const, run: () => showMonth(remindPeriodId) }] : []),
    ...(papersPeriodId ? [{ id: "papers", label: labels.papers, icon: "documents" as const, run: () => showMonth(papersPeriodId) }] : []),
    { id: "lease", label: labels.lease, icon: "contract", href: leaseHref },
    ...(writeHref ? [{ id: "write", label: labels.write, icon: "messages" as const, href: writeHref }] : []),
    ...(unitHref ? [{ id: "unit", label: labels.unit, icon: "home" as const, href: unitHref }] : []),
    ...(sectionHref ? [{ id: "section", label: labels.section, icon: "key" as const, href: sectionHref }] : []),
  ];

  // The dropdown opens on its first entry, so the arrows and Enter work at once.
  useEffect(() => {
    if (open && !sheet) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open, sheet]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const choose = (e: Entry) => {
    close(false);
    if ("run" in e) e.run();
  };
  const onMenuKey = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => items[(i + items.length) % items.length]?.focus();
    if (ev.key === "ArrowDown") go(at + 1);
    else if (ev.key === "ArrowUp") go(at - 1);
    else if (ev.key === "Home") go(0);
    else if (ev.key === "End") go(items.length - 1);
    else if (ev.key === "Escape") close(true);
    else if (ev.key === "Tab") return close(false);
    else return;
    ev.preventDefault();
  };

  const item = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink transition hover:bg-sand-50 focus-visible:bg-sand-50 focus-visible:outline-none";
  const sheetItem = "tactile flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] text-ink transition hover:bg-sand-50";

  return (
    <div ref={wrapRef} className="relative shrink-0 max-sm:w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup={sheet ? "dialog" : "menu"}
        data-rent-actions
        className="tactile inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-200 bg-white px-3.5 text-sm font-semibold text-brand-800 transition hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-sm:min-h-12 max-sm:w-full max-sm:justify-center max-sm:text-[15px]"
      >
        {labels.trigger}
        <Icon name="chevron-down" size={15} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      <Modal open={open && sheet} onClose={() => setOpen(false)} title={labels.trigger} closeLabel={labels.close}>
        <ul className="-mx-1 py-1">
          {entries.map((e) => (
            <li key={e.id}>
              {"href" in e ? (
                <Link href={e.href} onClick={() => setOpen(false)} className={sheetItem}>
                  <Icon name={e.icon} size={18} className="shrink-0 text-brand-700" />
                  {e.label}
                </Link>
              ) : (
                <button type="button" onClick={() => choose(e)} className={sheetItem}>
                  <Icon name={e.icon} size={18} className="shrink-0 text-brand-700" />
                  {e.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      </Modal>

      {open && !sheet && (
        <div ref={menuRef} role="menu" aria-label={labels.trigger} onKeyDown={onMenuKey} className="crm-dropdown absolute right-0 z-40 mt-2 w-64 rounded-2xl border border-sand-200 bg-white p-1.5 shadow-lg">
          {entries.map((e) =>
            "href" in e ? (
              <Link key={e.id} href={e.href} role="menuitem" tabIndex={-1} onClick={() => setOpen(false)} className={item}>
                <Icon name={e.icon} size={16} className="shrink-0 text-brand-700" />
                {e.label}
              </Link>
            ) : (
              <button key={e.id} type="button" role="menuitem" tabIndex={-1} onClick={() => choose(e)} className={item}>
                <Icon name={e.icon} size={16} className="shrink-0 text-brand-700" />
                {e.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
