"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Select } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { addressOf } from "@/lib/gestion/volume";

/**
 * What a long list is found and ordered with: the words of a search and, where
 * the list has more than one useful order, the order. Both are carried by the
 * address, beside the choices the page already keeps there (`keep`), so the
 * list is narrowed where it is read, a view can be linked to, and the browser's
 * back button returns to it. The search goes on Enter, the order at once;
 * either one returns to the first page.
 */
export interface ListToolsLabels {
  search: string;
  sort?: string;
  reset: string;
}

export default function ListTools({
  base,
  keep,
  q,
  sort,
  labels,
}: {
  /** The list's own address, without its choices. */
  base: string;
  /** The choices the page already keeps in the address (a status, a property): carried through unchanged. */
  keep: Record<string, string | null | undefined>;
  q: string;
  sort?: { value: string; fallback: string; options: Array<{ value: string; label: string }> };
  labels: ListToolsLabels;
}) {
  const router = useRouter();
  const [text, setText] = useState(q);
  // The address is the truth: a reset link elsewhere on the page empties the box too.
  useEffect(() => setText(q), [q]);

  const go = (next: { q?: string; sort?: string }) => {
    const order = next.sort ?? sort?.value ?? "";
    router.push(addressOf(base, { ...keep, q: (next.q ?? text).trim(), tri: sort && order !== sort.fallback ? order : null }), { scroll: false });
  };

  return (
    <form
      className="crm-filters"
      role="search"
      data-list-tools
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
      {sort && labels.sort && (
        <Select value={sort.value} onChange={(e) => go({ sort: e.target.value })} aria-label={labels.sort} className="crm-filter crm-filters-select crm-filter-control">
          {sort.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      )}
      {q !== "" && (
        <button
          type="button"
          onClick={() => {
            setText("");
            go({ q: "" });
          }}
          className="inline-flex min-h-10 items-center text-sm font-semibold text-brand-700 hover:underline"
        >
          {labels.reset}
        </button>
      )}
    </form>
  );
}
