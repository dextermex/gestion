"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Select } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";

/**
 * How the register is narrowed: a shelf and the words of a search, both
 * carried by the address so a real account's page is filtered on the
 * server and a filtered view can be linked to. The search goes on Enter;
 * the shelf goes at once.
 */
export interface FilterLabels {
  search: string;
  group: string;
  all: string;
  reset: string;
  groups: Array<{ value: string; label: string }>;
}

export default function DocumentFilters({ group, q, purge, labels, shelf = true, property = "", keep = {} }: { group: string; q: string; purge: boolean; labels: FilterLabels; /** The shelf as a select; off where the page shows the shelves as folders. */ shelf?: boolean; /** The property the register is narrowed to: kept by every search and reset. */ property?: string; /** What the address keeps besides (the open folder, the tiles view). */ keep?: Record<string, string> }) {
  const router = useRouter();
  const [text, setText] = useState(q);

  const go = (next: { group?: string; q?: string }) => {
    const params = new URLSearchParams();
    const shelf = next.group ?? group;
    const words = (next.q ?? text).trim();
    if (shelf) params.set("groupe", shelf);
    if (words) params.set("q", words);
    if (purge) params.set("vue", "purge");
    if (property) params.set("bien", property);
    for (const [k, v] of Object.entries(keep)) if (v) params.set(k, v);
    const qs = params.toString();
    router.push(`/app/documents${qs ? `?${qs}` : ""}`);
  };
  const filtering = group !== "" || q !== "" || purge;

  return (
    <form
      className="crm-filters"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        go({});
      }}
    >
      <div className="crm-filters-search">
        <Icon name="search" size={16} />
        <input
          type="search"
          name="q"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={labels.search}
          aria-label={labels.search}
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="ui-field crm-filter crm-filter-control w-full text-ink placeholder:text-ink-soft focus:outline-none"
        />
      </div>
      {shelf && (
        <Select value={group} onChange={(e) => go({ group: e.target.value })} aria-label={labels.group} className="crm-filter crm-filters-select crm-filter-control">
          <option value="">{labels.all}</option>
          {labels.groups.map((g) => (
            <option key={g.value} value={g.value}>
              {g.label}
            </option>
          ))}
        </Select>
      )}
      {filtering && (
        <button
          type="button"
          onClick={() => {
            setText("");
            router.push(property ? `/app/documents?bien=${encodeURIComponent(property)}` : "/app/documents");
          }}
          className="inline-flex min-h-10 items-center text-sm font-semibold text-brand-700 hover:underline"
        >
          {labels.reset}
        </button>
      )}
    </form>
  );
}
