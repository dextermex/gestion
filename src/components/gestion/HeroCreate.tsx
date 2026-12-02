"use client";

import type { ReactNode } from "react";

/** Opens one of the shell's creation sheets from a screen's own action row. */
export const CREATE_EVENT = "morada:create";

/** What the event carries: the sheet's kind, or the kind with what the screen is about (a tenancy, a lot, a property). */
export type CreateDetail = string | { kind: string; leaseId?: string; unitId?: string; propertyId?: string };

/**
 * `leaseId` names the tenancy the screen stands on (a property's sheet, a
 * lease's): the payment sheet then opens on that tenancy instead of on the
 * first of the list, so a payment is not recorded on a neighbour by mistake.
 */
export default function HeroCreate({ kind, leaseId, unitId, propertyId, className, children }: { kind: string; leaseId?: string; unitId?: string; propertyId?: string; className?: string; children: ReactNode }) {
  // An intervention asked for from a property starts on that property's lots, on the lot when the screen is one.
  const detail: CreateDetail = leaseId || unitId || propertyId ? { kind, leaseId, unitId, propertyId } : kind;
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent<CreateDetail>(CREATE_EVENT, { detail }))}>
      {children}
    </button>
  );
}
