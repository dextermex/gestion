import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { buttonClass } from "@/components/pro/button-class";
import { Pagination } from "@/components/gestion/bits";
import DocumentMatrix, { type MatrixViewRow, type PickOption } from "@/components/gestion/documents/DocumentMatrix";
import FolderDialog from "@/components/gestion/documents/FolderDialog";
import { getDemo, isSampleData } from "@/lib/demo";
import { pageRequest, type DocumentFilter } from "@/lib/demo/scope";
import { DOCUMENT_GROUPS, DOCUMENT_GROUP_KEYS, isDocumentGroup, type DocumentGroup } from "@/lib/gestion/documents-rules";
import { filterDocuments, searchWords } from "@/lib/documents/summary";
import { folderLines } from "@/lib/documents/folders";
import { folderLabels, matrixLabels } from "@/lib/documents/folder-labels";
import { MATRIX_RECORD_TYPES, type MatrixRecord } from "@/lib/documents/matrix";
import { sizeLabel } from "@/lib/documents/labels";
import { documentClassLabels } from "@/lib/documents/class-labels";
import { formatDate } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt, plural } from "@/lib/i18n/config";

/**
 * The documents matrix: every piece of the register on a line, and what
 * can be rearranged about it in cells (its type, its folder, the record it
 * hangs off). The tabs narrow the lines to what they hang off, the chips to
 * a type, the box to a name; the lines are read a page at a time, on the
 * server for a real account. A change is prepared in the browser and
 * written only on confirmation (`/api/documents/rangement`).
 */
const TABS = {
  biens: ["property", "unit"],
  baux: ["lease"],
  contacts: ["contact"],
  demandes: ["ticket"],
} as const;
type Tab = keyof typeof TABS;
const isTab = (v: unknown): v is Tab => typeof v === "string" && v in TABS;

type Params = { page?: string; taille?: string; groupe?: string; q?: string; rattache?: string };

