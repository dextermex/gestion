import "server-only";
import { authedClient } from "@/lib/supabase/server";
import { photoHrefs } from "@/lib/gestion/media";
import { addressParts, formatAddress, type PropertyAddress } from "@/lib/gestion/address";
import { reportHandled } from "@/lib/monitoring";
import type { OpenInvoice } from "@/domain/banking/matching";
import type { DemoData } from "./index";
import type {
  DemoContact,
  DemoDeposit,
  DemoDocument,
  DemoFolder,
  DemoEdl,
  DemoInsurance,
  DemoInvite,
  DemoLease,
  DemoMeter,
  DemoProperty,
  DemoRentPeriod,
  DemoTicket,
  DemoUnit,
  DemoWorkflow,
  DemoConversation,
  DemoBankTx,
  DemoBill,
} from "./data";
import { buildEmptyData, type Org } from "./data-empty";
import { pageBounds, pageInfo, windowStart, DEFAULT_MONTHS_BACK, DEFAULT_PAGE_SIZE, type PageRequest, type ReadScope } from "./scope";
import { purgeHorizon, summariseDocuments, type DocumentSummary } from "@/lib/documents/summary";
import { FOLDER_MAX } from "@/lib/documents/folders";
import { DOCUMENT_KINDS, type DocumentKind } from "@/lib/documents/kinds";
import { templateVersion } from "@/lib/documents/wording";
import type { ContactIdentity, DemoAuditEntry, DemoDelivery, DemoGenerated, DemoLessor, DemoSignatureEnvelope, DemoTemplate } from "./data";
import type { EnvelopeStatus, SignatureLevel, SignerRole, SignerStatus } from "@/lib/signature/envelope";
import { todayISO } from "@/lib/clock";
import { missingContact, missingLease, missingProperty, missingUnit } from "./missing";
import type { DemoArchivedProperty, DemoLeaseParty, DemoPayment } from "./data";
import { effectiveLeaseStatus } from "@/lib/gestion/ledger";
import { readRentChange } from "@/lib/gestion/lease";
import { THREAD_PAGE, lastSpokenAt, mostRecent } from "@/lib/gestion/threads";

/**
 * The real-account dataset: the same seam the demo flows through, hydrated
 * from `gestion.*` under the caller's own JWT. RLS decides what is visible;
 * this module only reshapes rows into the forms every page and engine
 * already consumes. Nothing here invents a figure: a column that does not
 * exist yet maps to the shape's honest empty value, and the page shows its
 * empty state — never a borrowed demo record.
 */

type Row = Record<string, unknown>;

const BILL_COLS = "id,direction,supplier_contact_id,property_id,unit_id,category,subject,doc_no,doc_date,due_on,paid_on,cashflow,vat_rate_pct,amount_cents,vat_cents,document_id,created_at";

/** The part of a PostgREST query these reads use, named once so the fake and the client agree. */
interface Narrow {
  eq(column: string, value: unknown): Narrow;
  is(column: string, value: unknown): Narrow;
  in(column: string, values: unknown[]): Narrow;
  gte(column: string, value: unknown): Narrow;
  lte(column: string, value: unknown): Narrow;
  ilike(column: string, pattern: string): Narrow;
  or(filters: string): Narrow;
  order(column: string, opts?: { ascending?: boolean }): Narrow;
  range(from: number, to: number): Narrow;
  limit(count: number): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
  then<T>(onfulfilled: (value: { data: unknown; error: { code?: string; message?: string } | null; count?: number | null }) => T): PromiseLike<T>;
}

const s = (v: unknown): string => (typeof v === "string" ? v : "");
const sOr = <T>(v: unknown, fallback: T): string | T => (typeof v === "string" && v !== "" ? v : fallback);
const n = (v: unknown): number => (typeof v === "number" ? v : 0);
const b = (v: unknown): boolean => v === true;
const day = (v: unknown): string => s(v).slice(0, 10);

/** The gestion schema as PostgREST exposes it, bound to one caller. */
export type GestionReader = ReturnType<ReturnType<typeof authedClient>["schema"]>;

/** The guided rental's memory on a draft lease, if the row carries one. */
/** What a lease contract names of a contact, read from its row once the base carries it. */
function identityOf(c: Row): ContactIdentity {
  const a = (c.address && typeof c.address === "object" ? c.address : {}) as Row;
  return {
    civility: s(c.civility),
    birthDate: day(c.birth_date),
    birthPlace: s(c.birth_place),
    nationality: s(c.nationality),
    address: { street: s(a.street), number: s(a.number), postalCode: s(a.postal_code), city: s(a.city), country: s(a.country) || "LU" },
    legalForm: s(c.legal_form),
    rcsNumber: s(c.rcs_number),
    representativeName: s(c.representative_name),
    representativeRole: s(c.representative_role),
  };
}

function dossierOf(details: Row): DemoLease["dossier"] | undefined {
  const raw = details.dossier as Row | undefined;
  if (!raw || typeof raw !== "object") return undefined;
  return {
    completed: Array.isArray(raw.completed) ? raw.completed.map(String) : [],
    step: s(raw.step),
    payerName: sOr(raw.payerName, null),
  };
}

/** A departure being recorded, if the running lease carries one. */
function departureOf(details: Row): DemoLease["departure"] | undefined {
  const raw = details.departure as Row | undefined;
  if (!raw || typeof raw !== "object") return undefined;
  const step = Number(raw.step);
  return {
    step: Number.isFinite(step) && step >= 1 ? Math.min(Math.round(step), 7) : 1,
    endDate: sOr(raw.endDate, null),
    keysReturned: raw.keysReturned === true,
    keysReturnedOn: sOr(raw.keysReturnedOn, null),
    depositOutcome: s(raw.depositOutcome) || "release_pending",
    releasedAmount: s(raw.releasedAmount),
    decompteIssuedOn: sOr(raw.decompteIssuedOn, null),
    metersDone: raw.metersDone === true,
  };
}

export async function buildRealData(org: Org, accessToken: string, scope: ReadScope = {}): Promise<DemoData> {
  const client = authedClient(accessToken);
  // A photograph is signed by its own route, when a screen shows it: the
  // hydration hands every card its address and asks nothing of the storage.
  return buildRealDataFrom(client.schema("gestion"), org, async (paths) => photoHrefs(paths), scope, async (paths) => photoHrefs(paths, true));
}

/**
 * The hydration itself, over any reader of the gestion schema. Production
 * hands it the caller's PostgREST client; the lifecycle tests hand it an
 * in-memory database, so what the pages compute from real rows is exactly
 * what the tests assert against.
 */
