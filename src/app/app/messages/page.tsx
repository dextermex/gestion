import { EmptyState, PageHeader } from "@/components/pro/ui";
import MessagesCenter, { type MessageView, type PhoneView, type RequestView, type Tab, type ThreadView } from "@/components/gestion/MessagesCenter";
import { redirect } from "next/navigation";
import { getDemo, isSampleData } from "@/lib/demo";
import { buildRequestViews, messagesLabels } from "@/lib/gestion/request-views";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { byMostRecent, threadMessageLine } from "@/lib/gestion/threads";
import { whenShort } from "@/lib/portal/format";
import { requestStatusMeta } from "@/lib/types";

/**
 * Messages, the desk's side: one continuous conversation per tenancy (and
 * the mandate or contact threads the workspace keeps). A request sits in its tenancy's
 * conversation as the message that carries it; its status is the ticket's;
 * its photos are the ticket's documents. The page shapes the active dataset
 * for the screen and computes nothing the screen could not read back from
 * the database.
 *
 * The requests are followed in Interventions (`?onglet=demandes`, the old
 * tracking view, leads there); `?demande=<id>` opens a request inside its
 * conversation, `?fil=<id>` any conversation. A laptop opens the
 * first conversation by itself; a phone shows the list until one is tapped,
 * unless the address named one.
 *
 * The page reads one conversation in full: the one the address names, else
 * the most recent (`byMostRecent`, the rule the loader chooses with and the
 * list is ordered by). The others come with their last word and their
 * unread count; the screen reads one when it is opened, by a request of its
 * own. Every hour is printed on Luxembourg's clock.
 */

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ onglet?: string; demande?: string; fil?: string }> }) {
  const params = await searchParams;
  // The tracking view moved to Interventions, the requests' home: its old address leads there.
  if (params.onglet === "demandes" && !params.demande) redirect("/app/interventions#demandes");
  const { locale, d } = await getI18n();
  // A tenancy nobody has written to yet is addressed as `lease:<id>`: no conversation to read.
  const fil = params.fil && !params.fil.startsWith("lease:") ? params.fil : undefined;
  const demo = await getDemo({ conversationId: fil ?? "latest" });
  const sample = await isSampleData();
  const { CONVERSATIONS, LEASES, TICKETS, TODAY, leaseTenantNames, leaseUnitLabel } = demo;
  const m = d.messages;

  const requestTickets = TICKETS.filter((t) => t.source === "tenant");
  const liveLeases = LEASES.filter((l) => l.status === "active" || l.status === "notice");
  if (CONVERSATIONS.length === 0 && requestTickets.length === 0 && liveLeases.length === 0) {
    return (
      <div>
        <PageHeader title={m.title} subtitle={m.subtitle} />
        <EmptyState title={fmt(d.common.emptyTitle, { section: d.hubs.messages })} body={d.common.emptyBody} />
      </div>
    );
  }

  const requests: RequestView[] = buildRequestViews(demo, d, locale, requestTickets);
  const requestById = new Map(requests.map((r) => [r.id, r]));

  const toMessage = (msg: (typeof CONVERSATIONS)[number]["messages"][number]): MessageView => {
    const { ticketId, ...line } = threadMessageLine(msg, locale);
    return { ...line, requestId: ticketId && requestById.has(ticketId) ? ticketId : null };
  };
  const threads: ThreadView[] = CONVERSATIONS.map((c): ThreadView => {
    const messages = c.messages.map(toMessage);
    const last = messages[messages.length - 1];
    const lastRequest = last?.requestId ? requestById.get(last.requestId) : undefined;
    return {
      id: c.id,
      leaseId: c.scopeType === "lease" ? c.scopeId : null,
      subject: c.subject,
      scopeLabel: c.scopeLabel,
      participantName: c.participantName,
      isTenancy: c.scopeType === "lease",
      lastMessageAt: c.lastMessageAt,
      lastLabel: whenShort(c.lastMessageAt, locale, TODAY),
      unread: c.unread,
      preview: lastRequest ? lastRequest.title : (last?.body ?? ""),
      previewIsRequest: Boolean(lastRequest),
      messages,
      loaded: c.loaded,
    };
  }).sort(byMostRecent);
  // A tenancy nobody has written to yet is still a conversation to open:
  // the desk's first word creates it.
  const withConversation = new Set(threads.filter((t) => t.leaseId).map((t) => t.leaseId));
  const unopened: ThreadView[] = liveLeases
    .filter((l) => !withConversation.has(l.id))
    .sort((a, b) => (a.startDate < b.startDate ? 1 : -1))
    .map((l) => ({
      id: `lease:${l.id}`,
      leaseId: l.id,
      subject: leaseUnitLabel(l),
      scopeLabel: leaseUnitLabel(l),
      participantName: leaseTenantNames(l).join(", ") || d.common.none,
      isTenancy: true,
      lastMessageAt: l.startDate,
      lastLabel: "",
      unread: 0,
      preview: "",
      previewIsRequest: false,
      messages: [],
      loaded: true,
    }));
  threads.push(...unopened);

  const askedRequest = params.demande ? (requestById.get(params.demande) ?? null) : null;
  const wanted = askedRequest ? askedRequest.threadId : params.fil;
  const asked = Boolean(wanted && threads.some((t) => t.id === wanted));
  const initialThreadId = asked ? (wanted as string) : (threads[0]?.id ?? null);
  const initialTab: Tab = params.onglet === "demandes" && !askedRequest ? "requests" : "conversations";
  const initialView: PhoneView = asked && initialTab === "conversations" ? "chat" : "list";

  return (
    <div>
      <MessagesCenter
        threads={threads}
        requests={requests}
        statusMeta={requestStatusMeta(d)}
        title={m.title}
        subtitle={m.subtitle}
        legal={m.legal}
        initialTab={initialTab}
        initialView={initialView}
        initialThreadId={initialThreadId}
        initialRequestId={askedRequest && askedRequest.threadId === initialThreadId ? askedRequest.id : null}
        writable={!sample}
        sampleNote={sample ? fmt(d.shell.sampleBanner, { cabinet: demo.ORG.shortName }) : null}
        labels={messagesLabels(d)}
      />
    </div>
  );
}
