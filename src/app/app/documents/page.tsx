import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/pro/ui";
import { buttonClass } from "@/components/pro/button-class";
import { SettingsEmpty } from "@/components/gestion/settings/kit";
import FolderDialog from "@/components/gestion/documents/FolderDialog";
import { folderLabels } from "@/lib/documents/folder-labels";
import { folderLines, folderTotals } from "@/lib/documents/folders";
import { Icon, type IconName } from "@/components/pro/icons";
import { CollapsiblePanel, LegalNote, Pagination } from "@/components/gestion/bits";
import DocumentUpload from "@/components/gestion/DocumentUpload";
import DocumentList, { type DocumentRow } from "@/components/gestion/DocumentList";
import DocumentFilters from "@/components/gestion/DocumentFilters";
import QuerySelect from "@/components/gestion/QuerySelect";
import { getDemo, isSampleData } from "@/lib/demo";
import { documentsOfProperty } from "@/lib/documents/of-property";
import { redirect } from "next/navigation";
import { pageRequest, type DocumentFilter } from "@/lib/demo/scope";
import { DOCUMENT_GROUPS, DOCUMENT_GROUP_KEYS, isDocumentGroup, type DocumentGroup } from "@/lib/gestion/documents-rules";
import { filterDocuments, searchWords, summariseDocuments } from "@/lib/documents/summary";
import { recognitionConfigured } from "@/lib/documents/recognition";
import { shortSha, sizeLabel } from "@/lib/documents/labels";
import { documentClassLabels } from "@/lib/documents/class-labels";
import { formatDate } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt, plural } from "@/lib/i18n/config";
import type { Dict } from "@/lib/i18n/fr";


function retentionLabels(d: Dict): Record<string, string> {
  return {
    accounting_10y: d.documents.retAccounting,
    aml_5y_from_end: d.documents.retAml,
    applicant_3m: d.documents.retApplicant,
    gdpr_minimised: d.documents.retGdpr,
    permanent: d.documents.retPermanent,
  };
}

function groupLabels(d: Dict): Record<DocumentGroup, string> {
  return {
    tenancy: d.documents.grpTenancy,
    money: d.documents.grpMoney,
    letters: d.documents.grpLetters,
    statements: d.documents.grpStatements,
    title: d.documents.grpTitle,
    tax: d.documents.grpTax,
    kyc: d.documents.grpKyc,
    insurance: d.documents.grpInsurance,
    other: d.documents.grpOther,
  };
}

type Params = { page?: string; taille?: string; groupe?: string; q?: string; vue?: string; bien?: string; dossier?: string; affichage?: string };

/**
 * The register. What it holds leads (how many pieces, how many sealed,
 * the shelves), the clocks about to run out sit beside it, then the
 * pieces themselves behind a shelf and a search, one page at a time. A
 * row opens its sheet; the name opens the file. A real account's page is
 * narrowed on the server; a sample cabinet, read whole, is narrowed here.
 * Narrowed to a property (`?bien=`), the register is that property's: the
 * pieces its page lists (`documentsOf`), read whole and paged here, its
 * shelves counted over them, and a way back to the property.
 *
 * Beside the shelves the classes give, the desk has folders of its own
 * (migration 0041): a folder opens on the folders inside it and the pieces
 * filed in it, a piece sits in one folder at a time, and the files read as
 * lines or as tiles (`?affichage=grille`).
 */
