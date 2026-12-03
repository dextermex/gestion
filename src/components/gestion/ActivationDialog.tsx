"use client";

import { useState } from "react";
import { Button, Modal } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { fmt } from "@/lib/i18n/config";

/** How one tenant's invitation went: mailed, or a link to hand over, or neither. */
export type InviteResult = { name: string; email: string; link: string | null; mailed: boolean };

export interface ActivationDialogLabels {
  title: string;
  lead: string;
  sent: string;
  toShare: string;
  notSent: string;
  /** "E-mail envoyé à {email}." */
  mailed: string;
  notMailed: string;
  failed: string;
  copy: string;
  copied: string;
  openRental: string;
  close: string;
}

/**
 * The rental has just been activated from the wizard: how each tenant's
 * invitation went, said once, in front of everything. An e-mail that left
 * is named with its address; one that did not leaves its link to copy, so
 * the owner can pass it on. Closing the dialog opens the rental, since
 * there is nothing left to do in the wizard.
 */
export default function ActivationDialog({
  results,
  labels,
  onOpenRental,
}: {
  /** Null while the rental is not active yet: the dialog stays shut. */
  results: InviteResult[] | null;
  labels: ActivationDialogLabels;
  onOpenRental: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
    } catch {
      /* The link stays on screen to be selected by hand. */
    }
  };
  return (
    <Modal open={results !== null} onClose={onOpenRental} title={labels.title} closeLabel={labels.close} raised>
      <div data-activated>
        <div className="flex items-center gap-3 rounded-2xl bg-brand-50 px-4 py-3.5">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-700 text-white">
            <Icon name="check" size={18} />
          </span>
          <p className="text-sm leading-relaxed text-ink">{labels.lead}</p>
        </div>
        <ul className="mt-4 space-y-3">
          {(results ?? []).map((r) => (
            <li key={r.email} data-invite={r.mailed ? "sent" : r.link ? "link" : "failed"} className="rounded-2xl border border-ink/10 bg-white px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{r.name}</p>
                  <p className="truncate text-xs text-ink-soft">{r.email}</p>
                </div>
                <span
                  className={
                    "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold " +
                    (r.mailed ? "bg-emerald-100 text-emerald-800" : r.link ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800")
                  }
                >
                  {r.mailed ? labels.sent : r.link ? labels.toShare : labels.notSent}
                </span>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">{r.mailed ? fmt(labels.mailed, { email: r.email }) : r.link ? labels.notMailed : labels.failed}</p>
              {!r.mailed && r.link && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-xl bg-sand-50 px-3 py-2 text-xs text-ink-soft">{r.link}</code>
                  <Button variant="secondary" size="sm" onClick={() => void copy(r.link!)}>
                    {copied === r.link ? labels.copied : labels.copy}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex justify-end pb-1">
          <Button onClick={onOpenRental}>{labels.openRental}</Button>
        </div>
      </div>
    </Modal>
  );
}
