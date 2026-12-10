/**
 * The documents matrix: every piece on a line, what can be rearranged in
 * its cells (the type, the folder, the record it hangs off). A click
 * prepares a change; nothing is written until the changes are read again
 * and confirmed. Pure: the draft, what it amounts to, and what is sent.
 */
export interface MatrixRecord {
  type: "property" | "unit" | "lease" | "contact";
  id: string;
}

export const MATRIX_RECORD_TYPES = ["property", "unit", "lease", "contact"] as const;

export interface MatrixRow {
  id: string;
  name: string;
  klass: string;
  folderId: string | null;
  /** The record the piece hangs off, when it is one the matrix can rearrange. */
  related: MatrixRecord | null;
  /** Sealed: the type is covered by the seal. */
  typeLocked: boolean;
  /** Sealed, produced by the application, or a request's own piece: it stays where it hangs. */
  recordLocked: boolean;
}

export interface CellDraft {
  klass?: string;
  folderId?: string | null;
  related?: MatrixRecord | null;
}
export type Draft = Readonly<Record<string, CellDraft>>;
export type MatrixField = keyof CellDraft;

const sameRecord = (a: MatrixRecord | null, b: MatrixRecord | null): boolean => (a === null || b === null ? a === b : a.type === b.type && a.id === b.id);

/** Whether a cell of this row takes a change at all. */
export function cellLocked(row: MatrixRow, field: MatrixField): boolean {
  if (field === "klass") return row.typeLocked;
  if (field === "related") return row.recordLocked;
  return false;
}

/**
 * The draft with one cell set. A value equal to what the register holds
 * takes the cell out of the draft; a locked cell changes nothing.
 */
export function setCell(draft: Draft, row: MatrixRow, change: CellDraft): Draft {
  const next: CellDraft = { ...(draft[row.id] ?? {}) };
  if ("klass" in change && !cellLocked(row, "klass")) {
    if (change.klass === undefined || change.klass === row.klass) delete next.klass;
    else next.klass = change.klass;
  }
  if ("folderId" in change) {
    if (change.folderId === undefined || change.folderId === row.folderId) delete next.folderId;
    else next.folderId = change.folderId;
  }
  if ("related" in change && !cellLocked(row, "related")) {
    if (change.related === undefined || sameRecord(change.related, row.related)) delete next.related;
    else next.related = change.related;
  }
  const out: Record<string, CellDraft> = { ...draft };
  if (Object.keys(next).length === 0) delete out[row.id];
  else out[row.id] = next;
  return out;
}

/** The value a cell shows: the draft's when it has one, the register's otherwise. */
export function cellValue<F extends MatrixField>(draft: Draft, row: MatrixRow, field: F): CellDraft[F] {
  const d = draft[row.id];
  if (d && field in d) return d[field];
  return (field === "klass" ? row.klass : field === "folderId" ? row.folderId : row.related) as CellDraft[F];
}

export function cellChanged(draft: Draft, rowId: string, field: MatrixField): boolean {
  const d = draft[rowId];
  return Boolean(d && field in d);
}

export interface MatrixChange {
  id: string;
  name: string;
  field: MatrixField;
  from: string | MatrixRecord | null;
  to: string | MatrixRecord | null;
}

/** Every prepared change, in the order of the rows, a cell at a time. */
export function draftChanges(draft: Draft, rows: readonly MatrixRow[]): MatrixChange[] {
  const out: MatrixChange[] = [];
  for (const row of rows) {
    const d = draft[row.id];
    if (!d) continue;
    if ("klass" in d) out.push({ id: row.id, name: row.name, field: "klass", from: row.klass, to: d.klass ?? null });
    if ("folderId" in d) out.push({ id: row.id, name: row.name, field: "folderId", from: row.folderId, to: d.folderId ?? null });
    if ("related" in d) out.push({ id: row.id, name: row.name, field: "related", from: row.related, to: d.related ?? null });
  }
  return out;
}

export interface MatrixPatch {
  id: string;
  class?: string;
  folderId?: string | null;
  related?: MatrixRecord | null;
}

/** What is sent on confirmation: one entry per piece, only the cells that changed. */
export function draftPayload(draft: Draft): MatrixPatch[] {
  return Object.entries(draft).map(([id, d]) => {
    const patch: MatrixPatch = { id };
    if ("klass" in d && d.klass !== undefined) patch.class = d.klass;
    if ("folderId" in d) patch.folderId = d.folderId ?? null;
    if ("related" in d) patch.related = d.related ?? null;
    return patch;
  });
}

/** The draft without the pieces that were written. */
export function draftWithout(draft: Draft, ids: readonly string[]): Draft {
  const out: Record<string, CellDraft> = { ...draft };
  for (const id of ids) delete out[id];
  return out;
}

/** How many pieces one confirmation may carry. */
export const MATRIX_BATCH_MAX = 200;
