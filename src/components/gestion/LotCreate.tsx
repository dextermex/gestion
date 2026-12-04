"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Modal, Select } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { ApiProblemNote, useApiProblems } from "@/components/gestion/ApiErrors";
import type { ApiProblem } from "@/lib/api-errors";
import LotSeries, { seriesOutcome, type LotSeriesLabels } from "@/components/gestion/LotSeries";
import { EMPTY_SERIES, MAX_LOTS_PER_REQUEST, type SeriesDraft } from "@/lib/gestion/lot-series";
import { fmt, type Locale } from "@/lib/i18n/config";

/**
 * "+ Ajouter un lot": one small form, one POST, and the building's page is
 * read again from the database. A building rarely grows one lot at a time,
 * so the same dialog writes a series (a name, floors, lots per floor): every
 * lot of it in one request, or none. On a sample cabinet the form opens but
 * nothing is written, and it says so.
 */
export interface LotCreateLabels {
  open: string;
  title: string;
  label: string;
  kind: string;
  kinds: Record<"dwelling" | "commercial" | "office" | "parking" | "cellar" | "other", string>;
  floor: string;
  area: string;
  rooms: string;
  bedrooms: string;
  furnished: string;
  save: string;
  cancel: string;
  failed: string;
  /** The two ways in: one lot, or a series. */
  modeAria: string;
  modeOne: string;
  modeSeries: string;
  series: LotSeriesLabels;
  /** The save button of a series: "Create {n} lots". */
  saveSeries: string;
  duplicate: string;
  tooMany: string;
}

export default function LotCreate({
  propertyId,
  labels,
  sampleNote,
  taken,
  locale,
}: {
  propertyId: string;
  labels: LotCreateLabels;
  sampleNote: string | null;
  /** The names the building's lots already carry. */
  taken: readonly string[];
  locale: Locale;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<keyof LotCreateLabels["kinds"]>("dwelling");
  const [floor, setFloor] = useState("");
  const [area, setArea] = useState("");
  const [rooms, setRooms] = useState("");
  const [bedrooms, setBedrooms] = useState("");
  const [furnished, setFurnished] = useState(false);
  const [mode, setMode] = useState<"one" | "series">("one");
  const [series, setSeries] = useState<SeriesDraft>(EMPTY_SERIES);
  const outcome = seriesOutcome(series, taken, MAX_LOTS_PER_REQUEST);
  const [state, setState] = useState<"idle" | "saving" | "failed" | "sample">("idle");
  // Why the save was refused, in words (src/lib/api-errors.ts); the form stays as typed.
  const problems = useApiProblems();
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  const close = () => {
    setOpen(false);
    setState("idle");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sampleNote) {
      setState("sample");
      return;
    }
    setState("saving");
    try {
      const res = await fetch("/api/lots/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "series" ? { propertyId, lots: outcome.lots } : { propertyId, label, kind, floor, areaSqm: area, rooms, bedrooms, furnished }),
      });
      if (!res.ok) {
        setProblem(await problems.read(res, { keepsInput: true, fallback: labels.failed, codes: { duplicate_lot: labels.duplicate, too_many_lots: fmt(labels.tooMany, { max: MAX_LOTS_PER_REQUEST }) } }));
        setState("failed");
        return;
      }
      setSeries(EMPTY_SERIES);
      setMode("one");
      setLabel("");
      setFloor("");
      setArea("");
      setRooms("");
      setBedrooms("");
      setFurnished(false);
      close();
      router.refresh();
    } catch {
      setProblem(problems.network({ fallback: labels.failed }));
      setState("failed");
    }
  };

  const home = kind === "dwelling";

  return (
    <>
      <Button onClick={() => setOpen(true)} className="max-sm:min-h-11">
        <Icon name="plus" size={16} />
        {labels.open}
      </Button>
      <Modal open={open} onClose={close} title={labels.title} closeLabel={labels.cancel}>
        <form className="space-y-4" onSubmit={submit}>
          <div role="group" aria-label={labels.modeAria} className="flex rounded-full border border-sand-200/80 bg-white/70 p-1" data-lot-mode>
            {(["one", "series"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => {
                  setMode(m);
                  setState("idle");
                }}
                className={"min-h-10 flex-1 rounded-full px-3 text-sm font-semibold transition " + (mode === m ? "bg-brand-600 text-white" : "text-ink-soft hover:text-brand-700")}
              >
                {m === "one" ? labels.modeOne : labels.modeSeries}
              </button>
            ))}
          </div>
          {mode === "series" ? (
            <LotSeries draft={series} onChange={setSeries} taken={taken} limit={MAX_LOTS_PER_REQUEST} labels={labels.series} locale={locale} />
          ) : (
          <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={labels.label}>
              <Input required maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <Field label={labels.kind}>
              <Select value={kind} onChange={(e) => setKind(e.target.value as keyof LotCreateLabels["kinds"])}>
                {(Object.keys(labels.kinds) as Array<keyof LotCreateLabels["kinds"]>).map((k) => (
                  <option key={k} value={k}>
                    {labels.kinds[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={labels.floor}>
              <Input maxLength={20} value={floor} onChange={(e) => setFloor(e.target.value)} />
            </Field>
            <Field label={labels.area}>
              <Input inputMode="decimal" maxLength={10} value={area} onChange={(e) => setArea(e.target.value)} />
            </Field>
            {home && (
              <>
                <Field label={labels.rooms}>
                  <Input inputMode="numeric" maxLength={4} value={rooms} onChange={(e) => setRooms(e.target.value)} />
                </Field>
                <Field label={labels.bedrooms}>
                  <Input inputMode="numeric" maxLength={3} value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} />
                </Field>
              </>
            )}
          </div>
          {home && (
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input type="checkbox" checked={furnished} onChange={(e) => setFurnished(e.target.checked)} />
              {labels.furnished}
            </label>
          )}
          </>
          )}
          {state === "failed" && <ApiProblemNote problem={problem} className="text-xs font-semibold text-red-700" />}
          {state === "sample" && sampleNote && (
            <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              {sampleNote}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close} disabled={state === "saving"}>
              {labels.cancel}
            </Button>
            <Button type="submit" loading={state === "saving"} disabled={mode === "series" && !outcome.ready}>
              {mode === "series" && outcome.ready ? fmt(labels.saveSeries, { n: outcome.lots.length }) : labels.save}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