export async function buildRealDataFrom(
  g: GestionReader,
  org: Org,
  sign: (paths: string[]) => Promise<Map<string, string>>,
  scope: ReadScope = {},
  /** The same paths as card-sized renders; absent (the tests), the cards show the originals. */
  signThumbs: (paths: string[]) => Promise<Map<string, string>> = async () => new Map(),
): Promise<DemoData> {
  const oid = org.id;
  const today = todayISO();
  // The history window: the ledger, the bank, the requests and the readings
  // are read from here on. Arrears older than that still owe and come
  // along by id; a sheet that looks at one tenancy reads its whole past.
  const from = windowStart(today, scope.monthsBack ?? DEFAULT_MONTHS_BACK);
  const fromStamp = `${from}T00:00:00Z`;
  const leaseScoped = scope.leaseId ?? null;
  const propertyScoped = scope.propertyId ?? null;
  const scoped = Boolean(leaseScoped || propertyScoped);
  // The shell reads no history at all: the layout asks for it on every
  // screen, the screen itself reads what it shows.
  const shell = Boolean(scope.shell);
  const none = (): Promise<Row[]> => Promise.resolve([]);
  const docPage = scope.documents ?? { page: 1, size: DEFAULT_PAGE_SIZE };
  // The register's page is narrowed on the server: a shelf, the words of a
  // search (each anywhere in the name), the purge horizon.
  const docFilter = scope.documentFilter ?? {};
  const narrowDocuments = (b: Narrow): Narrow => {
    let query = b;
    if (docFilter.classes) query = query.in("class", [...docFilter.classes]);
    for (const word of docFilter.words ?? []) query = query.ilike("name", `%${word}%`);
    if (docFilter.purgeSoon) query = query.lte("retention_until", purgeHorizon(today));
    if (docFilter.folderId) query = query.eq("folder_id", docFilter.folderId);
    if (docFilter.relatedTypes) query = query.in("related_type", [...docFilter.relatedTypes]);
    return query;
  };

  // One filtered read per table, complete: a workspace's rows are read in
  // pages until the count the database gives is reached, so a large
  // portfolio is never cut at the server's page size (1 000 rows) without a
  // word. A read that asks for its first rows only says so with `cap`. A
  // failed read degrades to an empty collection, never to sample data, and
  // is named in `DEGRADED` so the screens can say their figures are
  // incomplete.
  const PAGE = 1000;
  const CEILING = 60000;
  /** How many pages or chunks of one read travel together: enough to stop a large portfolio waiting on each in turn, few enough to leave the database to everyone else. */
  const TOGETHER = 6;
  /** The newest-first registers keep a cap: what it cuts is the oldest, and the exact count is read beside it. */
  const CAP = 2000;
  const failed = new Set<string>();
  /** A read that failed: named in DEGRADED for the screens, and reported by its code alone. */
  const markFailed = (table: string, error: { code?: string; message?: string }) => {
    failed.add(table);
    reportHandled(`gestion read (${table})`, error.code);
  };
  /** The column that makes a table's order total, so pages never overlap. */
  const TIEBREAK: Record<string, string> = { conversation_heads: "conversation_id", edl_session_counts: "session_id", generated_documents: "document_id", workspace_settings: "org_id", template_validations: "kind", lease_credit: "lease_id" };
  const q = async (table: string, select: string, apply?: (b: Narrow) => Narrow, cap?: number, opts: { optional?: boolean } = {}): Promise<Row[]> => {
    const fail = (error: { code?: string; message?: string }): Row[] => {
      // A table or a column the base does not carry yet is a pending migration, said elsewhere.
      const pending = error.code === "PGRST205" || error.code === "42P01" || error.code === "42703" || error.code === "PGRST204";
      if (!(opts.optional && pending)) {
        console.error(`gestion read failed (${table}):`, error.code, error.message);
        if (!pending) markFailed(table, error);
      }
      return [];
    };
    const build = (counted: boolean): Narrow => {
      const base = (counted ? g.from(table).select(select, { count: "exact" }) : g.from(table).select(select)).eq("org_id", oid) as unknown as Narrow;
      return apply ? apply(base) : base;
    };
    if (cap !== undefined) {
      const { data, error } = await build(false).limit(cap);
      return error ? fail(error) : ((data as unknown as Row[]) ?? []);
    }
    const first = await build(true).range(0, PAGE - 1);
    if (first.error) return fail(first.error);
    const head = (first.data as unknown as Row[]) ?? [];
    const total = typeof first.count === "number" ? first.count : head.length;
    if (head.length >= total) return head;
    // More than one page: read again from the start in an order no two rows
    // share. The first answer said how many rows there are and how many one
    // answer carries, so the pages are known and travel a few at a time
    // instead of one after another.
    const step = head.length;
    const starts: number[] = [];
    for (let at = 0; step > 0 && at < Math.min(total, CEILING); at += step) starts.push(at);
    const out: Row[] = [];
    for (let i = 0; i < starts.length; i += TOGETHER) {
      const answers = await Promise.all(starts.slice(i, i + TOGETHER).map((at) => build(false).order(TIEBREAK[table] ?? "id").range(at, at + step - 1)));
      for (const { data, error } of answers) {
        if (error) return fail(error);
        out.push(...((data as unknown as Row[]) ?? []));
      }
    }
    if (out.length < total) {
      console.error(`gestion read incomplete (${table}): ${out.length} of ${total} rows`);
      failed.add(table);
    }
    return out;
  };
  /** One page of a register, newest first, with the count its footer shows. */
  const page = async (table: string, select: string, order: string, req: PageRequest, apply?: (b: Narrow) => Narrow): Promise<{ rows: Row[]; total: number }> => {
    const { from: lo, to: hi } = pageBounds(req);
    const base = g.from(table).select(select, { count: "exact" }).eq("org_id", oid) as unknown as Narrow;
    const { data, error, count } = await (apply ? apply(base) : base).order(order, { ascending: false }).range(lo, hi);
    if (error) {
      console.error(`gestion page read failed (${table}):`, error.code, error.message);
      markFailed(table, error);
      return { rows: [], total: 0 };
    }
    return { rows: (data as unknown as Row[]) ?? [], total: count ?? 0 };
  };
  /** The whole register's class, seal and clocks, one light row per piece, and its exact count. */
  const readDocumentFacts = async (): Promise<{ rows: Row[]; total: number }> => {
    const base = g.from("documents").select("class,sealed,retention_until,created_at,size_bytes", { count: "exact" }).eq("org_id", oid) as unknown as Narrow;
    const { data, error, count } = await base.order("created_at", { ascending: false }).range(0, CAP - 1);
    if (error) {
      console.error("gestion documents summary read failed:", error.code, error.message);
      markFailed("documents", error);
      return { rows: [], total: 0 };
    }
    return { rows: (data as unknown as Row[]) ?? [], total: count ?? 0 };
  };
  /**
   * One property's pieces, read whole and newest first: those hanging off the
   * property, its lots, every tenancy of those lots and every intervention on
   * the property (the property sheet's own rule). Read through the same
   * policies as the rest; the page narrows and pages them. Read once, however
   * many times it is asked for.
   */
  let propertyDocumentsRead: Promise<{ rows: Row[]; total: number }> | null = null;
  const propertyDocuments = (pid: string): Promise<{ rows: Row[]; total: number }> => {
    propertyDocumentsRead ??= (async () => {
      const lots = await q("units", "id", (b) => b.eq("property_id", pid));
      const lotIds = lots.map((u) => s(u.id));
      const [tenancies, interventions] = await Promise.all([
        inChunks(lotIds, (ids) => q("leases", "id", (b) => b.in("unit_id", ids))),
        q("tickets", "id", (b) => b.eq("property_id", pid)),
      ]);
      const rows = await inChunks([pid, ...lotIds, ...tenancies.map((l) => s(l.id)), ...interventions.map((t) => s(t.id))], (ids) =>
        q("documents", "id,name,class,retention_class,retention_until,sealed,related_type,related_id,size_bytes,storage_path,sha256,created_at", (b) => b.in("related_id", ids)),
      );
      const newest = [...new Map(rows.map((r) => [s(r.id), r])).values()].sort((a, b) => (s(a.created_at) < s(b.created_at) ? 1 : s(a.created_at) > s(b.created_at) ? -1 : 0));
      return { rows: newest, total: newest.length };
    })();
    return propertyDocumentsRead;
  };
  /** A filter over many ids, in chunks an address can carry, a few chunks at a time and answered in the order asked. */
  const inChunks = async (ids: string[], read: (chunk: string[]) => Promise<Row[]>): Promise<Row[]> => {
    const unique = [...new Set(ids.filter(Boolean))];
    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += 100) chunks.push(unique.slice(i, i + 100));
    const out: Row[] = [];
    for (let i = 0; i < chunks.length; i += TOGETHER) {
      for (const rows of await Promise.all(chunks.slice(i, i + TOGETHER).map(read))) out.push(...rows);
    }
    return out;
  };

  const GENERATED_COLS = "document_id,kind,lang,template_version,source_type,source_id,generated_at";
  /**
   * The pieces the application produced for many sources, newest first. A
   * whole portfolio names thousands of sources: when one answer holds the
   * workspace's entire register, it is read once and narrowed here; a longer
   * register is read by its sources, in chunks.
   */
  const generatedFor = async (ids: string[]): Promise<Row[]> => {
    const wanted = new Set(ids.filter(Boolean));
    if (wanted.size === 0) return [];
    if (wanted.size > 300) {
      const base = g.from("generated_documents").select(GENERATED_COLS, { count: "exact" }).eq("org_id", oid) as unknown as Narrow;
      const { data, error, count } = await base.order("generated_at", { ascending: false }).range(0, PAGE - 1);
      const rows = (data as unknown as Row[]) ?? [];
      if (!error && typeof count === "number" && count <= rows.length) return rows.filter((r) => wanted.has(s(r.source_id)));
    }
    return inChunks([...wanted], (chunk) => q("generated_documents", GENERATED_COLS, (b) => b.in("source_id", chunk).order("generated_at", { ascending: false })));
  };

  // ── A. The portfolio: read whole, it is what a cabinet manages. On a sheet, the one property. ──
  const [everyPropertyRow, everyUnitRow, everyContactRow, roleRows, accountRows, bindingRows, workflowRows, meterRows, conversationRows, headRows, settingsRows, validationRows, documentPage, documentFacts] = await Promise.all([
    q("properties", "id,name,type,address,commune,cadastral_commune,cadastral_section,cadastral_number,construction_year,completion_date,energy_class,cpe_issued_on,is_copropriete,syndic_name,syndic_mandate_start,smoke_detectors_confirmed,photo_url,archived_at", (b) => (propertyScoped ? b.eq("id", propertyScoped) : b).order("created_at")),
    q("units", "id,property_id,label,kind,floor,area_sqm,rooms,bedrooms,furnished,photo_url,archived_at", (b) => (propertyScoped ? b.eq("property_id", propertyScoped) : b).order("created_at")),
    // Read whole: the identity a contract names (0028) may be newer than the rest, and is simply absent until then.
    q("contacts", "*"),
    q("contact_roles", "contact_id,role,ended_on"),
    q("bank_accounts", "id,label,iban,bic,holder_name_verbatim,kind,provider,consent_expires_at,balance_cents"),
    shell ? none() : q("iban_bindings", "payer_iban,lease_id"),
    shell ? none() : q("workflows", "id,kind,unit_id,lease_id,current_state,blocked_reason,started_at,completed_at"),
    shell ? none() : q("meters", "id,property_id,unit_id,kind,serial_number,supplier", (b) => (propertyScoped ? b.eq("property_id", propertyScoped) : b).order("created_at")),
    // One thread per tenancy: the threads are read whole, their messages one thread at a time (below).
    q("conversations", "id,scope_type,scope_id,subject,last_message_at,created_at"),
    q("conversation_heads", "conversation_id,unread,last_message_id,last_sender_kind,last_sender_contact_id,last_sender_user_id,last_body,last_sent_at,last_read_at,last_ticket_id"),
    q("workspace_settings", "*"),
    q("template_validations", "kind,lang,version,validated_at"),
    scoped || shell
      ? Promise.resolve({ rows: [] as Row[], total: 0 })
      : docFilter.propertyId
        ? propertyDocuments(docFilter.propertyId)
        : page("documents", "id,name,class,retention_class,retention_until,sealed,related_type,related_id,size_bytes,storage_path,sha256,created_at", "created_at", docPage, narrowDocuments),
    // The register at a glance: four light columns of every piece (capped), with the exact count beside them.
    // Narrowed to a property, the glance is that property's.
    scoped || shell ? Promise.resolve({ rows: [] as Row[], total: 0 }) : docFilter.propertyId ? propertyDocuments(docFilter.propertyId) : readDocumentFacts(),
  ]);
  // Archiving takes a row off every screen, and what hangs off it with it: a
  // lot is on screen only while its property is, whether or not its own row
  // was archived alongside. The archived rows are still read, because
  // history names them (an ended tenancy keeps its address, its lot and its
  // people) and because an archived property can be brought back.
  const propertyRows = everyPropertyRow.filter((p) => !p.archived_at);
  const livePropertyIds = new Set(propertyRows.map((p) => s(p.id)));
  const unitRows = everyUnitRow.filter((u) => !u.archived_at && livePropertyIds.has(s(u.property_id)));
  const liveUnitIds = new Set(unitRows.map((u) => s(u.id)));
  const contactRows = everyContactRow.filter((c) => !c.archived_at);
  const unitIds = unitRows.map((u) => s(u.id));

  // ── B. The tenancies in scope, and what hangs off them. ──
  const leaseRows = leaseScoped
    ? await q("leases", "id,unit_id,seq,lease_type,status,start_date,end_date,rent_cents,charges_cents,charges_regime,payment_day,rf_reference,furnished,furniture_supplement_cents,furniture_invoice_total_cents,colocation,capital_investi,last_adjustment_on,previous_rent_cents,indexation_clause,vat_regime,vat_option,details", (b) => b.eq("id", leaseScoped))
    : propertyScoped
      ? await inChunks(unitIds, (ids) => q("leases", "id,unit_id,seq,lease_type,status,start_date,end_date,rent_cents,charges_cents,charges_regime,payment_day,rf_reference,furnished,furniture_supplement_cents,furniture_invoice_total_cents,colocation,capital_investi,last_adjustment_on,previous_rent_cents,indexation_clause,vat_regime,vat_option,details", (b) => b.in("unit_id", ids)))
      : await q("leases", "id,unit_id,seq,lease_type,status,start_date,end_date,rent_cents,charges_cents,charges_regime,payment_day,rf_reference,furnished,furniture_supplement_cents,furniture_invoice_total_cents,colocation,capital_investi,last_adjustment_on,previous_rent_cents,indexation_clause,vat_regime,vat_option,details");
  const leaseIds = leaseRows.map((l) => s(l.id));
  const endedLeaseIds = leaseRows.filter((l) => effectiveLeaseStatus(s(l.status), l.end_date ? day(l.end_date) : null, today) === "ended").map((l) => s(l.id));
  // On a tenancy's sheet, its lot and that lot's property; on a property's, the property and its lots.
  const sheetUnitIds = leaseScoped ? leaseRows.map((l) => s(l.unit_id)) : unitIds;
  const sheetPropertyIds = leaseScoped ? unitRows.filter((u) => sheetUnitIds.includes(s(u.id))).map((u) => s(u.property_id)) : propertyRows.map((p) => s(p.id));
  /** A table keyed by tenancy: those in scope on a sheet, the workspace's (as `whole` narrows it) otherwise; nothing for the shell. */
  const byLease = (table: string, select: string, whole: (b: Narrow) => Narrow, order?: string): Promise<Row[]> =>
    shell
      ? none()
      : scoped
        ? inChunks(leaseIds, (ids) => q(table, select, (b) => (order ? b.in("lease_id", ids).order(order) : b.in("lease_id", ids))))
        : q(table, select, (b) => (order ? whole(b).order(order) : whole(b)));
  const INSURANCE_COLS = "id,property_id,lease_id,kind,provider,policy_number,premium_cents,starts_on,expires_on,notes";
  /** The policies in scope: the property's own and its tenancies', or the workspace's. */
  const readInsurance = async (): Promise<Row[]> => {
    if (shell) return [];
    if (!scoped) return q("insurance_policies", INSURANCE_COLS, (b) => b.order("created_at"));
    const ofProperty = propertyScoped ? await q("insurance_policies", INSURANCE_COLS, (b) => b.eq("property_id", propertyScoped)) : [];
    const ofLeases = await inChunks(leaseIds, (ids) => q("insurance_policies", INSURANCE_COLS, (b) => b.in("lease_id", ids)));
    const seen = new Set<string>();
    return [...ofProperty, ...ofLeases].filter((r) => !seen.has(s(r.id)) && Boolean(seen.add(s(r.id))));
  };
  const [partyRows, periodRows, statusRows, depositRows, edlRows, ticketRows, insuranceRows, inviteRows, arrearsRows, chargePeriodRows, readingRows, txRows, billRows, leaseLetterRows] = await Promise.all([
    // The shell keeps the parties: the pickers and the palette name a tenancy by its tenants.
    shell ? q("lease_parties", "id,lease_id,contact_id,role,moved_in_on,moved_out_on") : byLease("lease_parties", "id,lease_id,contact_id,role,moved_in_on,moved_out_on", (b) => b),
    byLease("rent_periods", "id,lease_id,period,due_date,rent_cents,charges_cents,vat_cents,total_cents", (b) => b.gte("period", from), "period"),
    // Paid-ness from the view; an arrear older than the window is still an
    // arrear. The shell asks one thing of the ledger: whether a rent was
    // ever received (one period with money on it, read by id below).
    // The shell also reads what ended tenancies still owe (a handful of rows
    // at most): a former tenant who pays late must stay offered where a
    // payment is recorded.
    shell
      ? Promise.all([
          q("rent_period_status", "id,allocated_cents,status", (b) => b.in("status", ["paid", "partial", "partial_late"]), 1),
          inChunks(endedLeaseIds, (ids) => q("rent_period_status", "id,allocated_cents,status", (b) => b.in("lease_id", ids).in("status", ["late", "partial_late"]))),
        ]).then(([probe, overdue]) => [...probe, ...overdue.filter((r) => !probe.some((p) => s(p.id) === s(r.id)))])
      : byLease("rent_period_status", "id,allocated_cents,status", (b) => b.or(`period.gte.${from},status.in.(late,partial_late)`)),
    byLease("deposits", "id,lease_id,form,amount_cents,status,received_on,key_handover_on,decompte_issued_on,mise_en_demeure_ar_on,released_first_tranche_cents,released_balance_cents", (b) => b),
    byLease("edl_sessions", "id,lease_id,kind,status,scheduled_at,completed_at,key_handover_at,hash_manifest_sha256", (b) => b),
    shell
      ? none()
      : leaseScoped
      ? q("tickets", "id,unit_id,property_id,lease_id,source,category,severity,status,title,description,created_at,updated_at,closed_at,sla_due_at", (b) => b.eq("lease_id", leaseScoped))
      : propertyScoped
        ? q("tickets", "id,unit_id,property_id,lease_id,source,category,severity,status,title,description,created_at,updated_at,closed_at,sla_due_at", (b) => b.eq("property_id", propertyScoped))
        : q("tickets", "id,unit_id,property_id,lease_id,source,category,severity,status,title,description,created_at,updated_at,closed_at,sla_due_at", (b) => b.or(`created_at.gte.${fromStamp},status.in.(new,triaged,offered,scheduled,in_progress,pending_tenant)`)),
    readInsurance(),
    byLease("portal_invites", "id,contact_id,lease_id,email,expires_at,accepted_at,revoked_at,sent_at,delivery,created_at", (b) => b, "created_at"),
    byLease("arrears_actions", "id,lease_id,rent_period_id,stage,executed_at,registered_letter_id", (b) => b.gte("executed_at", fromStamp), "executed_at"),
    byLease("charge_periods", "id,lease_id,year,regime,status,advances_billed_cents,actual_cents,issued_on,due_on", (b) => b, "year"),
    shell || leaseScoped
      ? none()
      : propertyScoped
        ? inChunks(meterRows.map((m) => s(m.id)), (ids) => q("meter_readings", "meter_id,read_on,value,source,tenant_ack_at,manager_ack_at", (b) => b.in("meter_id", ids).order("read_on")))
        : q("meter_readings", "meter_id,read_on,value,source,tenant_ack_at,manager_ack_at", (b) => b.gte("read_on", from).order("read_on")),
    // The bank: the window, plus whatever still waits in the review queue, whenever it landed. The shell counts the queue.
    shell
      ? q("bank_transactions", "id,booked_on,amount_cents,counterparty_name,counterparty_iban,remittance_info,end_to_end_id,match_status,match_tier,match_explain", (b) => b.eq("match_status", "review"))
      : scoped
        ? none()
        : q("bank_transactions", "id,booked_on,amount_cents,counterparty_name,counterparty_iban,remittance_info,end_to_end_id,match_status,match_tier,match_explain", (b) => b.or(`booked_on.gte.${from},match_status.in.(review,unmatched)`).order("booked_on")),
    shell || leaseScoped
      ? none()
      : propertyScoped
        ? q("bills", BILL_COLS, (b) => b.eq("property_id", propertyScoped).order("created_at"))
        : q("bills", BILL_COLS, (b) => b.or(`doc_date.gte.${from},doc_date.is.null,paid_on.is.null`).order("created_at")),
    shell
      ? none()
      : scoped
      ? inChunks(leaseIds, (ids) => q("registered_letters", "id,template_key,related_type,related_id,recipient_contact_id,status,dispatched_on,ar_received_on", (b) => b.eq("related_type", "lease").in("related_id", ids)))
      : q("registered_letters", "id,template_key,related_type,related_id,recipient_contact_id,status,dispatched_on,ar_received_on", (b) => b.gte("created_at", fromStamp).order("created_at")),
  ]);

  // The money received on a tenancy and not yet on a period (0032), and, on
  // a tenancy's sheet, its payments one by one. Absent until the base carries
  // them: the screens then show no credit and no list, never a wrong one.
  const [creditRows, paymentRows] = await Promise.all([
    shell
      ? none()
      : scoped
        ? inChunks(leaseIds, (ids) => q("lease_credit", "lease_id,credit_cents", (b) => b.in("lease_id", ids), undefined, { optional: true }))
        : q("lease_credit", "lease_id,credit_cents", undefined, undefined, { optional: true }),
    leaseScoped
      ? q("payments", "id,lease_id,received_on,amount_cents,bank_transaction_id,note,cancelled_at,created_at", (b) => b.eq("lease_id", leaseScoped).order("received_on", { ascending: false }), undefined, { optional: true })
      : none(),
  ]);
  const paymentAllocationRows = await inChunks(paymentRows.map((p) => s(p.id)), (ids) => q("payment_allocations", "payment_id,amount_cents,reversed_at", (b) => b.in("payment_id", ids)));
  // The payment each matched bank operation became, so the bank screen can
  // open it and cancel it. Read whole (`*`): the cancellation column is newer.
  const matchedTxIds = txRows.filter((t) => s(t.match_status) === "auto" || s(t.match_status) === "manual").map((t) => s(t.id));
  const txPaymentRows = shell || scoped ? [] : await inChunks(matchedTxIds, (ids) => q("payments", "*", (b) => b.in("bank_transaction_id", ids)));
  const paymentOfTx = new Map<string, Row>();
  for (const p of txPaymentRows) if (!p.cancelled_at) paymentOfTx.set(s(p.bank_transaction_id), p);

  // ── C. What hangs off those rows: by id, in chunks. ──
  const ticketIds = ticketRows.map((t) => s(t.id));
  const periodIds = new Set(periodRows.map((rp) => s(rp.id)));
  const lateOutsideWindow = statusRows.map((st) => s(st.id)).filter((id) => !periodIds.has(id));
  // The most recent conversation, by the rule the screen orders its list with (`byMostRecent`): the last message's own time.
  const lastSentByConv = new Map(headRows.map((h) => [s(h.conversation_id), s(h.last_sent_at)]));
  const spokeAt = (c: Row): string => lastSpokenAt({ lastSentAt: lastSentByConv.get(s(c.id)), lastMessageAt: c.last_message_at, createdAt: c.created_at });
  const newest = mostRecent(conversationRows.map((c) => ({ id: s(c.id), lastMessageAt: spokeAt(c) })));
  // The thread read in full: the one asked for when it is the workspace's
  // (an unknown or foreign id falls back to the most recent, the policies
  // having answered nothing for it), the tenancy's own on its sheet, else
  // the most recent when Messages asks for one.
  const asked = scope.conversationId && scope.conversationId !== "latest" && conversationRows.some((c) => s(c.id) === scope.conversationId) ? scope.conversationId : null;
  const scopedConversationId =
    asked ??
    (scope.conversationId
      ? (newest ? newest.id : null)
      : leaseScoped
        ? ((conversationRows.find((c) => s(c.scope_type) === "lease" && s(c.scope_id) === leaseScoped)?.id as string | undefined) ?? null)
        : null);
  const [workOrderRows, chargeLineRows, deductionRows, countRows, lateRows, messageRows, periodLetterRows, relatedDocRows, generatedRows, auditRows, deliveryRows] = await Promise.all([
    inChunks(ticketIds, (ids) => q("work_orders", "id,ticket_id,status,artisan_contact_id,scheduled_at,amount_cents,vat_cents,created_at", (b) => b.in("ticket_id", ids).order("created_at"))),
    inChunks(chargePeriodRows.map((cp) => s(cp.id)), (ids) => q("charge_lines", "id,charge_period_id,source,label,category,building_total_cents,tantiemes,tantiemes_total,lot_share_cents,tenant_share_cents,blocked", (b) => b.in("charge_period_id", ids))),
    inChunks(depositRows.map((d) => s(d.id)), (ids) => q("deposit_deductions", "id,deposit_id,kind,label,amount_cents,justified_at,justification_document_id,edl_item_id", (b) => b.in("deposit_id", ids))),
    inChunks(edlRows.map((e) => s(e.id)), (ids) => q("edl_session_counts", "session_id,items,photos", (b) => b.in("session_id", ids))),
    inChunks(lateOutsideWindow, (ids) => q("rent_periods", "id,lease_id,period,due_date,rent_cents,charges_cents,vat_cents,total_cents", (b) => b.in("id", ids))),
    // The conversation read in full: its newest messages (a long history is read from its end), in the order they were written.
    scopedConversationId
      ? q("messages", "*", (b) => b.eq("conversation_id", scopedConversationId).order("sent_at", { ascending: false }), THREAD_PAGE).then((rows) => rows.reverse())
      : Promise.resolve([] as Row[]),
    scoped ? inChunks([...periodIds], (ids) => q("registered_letters", "id,template_key,related_type,related_id,recipient_contact_id,status,dispatched_on,ar_received_on", (b) => b.eq("related_type", "rent_period").in("related_id", ids))) : Promise.resolve([] as Row[]),
    // The pieces the screens name: a request's photos, and on a sheet the property's, its lots' and its tenancies' own.
    inChunks([...ticketIds, ...(scoped ? [...leaseIds, ...sheetUnitIds, ...sheetPropertyIds] : [])], (ids) => q("documents", "id,name,class,retention_class,retention_until,sealed,related_type,related_id,size_bytes,storage_path,sha256,created_at", (b) => b.in("related_id", ids))),
    // The pieces the application produced for what is on screen: by their sources.
    shell
      ? none()
      : generatedFor([...periodIds, ...lateOutsideWindow, ...leaseIds, ...depositRows.map((d) => s(d.id)), ...chargePeriodRows.map((cp) => s(cp.id)), ...edlRows.map((e) => s(e.id)), ...leaseLetterRows.map((l) => s(l.id)), ...arrearsRows.map((a) => s(a.id))]),
    scope.audit ? q("audit_log", "id,actor,verb,object_type,object_id,at", (b) => b.order("at", { ascending: false }), 50) : none(),
    scope.audit ? q("deliveries", "id,kind,recipient_kind,recipient_email,subject,status,created_at", (b) => b.order("created_at", { ascending: false }), 50) : none(),
  ]);
  // ── D. The pieces the retention lines point at, by id. ──
  const justificationDocRows = await inChunks(
    deductionRows.map((x) => s(x.justification_document_id)),
    (ids) => q("documents", "id,name,class,retention_class,retention_until,sealed,related_type,related_id,size_bytes,storage_path,created_at", (b) => b.in("id", ids)),
  );
  // The letters a period carries name more sources: read their pieces too.
  const periodLetterGenerated = periodLetterRows.length > 0
    ? await generatedFor(periodLetterRows.map((l) => s(l.id)))
    : [];
  const allGeneratedRows = [...generatedRows, ...periodLetterGenerated];
  // What went out to be signed electronically, and who signed (0027). Until the base carries
  // these tables nothing is read, and nothing is offered for sending either.
  let SIGNATURE_READY = true;
  const envelopeRows: Row[] = shell
    ? []
    : await (async () => {
        let b = g.from("signature_envelopes").select("id,lease_id,document_id,status,level,provider_env,sent_at,completed_at,expires_on,signed_document_id,created_at").eq("org_id", oid) as unknown as Narrow;
        if (leaseScoped) b = b.eq("lease_id", leaseScoped);
        const { data, error } = await b.order("created_at", { ascending: false }).limit(CAP);
        if (error) {
          if (error.code === "PGRST205" || error.code === "42P01") SIGNATURE_READY = false;
          else {
            console.error("gestion read failed (signature_envelopes):", error.code, error.message);
            markFailed("signature_envelopes", error);
          }
          return [];
        }
        return (data as unknown as Row[]) ?? [];
      })();
  const signerRows = await inChunks(envelopeRows.map((e) => s(e.id)), (ids) => q("signature_signers", "envelope_id,position,role,contact_id,first_name,last_name,email,status,signed_at,level", (b) => b.in("envelope_id", ids).order("position")));
  const generatedDocRows = await inChunks(
    allGeneratedRows.map((g) => s(g.document_id)),
    (ids) => q("documents", "id,name,sha256,created_at", (b) => b.in("id", ids)),
  );
  const letterRows = [...leaseLetterRows, ...periodLetterRows];
  const documentRows = scoped ? relatedDocRows : documentPage.rows;
  // Which pieces of a tenancy its tenants read (0031), asked apart: a base without the column answers
  // nothing here (logged) instead of emptying the register, and the sheet then offers no switch.
  const sharedRows = await inChunks(
    documentRows.filter((doc) => s(doc.related_type) === "lease").map((doc) => s(doc.id)),
    (ids) => q("documents", "id,shared_with_tenant", (b) => b.in("id", ids)),
  );
  const sharedById = new Map(sharedRows.map((r) => [s(r.id), r.shared_with_tenant === true]));
  // The folders of the register (0041), asked apart and only by the documents screens: a base without
  // them answers no folder, the register itself is read as before and the screens offer none.
  let FOLDERS_READY = false;
  let DOCUMENT_FOLDERS: DemoFolder[] = [];
  const DOCUMENT_FOLDER_COUNTS: Record<string, number> = {};
  const folderByDocument = new Map<string, string>();
  if (scope.documentFolders && !scoped && !shell) {
    const { data: folderData, error: folderError } = await (g.from("document_folders").select("id,name,parent_id").eq("org_id", oid) as unknown as Narrow).limit(FOLDER_MAX + 1);
    if (folderError) {
      const pending = folderError.code === "PGRST205" || folderError.code === "42P01";
      if (!pending) markFailed("document_folders", folderError);
    } else {
      FOLDERS_READY = true;
      DOCUMENT_FOLDERS = ((folderData as Row[] | null) ?? []).map((f) => ({ id: s(f.id), name: s(f.name), parentId: sOr(f.parent_id, null) }));
      const [filedRows, pageFolderRows] = await Promise.all([
        inChunks(DOCUMENT_FOLDERS.map((f) => f.id), (ids) => q("documents", "folder_id", (b) => b.in("folder_id", ids), undefined, { optional: true })),
        inChunks(documentRows.map((doc) => s(doc.id)), (ids) => q("documents", "id,folder_id", (b) => b.in("id", ids), undefined, { optional: true })),
      ]);
      for (const r of filedRows) DOCUMENT_FOLDER_COUNTS[s(r.folder_id)] = (DOCUMENT_FOLDER_COUNTS[s(r.folder_id)] ?? 0) + 1;
      for (const r of pageFolderRows) if (s(r.folder_id)) folderByDocument.set(s(r.id), s(r.folder_id));
    }
  }
  const allPeriodRows = [...periodRows, ...lateRows];

  const rolesByContact = new Map<string, DemoContact["roles"]>();
  for (const r of roleRows) {
    if (r.ended_on) continue;
    const list = rolesByContact.get(s(r.contact_id)) ?? [];
    list.push(s(r.role) as DemoContact["roles"][number]);
    rolesByContact.set(s(r.contact_id), list);
  }
  const toContact = (c: Row): DemoContact => ({
    id: s(c.id),
    kind: c.kind === "legal" ? "legal" : "natural",
    name:
      sOr(c.display_name, null) ??
      sOr(c.legal_name, null) ??
      [s(c.first_name), s(c.last_name)].filter(Boolean).join(" "),
    firstName: s(c.first_name),
    lastName: s(c.last_name),
    legalName: s(c.legal_name),
    email: sOr(c.email, null),
    phone: sOr(c.phone, null),
    language: sOr(c.language, "fr") as string,
    roles: rolesByContact.get(s(c.id)) ?? [],
    iban: sOr(c.iban, undefined),
    bankHolderName: sOr(c.bank_holder_name, undefined),
    notes: sOr(c.notes, undefined),
    portalLinked: typeof c.user_id === "string" && c.user_id !== "",
    createdAt: sOr(day(c.created_at), undefined),
    source: sOr(c.source, undefined),
    identity: "civility" in c ? identityOf(c) : undefined,
  });
  // Every contact the workspace ever had answers by id; only the live ones are listed.
  const contactIndex = new Map(everyContactRow.map((c) => [s(c.id), toContact(c)]));
  const CONTACTS: DemoContact[] = contactRows.map((c) => contactIndex.get(s(c.id))!);
  // The base carries the identity columns once 0028 is applied; with no contact yet, nothing is offered anyway.
  const IDENTITY_READY = contactRows.length === 0 || "civility" in contactRows[0];
  const contactByUser = new Map(contactRows.filter((c) => typeof c.user_id === "string" && c.user_id !== "").map((c) => [s(c.user_id), s(c.id)]));

  // ── Properties & units ──
  // photo_url holds a bucket path, not a link: one batched signing call,
  // skipped entirely when no property has a photograph yet.
  const photoPaths = [...propertyRows.map((p) => s(p.photo_url)), ...unitRows.map((u) => s(u.photo_url))].filter(Boolean);
  const [signed, thumbs] = await Promise.all([sign(photoPaths), signThumbs(photoPaths)]);
  const unitsByProperty = new Map<string, number>();
  for (const u of unitRows) {
    unitsByProperty.set(s(u.property_id), (unitsByProperty.get(s(u.property_id)) ?? 0) + 1);
  }
  const toProperty = (p: Row): DemoProperty => ({
    id: s(p.id),
    name: s(p.name),
    address: formatAddress(p.address as PropertyAddress | null),
    addressParts: addressParts(p.address as PropertyAddress | null),
    commune: s(p.commune),
    cadastralRef: [s(p.cadastral_commune), s(p.cadastral_section), s(p.cadastral_number)]
      .filter(Boolean)
      .join(" / "),
    cadastralParts: { commune: s(p.cadastral_commune), section: s(p.cadastral_section), number: s(p.cadastral_number) },
    type: s(p.type),
    constructionYear: n(p.construction_year),
    completionDate: day(p.completion_date),
    energyClass: s(p.energy_class),
    cpeIssuedOn: day(p.cpe_issued_on),
    isCopropriete: b(p.is_copropriete),
    syndicName: sOr(p.syndic_name, undefined),
    syndicMandateStart: sOr(p.syndic_mandate_start, undefined),
    smokeDetectorsConfirmed: b(p.smoke_detectors_confirmed),
    ownerContactIds: [],
    ownershipNote: "",
    unitsCount: unitsByProperty.get(s(p.id)) ?? 0,
    photoUrl: signed.get(s(p.photo_url)) ?? null,
    photoThumbUrl: thumbs.get(s(p.photo_url)) ?? null,
  });
  const propertyIndex = new Map(everyPropertyRow.map((p) => [s(p.id), toProperty(p)]));
  const PROPERTIES: DemoProperty[] = propertyRows.map((p) => propertyIndex.get(s(p.id))!);
  const unitsEverByProperty = new Map<string, number>();
  for (const u of everyUnitRow) unitsEverByProperty.set(s(u.property_id), (unitsEverByProperty.get(s(u.property_id)) ?? 0) + 1);
  const ARCHIVED_PROPERTIES: DemoArchivedProperty[] = everyPropertyRow
    .filter((p) => Boolean(p.archived_at))
    .map((p) => ({
      id: s(p.id),
      name: s(p.name),
      address: formatAddress(p.address as PropertyAddress | null),
      type: s(p.type),
      archivedOn: day(p.archived_at),
      unitsCount: unitsEverByProperty.get(s(p.id)) ?? 0,
    }))
    .sort((a, b) => (a.archivedOn < b.archivedOn ? 1 : -1));
  const toUnit = (u: Row): DemoUnit => ({
    id: s(u.id),
    propertyId: s(u.property_id),
    label: s(u.label),
    kind: (["dwelling", "commercial", "office", "parking", "cellar", "other"].includes(s(u.kind)) ? s(u.kind) : "dwelling") as DemoUnit["kind"],
    floor: s(u.floor),
    areaSqm: n(u.area_sqm),
    rooms: n(u.rooms),
    bedrooms: typeof u.bedrooms === "number" ? u.bedrooms : undefined,
    furnished: b(u.furnished),
    photoUrl: signed.get(s(u.photo_url)) ?? null,
    photoThumbUrl: thumbs.get(s(u.photo_url)) ?? null,
  });
  const unitIndex = new Map(everyUnitRow.map((u) => [s(u.id), toUnit(u)]));
  const UNITS: DemoUnit[] = unitRows.map((u) => unitIndex.get(s(u.id))!);

  // ── Leases ──
  // A party who moved out has left a tenancy that goes on without them (a
  // co-tenant leaving a couple's lease). On a tenancy that has ended, the
  // move-out date is the closure itself, and the people stay: history keeps
  // its names.
  const partiesByLease = new Map<string, Row[]>();
  for (const p of partyRows) {
    const list = partiesByLease.get(s(p.lease_id)) ?? [];
    list.push(p);
    partiesByLease.set(s(p.lease_id), list);
  }
  // A person dated out is on the tenancy until that day (a co-tenant leaving at the end of the month).
  const partyIds = (leaseId: string, ended: boolean, role: "tenant" | "guarantor"): string[] =>
    (partiesByLease.get(leaseId) ?? [])
      .filter((p) => (role === "guarantor") === (s(p.role) === "guarantor"))
      .filter((p) => ended || !p.moved_out_on || day(p.moved_out_on) > today)
      .map((p) => s(p.contact_id));
  const depositByLease = new Map<string, Row>();
  for (const d of depositRows) depositByLease.set(s(d.lease_id), d);

  // A dossier in preparation on a lot that left the screens leaves with it.
  const LEASES: DemoLease[] = leaseRows.filter((l) => s(l.status) !== "draft" || liveUnitIds.has(s(l.unit_id))).map((l) => {
    const details = (l.details ?? {}) as Row;
    const dep = depositByLease.get(s(l.id));
    const rent = n(l.rent_cents);
    const status = effectiveLeaseStatus(
      (["draft", "active", "notice", "ended"].includes(s(l.status)) ? s(l.status) : "active") as DemoLease["status"],
      l.end_date ? day(l.end_date) : null,
      today,
    );
    const ended = status === "ended";
    const depMonths =
      typeof details.depositMonths === "number"
        ? details.depositMonths
        : dep && rent > 0
          ? Math.max(1, Math.round(n(dep.amount_cents) / rent))
          : 2;
    return {
      id: s(l.id),
      seq: n(l.seq),
      unitId: s(l.unit_id),
      type: l.lease_type === "commercial" ? "commercial" : "residential",
      status,
      tenantContactIds: partyIds(s(l.id), ended, "tenant"),
      guarantorContactIds: partyIds(s(l.id), ended, "guarantor"),
      colocation: b(l.colocation),
      startDate: day(l.start_date),
      endDate: l.end_date ? day(l.end_date) : null,
      rentCents: rent,
      chargesCents: n(l.charges_cents),
      chargesRegime: l.charges_regime === "forfait" ? "forfait" : "advances",
      depositMonths: depMonths,
      depositForm: (dep ? s(dep.form) : sOr(details.depositForm, "cash")) as DemoLease["depositForm"],
      paymentDay: n(l.payment_day) || 1,
      rfReference: s(l.rf_reference),
      lastAdjustmentOn: l.last_adjustment_on ? day(l.last_adjustment_on) : null,
      previousRentCents: typeof l.previous_rent_cents === "number" ? l.previous_rent_cents : null,
      furnitureSupplementCents: typeof l.furniture_supplement_cents === "number" ? l.furniture_supplement_cents : undefined,
      furnitureInvoiceTotalCents:
        typeof l.furniture_invoice_total_cents === "number" ? l.furniture_invoice_total_cents : undefined,
      capitalComponents: Array.isArray(l.capital_investi)
        ? (l.capital_investi as DemoLease["capitalComponents"])
        : [],
      vatRegime: l.vat_regime === "opted" ? "opted" : "exempt",
      vatOption: (l.vat_option as DemoLease["vatOption"]) ?? undefined,
      indexationClause: (l.indexation_clause as DemoLease["indexationClause"]) ?? undefined,
      dossier: dossierOf(details),
      departure: departureOf(details),
      premises: typeof details.premises === "string" && details.premises.trim() ? details.premises.trim() : undefined,
      rentChange: readRentChange(details) ?? undefined,
    };
  });
  const leaseIndex = new Map(LEASES.map((l) => [l.id, l]));
  const labelOfUnit = (unitId: string): string => {
    const u = unitIndex.get(unitId);
    if (!u) return "";
    const p = propertyIndex.get(u.propertyId);
    return p ? `${u.label} · ${p.name}` : u.label;
  };
  const labelOfLease = (leaseId: string): string => {
    const l = leaseIndex.get(leaseId);
    return l ? labelOfUnit(l.unitId) : "";
  };

  // ── Rent periods: figures from the table, paid-ness from the view, which
  //    derives it from non-reversed allocations. Never a stored boolean. ──
  const statusById = new Map(statusRows.map((r) => [s(r.id), r]));
  // A row whose tenancy is not in the dataset (its read failed, or it is out
  // of scope) is left out: every period, guarantee, inventory and décompte a
  // screen iterates has a tenancy to name.
  const ofKnownLease = (r: Row): boolean => leaseIndex.has(s(r.lease_id));
  const RENT_PERIODS: DemoRentPeriod[] = allPeriodRows.filter(ofKnownLease).map((rp) => {
    const st = statusById.get(s(rp.id));
    const raw = st ? s(st.status) : "pending";
    return {
      id: s(rp.id),
      leaseId: s(rp.lease_id),
      period: day(rp.period).slice(0, 7),
      dueDate: day(rp.due_date),
      rentCents: n(rp.rent_cents),
      chargesCents: n(rp.charges_cents),
      vatCents: n(rp.vat_cents),
      totalCents: n(rp.total_cents),
      allocatedCents: st ? n(st.allocated_cents) : 0,
      status: (raw === "partial_late" ? "partial" : raw) as DemoRentPeriod["status"],
    };
  });

  // ── Payments and credit: what was received, what of it sits on periods ──
  const allocatedByPayment = new Map<string, number>();
  for (const a of paymentAllocationRows) {
    if (a.reversed_at) continue;
    allocatedByPayment.set(s(a.payment_id), (allocatedByPayment.get(s(a.payment_id)) ?? 0) + n(a.amount_cents));
  }
  const PAYMENTS: DemoPayment[] = paymentRows.filter(ofKnownLease).map((p) => ({
    id: s(p.id),
    leaseId: s(p.lease_id),
    receivedOn: day(p.received_on),
    amountCents: n(p.amount_cents),
    allocatedCents: p.cancelled_at ? 0 : (allocatedByPayment.get(s(p.id)) ?? 0),
    fromBank: typeof p.bank_transaction_id === "string" && p.bank_transaction_id !== "",
    cancelledOn: p.cancelled_at ? day(p.cancelled_at) : null,
    note: sOr(p.note, null),
  }));
  const LEASE_PARTIES: DemoLeaseParty[] = partyRows.filter(ofKnownLease).map((p) => ({
    id: s(p.id),
    leaseId: s(p.lease_id),
    contactId: s(p.contact_id),
    role: (s(p.role) === "guarantor" ? "guarantor" : s(p.role) === "colocataire" ? "colocataire" : "tenant") as DemoLeaseParty["role"],
    movedInOn: p.moved_in_on ? day(p.moved_in_on) : null,
    movedOutOn: p.moved_out_on ? day(p.moved_out_on) : null,
  }));
  const LEASE_CREDITS: Record<string, number> = {};
  for (const c of creditRows) if (leaseIndex.has(s(c.lease_id)) && n(c.credit_cents) > 0) LEASE_CREDITS[s(c.lease_id)] = n(c.credit_cents);

  // ── Deposits ──
  const deductionsByDeposit = new Map<string, Row[]>();
  for (const dd of deductionRows) {
    const list = deductionsByDeposit.get(s(dd.deposit_id)) ?? [];
    list.push(dd);
    deductionsByDeposit.set(s(dd.deposit_id), list);
  }
  const documentNameById = new Map([...documentRows, ...relatedDocRows, ...justificationDocRows].map((doc) => [s(doc.id), s(doc.name)]));
  const DEPOSITS: DemoDeposit[] = depositRows.filter(ofKnownLease).map((d) => ({
    id: s(d.id),
    leaseId: s(d.lease_id),
    form: s(d.form) as DemoDeposit["form"],
    amountCents: n(d.amount_cents),
    status: s(d.status) as DemoDeposit["status"],
    receivedOn: d.received_on ? day(d.received_on) : null,
    keyHandoverOn: sOr(d.key_handover_on, undefined),
    decompteIssuedOn: d.decompte_issued_on ? day(d.decompte_issued_on) : null,
    miseEnDemeureArOn: d.mise_en_demeure_ar_on ? day(d.mise_en_demeure_ar_on) : null,
    entryEdlExists: edlRows.some(
      (e) => s(e.lease_id) === s(d.lease_id) && s(e.kind) === "entry" && ["signed", "sealed"].includes(s(e.status)),
    ),
    deductions: (deductionsByDeposit.get(s(d.id)) ?? []).map((x) => ({
      id: s(x.id),
      kind: s(x.kind) as "arrears" | "damage" | "charge_reserve",
      label: s(x.label),
      amountCents: n(x.amount_cents),
      justifiedAt: sOr(x.justified_at, undefined),
      justificationDocRef: x.justification_document_id
        ? (documentNameById.get(s(x.justification_document_id)) ?? s(x.justification_document_id))
        : undefined,
      edlItemRef: sOr(x.edl_item_id, undefined),
    })),
    releasedFirstTrancheCents: n(d.released_first_tranche_cents),
    releasedBalanceCents: n(d.released_balance_cents),
  }));

  // ── Bank ──
  const BANK_ACCOUNTS: DemoData["BANK_ACCOUNTS"] = accountRows.map((a) => ({
    id: s(a.id),
    label: s(a.label),
    iban: s(a.iban),
    bic: s(a.bic),
    holderNameVerbatim: s(a.holder_name_verbatim),
    kind: s(a.kind),
    provider: s(a.provider),
    consentExpiresAt: a.consent_expires_at ? day(a.consent_expires_at) : null,
    balanceCents: n(a.balance_cents),
  }));
  const BANK_TXS: DemoBankTx[] = txRows.map((t) => ({
    id: s(t.id),
    bookedAt: day(t.booked_on),
    amount: n(t.amount_cents),
    counterpartyName: s(t.counterparty_name),
    counterpartyIban: sOr(t.counterparty_iban, null),
    remittanceInfo: s(t.remittance_info),
    endToEndId: sOr(t.end_to_end_id, null),
    status: (["unmatched", "auto", "manual", "review", "ignored"].includes(s(t.match_status))
      ? s(t.match_status)
      : "unmatched") as DemoBankTx["status"],
    matchTier: sOr(t.match_tier, undefined),
    matchExplain: sOr(t.match_explain, undefined),
    matchedLeaseId: sOr(paymentOfTx.get(s(t.id))?.lease_id, undefined),
    paymentId: sOr(paymentOfTx.get(s(t.id))?.id, undefined),
  }));
  const IBAN_BINDINGS: DemoData["IBAN_BINDINGS"] = bindingRows.map((r) => ({
    payerIban: s(r.payer_iban),
    leaseId: s(r.lease_id),
  }));

  // ── Arrears ladder ──
  const REGISTERED_LETTERS: DemoData["REGISTERED_LETTERS"] = letterRows.map((r) => ({
    id: s(r.id),
    templateKey: s(r.template_key),
    relatedType: s(r.related_type),
    relatedId: s(r.related_id),
    recipientContactId: sOr(r.recipient_contact_id, null),
    status: (["draft", "dispatched", "ar_received", "returned_undelivered"].includes(s(r.status)) ? s(r.status) : "draft") as DemoData["REGISTERED_LETTERS"][number]["status"],
    dispatchedOn: r.dispatched_on ? day(r.dispatched_on) : null,
    arReceivedOn: r.ar_received_on ? day(r.ar_received_on) : null,
  }));
  const ARREARS_ACTIONS: DemoData["ARREARS_ACTIONS"] = arrearsRows
    .filter(ofKnownLease)
    .filter((r) => ["friendly", "formal", "mise_en_demeure", "justice_dossier"].includes(s(r.stage)))
    .map((r) => ({
      id: s(r.id),
      leaseId: s(r.lease_id),
      rentPeriodId: sOr(r.rent_period_id, null),
      stage: s(r.stage) as DemoData["ARREARS_ACTIONS"][number]["stage"],
      executedOn: day(r.executed_at),
      registeredLetterId: sOr(r.registered_letter_id, null),
    }));

  // ── EDLs ──
  // Items and photos counted by the database (0020), never by reading them.
  const countBySession = new Map(countRows.map((c) => [s(c.session_id), c]));
  const EDLS: DemoEdl[] = edlRows.filter(ofKnownLease).map((e) => ({
    id: s(e.id),
    leaseId: s(e.lease_id),
    unitLabel: labelOfLease(s(e.lease_id)),
    kind: (["entry", "intermediate", "exit"].includes(s(e.kind)) ? s(e.kind) : "entry") as DemoEdl["kind"],
    status: s(e.status) as DemoEdl["status"],
    scheduledAt: e.scheduled_at ? day(e.scheduled_at) : null,
    completedAt: e.completed_at ? day(e.completed_at) : null,
    itemsCount: Number(countBySession.get(s(e.id))?.items) || 0,
    photosCount: Number(countBySession.get(s(e.id))?.photos) || 0,
    keyHandoverAt: e.key_handover_at ? day(e.key_handover_at) : null,
    hashSealed: s(e.hash_manifest_sha256) !== "",
  }));

  // ── Tickets, meters, workflows ──
  // A request sits in its tenancy's conversation (the one its anchor
  // message is on, else the lease's own); its work order, if the owner
  // opened one, makes it an intervention; its photos are the ticket's
  // documents, signed for the screen.
  const conversationByLease = new Map(
    conversationRows.filter((c) => s(c.scope_type) === "lease" && s(c.scope_id) !== "").map((c) => [s(c.scope_id), s(c.id)]),
  );
  const conversationByTicket = new Map<string, string>();
  for (const m of messageRows) if (s(m.ticket_id) !== "" && !conversationByTicket.has(s(m.ticket_id))) conversationByTicket.set(s(m.ticket_id), s(m.conversation_id));
  const workOrderByTicket = new Map<string, Row>();
  for (const w of workOrderRows) if (!workOrderByTicket.has(s(w.ticket_id))) workOrderByTicket.set(s(w.ticket_id), w);
  const WORK_ORDER_STATUSES = ["offered", "declined", "accepted", "slots_proposed", "scheduled", "done", "invoiced", "paid"];
  const workOrderOf = (ticketId: string): DemoTicket["workOrder"] => {
    const w = workOrderByTicket.get(ticketId);
    if (!w) return null;
    return {
      id: s(w.id),
      status: (WORK_ORDER_STATUSES.includes(s(w.status)) ? s(w.status) : "offered") as NonNullable<DemoTicket["workOrder"]>["status"],
      artisanContactId: sOr(w.artisan_contact_id, null),
      scheduledAt: w.scheduled_at ? s(w.scheduled_at) : null,
      amountCents: typeof w.amount_cents === "number" ? w.amount_cents : null,
      vatCents: typeof w.vat_cents === "number" ? w.vat_cents : null,
    };
  };
  const ticketPhotoRows = relatedDocRows.filter((doc) => s(doc.related_type) === "ticket" && s(doc.storage_path) !== "");
  const signedPhotos = await sign(ticketPhotoRows.map((doc) => s(doc.storage_path)));
  const TICKETS: DemoTicket[] = ticketRows.map((t) => ({
    id: s(t.id),
    ref: `INT-${s(t.id).slice(0, 8).toUpperCase()}`,
    unitId: s(t.unit_id),
    unitLabel: labelOfUnit(s(t.unit_id)),
    leaseId: sOr(t.lease_id, null),
    source: (["tenant", "manager", "edl_defect", "owner"].includes(s(t.source))
      ? s(t.source)
      : "manager") as DemoTicket["source"],
    category: s(t.category),
    severity: s(t.severity) as DemoTicket["severity"],
    status: s(t.status) as DemoTicket["status"],
    title: s(t.title),
    description: sOr(t.description, null),
    createdAt: day(t.created_at),
    updatedAt: t.updated_at ? day(t.updated_at) : day(t.created_at),
    closedAt: t.closed_at ? day(t.closed_at) : null,
    slaDueAt: t.sla_due_at ? day(t.sla_due_at) : null,
    conversationId: conversationByTicket.get(s(t.id)) ?? (s(t.lease_id) ? conversationByLease.get(s(t.lease_id)) : undefined) ?? null,
    interventionId: workOrderByTicket.has(s(t.id)) ? s(workOrderByTicket.get(s(t.id))!.id) : null,
    workOrder: workOrderOf(s(t.id)),
    attachments: ticketPhotoRows
      .filter((doc) => s(doc.related_id) === s(t.id))
      .map((doc) => ({ id: s(doc.id), name: s(doc.name), url: signedPhotos.get(s(doc.storage_path)) ?? null })),
    artisanContactId: workOrderOf(s(t.id))?.artisanContactId ?? undefined,
    amountCents: workOrderOf(s(t.id))?.amountCents ?? undefined,
  }));

  // ── Charges: the décomptes and their lines ──
  const linesByPeriod = new Map<string, Row[]>();
  for (const l of chargeLineRows) linesByPeriod.set(s(l.charge_period_id), [...(linesByPeriod.get(s(l.charge_period_id)) ?? []), l]);
  const CHARGE_PERIODS: DemoData["CHARGE_PERIODS"] = chargePeriodRows.filter(ofKnownLease).map((cp) => ({
    id: s(cp.id),
    leaseId: s(cp.lease_id),
    year: n(cp.year),
    regime: cp.regime === "forfait" ? "forfait" : "advances",
    status: (["open", "draft", "issued", "disputed", "settled"].includes(s(cp.status)) ? s(cp.status) : "open") as DemoData["CHARGE_PERIODS"][number]["status"],
    advancesBilledCents: n(cp.advances_billed_cents),
    actualCents: n(cp.actual_cents),
    issuedOn: cp.issued_on ? day(cp.issued_on) : null,
    dueOn: cp.due_on ? day(cp.due_on) : null,
    lines: (linesByPeriod.get(s(cp.id)) ?? []).map((l) => ({
      id: s(l.id),
      source: (["invoice", "syndic_decompte", "meter", "estimate"].includes(s(l.source)) ? s(l.source) : "invoice") as DemoData["CHARGE_PERIODS"][number]["lines"][number]["source"],
      label: s(l.label),
      category: s(l.category) as DemoData["CHARGE_PERIODS"][number]["lines"][number]["category"],
      buildingTotalCents: typeof l.building_total_cents === "number" ? l.building_total_cents : null,
      tantiemes: typeof l.tantiemes === "number" ? l.tantiemes : null,
      tantiemesTotal: typeof l.tantiemes_total === "number" ? l.tantiemes_total : null,
      lotShareCents: n(l.lot_share_cents),
      tenantShareCents: n(l.tenant_share_cents),
      blocked: b(l.blocked),
    })),
  }));
  const lastReadingByMeter = new Map<string, Row>();
  for (const r of readingRows) lastReadingByMeter.set(s(r.meter_id), r); // ordered by read_on: last wins
  const METERS: DemoMeter[] = meterRows.filter((m) => livePropertyIds.has(s(m.property_id)) && (!m.unit_id || liveUnitIds.has(s(m.unit_id)))).map((m) => {
    const r = lastReadingByMeter.get(s(m.id));
    return {
      id: s(m.id),
      unitId: sOr(m.unit_id, null),
      propertyId: s(m.property_id),
      kind: s(m.kind) as DemoMeter["kind"],
      serial: s(m.serial_number),
      supplier: s(m.supplier),
      lastReading: r
        ? {
            date: day(r.read_on),
            value: n(r.value),
            source: s(r.source),
            tenantAck: Boolean(r.tenant_ack_at),
            managerAck: Boolean(r.manager_ack_at),
          }
        : null,
    };
  });
  const WORKFLOWS: DemoWorkflow[] = workflowRows
    .filter((w) => !w.completed_at)
    .map((w) => ({
      id: s(w.id),
      kind: s(w.kind) as DemoWorkflow["kind"],
      label: (s(w.lease_id) && labelOfLease(s(w.lease_id))) || labelOfUnit(s(w.unit_id)) || s(w.kind),
      currentState: s(w.current_state),
      startedAt: day(w.started_at),
      blockedReason: sOr(w.blocked_reason, null),
    }));

  // ── Conversations ──
  const messagesByConv = new Map<string, Row[]>();
  for (const m of messageRows) {
    const list = messagesByConv.get(s(m.conversation_id)) ?? [];
    list.push(m);
    messagesByConv.set(s(m.conversation_id), list);
  }
  const ticketIndex = new Map(TICKETS.map((t) => [t.id, t]));
  const tenantNamesOfLease = (leaseId: string): string[] =>
    (leaseIndex.get(leaseId)?.tenantContactIds ?? []).map((id) => contactIndex.get(id)?.name ?? "").filter(Boolean);
  const scopeLabel = (type: string, id: string): string => {
    if (type === "lease") return labelOfLease(id);
    if (type === "unit") return labelOfUnit(id);
    if (type === "property") return propertyIndex.get(id)?.name ?? "";
    if (type === "contact") return contactIndex.get(id)?.name ?? "";
    if (type === "ticket") {
      const t = ticketIndex.get(id);
      return t ? [t.ref, t.unitLabel].filter(Boolean).join(" · ") : "";
    }
    return "";
  };
  const SCOPE_TYPES = ["lease", "ticket", "mandate", "contact", "general"] as const;
  const headByConv = new Map(headRows.map((h) => [s(h.conversation_id), h]));
  /** The head's last message, in the row shape, for a thread not read in full. */
  const headMessage = (h: Row): Row => ({
    id: h.last_message_id,
    conversation_id: h.conversation_id,
    sender_kind: h.last_sender_kind,
    sender_contact_id: h.last_sender_contact_id,
    sender_user_id: h.last_sender_user_id,
    body: h.last_body,
    sent_at: h.last_sent_at,
    read_at: h.last_read_at,
    ticket_id: h.last_ticket_id,
  });
  const CONVERSATIONS: DemoConversation[] = conversationRows.map((c) => {
    const loaded = s(c.id) === scopedConversationId;
    const head = headByConv.get(s(c.id));
    const msgs = loaded ? (messagesByConv.get(s(c.id)) ?? []) : head && head.last_message_id ? [headMessage(head)] : [];
    const scopeType = (SCOPE_TYPES as readonly string[]).includes(s(c.scope_type)) ? (s(c.scope_type) as DemoConversation["scopeType"]) : "general";
    const scopeId = sOr(c.scope_id, null);
    const senderName = (m: Row): string =>
      contactIndex.get(s(m.sender_contact_id))?.name ??
      contactIndex.get(contactByUser.get(s(m.sender_user_id)) ?? "")?.name ??
      // A message the product posts has no author: the screens name it in the reader's language.
      (s(m.sender_kind) === "manager" ? org.name : "");
    // The other side of the desk: the tenants of the lease or request, the
    // contact, else whoever wrote first from outside the cabinet.
    const partyNames =
      scopeType === "ticket" && scopeId
        ? tenantNamesOfLease(ticketIndex.get(scopeId)?.leaseId ?? "")
        : scopeType === "lease" && scopeId
          ? tenantNamesOfLease(scopeId)
          : scopeType === "contact" && scopeId
            ? [contactIndex.get(scopeId)?.name ?? ""].filter(Boolean)
            : [];
    const outsider = msgs.find((m) => s(m.sender_kind) !== "manager" && s(m.sender_kind) !== "system");
    const lastAt = msgs.length > 0 ? s(msgs[msgs.length - 1].sent_at) : spokeAt(c);
    return {
      id: s(c.id),
      subject: s(c.subject),
      scopeLabel: scopeLabel(scopeType, scopeId ?? ""),
      scopeType,
      scopeId,
      participantName: partyNames.join(", ") || (outsider ? senderName(outsider) : org.name),
      lastMessageAt: lastAt,
      unread: head ? Number(head.unread) || 0 : msgs.filter((m) => !m.read_at && s(m.sender_kind) !== "manager").length,
      loaded,
      messages: msgs.map((m) => ({
        id: s(m.id),
        from: senderName(m),
        kind: (["tenant", "manager", "owner", "artisan", "system"].includes(s(m.sender_kind))
          ? s(m.sender_kind)
          : "system") as DemoConversation["messages"][number]["kind"],
        body: s(m.body),
        at: s(m.sent_at),
        readAt: m.read_at ? s(m.read_at) : null,
        ticketId: sOr(m.ticket_id, null),
      })),
    };
  });

  // ── Documents ──
  const relatedLabel = (type: string, id: string): string => {
    if (type === "lease") return labelOfLease(id);
    if (type === "unit") return labelOfUnit(id);
    if (type === "property") return propertyIndex.get(id)?.name ?? "";
    if (type === "contact") return contactIndex.get(id)?.name ?? "";
    if (type === "ticket") return `INT-${id.slice(0, 8).toUpperCase()}`;
    return "";
  };
  const kindByDocument = new Map(allGeneratedRows.map((g) => [s(g.document_id), s(g.kind) as DocumentKind]));
  const DOCUMENTS: DemoDocument[] = documentRows.map((doc) => ({
    id: s(doc.id),
    name: s(doc.name),
    klass: s(doc.class),
    retentionClass: s(doc.retention_class),
    retentionUntil: doc.retention_until ? day(doc.retention_until) : null,
    sealed: b(doc.sealed),
    relatedLabel: relatedLabel(s(doc.related_type), s(doc.related_id)),
    sizeKb: Math.max(1, Math.round(n(doc.size_bytes) / 1024)),
    createdAt: day(doc.created_at),
    hasFile: s(doc.storage_path) !== "",
    kind: kindByDocument.get(s(doc.id)) ?? null,
    sha256: s(doc.sha256) || null,
    relatedType: s(doc.related_type) || null,
    relatedId: s(doc.related_id) || null,
    sharedWithTenant: sharedById.get(s(doc.id)) ?? null,
    folderId: folderByDocument.get(s(doc.id)) ?? null,
  }));
  const DOCUMENT_SUMMARY: DocumentSummary = summariseDocuments(
    documentFacts.rows.map((doc) => ({ klass: s(doc.class), sealed: b(doc.sealed), retentionUntil: doc.retention_until ? day(doc.retention_until) : null, createdAt: day(doc.created_at), sizeKb: Math.round(n(doc.size_bytes) / 1024) })),
    today,
    documentFacts.total,
  );
  // A register longer than what was read: a sum of the part would read as the whole. No figure then.
  if (documentFacts.total > documentFacts.rows.length) DOCUMENT_SUMMARY.sizeKb = 0;
  // The pieces the application produced are known from their own table, whatever the cap.
  DOCUMENT_SUMMARY.generated = kindByDocument.size;

  const INSURANCES: DemoInsurance[] = insuranceRows.map((i) => ({
    id: s(i.id),
    propertyId: sOr(i.property_id, null),
    leaseId: sOr(i.lease_id, null),
    kind: s(i.kind) as DemoInsurance["kind"],
    provider: s(i.provider),
    policyNumber: s(i.policy_number),
    premiumCents: n(i.premium_cents),
    startsOn: i.starts_on ? day(i.starts_on) : null,
    expiresOn: i.expires_on ? day(i.expires_on) : null,
    notes: s(i.notes),
  }));

  const INVITES: DemoInvite[] = inviteRows.map((i) => ({
    id: s(i.id),
    contactId: s(i.contact_id),
    leaseId: sOr(i.lease_id, null),
    email: s(i.email),
    expiresAt: s(i.expires_at),
    acceptedAt: sOr(i.accepted_at, null),
    revokedAt: sOr(i.revoked_at, null),
    sentAt: sOr(i.sent_at, null),
    delivery: i.delivery === "email" || i.delivery === "link" ? i.delivery : null,
    createdAt: s(i.created_at),
  }));

  // ── Bills ──
  const BILLS: DemoBill[] = billRows.map((bill) => ({
    id: s(bill.id),
    direction: bill.direction === "income" ? "income" : "expense",
    supplierContactId: sOr(bill.supplier_contact_id, null),
    supplierName: contactIndex.get(s(bill.supplier_contact_id))?.name ?? "",
    propertyId: sOr(bill.property_id, null),
    unitId: sOr(bill.unit_id, null),
    unitLabel: bill.unit_id ? labelOfUnit(s(bill.unit_id)) : (propertyIndex.get(s(bill.property_id))?.name ?? ""),
    category: s(bill.category) as DemoBill["category"],
    subject: s(bill.subject),
    docNo: s(bill.doc_no),
    docDate: bill.doc_date ? day(bill.doc_date) : null,
    dueOn: bill.due_on ? day(bill.due_on) : null,
    paidOn: bill.paid_on ? day(bill.paid_on) : null,
    cashflow: bill.cashflow !== false,
    vatRatePct: Number(bill.vat_rate_pct) || 0,
    amountCents: n(bill.amount_cents),
    vatCents: n(bill.vat_cents),
    documentId: sOr(bill.document_id, null),
    hasDocument: Boolean(bill.document_id),
    createdAt: day(bill.created_at),
  }));

  const ENDED_LEASES: DemoData["ENDED_LEASES"] = LEASES.filter((l) => l.status === "ended").map((l) => ({
    id: l.id,
    unitId: l.unitId,
    label: labelOfUnit(l.unitId),
    tenant: l.tenantContactIds.map((id) => contactIndex.get(id)?.name ?? "").join(", "),
    rentCents: l.rentCents,
  }));

  // ── The paper trail: the lessor, the validated templates, the produced pieces, the journal. ──
  const settingsRow = settingsRows[0] ?? null;
  const LESSOR: DemoLessor = {
    legalName: s(settingsRow?.legal_name),
    signatoryName: s(settingsRow?.signatory_name),
    addressStreet: s(settingsRow?.address_street),
    addressNumber: s(settingsRow?.address_number),
    postalCode: s(settingsRow?.postal_code),
    city: s(settingsRow?.city),
    country: s(settingsRow?.country) || "LU",
    email: s(settingsRow?.email),
    phone: s(settingsRow?.phone),
    iban: s(settingsRow?.iban),
    bic: s(settingsRow?.bic),
    holderName: s(settingsRow?.holder_name),
    documentLang: (["fr", "en", "de", "lu"].includes(s(settingsRow?.document_lang)) ? s(settingsRow?.document_lang) : "fr") as DemoLessor["documentLang"],
    notifyTenantMessages: settingsRow?.notify_tenant_messages !== false,
    notifyManagerMessages: settingsRow?.notify_manager_messages !== false,
    lessorKind: s(settingsRow?.lessor_kind) === "natural" || s(settingsRow?.lessor_kind) === "legal" ? (s(settingsRow?.lessor_kind) as "natural" | "legal") : "",
    civility: s(settingsRow?.lessor_civility),
    birthDate: day(settingsRow?.lessor_birth_date),
    birthPlace: s(settingsRow?.lessor_birth_place),
    nationality: s(settingsRow?.lessor_nationality),
    legalForm: s(settingsRow?.lessor_legal_form),
    rcsNumber: s(settingsRow?.lessor_rcs_number),
    signatoryRole: s(settingsRow?.signatory_role),
    // No row yet: the first save tells whether the base carries the columns.
    identityReady: settingsRow ? "lessor_kind" in settingsRow : true,
    complete: s(settingsRow?.legal_name) !== "" && s(settingsRow?.address_street) !== "" && s(settingsRow?.postal_code) !== "" && s(settingsRow?.city) !== "",
    hasPayment: s(settingsRow?.iban) !== "" && s(settingsRow?.holder_name) !== "",
  };
  const validationByKey = new Map(validationRows.map((v) => [`${s(v.kind)}:${s(v.lang)}`, v]));
  const TEMPLATES: DemoTemplate[] = DOCUMENT_KINDS.flatMap((kind) => {
    const version = templateVersion(kind, "fr");
    if (!version) return [];
    const v = validationByKey.get(`${kind}:fr`);
    return [{ kind, lang: "fr" as const, version, validatedOn: v ? day(v.validated_at) : null, current: Boolean(v) && s(v?.version) === version }];
  });
  const generatedDocIndex = new Map(generatedDocRows.map((d) => [s(d.id), d]));
  const GENERATED: DemoGenerated[] = allGeneratedRows
    .filter((g) => generatedDocIndex.has(s(g.document_id)))
    .map((g) => ({
      documentId: s(g.document_id),
      kind: s(g.kind) as DocumentKind,
      sourceId: s(g.source_id),
      lang: s(g.lang),
      version: s(g.template_version),
      generatedAt: s(g.generated_at),
      name: s(generatedDocIndex.get(s(g.document_id))?.name),
      sha256: s(generatedDocIndex.get(s(g.document_id))?.sha256),
    }));
  const signersByEnvelope = new Map<string, Row[]>();
  for (const r of signerRows) signersByEnvelope.set(s(r.envelope_id), [...(signersByEnvelope.get(s(r.envelope_id)) ?? []), r]);
  const SIGNATURE_ENVELOPES: DemoSignatureEnvelope[] = envelopeRows.map((e) => ({
    id: s(e.id),
    leaseId: s(e.lease_id),
    documentId: s(e.document_id),
    status: s(e.status) as EnvelopeStatus,
    level: s(e.level) as SignatureLevel,
    providerEnv: s(e.provider_env) === "production" ? "production" : "sandbox",
    sentAt: e.sent_at ? s(e.sent_at) : null,
    completedAt: e.completed_at ? s(e.completed_at) : null,
    expiresOn: e.expires_on ? day(e.expires_on) : null,
    signedDocumentId: e.signed_document_id ? s(e.signed_document_id) : null,
    signers: (signersByEnvelope.get(s(e.id)) ?? []).map((r) => ({
      position: Number(r.position) || 0,
      role: s(r.role) as SignerRole,
      contactId: r.contact_id ? s(r.contact_id) : null,
      name: [s(r.first_name), s(r.last_name)].filter(Boolean).join(" "),
      email: s(r.email),
      status: s(r.status) as SignerStatus,
      signedAt: r.signed_at ? s(r.signed_at) : null,
      level: s(r.level) as SignatureLevel,
    })),
  }));
  const DELIVERIES: DemoDelivery[] = deliveryRows.map((r) => ({
    id: s(r.id),
    at: s(r.created_at),
    kind: (["document", "message", "request"].includes(s(r.kind)) ? s(r.kind) : "message") as DemoDelivery["kind"],
    recipientKind: s(r.recipient_kind) === "manager" ? "manager" : "tenant",
    recipientEmail: s(r.recipient_email),
    subject: s(r.subject),
    status: (["sent", "not_configured", "rejected", "unreachable"].includes(s(r.status)) ? s(r.status) : "not_configured") as DemoDelivery["status"],
  }));
  const AUDIT: DemoAuditEntry[] = auditRows.map((a) => ({
    id: s(a.id),
    at: s(a.at),
    actor: sOr(a.actor, null),
    verb: s(a.verb),
    objectType: s(a.object_type),
    objectId: sOr(a.object_id, null),
  }));

  // Start from the honest empty assembly, then fill what the account owns.
  const base = buildEmptyData(org);
  const data: DemoData = {
    ...base,
    TODAY: today,
    CONTACTS,
    IDENTITY_READY,
    SIGNATURE_READY,
    PROPERTIES,
    ARCHIVED_PROPERTIES,
    UNITS,
    LEASES,
    RENT_PERIODS,
    PAYMENTS,
    LEASE_PARTIES,
    LEASE_CREDITS,
    DEGRADED: [...failed],
    BANK_ACCOUNTS,
    IBAN_BINDINGS,
    REGISTERED_LETTERS,
    ARREARS_ACTIONS,
    BANK_TXS,
    DEPOSITS,
    ENDED_LEASES,
    CHARGE_PERIODS,
    EDLS,
    TICKETS,
    METERS,
    WORKFLOWS,
    CONVERSATIONS,
    DOCUMENTS,
    BILLS,
    INSURANCES,
    INVITES,
    PAGING: { documents: pageInfo(docPage, scoped ? DOCUMENTS.length : documentPage.total) },
    DOCUMENT_SUMMARY,
    DOCUMENT_FOLDERS,
    DOCUMENT_FOLDER_COUNTS,
    FOLDERS_READY,
    LESSOR,
    TEMPLATES,
    GENERATED,
    generatedFor: (kind: DocumentKind, sourceId: string) => GENERATED.filter((g) => g.kind === kind && g.sourceId === sourceId).sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1))[0] ?? null,
    SIGNATURE_ENVELOPES,
    // Newest first already: the latest sending of a lease's contract.
    envelopeFor: (leaseId: string) => SIGNATURE_ENVELOPES.find((e) => e.leaseId === leaseId) ?? null,
    AUDIT,
    DELIVERIES,
    // Total lookups: an archived row answers itself (history keeps its
    // names), an id nothing carries answers an empty record, never `undefined`.
    contactById: (id: string) => contactIndex.get(id) ?? missingContact(id),
    propertyById: (id: string) => propertyIndex.get(id) ?? missingProperty(id),
    unitById: (id: string) => unitIndex.get(id) ?? missingUnit(id),
    leaseById: (id: string) => leaseIndex.get(id) ?? missingLease(id),
    leaseTenantNames: (l: DemoLease) => l.tenantContactIds.map((id) => contactIndex.get(id)?.name ?? ""),
    leaseUnitLabel: (l: DemoLease) => labelOfUnit(l.unitId),
    openInvoicesForMatching: (): OpenInvoice[] =>
      RENT_PERIODS.filter((rp) => rp.allocatedCents < rp.totalCents && rp.status !== "upcoming" && rp.status !== "written_off").map(
        (rp) => {
          const l = leaseIndex.get(rp.leaseId);
          return {
            id: rp.id,
            leaseId: rp.leaseId,
            tenantNames: l ? l.tenantContactIds.map((id) => contactIndex.get(id)?.name ?? "") : [],
            rfReference: l?.rfReference ?? "",
            dueDate: rp.dueDate,
            totalAmount: rp.totalCents,
            openAmount: rp.totalCents - rp.allocatedCents,
            previousRentAmount: l?.previousRentCents ?? null,
            unitLabel: l ? labelOfUnit(l.unitId) : "",
          };
        },
      ),
  };
  return data;
}
