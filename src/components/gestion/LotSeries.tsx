"use client";

import { Field, Input, Select } from "@/components/pro/ui";
import { fmt, plural, type Locale } from "@/lib/i18n/config";
import { LOT_KINDS, lotSeries, seriesCount, specOf, withoutTaken, type LotKind, type SeriesDraft, type SeriesLot } from "@/lib/gestion/lot-series";

/**
 * The fields of a series of lots, and what they will create said under them
 * before anything is written: how many lots, from which name to which, how
 * many are left out because a lot already carries their name, and the limit
 * when the series passes it. The host owns the button: the wizard adds the
 * lots to its list, the building's dialog writes them.
 */
export interface LotSeriesLabels {
  prefix: string;
  prefixHint: string;
  kind: string;
  kinds: Record<LotKind, string>;
  byFloor: string;
  floorFrom: string;
  floorTo: string;
  perFloor: string;
  start: string;
  count: string;
  floor: string;
  area: string;
  previewOne: string;
  previewMany: string;
  skippedOne: string;
  skippedMany: string;
  tooMany: string;
  incomplete: string;
}

/** What the series would add, as the host and the preview both read it. */
export function seriesOutcome(draft: SeriesDraft, taken: readonly string[], limit: number): { lots: SeriesLot[]; skipped: number; over: boolean; ready: boolean } {
  const spec = specOf(draft);
  if (!spec) return { lots: [], skipped: 0, over: false, ready: false };
  const over = seriesCount(spec) > limit;
  const { fresh, skipped } = withoutTaken(lotSeries(spec, limit), taken);
  return { lots: fresh, skipped, over, ready: !over && fresh.length > 0 };
}

export default function LotSeries({
  draft,
  onChange,
  taken,
  limit,
  kinds = LOT_KINDS,
  labels,
  locale,
}: {
  draft: SeriesDraft;
  onChange: (next: SeriesDraft) => void;
  /** Names already carried by a lot of this property: a series never repeats one. */
  taken: readonly string[];
  /** How many lots this series may still add. */
  limit: number;
  kinds?: readonly LotKind[];
  labels: LotSeriesLabels;
  locale: Locale;
}) {
  const set = <K extends keyof SeriesDraft>(key: K, value: SeriesDraft[K]) => onChange({ ...draft, [key]: value });
  const outcome = seriesOutcome(draft, taken, limit);
  const first = outcome.lots[0]?.label ?? "";
  const last = outcome.lots[outcome.lots.length - 1]?.label ?? "";

  return (
    <div data-lot-series>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={labels.prefix} hint={labels.prefixHint}>
          <Input maxLength={40} value={draft.prefix} onChange={(e) => set("prefix", e.target.value)} />
        </Field>
        <Field label={labels.kind}>
          <Select value={draft.kind} onChange={(e) => set("kind", e.target.value as LotKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {labels.kinds[k]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <label className="mt-3 flex min-h-10 items-center gap-2.5 text-sm text-ink">
        <input type="checkbox" checked={draft.byFloor} onChange={(e) => set("byFloor", e.target.checked)} />
        {labels.byFloor}
      </label>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {draft.byFloor ? (
          <>
            <Field label={labels.floorFrom}>
              <Input inputMode="numeric" maxLength={3} value={draft.floorFrom} onChange={(e) => set("floorFrom", e.target.value)} />
            </Field>
            <Field label={labels.floorTo}>
              <Input inputMode="numeric" maxLength={3} value={draft.floorTo} onChange={(e) => set("floorTo", e.target.value)} />
            </Field>
            <Field label={labels.perFloor}>
              <Input inputMode="numeric" maxLength={2} value={draft.perFloor} onChange={(e) => set("perFloor", e.target.value)} />
            </Field>
          </>
        ) : (
          <>
            <Field label={labels.start}>
              <Input inputMode="numeric" maxLength={5} value={draft.start} onChange={(e) => set("start", e.target.value)} />
            </Field>
            <Field label={labels.count}>
              <Input inputMode="numeric" maxLength={3} value={draft.count} onChange={(e) => set("count", e.target.value)} />
            </Field>
            <Field label={labels.floor}>
              <Input maxLength={20} value={draft.floor} onChange={(e) => set("floor", e.target.value)} />
            </Field>
          </>
        )}
        <Field label={labels.area}>
          <Input inputMode="decimal" maxLength={10} value={draft.areaSqm} onChange={(e) => set("areaSqm", e.target.value)} />
        </Field>
      </div>
      <p role="status" aria-live="polite" className="mt-3 text-sm tabular-nums text-ink-soft" data-series-preview>
        {outcome.over
          ? fmt(labels.tooMany, { max: limit })
          : outcome.lots.length === 0
            ? outcome.skipped > 0
              ? plural(locale, outcome.skipped, labels.skippedOne, labels.skippedMany)
              : labels.incomplete
            : [
                outcome.lots.length === 1 ? fmt(labels.previewOne, { n: 1, first }) : fmt(labels.previewMany, { n: outcome.lots.length, first, last }),
                outcome.skipped > 0 ? plural(locale, outcome.skipped, labels.skippedOne, labels.skippedMany) : "",
              ]
                .filter(Boolean)
                .join(" ")}
      </p>
    </div>
  );
}
