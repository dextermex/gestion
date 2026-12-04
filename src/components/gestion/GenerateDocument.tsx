"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/pro/ui";
import type { DocumentKind } from "@/lib/documents/kinds";
import { describeMissing, missingOf, type MissingLabels } from "@/lib/documents/missing";
import { callJson } from "./call";
import { useApiProblems } from "./ApiErrors";
import { buttonClass } from "@/components/pro/button-class";

/**
 * One document of the workspace, from one record: the control that asks
 * the register for it (or a new version of it) and, once it exists, opens
 * it through its signed address. Every refusal is said in the person's
 * language, from the code the route answered; a refusal that is settled in
 * Réglages (a template to validate, the lessor's identity) links there. A
 * piece mailed once is not mailed again by a second click: the control says
 * to whom and when it went and offers to send it again. A sample cabinet
 * plays the outcome and produces nothing.
 */
export interface GenerateLabels {
  produce: string;
  produceAgain: string;
  open: string;
  producedOn: string;
  produced: string;
  errTemplate: string;
  errSettings: string;
  errFieldName: string;
  errFieldAddress: string;
  errFieldPayment: string;
  errNotReady: string;
  reasonUnpaid: string;
  reasonKeysOut: string;
  reasonUnsealed: string;
  reasonNoContent: string;
  reasonNoTenant: string;
  reasonAbroad: string;
  /** A contract that cannot be written yet: what is missing, and where it is filled in. */
  incomplete: MissingLabels;
  errFailed: string;
  send: string;
  sentTo: string;
  sendRecorded: string;
  sendNoRecipient: string;
  sendFailed: string;
  sendNotRecorded: string;
  sendAlready: string;
  sendAgain: string;
  openSettings: string;
}

export interface ExistingDocument {
  documentId: string;
  name: string;
  producedLabel: string;
}

