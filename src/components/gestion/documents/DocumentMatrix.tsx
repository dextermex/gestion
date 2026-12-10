"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Button, Modal } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { fmt } from "@/lib/i18n/config";
import {
  MATRIX_BATCH_MAX,
  cellChanged,
  cellLocked,
  cellValue,
  draftChanges,
  draftPayload,
  draftWithout,
  setCell,
  type Draft,
  type MatrixField,
  type MatrixRecord,
  type MatrixRow,
} from "@/lib/documents/matrix";
import { foldText } from "@/lib/documents/summary";
import { callJson } from "../call";

/**
 * The documents matrix. Every piece on a line; its type, its folder and the
 * record it hangs off are cells. A click opens the choices for that cell
 * and prepares a change: the cell is marked, a bar counts what is prepared,
 * and nothing is written. "Review and save" lists every change, before and
 * after, each removable; only the confirmation sends them. What the server
 * refuses (a sealed piece, one a bill names) stays prepared, with its
 * reason. The draft survives a change of page, tab or type.
 */
export interface MatrixViewRow extends MatrixRow {
  /** What the line says under the name: the date it was added, its size. */
  subtitle: string;
  /** How the record it hangs off reads; empty when it hangs off nothing. */
  relatedLabel: string;
  sealed: boolean;
}

export interface PickOption {
  value: string;
  label: string;
  group?: string;
}

export interface MatrixLabels {
  colDocument: string;
  colType: string;
  colFolder: string;
  colRecord: string;
  folderNone: string;
  recordNone: string;
  lockedType: string;
  lockedRecord: string;
  /** "Modifier {field} : {name}". */
  cellChange: string;
  pickSearch: string;
  pickNone: string;
  pickMore: string;
  changesOne: string;
  changesMany: string;
  review: string;
  discard: string;
  reviewTitle: string;
  reviewLead: string;
  reviewConfirm: string;
  reviewBefore: string;
  reviewAfter: string;
  reviewDrop: string;
  reviewShareNote: string;
  savedOne: string;
  savedMany: string;
  refusedOne: string;
  refusedMany: string;
  failed: string;
  refusals: { sealed: string; produced: string; in_use: string; other: string };
  close: string;
}

const PICK_SHOWN = 50;
const recordKey = (r: MatrixRecord | null): string => (r ? `${r.type}:${r.id}` : "");
const recordOf = (key: string): MatrixRecord | null => {
  const at = key.indexOf(":");
  return at > 0 ? { type: key.slice(0, at) as MatrixRecord["type"], id: key.slice(at + 1) } : null;
};

function Picker({
  anchor,
  title,
  options,
  current,
  labels,
  onPick,
  onClose,
}: {
  /** The cell the list hangs under: it follows the cell while the page moves. */
  anchor: HTMLElement;
  title: string;
  options: PickOption[];
  current: string;
  labels: MatrixLabels;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  /** Under the cell when there is room, over it otherwise; kept on the screen. */
  const settle = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const at = anchor.getBoundingClientRect();
    // The cell left the screen: a list hanging off nothing is closed.
    if (at.bottom < 0 || at.top > window.innerHeight) {
      onClose();
      return;
    }
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const left = Math.max(12, Math.min(at.left, window.innerWidth - width - 12));
    const below = at.bottom + 6;
    const top = below + height > window.innerHeight - 12 ? Math.max(12, at.top - 6 - height) : below;
    setPlace((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [anchor, onClose]);

  useLayoutEffect(() => {
    settle();
    input.current?.focus({ preventScroll: true });
  }, [settle]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    };
    const onMove = (e: Event) => {
      if (box.current && e.target instanceof Node && box.current.contains(e.target)) return;
      settle();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", settle);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", settle);
    };
  }, [onClose, settle]);

  const words = foldText(text).split(/\s+/).filter(Boolean);
  const found = words.length === 0 ? options : options.filter((o) => words.every((w) => foldText(`${o.label} ${o.group ?? ""}`).includes(w)));
  const shown = found.slice(0, PICK_SHOWN);

  return createPortal(
    <div
      ref={box}
      className="mx-picker"
      role="dialog"
      aria-label={title}
      data-matrix-picker
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: "hidden" }}
    >
      <p className="mx-picker-title">{title}</p>
      {options.length > 8 && (
        <label className="mx-picker-search">
          <Icon name="search" size={15} />
          <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={labels.pickSearch} aria-label={labels.pickSearch} autoComplete="off" />
        </label>
      )}
      <ul className="mx-picker-list">
        {shown.map((o, i) => (
          <li key={o.value || "none"}>
            {o.group && o.group !== shown[i - 1]?.group && <p className="mx-picker-group">{o.group}</p>}
            <button type="button" className="mx-picker-option" aria-pressed={o.value === current} onClick={() => onPick(o.value)} data-matrix-option={o.value}>
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.value === current && <Icon name="check" size={15} />}
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="mx-picker-empty">{labels.pickNone}</li>}
        {found.length > shown.length && <li className="mx-picker-empty">{labels.pickMore}</li>}
      </ul>
    </div>,
    document.body,
  );
}

