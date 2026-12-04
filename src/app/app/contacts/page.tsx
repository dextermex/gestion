import Link from "next/link";
import { Badge, Card, PageHeader } from "@/components/pro/ui";
import { MetaBadge, Pagination } from "@/components/gestion/bits";
import ListTools from "@/components/gestion/ListTools";
import { getDemo } from "@/lib/demo";
import { amlTierMeta, contactRoleMeta, initials, type ContactRole } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { fold } from "@/lib/fold";
import { pageRequest } from "@/lib/demo/scope";
import { TOOLS_FROM, addressOf, byLabel, matchesAll, paginate, queryWords, sortOf } from "@/lib/gestion/volume";

/** The orders the directory can take (`?tri=`): as recorded by default, or by name. */
const SORTS = ["ajout", "nom"] as const;
/** Tenancies that place a person in a lot today. */
const LIVE = new Set(["active", "notice"]);

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; q?: string; tri?: string; page?: string; taille?: string }>;
}) {
  const params = await searchParams;
  const { d } = await getI18n();
  const { CONTACTS, LEASES, leaseUnitLabel } = await getDemo();
  const roleMeta = contactRoleMeta(d);
  const amlMeta = amlTierMeta(d);

  const facets: Array<{ id: string; label: string; role: ContactRole | null }> = [
    { id: "all", label: d.contacts.facetAll, role: null },
    { id: "owner", label: d.contacts.facetOwners, role: "owner" },
    { id: "tenant", label: d.contacts.facetTenants, role: "tenant" },
    { id: "artisan", label: d.contacts.facetArtisans, role: "artisan" },
    { id: "lead", label: d.contacts.facetLeads, role: "lead" },
  ];
  const facet = facets.find((f) => f.id === params.role) ?? facets[0];
  const inFacet = facet.role ? CONTACTS.filter((c) => c.roles.includes(facet.role!)) : CONTACTS;

  // Where each tenant lives today, read once from the leases in force: with a few hundred tenants, the name
  // alone no longer says which Müller this is.
  const homeOf = new Map<string, string>();
  for (const l of LEASES) {
    if (!LIVE.has(l.status)) continue;
    for (const id of l.tenantContactIds) if (!homeOf.has(id)) homeOf.set(id, leaseUnitLabel(l));
  }

  const query = (params.q ?? "").trim();
  const words = queryWords(query);
  const found =
    words.length === 0
      ? inFacet
      : inFacet.filter((c) => matchesAll(fold(`${c.name} ${c.email ?? ""} ${c.phone ?? ""} ${homeOf.get(c.id) ?? ""}`), words));
  const sort = sortOf(params.tri, SORTS, "ajout");
  const ordered = sort === "nom" ? [...found].sort((a, b) => byLabel(a.name, b.name)) : found;
  const { rows, paging } = paginate(ordered, pageRequest(params));
  const kept = { role: facet.id === "all" ? null : facet.id };
  const tri = sort !== "ajout" ? sort : null;
  /** A view's address: the search and the order follow the person from one role to the next. */
  const facetHref = (id: string) => addressOf("/app/contacts", { role: id === "all" ? null : id, q: query, tri });
  const pageHref = (page: number) => addressOf("/app/contacts", { ...kept, q: query, tri, page: page > 1 ? page : null, taille: params.taille ?? null });

  const counts = Object.fromEntries(
    facets.map((f) => [f.id, f.role ? CONTACTS.filter((c) => c.roles.includes(f.role!)).length : CONTACTS.length]),
  );

  return (
    <div>
      <PageHeader title={d.contacts.title} subtitle={d.contacts.subtitle} />

      <div className="scroll-x mb-4 flex gap-2">
        {facets.map((f) => (
          <Link
            key={f.id}
            href={facetHref(f.id)}
            aria-current={f.id === facet.id ? "page" : undefined}
            className={
              "flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition max-sm:min-h-11 " +
              (f.id === facet.id
                ? "bg-brand-600 text-white"
                : "border border-sand-200 bg-white text-ink-soft hover:border-brand-200 hover:text-brand-700")
            }
          >
            {f.label}
            <span className={"tabular-nums text-xs " + (f.id === facet.id ? "text-white/80" : "text-ink-soft")}>
              {counts[f.id]}
            </span>
          </Link>
        ))}
      </div>

      {(CONTACTS.length > TOOLS_FROM || query !== "") && (
        <ListTools
          base="/app/contacts"
          keep={kept}
          q={query}
          sort={{
            value: sort,
            fallback: "ajout",
            options: [
              { value: "ajout", label: d.volume.sortAdded },
              { value: "nom", label: d.volume.sortName },
            ],
          }}
          labels={{ search: d.volume.searchContacts, sort: d.volume.sortAria, reset: d.common.resetFilters }}
        />
      )}

      <Card className="overflow-hidden">
        <ul className="divide-y divide-sand-100">
          {rows.map((c) => (
            <li key={c.id}>
              <Link
                href={`/app/contacts/${c.id}`}
                className="flex items-center gap-3 px-4 py-3 transition hover:bg-sand-50"
              >
                <span
                  className={
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold " +
                    (c.kind === "legal" ? "bg-violet-100 text-violet-800" : "bg-brand-100 text-brand-800")
                  }
                >
                  {initials(c.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{c.name}</p>
                  <p className="truncate text-xs text-ink-soft">
                    {homeOf.has(c.id) && <span data-contact-home>{`${homeOf.get(c.id)} \u00b7 `}</span>}
                    {c.email ?? c.phone ?? d.common.none}
                    {c.residency === "non_resident" &&
                      ` · ${fmt(d.contacts.nonResident, { country: c.country ?? d.common.none })}`}
                    {c.notes && ` · ${c.notes}`}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 max-sm:max-w-[42%]">
                  {c.roles.map((r) => (
                    <MetaBadge key={r} meta={roleMeta[r]} />
                  ))}
                  {c.amlTier === "full_cdd" && <MetaBadge meta={amlMeta.full_cdd} />}
                </div>
                <svg
                  className="h-4 w-4 shrink-0 text-ink-soft"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
        {rows.length === 0 && (
          <div className="px-6 py-14 text-center">
            <p className="font-display text-base font-bold text-ink">{d.contacts.emptyTitle}</p>
            <p className="mt-1 text-sm text-ink-soft">{d.contacts.emptyBody}</p>
          </div>
        )}
      </Card>
      {rows.length > 0 && (paging.pages > 1 || query !== "") && (
        <div className="crm-doc-foot">
          <p className="crm-bank-count" data-list-count>{fmt(d.volume.rowsShown, { from: (paging.page - 1) * paging.size + 1, to: (paging.page - 1) * paging.size + rows.length, total: paging.total })}</p>
          <Pagination page={paging.page} pages={paging.pages} hrefFor={pageHref} labels={{ prev: d.common.pagePrev, next: d.common.pageNext, pageOf: fmt(d.common.pageOf, { page: paging.page, pages: paging.pages }) }} />
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Badge className="justify-start gap-2 bg-white px-4 py-3 text-ink-soft shadow-sm">
          {d.contacts.footArchive}
        </Badge>
        <Badge className="justify-start gap-2 bg-white px-4 py-3 text-ink-soft shadow-sm">
          {d.contacts.footSuppression}
        </Badge>
        <Badge className="justify-start gap-2 bg-white px-4 py-3 text-ink-soft shadow-sm">
          {d.contacts.footApplicants}
        </Badge>
      </div>
    </div>
  );
}