export default function GenerateDocument({
  kind,
  sourceId,
  label,
  existing,
  writable,
  sampleNote,
  labels,
  backTo,
  compact = false,
}: {
  kind: DocumentKind;
  sourceId: string;
  /** What the control calls the document: the kind's label on this screen. */
  label: string;
  existing: ExistingDocument | null;
  writable: boolean;
  sampleNote: string | null;
  labels: GenerateLabels;
  backTo: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ExistingDocument | null>(null);
  const [sending, setSending] = useState(false);
  const problems = useApiProblems();
  /** Where a refusal is settled, when it is settled in Réglages. */
  const [fixIn, setFixIn] = useState<string | null>(null);
  /** The piece already left: the next send is asked for again on purpose. */
  const [sentBefore, setSentBefore] = useState(false);
  const doc = fresh ?? existing;

  // The piece, mailed to the tenants of its lease with the file attached:
  // one line of the outbox per address, and what became of it said here.
  const send = async () => {
    if (!doc) return;
    setError(null);
    setNote(null);
    setFixIn(null);
    if (!writable) {
      setNote(sampleNote ?? "");
      return;
    }
    setSending(true);
    try {
      const res = await callJson(`/api/documents/${encodeURIComponent(doc.documentId)}/envoyer`, "POST", { again: sentBefore }, backTo);
      if (!res) return;
      if (res.ok) {
        const deliveries = Array.isArray(res.payload.deliveries) ? (res.payload.deliveries as Array<{ email: string; status: string; id?: string | null }>) : [];
        const sent = deliveries.filter((x) => x.status === "sent").map((x) => x.email);
        // "Recorded" only where the outbox holds the line: a line that could not be written is said as such.
        const recorded = deliveries.filter((x) => x.status === "not_configured" && x.id).map((x) => x.email);
        const unrecorded = deliveries.filter((x) => x.status === "not_configured" && !x.id).map((x) => x.email);
        const failed = deliveries.filter((x) => x.status === "rejected" || x.status === "unreachable");
        if (unrecorded.length > 0) setError(labels.sendNotRecorded.replace("{email}", unrecorded.join(", ")));
        if (failed.length > 0 && sent.length === 0 && recorded.length === 0) setError(labels.sendFailed);
        else setNote([sent.length > 0 ? labels.sentTo.replace("{email}", sent.join(", ")) : "", recorded.length > 0 ? labels.sendRecorded.replace("{email}", recorded.join(", ")) : ""].filter(Boolean).join(" "));
        setSentBefore(false);
        router.refresh();
      } else if (res.status === 409 && res.payload.error === "already_sent") {
        const emails = Array.isArray(res.payload.emails) ? (res.payload.emails as string[]).join(", ") : "";
        setNote(labels.sendAlready.replace("{email}", emails).replace("{date}", String(res.payload.sentOn ?? "")));
        setSentBefore(true);
      } else setError(res.payload.error === "no_recipient" ? labels.sendNoRecipient : problems.of(res.status, res.payload, { fallback: labels.sendFailed }).message);
    } catch {
      setError(labels.sendFailed);
    }
    setSending(false);
  };

  const explain = (status: number, payload: Record<string, unknown>): string => {
    const code = String(payload.error ?? "");
    // Each refusal leads to the section that lifts it: the templates, or the lessor's identity.
    if (code === "template_not_validated" || code === "no_template") setFixIn("/app/reglages/modeles");
    if (code === "settings_incomplete") setFixIn("/app/reglages");
    if (code === "template_not_validated" || code === "no_template") return labels.errTemplate;
    if (code === "settings_incomplete") {
      const names: Record<string, string> = { legalName: labels.errFieldName, address: labels.errFieldAddress, payment: labels.errFieldPayment };
      const missing = Array.isArray(payload.missing) ? (payload.missing as string[]).map((m) => names[m] ?? m) : [];
      return labels.errSettings.replace("{fields}", missing.join(", "));
    }
    if (code === "contract_incomplete") return describeMissing(missingOf(payload), labels.incomplete);
    if (code === "not_ready") {
      const reasons: Record<string, string> = { unpaid: labels.reasonUnpaid, keys_out: labels.reasonKeysOut, unsealed: labels.reasonUnsealed, no_content: labels.reasonNoContent, no_tenant: labels.reasonNoTenant, abroad: labels.reasonAbroad };
      return labels.errNotReady.replace("{reason}", reasons[String(payload.reason)] ?? String(payload.reason ?? ""));
    }
    // Anything else by its status: a base that does not carry the documents yet, a subscription, a role (src/lib/api-errors.ts).
    return problems.of(status, payload, { fallback: labels.errFailed }).message;
  };

  const produce = async (force: boolean) => {
    setError(null);
    setNote(null);
    setFixIn(null);
    if (!writable) {
      setNote(sampleNote ?? "");
      return;
    }
    setBusy(true);
    try {
      const res = await callJson("/api/documents/generer", "POST", { kind, sourceId, force }, backTo);
      if (!res) return;
      if (res.ok) {
        const name = String(res.payload.name ?? label);
        setFresh({ documentId: String(res.payload.documentId), name, producedLabel: "" });
        setNote(labels.produced.replace("{name}", name));
        router.refresh();
      } else setError(explain(res.status, res.payload));
    } catch {
      setError(labels.errFailed);
    }
    setBusy(false);
  };

  return (
    <div className={compact ? "inline-flex flex-wrap items-center gap-2" : "flex flex-wrap items-center gap-2"} data-doc-kind={kind} data-doc-source={sourceId}>
      {doc ? (
        <>
          <a
            href={`/api/documents/${encodeURIComponent(doc.documentId)}/fichier`}
            className={buttonClass("secondary", "sm")}
            data-doc-open={doc.documentId}
          >
            {label} · {labels.open}
          </a>
          {doc.producedLabel && <span className="text-xs text-ink-soft">{doc.producedLabel}</span>}
          <Button size="sm" variant="ghost" loading={sending} onClick={send} data-doc-send={doc.documentId}>
            {sentBefore ? labels.sendAgain : labels.send}
          </Button>
          <Button size="sm" variant="ghost" loading={busy} onClick={() => produce(true)}>
            {labels.produceAgain}
          </Button>
        </>
      ) : (
        <Button size="sm" variant="secondary" loading={busy} onClick={() => produce(false)}>
          {label} · {labels.produce}
        </Button>
      )}
      {note && (
        <span role="status" className="text-xs font-semibold text-emerald-800">
          {note}
        </span>
      )}
      {error && (
        <span role="alert" className="text-xs font-semibold text-red-700">
          {error}
        </span>
      )}
      {error && fixIn && (
        <Link href={fixIn} className="inline-flex min-h-9 items-center text-xs font-semibold text-brand-700 hover:underline pointer-coarse:min-h-11">
          {labels.openSettings}
        </Link>
      )}
    </div>
  );
}