export default function DocumentMatrix({
  rows,
  classes,
  folders,
  records,
  writable,
  sampleNote,
  labels,
  folderColumn = true,
}: {
  rows: MatrixViewRow[];
  classes: PickOption[];
  folders: PickOption[];
  records: PickOption[];
  writable: boolean;
  sampleNote: string | null;
  labels: MatrixLabels;
  /** False on a workspace whose database has no folders yet: the column is left out, never shown empty. */
  folderColumn?: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>({});
  /** The lines a change was prepared on, kept so the review can name them from any page. */
  const [touched, setTouched] = useState<Record<string, MatrixViewRow>>({});
  const [picking, setPicking] = useState<{ row: MatrixViewRow; field: MatrixField; anchor: HTMLElement } | null>(null);
  const closePicker = useCallback(() => setPicking(null), []);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refused, setRefused] = useState<Record<string, string>>({});

  const classLabel = useMemo(() => new Map(classes.map((c) => [c.value, c.label])), [classes]);
  const folderLabel = useMemo(() => new Map(folders.map((f) => [f.value, f.label])), [folders]);
  const recordLabel = useMemo(() => new Map(records.map((r) => [r.value, r.label])), [records]);

  const fieldName = (field: MatrixField) => (field === "klass" ? labels.colType : field === "folderId" ? labels.colFolder : labels.colRecord);
  const readClass = (v: string | null | undefined) => (v ? (classLabel.get(v) ?? v) : "");
  const readFolder = (v: string | null | undefined) => (v ? (folderLabel.get(v) ?? labels.folderNone) : labels.folderNone);
  const readRecord = (v: MatrixRecord | null | undefined, row: MatrixViewRow | undefined, original: boolean) => {
    if (!v) return labels.recordNone;
    if (original && row?.relatedLabel) return row.relatedLabel;
    return recordLabel.get(recordKey(v)) ?? row?.relatedLabel ?? labels.recordNone;
  };
  const read = (row: MatrixViewRow, field: MatrixField) => {
    if (field === "klass") return readClass(cellValue(draft, row, "klass"));
    if (field === "folderId") return readFolder(cellValue(draft, row, "folderId"));
    return readRecord(cellValue(draft, row, "related"), row, !cellChanged(draft, row.id, "related"));
  };

  const pick = (value: string) => {
    if (!picking) return;
    const { row, field } = picking;
    const change = field === "klass" ? { klass: value } : field === "folderId" ? { folderId: value || null } : { related: recordOf(value) };
    setDraft((d) => setCell(d, row, change));
    setTouched((t) => ({ ...t, [row.id]: row }));
    setRefused((r) => {
      if (!(row.id in r)) return r;
      const next = { ...r };
      delete next[row.id];
      return next;
    });
    setNote(null);
    setProblem(null);
    setPicking(null);
  };

  const known = useMemo(() => {
    const byId = new Map<string, MatrixViewRow>(Object.entries(touched));
    for (const r of rows) if (!byId.has(r.id)) byId.set(r.id, r);
    return byId;
  }, [rows, touched]);
  const drafted = Object.keys(draft)
    .map((id) => known.get(id))
    .filter((r): r is MatrixViewRow => Boolean(r));
  const changes = draftChanges(draft, drafted);
  const movesRecord = changes.some((c) => c.field === "related");

  const discard = () => {
    setDraft({});
    setTouched({});
    setRefused({});
    setNote(null);
    setProblem(null);
    setReviewing(false);
  };

  const confirm = async () => {
    setProblem(null);
    setNote(null);
    if (!writable) {
      setProblem(sampleNote);
      return;
    }
    setBusy(true);
    try {
      const payload = draftPayload(draft);
      const done: string[] = [];
      const turned: Record<string, string> = {};
      for (let at = 0; at < payload.length; at += MATRIX_BATCH_MAX) {
        const res = await callJson("/api/documents/rangement", "POST", { changes: payload.slice(at, at + MATRIX_BATCH_MAX) }, "/app/documents/matrice");
        if (!res) return;
        if (!res.ok) {
          setProblem(labels.failed);
          break;
        }
        for (const id of (res.payload.done as string[] | undefined) ?? []) done.push(id);
        for (const r of (res.payload.refused as Array<{ id: string; error: string }> | undefined) ?? []) {
          turned[r.id] = r.error === "sealed" ? labels.refusals.sealed : r.error === "produced" ? labels.refusals.produced : r.error === "in_use" ? labels.refusals.in_use : labels.refusals.other;
        }
      }
      setDraft((d) => draftWithout(d, done));
      setTouched((t) => {
        const next = { ...t };
        for (const id of done) delete next[id];
        return next;
      });
      setRefused(turned);
      const n = Object.keys(turned).length;
      if (done.length > 0) setNote(fmt(done.length === 1 ? labels.savedOne : labels.savedMany, { n: done.length }));
      if (n > 0) setProblem(fmt(n === 1 ? labels.refusedOne : labels.refusedMany, { n }));
      setReviewing(false);
      if (done.length > 0) router.refresh();
    } catch {
      setProblem(labels.failed);
    }
    setBusy(false);
  };

  const options = (field: MatrixField): PickOption[] =>
    field === "klass" ? classes : field === "folderId" ? [{ value: "", label: labels.folderNone }, ...folders] : [{ value: "", label: labels.recordNone }, ...records];
  const currentOf = (row: MatrixViewRow, field: MatrixField): string =>
    field === "klass" ? (cellValue(draft, row, "klass") ?? "") : field === "folderId" ? (cellValue(draft, row, "folderId") ?? "") : recordKey(cellValue(draft, row, "related") ?? null);

  const cell = (row: MatrixViewRow, field: MatrixField) => {
    const text = read(row, field);
    if (cellLocked(row, field)) {
      return (
        <span className="mx-cell is-locked" title={field === "klass" ? labels.lockedType : labels.lockedRecord} data-matrix-cell={field} data-matrix-locked>
          <Icon name="lock" size={13} />
          <span className="min-w-0 truncate">{text}</span>
        </span>
      );
    }
    const changed = cellChanged(draft, row.id, field);
    return (
      <button
        type="button"
        className={"mx-cell tactile" + (changed ? " is-changed" : "")}
        aria-label={fmt(labels.cellChange, { field: fieldName(field), name: row.name })}
        aria-haspopup="dialog"
        data-matrix-cell={field}
        data-matrix-changed={changed ? "yes" : undefined}
        onClick={(e) => setPicking({ row, field, anchor: e.currentTarget })}
      >
        <span className="min-w-0 truncate">{text}</span>
        <Icon name="chevron-down" size={13} />
      </button>
    );
  };

  const before = (c: (typeof changes)[number]) =>
    c.field === "klass" ? readClass(c.from as string) : c.field === "folderId" ? readFolder(c.from as string | null) : readRecord(c.from as MatrixRecord | null, known.get(c.id), true);
  const after = (c: (typeof changes)[number]) =>
    c.field === "klass" ? readClass(c.to as string) : c.field === "folderId" ? readFolder(c.to as string | null) : readRecord(c.to as MatrixRecord | null, undefined, false);
  const drop = (c: (typeof changes)[number]) => {
    const row = known.get(c.id);
    if (!row) return;
    setDraft((d) => setCell(d, row, c.field === "klass" ? { klass: undefined } : c.field === "folderId" ? { folderId: undefined } : { related: undefined }));
  };

  return (
    <div data-matrix>
      <div className="table-scroll table-stack mx-table">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-sand-100 text-left text-ink-soft">
              <th scope="col" className="px-4 py-2.5 font-semibold">{labels.colDocument}</th>
              <th scope="col" className="px-2 py-2.5 font-semibold">{labels.colType}</th>
              {folderColumn && <th scope="col" className="px-2 py-2.5 font-semibold">{labels.colFolder}</th>}
              <th scope="col" className="px-2 py-2.5 font-semibold">{labels.colRecord}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-sand-100 last:border-0" data-matrix-row={row.id}>
                <td className="px-4 py-2.5" data-title>
                  <div className="flex items-center gap-3">
                    <span className={"crm-doc-icon" + (row.sealed ? " is-sealed" : "")} aria-hidden>
                      <Icon name={row.sealed ? "lock" : "documents"} size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="crm-doc-name">{row.name}</p>
                      <p className="crm-doc-sub">{row.subtitle}</p>
                      {refused[row.id] && (
                        <p className="mt-0.5 text-xs font-semibold text-red-700" data-matrix-refused>
                          {refused[row.id]}
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-2 py-2" data-label={labels.colType}>{cell(row, "klass")}</td>
                {folderColumn && <td className="px-2 py-2" data-label={labels.colFolder}>{cell(row, "folderId")}</td>}
                <td className="px-2 py-2" data-label={labels.colRecord}>{cell(row, "related")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {note && (
        <p role="status" className="mt-3 text-sm font-semibold text-emerald-800" data-matrix-note>
          {note}
        </p>
      )}
      {problem && !reviewing && (
        <p role="alert" className="mt-3 text-sm font-semibold text-red-700">
          {problem}
        </p>
      )}

      {changes.length > 0 && (
        <div className="set-savebar" data-settings-savebar data-matrix-bar>
          <p className="set-savebar-text" data-matrix-count>
            {fmt(changes.length === 1 ? labels.changesOne : labels.changesMany, { n: changes.length })}
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={discard} disabled={busy}>
              {labels.discard}
            </Button>
            <Button type="button" onClick={() => setReviewing(true)} data-matrix-review>
              {labels.review}
            </Button>
          </div>
        </div>
      )}

      {picking && (
        <Picker
          anchor={picking.anchor}
          title={`${fieldName(picking.field)} · ${picking.row.name}`}
          options={options(picking.field)}
          current={currentOf(picking.row, picking.field)}
          labels={labels}
          onPick={pick}
          onClose={closePicker}
        />
      )}

      <Modal open={reviewing} onClose={() => setReviewing(false)} title={labels.reviewTitle} closeLabel={labels.close} wide>
        <div data-matrix-reviewing>
          <p className="text-sm text-ink-soft">{labels.reviewLead}</p>
          <ul className="mx-review">
            {changes.map((c) => (
              <li key={`${c.id}:${c.field}`} data-matrix-change={c.field}>
                <div className="min-w-0 flex-1">
                  <p className="mx-review-name">{c.name}</p>
                  <dl className="mx-review-pair">
                    <dt>{fieldName(c.field)}</dt>
                    <dd>
                      <span className="mx-review-tag">{labels.reviewBefore}</span>
                      <span className="mx-review-from">{before(c)}</span>
                      <span className="mx-review-tag">{labels.reviewAfter}</span>
                      <span className="mx-review-to">{after(c)}</span>
                    </dd>
                  </dl>
                </div>
                <button type="button" className="crm-doc-more" aria-label={`${labels.reviewDrop} : ${c.name}`} onClick={() => drop(c)} disabled={busy}>
                  <Icon name="x" size={15} />
                </button>
              </li>
            ))}
          </ul>
          {movesRecord && (
            <p className="set-note mt-3">
              <Icon name="lock" size={14} />
              <span>{labels.reviewShareNote}</span>
            </p>
          )}
          {problem && (
            <p role="alert" className="mt-3 text-sm font-semibold text-red-700">
              {problem}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setReviewing(false)} disabled={busy}>
              {labels.close}
            </Button>
            <Button type="button" loading={busy} disabled={changes.length === 0} onClick={() => void confirm()} data-matrix-confirm>
              {labels.reviewConfirm}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