/** One symbol per shelf, so the list reads at a glance. */
const GROUP_ICON: Record<DocumentGroup, IconName> = {
  tenancy: "contract",
  money: "euro",
  letters: "mail",
  statements: "analytics",
  title: "properties",
  tax: "percent",
  kyc: "id",
  insurance: "shield-check",
  other: "documents",
};

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const group: DocumentGroup | null = isDocumentGroup(params.groupe) ? params.groupe : null;
  const query = (params.q ?? "").trim().slice(0, 120);
  const words = searchWords(query);
  const purge = params.vue === "purge";
  const asked = (params.bien ?? "").trim().slice(0, 64);
  const askedFolder = asked ? "" : (params.dossier ?? "").trim().slice(0, 64);
  const grid = params.affichage === "grille";
  const filter: DocumentFilter = { classes: group ? DOCUMENT_GROUPS[group] : undefined, words, purgeSoon: purge, propertyId: asked || undefined, folderId: askedFolder || undefined };
  const request = pageRequest(params);
  const data = await getDemo({ documents: request, documentFilter: filter, documentFolders: true });
  const sample = await isSampleData();
  const { ORG, PROPERTIES, LEASES, ENDED_LEASES, TODAY, leaseUnitLabel, leaseTenantNames } = data;
  const property = asked ? (PROPERTIES.find((p) => p.id === asked) ?? null) : null;
  // A property this register does not hold: the whole register, never an empty one that looks filtered.
  if (asked && !property) redirect("/app/documents");
  const FOLDERS = property ? [] : data.DOCUMENT_FOLDERS;
  const folder = askedFolder ? (FOLDERS.find((f) => f.id === askedFolder) ?? null) : null;
  // A folder this register does not hold (taken out, or another workspace's): the whole register.
  if (askedFolder && !folder) redirect("/app/documents");
  const foldersReady = data.FOLDERS_READY && !property;
  const lines = folderLines(FOLDERS, locale);
  const totals = folderTotals(FOLDERS, data.DOCUMENT_FOLDER_COUNTS);
  const folderPath = new Map(lines.map((f) => [f.id, f.path.join(" · ")]));
  const trail = folder ? (lines.find((f) => f.id === folder.id)?.path ?? [folder.name]) : [];
  const trailIds: string[] = [];
  for (let at = folder; at; at = at.parentId ? (FOLDERS.find((f) => f.id === at!.parentId) ?? null) : null) trailIds.unshift(at.id);
  // One property's pieces are read whole (bounded by the property) and narrowed here, as a sample cabinet's are.
  const pool = property && sample ? documentsOfProperty(data, property.id) : data.DOCUMENTS;
  const summary = property ? { ...summariseDocuments(pool, TODAY), generated: pool.filter((doc) => doc.kind).length } : data.DOCUMENT_SUMMARY;
  const narrowed = sample || property ? filterDocuments(pool, filter, TODAY) : data.DOCUMENTS;
  const pages = Math.max(1, Math.ceil(narrowed.length / request.size));
  const current = Math.min(request.page, pages);
  const documents = property ? narrowed.slice((current - 1) * request.size, current * request.size) : narrowed;
  const paging = property ? { page: current, pages, total: narrowed.length } : sample ? { page: 1, pages: 1, total: documents.length } : data.PAGING.documents;
  const cls = documentClassLabels(d);
  const ret = retentionLabels(d);
  const grp = groupLabels(d);
  const kindLabels = d.documents.kindLabels as Record<string, string>;
  const filtering = group !== null || words.length > 0 || purge;
  const narrowedToFolder = folder !== null;

  const hrefFor = (page: number) => {
    const p = new URLSearchParams();
    p.set("page", String(page));
    if (params.taille) p.set("taille", params.taille);
    if (group) p.set("groupe", group);
    if (query) p.set("q", query);
    if (purge) p.set("vue", "purge");
    if (property) p.set("bien", property.id);
    if (folder) p.set("dossier", folder.id);
    if (grid) p.set("affichage", "grille");
    return `/app/documents?${p.toString()}`;
  };
  /** An address of this register, keeping the property it is narrowed to. */
  const within = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams(extra);
    if (property) p.set("bien", property.id);
    if (grid) p.set("affichage", "grille");
    const qs = p.toString();
    return `/app/documents${qs ? `?${qs}` : ""}`;
  };
  const propertyHref = (id: string | null) => {
    const p = new URLSearchParams();
    if (group) p.set("groupe", group);
    if (query) p.set("q", query);
    if (purge) p.set("vue", "purge");
    if (id) p.set("bien", id);
    const qs = p.toString();
    return `/app/documents${qs ? `?${qs}` : ""}`;
  };

  const rows: DocumentRow[] = documents.map((doc) => ({
    id: doc.id,
    name: doc.name,
    sealed: doc.sealed,
    hasFile: doc.hasFile,
    classLabel: cls[doc.klass] ?? cls.other,
    kindLabel: doc.kind ? (kindLabels[doc.kind] ?? doc.kind) : null,
    relatedLabel: doc.relatedLabel,
    addedLabel: formatDate(doc.createdAt, locale),
    sizeLabel: sizeLabel(doc.sizeKb, locale),
    retentionLabel: ret[doc.retentionClass] ?? doc.retentionClass,
    retentionUntilLabel: doc.retentionUntil ? fmt(d.documents.until, { date: formatDate(doc.retentionUntil, locale) }) : null,
    sha256: doc.sha256 ?? null,
    shortSha: doc.sha256 ? shortSha(doc.sha256) : null,
    fileHref: doc.hasFile ? `/api/documents/${encodeURIComponent(doc.id)}/fichier` : null,
    shared: doc.relatedType === "lease" && typeof doc.sharedWithTenant === "boolean" ? doc.sharedWithTenant : null,
    klass: doc.klass,
    // A piece the desk filed itself: neither sealed nor produced by the application.
    editable: !doc.sealed && !doc.kind,
    folderId: doc.folderId ?? null,
    folderLabel: doc.folderId ? (folderPath.get(doc.folderId) ?? null) : null,
  }));

  const shelves = DOCUMENT_GROUP_KEYS.filter((g) => summary.byGroup[g] > 0);
  const registerSub = [
    plural(locale, summary.sealed, d.documents.sealedOne, d.documents.sealedMany),
    summary.unfiled > 0 ? fmt(d.documents.unfiled, { n: summary.unfiled }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const listTitle = purge ? d.documents.purgeView : group ? grp[group] : d.documents.listTitle;
  const sampleNote = sample ? fmt(d.shell.sampleBanner, { cabinet: ORG.shortName }) : null;
  const fLabels = folderLabels(d);
  const newFolder = (variant: "button" | "tile") =>
    foldersReady ? <FolderDialog folders={FOLDERS} parentId={folder?.id ?? null} writable={!sample} sampleNote={sampleNote} labels={fLabels} locale={locale} variant={variant} /> : null;
  /** The same address, read as lines or as tiles. */
  const viewHref = (asGrid: boolean) => {
    const p = new URLSearchParams();
    if (group) p.set("groupe", group);
    if (query) p.set("q", query);
    if (purge) p.set("vue", "purge");
    if (property) p.set("bien", property.id);
    if (folder) p.set("dossier", folder.id);
    if (asGrid) p.set("affichage", "grille");
    const qs = p.toString();
    return `/app/documents${qs ? `?${qs}` : ""}`;
  };
  const resetLink = (
    <Link href={within()} className="inline-flex min-h-10 items-center text-sm font-semibold text-brand-700 hover:underline">
      {d.common.resetFilters}
    </Link>
  );

  const upload = (
    <DocumentUpload
      classes={Object.keys(cls).map((value) => ({ value, label: cls[value] }))}
      properties={PROPERTIES.map((p) => ({ id: p.id, label: p.name }))}
      // A piece of a tenancy, running or ended: its tenants keep reading what the desk shares with them.
      leases={[
        ...LEASES.filter((l) => l.status !== "draft").map((l) => ({ id: l.id, label: [leaseUnitLabel(l), leaseTenantNames(l).filter(Boolean).join(", ")].filter(Boolean).join(" · ") })),
        ...ENDED_LEASES.map((l) => ({ id: l.id, label: [l.label, l.tenant].filter(Boolean).join(" · ") })),
      ]}
      writable={!sample}
      sampleNote={sampleNote}
      labels={{ ...d.documents, close: d.common.close }}
      recognition={recognitionConfigured()}
      locale={locale}
      folderId={folder?.id ?? null}
    />
  );
  const actions = (
    <>
      {!property && (
        <Link href="/app/documents/matrice" className={buttonClass("secondary", "md")} data-documents-matrix>
          <Icon name="table" size={16} />
          {d.documents.matrixLink}
        </Link>
      )}
      {newFolder("button")}
      {upload}
    </>
  );
  const pieces = (n: number) => plural(locale, n, d.documents.piecesOne, d.documents.piecesMany);
  // The shelves are the folders: where the register files a piece by its class. One address each.
  const folders: Array<{ key: string; href: string; label: string; count: number; current: boolean; tone?: "late" }> = [
    { key: "all", href: within(), label: d.documents.allDocs, count: summary.total, current: !filtering && !narrowedToFolder },
    ...shelves.map((g) => ({ key: g, href: within({ groupe: g }), label: grp[g], count: summary.byGroup[g], current: group === g && !purge && !narrowedToFolder })),
    ...(summary.purgeDue > 0 ? [{ key: "purge", href: within({ vue: "purge" }), label: d.documents.purgeFolder, count: summary.purgeDue, current: purge, tone: "late" as const }] : []),
  ];
  const empty = summary.total === 0 && documents.length === 0 && !filtering && !narrowedToFolder && FOLDERS.length === 0;
  // The folders on screen as tiles: those at the root, or those inside the open folder.
  const tiles = lines.filter((f) => (f.parentId ?? null) === (folder?.id ?? null) || (!folder && f.depth === 1));
  const navClass = (current: boolean) =>
    "tactile flex min-h-11 items-center gap-2.5 rounded-2xl px-3.5 text-[15px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-lg:border max-lg:border-sand-200 max-lg:bg-white/80 " +
    (current ? "bg-brand-50 text-brand-800 max-lg:border-brand-200" : "text-ink-soft hover:bg-white/80 hover:text-ink");
  // The property the register is narrowed to, and the way back to it: the same pieces as its Documents tab.
  const scopeBar = PROPERTIES.length > 1 || property ? (
    <div className="mb-5 flex flex-wrap items-center gap-2" data-documents-property>
      <QuerySelect
        label={d.finance.propertyAria}
        value={property?.id ?? ""}
        options={[{ value: "", label: d.finance.allProperties, href: propertyHref(null) }, ...PROPERTIES.map((p) => ({ value: p.id, label: p.name, href: propertyHref(p.id) }))]}
      />
      {property && (
        <Link href={`/app/biens/${encodeURIComponent(property.id)}?onglet=documents`} className="inline-flex min-h-10 items-center rounded-xl px-2 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-11">
          {d.loyers.actUnit}
        </Link>
      )}
    </div>
  ) : null;

  return (
    <div>
      {/* On a register that holds nothing yet, the card below carries the two ways to start: one of each on the page. */}
      <PageHeader title={d.documents.title} subtitle={d.documents.lead} actions={empty && !property ? undefined : actions} />
      {scopeBar}

      {empty ? (
        property ? (
          <EmptyState icon="documents" title={d.documents.filteredTitle} body={d.documents.filteredBody} action={<Link href="/app/documents" className="inline-flex min-h-10 items-center text-sm font-semibold text-brand-700 hover:underline">{d.finance.allProperties}</Link>} />
        ) : (
          <SettingsEmpty
            icon="documents"
            title={d.documents.emptyTitle}
            body={d.documents.emptyBody}
            benefits={[
              { icon: "folder", text: d.documents.emptyB1 },
              { icon: "layers", text: d.documents.emptyB2 },
              { icon: "lock", text: d.documents.emptyB3 },
            ]}
            data-documents-empty
          >
            <div className="flex flex-wrap items-center justify-center gap-2">
              {upload}
              {newFolder("button")}
            </div>
          </SettingsEmpty>
        )
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:gap-8">
          {/* The folder column: a rail of chips on a phone, a list beside the files from `lg`. */}
          <nav aria-label={d.documents.foldersAria} className="min-w-0 lg:sticky lg:top-24 lg:self-start">
            <ul className="scroll-x flex gap-1.5 lg:flex-col lg:gap-0.5">
              {folders.slice(0, 1).map((f) => (
                <li key={f.key} className="shrink-0">
                  <Link href={f.href} aria-current={f.current ? "page" : undefined} className={navClass(f.current)}>
                    <Icon name="documents" size={18} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{f.label}</span>
                    <span className="shrink-0 text-[13px] font-medium tabular-nums text-ink-soft">{f.count}</span>
                  </Link>
                </li>
              ))}
              {lines.length > 0 && (
                <li className="doc-nav-head max-lg:hidden" aria-hidden>
                  {d.documents.myFolders}
                </li>
              )}
              {lines.map((f) => (
                <li key={f.id} className="shrink-0" data-folder={f.id}>
                  <Link
                    href={within({ dossier: f.id })}
                    aria-current={folder?.id === f.id ? "page" : undefined}
                    className={navClass(folder?.id === f.id)}
                    style={{ ["--doc-indent" as string]: `${(f.depth - 1) * 0.9}rem` }}
                  >
                    <Icon name="folder" size={18} className="doc-nav-indent shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="lg:hidden">{f.path.join(" · ")}</span>
                      <span className="max-lg:hidden">{f.name}</span>
                    </span>
                    <span className="shrink-0 text-[13px] font-medium tabular-nums text-ink-soft">{totals[f.id] ?? 0}</span>
                  </Link>
                </li>
              ))}
              {folders.length > 1 && (
                <li className="doc-nav-head max-lg:hidden" aria-hidden>
                  {d.documents.byType}
                </li>
              )}
              {folders.slice(1).map((f) => (
                <li key={f.key} className="shrink-0">
                  <Link href={f.href} aria-current={f.current ? "page" : undefined} className={navClass(f.current)}>
                    <Icon name={f.key === "purge" ? "clock" : (GROUP_ICON[f.key as DocumentGroup] ?? "documents")} size={18} className={"shrink-0 " + (f.tone === "late" ? "text-red-700" : "")} />
                    <span className="min-w-0 flex-1 truncate">{f.label}</span>
                    <span className={"shrink-0 text-[13px] tabular-nums " + (f.tone === "late" ? "font-semibold text-red-700" : "font-medium text-ink-soft")}>{f.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {summary.sizeKb > 0 && (
              <div className="doc-storage max-lg:hidden" data-documents-storage>
                <span className="set-well set-well-brand" aria-hidden>
                  <Icon name="layers" size={18} />
                </span>
                <div className="min-w-0">
                  <p className="doc-storage-label">{d.documents.storageTitle}</p>
                  <p className="doc-storage-value">{sizeLabel(summary.sizeKb, locale)}</p>
                  <p className="doc-storage-label">{pieces(summary.total)}</p>
                </div>
              </div>
            )}
          </nav>

          <div className="min-w-0">
            {folder && (
              <div className="doc-folder-head" data-folder-open={folder.id}>
                <nav aria-label={d.documents.foldersAria} className="doc-crumbs">
                  <Link href={within()}>{d.documents.title}</Link>
                  {trail.slice(0, -1).map((name, i) => (
                    <Link key={trailIds[i]} href={within({ dossier: trailIds[i] })}>
                      {name}
                    </Link>
                  ))}
                </nav>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="set-well set-well-brand" aria-hidden>
                      <Icon name="folder" size={18} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate font-display text-xl font-bold text-ink">{folder.name}</h2>
                      <p className="text-[13px] text-ink-soft">{pieces(totals[folder.id] ?? 0)}</p>
                    </div>
                  </div>
                  <FolderDialog folders={FOLDERS} folder={folder} writable={!sample} sampleNote={sampleNote} labels={fLabels} locale={locale} variant="quiet" />
                </div>
              </div>
            )}
            {/* What the register holds, in one line. */}
            <div className={"flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-3xl border border-sand-200/80 bg-white/75 px-5 py-4" + (folder ? " hidden" : "")}>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-ink">{pieces(summary.total)}</p>
                <p className="mt-0.5 text-[13px] text-ink-soft">
                  {[registerSub, summary.generated > 0 ? plural(locale, summary.generated, d.documents.producedOne, d.documents.producedMany) : null].filter(Boolean).join(" · ")}
                </p>
              </div>
              {summary.purgeDue > 0 && summary.nextPurge && (
                <Link href={within({ vue: "purge" })} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3.5 text-sm font-semibold text-amber-800 hover:bg-amber-100">
                  <Icon name="clock" size={15} />
                  {fmt(d.documents.purgeNext, { date: formatDate(summary.nextPurge, locale) })}
                </Link>
              )}
            </div>

            {/* The desk's own folders: those at the root, or those inside the open one. */}
            {!filtering && foldersReady && (tiles.length > 0 || !folder) && (
              <section className="mt-7" data-folders>
                <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
                  <h2 className="font-display text-lg font-bold text-ink">{folder ? d.documents.foldersTitle : d.documents.myFolders}</h2>
                  {tiles.length > 0 && <p className="text-sm text-ink-soft">{plural(locale, tiles.length, d.documents.foldersCountOne, d.documents.foldersCount)}</p>}
                </div>
                <ul className="doc-folder-grid">
                  {tiles.map((f) => (
                    <li key={f.id} className="min-w-0">
                      <Link href={within({ dossier: f.id })} className="doc-folder-tile tactile" data-folder-tile={f.id}>
                        <span className="set-well set-well-brand" aria-hidden>
                          <Icon name="folder" size={18} />
                        </span>
                        <span className="doc-folder-name">{f.name}</span>
                        <span className="doc-folder-count">{pieces(totals[f.id] ?? 0)}</span>
                      </Link>
                    </li>
                  ))}
                  <li className="min-w-0">{newFolder("tile")}</li>
                </ul>
              </section>
            )}
            <section className="mt-7">
              <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
                <h2 className="font-display text-lg font-bold text-ink">{filtering ? listTitle : d.documents.filesTitle}</h2>
                <div className="flex items-center gap-3">
                  <p className="text-sm text-ink-soft">{pieces(paging.total)}</p>
                  <div className="doc-view" role="group" aria-label={d.documents.viewAria} data-documents-toggle>
                    <Link href={viewHref(false)} aria-current={grid ? undefined : "true"} aria-label={d.documents.viewList} title={d.documents.viewList} scroll={false}>
                      <Icon name="menu" size={16} />
                    </Link>
                    <Link href={viewHref(true)} aria-current={grid ? "true" : undefined} aria-label={d.documents.viewGrid} title={d.documents.viewGrid} scroll={false}>
                      <Icon name="grid" size={16} />
                    </Link>
                  </div>
                </div>
              </div>
              <div className="rounded-3xl border border-sand-200/80 bg-white/75 p-4 sm:p-5">
                <DocumentFilters
                  // Keyed on the address's own search and shelf: the box never keeps words the list is no longer filtered by.
                  key={`${group ?? ""}:${query}:${purge ? "purge" : ""}:${property?.id ?? ""}:${folder?.id ?? ""}`}
                  shelf={false}
                  property={property?.id ?? ""}
                  keep={{ dossier: folder?.id ?? "", affichage: grid ? "grille" : "" }}
                  group={group ?? ""}
                  q={query}
                  purge={purge}
                  labels={{
                    search: d.documents.search,
                    group: d.documents.filterGroup,
                    all: d.documents.grpAll,
                    reset: d.common.resetFilters,
                    groups: DOCUMENT_GROUP_KEYS.map((g) => ({ value: g, label: grp[g] })),
                  }}
                />
                {rows.length === 0 ? (
                  folder && !filtering ? (
                    <EmptyState icon="folder" title={d.documents.folderEmptyTitle} body={d.documents.folderEmptyBody} />
                  ) : (
                    <EmptyState title={d.documents.filteredTitle} body={d.documents.filteredBody} action={resetLink} />
                  )
                ) : (
                  <>
                    <DocumentList
                      rows={rows}
                      writable={!sample}
                      classes={Object.keys(cls).map((value) => ({ value, label: cls[value] }))}
                      folders={foldersReady ? lines.map((f) => ({ id: f.id, label: f.path.join(" · ") })) : []}
                      view={grid ? "grid" : "list"}
                      labels={{
                        folder: d.documents.folder,
                        folderNone: d.documents.folderNone,
                        fileInFolder: d.documents.fileInFolder,
                        colDoc: d.documents.colDoc,
                        colClass: d.documents.colClass,
                        colAdded: d.documents.colAdded,
                        colSize: d.documents.colSize,
                        details: d.documents.details,
                        close: d.common.close,
                        openFile: d.documents.openFile,
                        klass: d.documents.klass,
                        related: d.documents.related,
                        relatedNone: d.documents.relatedNone,
                        added: d.documents.sheetAdded,
                        size: d.documents.colSize,
                        retention: d.documents.colRetention,
                        kind: d.documents.sheetKind,
                        fingerprint: d.documents.fingerprint,
                        sealed: d.documents.sealedAria,
                        sealedNote: d.documents.sealedNote,
                        noFile: sample ? null : d.documents.noFile,
                        sharedNote: d.documents.sharedNote,
                        notSharedNote: d.documents.notSharedNote,
                        shareNow: d.documents.shareNow,
                        shareWithdraw: d.documents.shareWithdraw,
                        shareFailed: d.documents.shareFailed,
                        save: d.common.save,
                        remove: d.common.delete,
                        removeConfirm: d.documents.removeConfirm,
                        removeInUse: d.documents.removeInUse,
                        editFailed: d.documents.editFailed,
                      }}
                    />
                    <div className="crm-doc-foot">
                      <p className="crm-bank-count">{fmt(d.documents.countShown, { shown: rows.length, total: paging.total })}</p>
                      <Pagination
                        page={paging.page}
                        pages={paging.pages}
                        hrefFor={hrefFor}
                        labels={{ prev: d.common.pagePrev, next: d.common.pageNext, pageOf: fmt(d.common.pageOf, { page: paging.page, pages: paging.pages }) }}
                      />
                    </div>
                  </>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      <CollapsiblePanel title={d.documents.refTitle} className="mt-5">
        <div className="crm-doc-reference">
          <div>
            <h3>{d.documents.clocksTitle}</h3>
            <p>{d.documents.clocksBody}</p>
          </div>
          <div>
            <h3>{d.documents.residencyTitle}</h3>
            <p>{d.documents.residencyBody}</p>
          </div>
          <div>
            <h3>{d.documents.holdTitle}</h3>
            <p>{d.documents.holdBody}</p>
          </div>
        </div>
        <LegalNote>{d.documents.legal}</LegalNote>
      </CollapsiblePanel>
    </div>
  );
}
