"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { fmt } from "@/lib/i18n/config";
import type { DemoTemplate } from "@/lib/demo/data";
import { callJson } from "./call";
import { useApiProblems } from "./ApiErrors";
import { buttonClass } from "@/components/pro/button-class";

/**
 * The templates the workspace's documents are produced from: one line per
 * kind and language, its version, whether this version was validated. The
 * preview opens the wording with fictitious values; validating records
 * the version, withdrawing forgets it. Nothing here changes a template.
 *
 * A list, not a table: the name and its state on one line, the two actions
 * beside them on a wide screen and under them on a narrow one. Nothing
 * scrolls sideways at any width.
 */
export interface TemplateRow extends DemoTemplate {
  label: string;
  languageLabel: string;
  statusLabel: string;
  notes: string;
  params: string[];
}

export interface TemplateLabels {
  colTemplate: string;
  colLanguage: string;
  colVersion: string;
  colStatus: string;
  preview: string;
  validate: string;
  unvalidate: string;
  validatedNote: string;
  withdrawnNote: string;
  failed: string;
  notesLabel: string;
  paramsLabel: string;
  /** "{language} · version {version}". */
  meta: string;
}

const BACK = "/app/reglages/modeles";

export default function TemplatesPanel({ rows, writable, sampleNote, labels }: { rows: TemplateRow[]; writable: boolean; sampleNote: string | null; labels: TemplateLabels }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const problems = useApiProblems();

  const act = async (row: TemplateRow, validate: boolean) => {
    setError(null);
    setNote(null);
    if (!writable) {
      setNote(sampleNote ?? "");
      return;
    }
    setBusy(`${row.kind}:${row.lang}`);
    try {
      const url = `/api/documents/modeles/${encodeURIComponent(row.kind)}${validate ? "" : `?lang=${row.lang}`}`;
      const res = await callJson(url, validate ? "POST" : "DELETE", validate ? { lang: row.lang } : undefined, BACK);
      if (!res) return;
      if (res.ok) {
        setNote(validate ? labels.validatedNote : labels.withdrawnNote);
        router.refresh();
      } else setError(problems.of(res.status, res.payload, { fallback: labels.failed }).message);
    } catch {
      setError(problems.network({ fallback: labels.failed }).message);
    }
    setBusy(null);
  };

  return (
    <div>
      <section className="set-card">
        <ul className="set-rows" aria-label={labels.colTemplate}>
          {rows.map((row) => {
            const key = `${row.kind}:${row.lang}`;
            return (
              <li key={key} className="px-5 py-4 max-sm:px-4" data-template={row.kind} data-template-lang={row.lang}>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                  <span className={`set-well ${row.current ? "set-well-ok" : "set-well-warn"}`} aria-hidden>
                    <Icon name={row.current ? "check" : "documents"} size={18} />
                  </span>
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <p className="text-[15px] font-semibold text-ink">{row.label}</p>
                      <span data-template-status={row.current ? "validated" : "pending"}>
                        <Badge className={row.current ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>{row.statusLabel}</Badge>
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-ink-soft">{fmt(labels.meta, { language: row.languageLabel, version: row.version })}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={`/api/documents/modeles/${encodeURIComponent(row.kind)}?lang=${row.lang}`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>
                      {labels.preview}
                    </a>
                    {row.current ? (
                      <Button size="sm" variant="ghost" loading={busy === key} onClick={() => act(row, false)}>
                        {labels.unvalidate}
                      </Button>
                    ) : (
                      <Button size="sm" loading={busy === key} onClick={() => act(row, true)}>
                        {labels.validate}
                      </Button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline max-sm:min-h-11 sm:ml-[3.4rem]"
                  onClick={() => setOpen(open === key ? null : key)}
                  aria-expanded={open === key}
                >
                  {labels.notesLabel}
                  <Icon name="chevron-down" size={12} className={open === key ? "rotate-180 transition-transform" : "transition-transform"} />
                </button>
                {open === key && (
                  <div className="mt-2 rounded-xl bg-sand-50 px-3.5 py-3 text-[13px] leading-relaxed text-ink-soft sm:ml-[3.4rem]">
                    <p>{row.notes}</p>
                    {row.params.length > 0 && (
                      <p className="mt-1.5 [overflow-wrap:anywhere]">
                        <span className="font-semibold text-ink">{labels.paramsLabel}</span> : {row.params.join(", ")}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {note && (
        <p role="status" className="mt-3 text-xs font-semibold text-emerald-800">
          {note}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
