"use client";

import { useState } from "react";
import { REQUEST_STATUSES, type RequestStatus } from "@/lib/portal/types";
import type { RequestView } from "@/components/gestion/MessagesCenter";

export type RequestNotice = { tone: "ok" | "error" | "sample"; text: string; link?: { href: string; label: string } } | null;
export type RequestBusy = "status" | "intervention" | null;

const signInAgain = () => {
  window.location.assign(`/connexion?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
};

/**
 * The desk's decisions on a tenant's request, the same wherever it is taken
 * (Interventions, or the request's card in its conversation): a status, or
 * an intervention made of it. Each goes through the API under the manager's
 * own session; what is chosen shows at once and holds only while the page
 * still reports what it was chosen over, so a change made since (here or on
 * another screen) is never hidden. Nothing is written on a sample cabinet.
 */
export function useRequestActions({
  writable,
  sampleNote,
  labels,
  refresh,
}: {
  writable: boolean;
  sampleNote: string | null;
  labels: { statusFailed: string; statusHeld: string; interventionCreated: string; interventionFailed: string };
  refresh: () => void;
}) {
  const [statusOverrides, setStatusOverrides] = useState<Record<string, { status: RequestStatus; over: RequestStatus }>>({});
  const [interventionOverrides, setInterventionOverrides] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<RequestBusy>(null);
  const [notice, setNotice] = useState<RequestNotice>(null);

  const statusOf = (r: RequestView): RequestStatus => (statusOverrides[r.id] && statusOverrides[r.id].over === r.status ? statusOverrides[r.id].status : r.status);
  const interventionOf = (r: RequestView): string | null => interventionOverrides[r.id] ?? r.interventionId;

  const sampleOnly = (): boolean => {
    if (writable) return false;
    setNotice({ tone: "sample", text: sampleNote ?? "" });
    return true;
  };

  const setStatus = async (request: RequestView, status: RequestStatus) => {
    const before = statusOf(request);
    if (status === before || busy) return;
    const show = (next: RequestStatus) => setStatusOverrides((all) => ({ ...all, [request.id]: { status: next, over: request.status } }));
    show(status);
    if (sampleOnly()) return;
    setBusy("status");
    setNotice(null);
    try {
      const res = await fetch(`/api/demandes/${request.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      if (res.status === 401) return signInAgain();
      const data = (await res.json().catch(() => ({}))) as { status?: RequestStatus; held?: boolean };
      if (!res.ok) {
        show(before);
        setNotice({ tone: "error", text: labels.statusFailed });
        return;
      }
      // The status the request now has, as the server wrote it: an intervention under way keeps it in progress.
      if (data.status && (REQUEST_STATUSES as readonly string[]).includes(data.status)) show(data.status);
      if (data.held) setNotice({ tone: "error", text: labels.statusHeld });
      refresh();
    } catch {
      show(before);
      setNotice({ tone: "error", text: labels.statusFailed });
    } finally {
      setBusy(null);
    }
  };

  const createIntervention = async (request: RequestView) => {
    if (busy || sampleOnly()) return;
    setBusy("intervention");
    setNotice(null);
    try {
      const res = await fetch(`/api/demandes/${request.id}/intervention`, { method: "POST" });
      if (res.status === 401) return signInAgain();
      const data = (await res.json().catch(() => ({}))) as { id?: string };
      if (!res.ok || !data.id) {
        setNotice({ tone: "error", text: labels.interventionFailed });
        return;
      }
      setInterventionOverrides((all) => ({ ...all, [request.id]: data.id as string }));
      setNotice({ tone: "ok", text: labels.interventionCreated });
      refresh();
    } catch {
      setNotice({ tone: "error", text: labels.interventionFailed });
    } finally {
      setBusy(null);
    }
  };

  return { statusOf, interventionOf, setStatus, createIntervention, busy, notice, setNotice };
}