export default async function DocumentMatrixPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const t = d.documents;
  const group: DocumentGroup | null = isDocumentGroup(params.groupe) ? params.groupe : null;
  const tab: Tab | null = isTab(params.rattache) ? params.rattache : null;
  const query = (params.q ?? "").trim().slice(0, 120);
  const filter: DocumentFilter = { classes: group ? DOCUMENT_GROUPS[group] : undefined, words: searchWords(query), relatedTypes: tab ? TABS[tab] : undefined };
  const request = pageRequest(params);
  const data = await getDemo({ documents: request, documentFilter: filter, documentFolders: true });
  const sample = await isSampleData();
  const { ORG, PROPERTIES, UNITS, LEASES, ENDED_LEASES, CONTACTS, TODAY, leaseUnitLabel, leaseTenantNames } = data;

  // A sample cabinet is held whole and narrowed here; a real register arrives narrowed and paged.
  const narrowed = sample ? filterDocuments(data.DOCUMENTS, filter, TODAY) : data.DOCUMENTS;
  const pages = sample ? Math.max(1, Math.ceil(narrowed.length / request.size)) : data.PAGING.documents.pages;
  const page = sample ? Math.min(request.page, pages) : data.PAGING.documents.page;
  const total = sample ? narrowed.length : data.PAGING.documents.total;
  const documents = sample ? narrowed.slice((page - 1) * request.size, page * request.size) : narrowed;

  const cls = documentClassLabels(d);
  const grp: Record<DocumentGroup, string> = {
    tenancy: t.grpTenancy,
    money: t.grpMoney,
    letters: t.grpLetters,
    statements: t.grpStatements,
    title: t.grpTitle,
    tax: t.grpTax,
    kyc: t.grpKyc,
    insurance: t.grpInsurance,
    other: t.grpOther,
  };
  const lines = folderLines(data.DOCUMENT_FOLDERS, locale);
  const arrangeable = (type: string | null | undefined): type is MatrixRecord["type"] => (MATRIX_RECORD_TYPES as readonly string[]).includes(type ?? "");

  const rows: MatrixViewRow[] = documents.map((doc) => ({
    id: doc.id,
    name: doc.name,
    klass: doc.klass,
    folderId: doc.folderId ?? null,
    related: arrangeable(doc.relatedType) && doc.relatedId ? { type: doc.relatedType, id: doc.relatedId } : null,
    typeLocked: doc.sealed,
    // Sealed, produced by the application, or a request's own piece: it stays where it hangs.
    recordLocked: doc.sealed || Boolean(doc.kind) || (Boolean(doc.relatedType) && !arrangeable(doc.relatedType)),
    subtitle: [formatDate(doc.createdAt, locale), sizeLabel(doc.sizeKb, locale)].join(" · "),
    relatedLabel: doc.relatedLabel,
    sealed: doc.sealed,
  }));

  const propertyName = new Map(PROPERTIES.map((p) => [p.id, p.name]));
  const records: PickOption[] = [
    ...PROPERTIES.map((p) => ({ value: `property:${p.id}`, label: p.name, group: t.matrixProperties })),
    ...UNITS.map((u) => ({ value: `unit:${u.id}`, label: [u.label, propertyName.get(u.propertyId)].filter(Boolean).join(" · "), group: t.recordUnits })),
    ...LEASES.filter((l) => l.status !== "draft").map((l) => ({ value: `lease:${l.id}`, label: [leaseUnitLabel(l), leaseTenantNames(l).filter(Boolean).join(", ")].filter(Boolean).join(" · "), group: t.matrixLeases })),
    ...ENDED_LEASES.map((l) => ({ value: `lease:${l.id}`, label: [l.label, l.tenant].filter(Boolean).join(" · "), group: t.matrixLeases })),
    ...CONTACTS.map((c) => ({ value: `contact:${c.id}`, label: c.name, group: t.matrixContacts })),
  ];

  const href = (next: { tab?: Tab | null; group?: DocumentGroup | null; page?: number }) => {
    const p = new URLSearchParams();
    const nextTab = next.tab === undefined ? tab : next.tab;
    const nextGroup = next.group === undefined ? group : next.group;
    if (nextTab) p.set("rattache", nextTab);
    if (nextGroup) p.set("groupe", nextGroup);
    if (query) p.set("q", query);
    if (next.page && next.page > 1) p.set("page", String(next.page));
    if (params.taille) p.set("taille", params.taille);
    const qs = p.toString();
    return `/app/documents/matrice${qs ? `?${qs}` : ""}`;
  };
  const tabs: Array<{ key: Tab | null; label: string }> = [
    { key: null, label: t.matrixAll },
    { key: "biens", label: t.matrixProperties },
    { key: "baux", label: t.matrixLeases },
    { key: "contacts", label: t.matrixContacts },
    { key: "demandes", label: t.matrixRequests },
  ];
  const sampleNote = sample ? fmt(d.shell.sampleBanner, { cabinet: ORG.shortName }) : null;

  return (
    <div data-matrix-page>
      <PageHeader
        title={t.matrixTitle}
        subtitle={t.matrixLead}
        actions={
          <>
            <Link href="/app/documents" className={buttonClass("secondary", "md")}>
              <Icon name="chevron-left" size={16} />
              {t.matrixBack}
            </Link>
            {data.FOLDERS_READY && <FolderDialog folders={data.DOCUMENT_FOLDERS} writable={!sample} sampleNote={sampleNote} labels={folderLabels(d)} locale={locale} />}
          </>
        }
      />

      <div className="mx-toolbar">
        <nav className="mx-tabs scroll-x" aria-label={t.matrixTabsAria}>
          {tabs.map((x) => (
            <Link key={x.key ?? "all"} href={href({ tab: x.key, page: 1 })} aria-current={tab === x.key ? "page" : undefined} className="tactile" data-matrix-tab={x.key ?? "all"}>
              {x.label}
            </Link>
          ))}
        </nav>
        <form action="/app/documents/matrice" method="get" className="mx-search" role="search">
          {tab && <input type="hidden" name="rattache" value={tab} />}
          {group && <input type="hidden" name="groupe" value={group} />}
          <Icon name="search" size={16} />
          <input type="search" name="q" defaultValue={query} placeholder={t.search} aria-label={t.search} autoComplete="off" />
        </form>
      </div>
      <nav className="mx-chips scroll-x" aria-label={t.matrixTypesAria}>
        <Link href={href({ group: null, page: 1 })} aria-current={group === null ? "true" : undefined} className="tactile">
          {t.grpAll}
        </Link>
        {DOCUMENT_GROUP_KEYS.map((g) => (
          <Link key={g} href={href({ group: g, page: 1 })} aria-current={group === g ? "true" : undefined} className="tactile" data-matrix-type={g}>
            {grp[g]}
          </Link>
        ))}
      </nav>

      <section className="set-card mt-4">
        {rows.length === 0 ? (
          <EmptyState icon="documents" title={t.matrixEmptyTitle} body={t.matrixEmptyBody} />
        ) : (
          <DocumentMatrix
            // Remounted only when the workspace's data set changes, never on a page, a tab or a type: the draft is kept.
            rows={rows}
            classes={Object.keys(cls).map((value) => ({ value, label: cls[value] }))}
            folders={lines.map((f) => ({ value: f.id, label: f.path.join(" · ") }))}
            records={records}
            writable={!sample}
            sampleNote={sampleNote}
            labels={matrixLabels(d)}
            folderColumn={data.FOLDERS_READY}
          />
        )}
      </section>
      <div className="crm-doc-foot">
        <p className="crm-bank-count">{plural(locale, total, t.piecesOne, t.piecesMany)}</p>
        <Pagination page={page} pages={pages} hrefFor={(n) => href({ page: n })} labels={{ prev: d.common.pagePrev, next: d.common.pageNext, pageOf: fmt(d.common.pageOf, { page, pages }) }} />
      </div>
    </div>
  );
}
