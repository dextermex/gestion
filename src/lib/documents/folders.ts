/**
 * The folders a desk makes in its register, beside the shelves the classes
 * give it. A folder has a name and may sit inside another, four levels at
 * most; a piece is filed in one folder at a time, or in none. Pure: the
 * routes, the database's own guard (migration 0041) and the screens agree
 * on these rules.
 */
export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
}

export const FOLDER_DEPTH = 4;
export const FOLDER_NAME_MAX = 80;
/** What a workspace may hold: a list a person can still read. */
export const FOLDER_MAX = 400;

/** A folder's name as the register keeps it: one line, trimmed, bounded; empty when nothing is left. */
export function folderName(raw: string): string {
  return raw.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, FOLDER_NAME_MAX);
}

/** Two names a person could not tell apart. */
export function sameFolderName(a: string, b: string): boolean {
  return folderName(a).toLocaleLowerCase() === folderName(b).toLocaleLowerCase();
}

export interface FolderLine extends Folder {
  /** 1 for a folder at the root. */
  depth: number;
  /** The names from the root down to this folder. */
  path: string[];
}

/**
 * The folders in reading order: each one followed by what it holds, names
 * sorted as a person sorts them. A folder whose parent is missing (a row
 * the reader may not see) is read at the root, never dropped.
 */
export function folderLines(folders: readonly Folder[], locale = "fr"): FolderLine[] {
  const ids = new Set(folders.map((f) => f.id));
  const children = new Map<string | null, Folder[]>();
  for (const f of folders) {
    const key = f.parentId && ids.has(f.parentId) && f.parentId !== f.id ? f.parentId : null;
    children.set(key, [...(children.get(key) ?? []), f]);
  }
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const out: FolderLine[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number, path: string[]) => {
    for (const f of [...(children.get(parent) ?? [])].sort((a, b) => collator.compare(a.name, b.name))) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      const line = { ...f, depth, path: [...path, f.name] };
      out.push(line);
      walk(f.id, depth + 1, line.path);
    }
  };
  walk(null, 1, []);
  // A loop in the data (which the database refuses) would leave folders unread: they are read at the root.
  for (const f of folders) if (!seen.has(f.id)) out.push({ ...f, depth: 1, path: [f.name] });
  return out;
}

/** A folder and everything inside it. */
export function folderWithin(folders: readonly Folder[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

/** How many levels a folder carries below and including itself. */
function heightOf(folders: readonly Folder[], id: string): number {
  const kids = folders.filter((f) => f.parentId === id && f.id !== id);
  return 1 + kids.reduce((max, k) => Math.max(max, heightOf(folders, k.id)), 0);
}

function depthOf(folders: readonly Folder[], id: string | null): number {
  let depth = 0;
  let at = id;
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    seen.add(at);
    depth += 1;
    at = folders.find((f) => f.id === at)?.parentId ?? null;
  }
  return depth;
}

export type FolderRefusal = "name" | "duplicate" | "parent" | "inside_itself" | "too_deep" | "too_many";

/**
 * Whether a folder may be made, renamed or moved as asked. `id` is null for
 * a new folder. Answers the first rule broken, or null.
 */
export function folderRefusal(folders: readonly Folder[], input: { id: string | null; name: string; parentId: string | null }): FolderRefusal | null {
  const name = folderName(input.name);
  if (!name) return "name";
  if (input.id === null && folders.length >= FOLDER_MAX) return "too_many";
  if (input.parentId !== null && !folders.some((f) => f.id === input.parentId)) return "parent";
  if (input.id !== null && input.parentId !== null && folderWithin(folders, input.id).has(input.parentId)) return "inside_itself";
  const height = input.id === null ? 1 : heightOf(folders, input.id);
  if (depthOf(folders, input.parentId) + height > FOLDER_DEPTH) return "too_deep";
  if (folders.some((f) => f.id !== input.id && (f.parentId ?? null) === input.parentId && sameFolderName(f.name, name))) return "duplicate";
  return null;
}

/**
 * How many pieces each folder holds, its own and those of the folders
 * inside it, from the count of pieces filed directly in each.
 */
export function folderTotals(folders: readonly Folder[], direct: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of folders) {
    let total = 0;
    for (const id of folderWithin(folders, f.id)) total += direct[id] ?? 0;
    out[f.id] = total;
  }
  return out;
}
