"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/pro/ui";
import { RequestDetails, RequestsPanel, type MessagesLabels, type RequestView } from "@/components/gestion/MessagesCenter";
import { useRequestActions } from "@/components/gestion/useRequestActions";
import { isRequestOpen, type RequestStatus } from "@/lib/portal/types";
import type { Meta } from "@/lib/types";

/**
 * The tenants' requests in their home, Interventions: the ones still waiting
 * for a decision first, then those settled without an intervention (one that
 * became an intervention is followed in the list below, as that
 * intervention). A row opens the request: its words and photos, its status,
 * "Créer une intervention", and the way to its conversation in Messages,
 * where it is answered. The decisions are the ones its card offers in the
 * conversation (`useRequestActions`), on the same rows.
 */
export default function RequestsDesk({
  requests,
  statusMeta,
  labels,
  title,
  lead,
  writable,
  sampleNote,
}: {
  requests: RequestView[];
  statusMeta: Record<RequestStatus, Meta>;
  labels: MessagesLabels;
  title: string;
  lead: string;
  writable: boolean;
  sampleNote: string | null;
}) {
  const router = useRouter();
  const actions = useRequestActions({ writable, sampleNote, labels, refresh: () => router.refresh() });
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? (requests.find((r) => r.id === openId) ?? null) : null;
  const openCount = requests.filter((r) => isRequestOpen(actions.statusOf(r))).length;

  return (
    <section id="demandes" className="mb-6 scroll-mt-24" data-requests-desk>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
          {title}
          {openCount > 0 && <span className="rounded-full bg-amber-100 px-2 text-xs font-semibold tabular-nums text-amber-800">{openCount}</span>}
        </h2>
        <p className="text-sm text-ink-soft">{lead}</p>
      </div>
      {/* A row opens the request here; its conversation is one link further. */}
      <RequestsPanel requests={requests} statusOf={actions.statusOf} statusMeta={statusMeta} labels={{ ...labels, openThread: labels.viewRequest }} onOpen={(r) => setOpenId(r.id)} />
      <Modal open={open !== null} onClose={() => setOpenId(null)} title={labels.detailsTitle} closeLabel={labels.close}>
        {open && (
          <div data-request-sheet={open.id}>
            <RequestDetails
              request={open}
              status={actions.statusOf(open)}
              interventionId={actions.interventionOf(open)}
              statusMeta={statusMeta}
              labels={labels}
              busy={actions.busy}
              notice={actions.notice}
              onStatus={(status) => void actions.setStatus(open, status)}
              onIntervention={() => void actions.createIntervention(open)}
            />
            {open.threadId && (
              <Link href={`/app/messages?demande=${encodeURIComponent(open.id)}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline" data-request-thread>
                {labels.openThread}
              </Link>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
