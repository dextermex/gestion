import Link from "next/link";
import QuerySelect from "@/components/gestion/QuerySelect";
import type { Dict } from "@/lib/i18n/fr";

/**
 * A section narrowed to one property, said the same way in every section:
 * a select of the portfolio's properties (each option an address of the
 * section, so the view can be linked to and the back button returns to it)
 * and, once one is chosen, the way back to that property's own page, on the
 * tab where the same things sit. Shown when there is a choice to make.
 */
export default function PropertyFilter({
  d,
  properties,
  current,
  hrefFor,
  propertyTab,
}: {
  d: Dict;
  properties: ReadonlyArray<{ id: string; name: string }>;
  /** The property the section is narrowed to; null for the whole portfolio. */
  current: string | null;
  /** This section's address for a property, or for the whole portfolio. */
  hrefFor: (propertyId: string | null) => string;
  /** The property's tab that holds what this section lists. */
  propertyTab: string;
}) {
  if (properties.length < 2 && !current) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2" data-property-filter>
      <QuerySelect
        label={d.finance.propertyAria}
        value={current ?? ""}
        options={[{ value: "", label: d.finance.allProperties, href: hrefFor(null) }, ...properties.map((p) => ({ value: p.id, label: p.name, href: hrefFor(p.id) }))]}
      />
      {current && (
        <Link
          href={`/app/biens/${encodeURIComponent(current)}?onglet=${encodeURIComponent(propertyTab)}`}
          className="inline-flex min-h-10 items-center rounded-xl px-2 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-11"
          data-property-back
        >
          {d.loyers.actUnit}
        </Link>
      )}
    </div>
  );
}

/** The lots of a property, or null for the whole portfolio. */
export function lotsOf(units: ReadonlyArray<{ id: string; propertyId: string }>, propertyId: string | null): Set<string> | null {
  return propertyId ? new Set(units.filter((u) => u.propertyId === propertyId).map((u) => u.id)) : null;
}

/** A section's address with `bien` set or cleared, its other parameters kept. */
export function withProperty(path: string, params: Record<string, string | undefined>, propertyId: string | null): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v && k !== "bien") q.set(k, v);
  if (propertyId) q.set("bien", propertyId);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
