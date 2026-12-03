import type { DemoData } from "@/lib/demo";
import type { MessagesLabels, RequestView } from "@/components/gestion/MessagesCenter";
import { fmt, type Locale } from "@/lib/i18n/config";
import type { Dict } from "@/lib/i18n/fr";
import { whenShort } from "@/lib/portal/format";
import { requestStatusOf } from "@/lib/portal/types";
import { formatDate } from "@/lib/types";

/**
 * The tenants' requests as the desk reads them, wherever it reads them:
 * Interventions (their home: the tracking list and the decisions) and
 * Messages (each in its tenancy's conversation). One shape, one source.
 */

/** The tenant's words, without the kind tag a non-technical request carries in storage. */
export function plainDescription(description: string | null): string | null {
  const text = (description ?? "").replace(/^\[(document|question|other)\]\s*/, "").trim();
  return text === "" ? null : text;
}

type Ticket = DemoData["TICKETS"][number];

/** The requests of `tickets` (a tenant's requests, every one by default), ready for the screen. */
export function buildRequestViews(demo: DemoData, d: Dict, locale: Locale, tickets: readonly Ticket[] = demo.TICKETS.filter((t) => t.source === "tenant")): RequestView[] {
  const { CONVERSATIONS, LEASES, TODAY, leaseTenantNames } = demo;
  const m = d.messages;
  const conversationById = new Map(CONVERSATIONS.map((c) => [c.id, c]));
  return tickets.map((t) => {
    const lease = t.leaseId ? LEASES.find((l) => l.id === t.leaseId) : undefined;
    const thread = t.conversationId ? conversationById.get(t.conversationId) : undefined;
    const tenantName = (lease ? leaseTenantNames(lease).join(", ") : "") || thread?.participantName || d.common.none;
    const lastOfThread = thread?.messages[thread.messages.length - 1]?.at ?? "";
    const activityAt = lastOfThread > t.updatedAt ? lastOfThread : t.updatedAt;
    const n = t.attachments.length;
    return {
      id: t.id,
      ref: t.ref,
      title: t.title,
      description: plainDescription(t.description),
      status: requestStatusOf(t.status),
      tenantName,
      placeLabel: t.unitLabel || d.common.none,
      createdLabel: formatDate(t.createdAt, locale),
      openedLabel: fmt(m.requestOpened, { date: formatDate(t.createdAt, locale) }),
      activityAt,
      activityLabel: whenShort(activityAt, locale, TODAY),
      threadId: thread?.id ?? null,
      interventionId: t.interventionId,
      attachments: t.attachments,
      attachmentsLabel: n === 0 ? null : n === 1 ? m.attachmentOne : fmt(m.attachmentsCount, { n }),
    };
  });
}

/** What the request screens say, in the reader's language. */
export function messagesLabels(d: Dict): MessagesLabels {
  const m = d.messages;
  return {
    tabConversations: m.tabConversations,
    tabRequests: m.tabRequests,
    requestBadge: m.requestBadge,
    emptyThreads: m.emptyThreads,
    emptyRequests: m.emptyRequests,
    requestsHint: m.requestsHint,
    requestsElsewhere: m.requestsElsewhere,
    seeRequests: d.bien.allInterventions,
    openLease: d.loyers.openLease,
    detailsTitle: m.detailsTitle,
    refuse: m.refuse,
    fieldTenant: m.fieldTenant,
    fieldProperty: m.fieldProperty,
    fieldCreated: m.fieldCreated,
    fieldActivity: m.fieldActivity,
    fieldStatus: m.fieldStatus,
    attachmentsTitle: m.attachmentsTitle,
    createIntervention: m.createIntervention,
    interventionCreated: m.interventionCreated,
    interventionOpen: m.interventionOpen,
    you: m.you,
    replyPlaceholder: m.replyPlaceholder,
    send: d.common.send,
    sent: m.replySent,
    sentNoMail: m.replySentNoMail,
    sendFailed: m.sendFailed,
    sessionEnded: m.sessionEnded,
    signInAgain: m.signInAgain,
    sendLocked: m.sendLocked,
    sendForbidden: m.sendForbidden,
    statusFailed: m.statusFailed,
    statusHeld: m.statusHeld,
    interventionFailed: m.interventionFailed,
    unreadAria: m.unreadAria,
    colSubject: m.colSubject,
    colTenant: m.colTenant,
    colProperty: m.colProperty,
    colDate: m.colDate,
    colActivity: m.colActivity,
    colStatus: m.colStatus,
    openThread: m.openThread,
    noThreadYet: m.noThreadYet,
    viewRequest: m.viewRequest,
    close: d.common.close,
    backToThreads: m.backToThreads,
    backToRequests: m.backToRequests,
    loading: d.common.loading,
    loadFailed: m.threadLoadFailed,
    retry: m.threadRetry,
    showEarlier: m.threadEarlier,
  };
}
