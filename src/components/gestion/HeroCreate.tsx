"use client";

import type { ReactNode } from "react";

/** Opens one of the shell's creation sheets from a screen's own action row. */
export const CREATE_EVENT = "morada:create";

/** What the event carries: the sheet's kind, or the kind with the tenancy the screen is about. */
export type CreateDetail = string | { kind: string; leaseId?: string };

/**
 * `leaseId` names the tenancy the screen stands on (a property's sheet, a
 * lease's): the payment sheet then opens on that tenancy instead of on the
 * first of the list, so a payment is not recorded on a neighbour by mistake.
 */
export default function HeroCreate({ kind, leaseId, className, children }: { kind: string; leaseId?: string; className?: string; children: ReactNode }) {
  const detail: CreateDetail = leaseId ? { kind, leaseId } : kind;
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent<CreateDetail>(CREATE_EVENT, { detail }))}>
      {children}
    </button>
  );
}
