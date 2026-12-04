import "server-only";
import type { OrgContext } from "@/lib/gestion/api";
import { reclassDocument, type ArrangeableRecord, type HousekeepingFailure } from "@/lib/gestion/documents";
import { DOCUMENT_CLASSES, type DocumentClass } from "@/lib/gestion/documents-rules";
import { FOLDER_MAX, folderName, folderRefusal, type Folder, type FolderRefusal } from "@/lib/documents/folders";
import { MATRIX_BATCH_MAX, MATRIX_RECORD_TYPES } from "@/lib/documents/matrix";

/**
 * The folders of the active workspace's register (migration 0041), written
 * under the caller's token: the table's policies decide who may, the
 * database's guard holds the rules, and the same rules are checked here
 * first so a refusal can be said in words.
 */
export type FolderFailure = FolderRefusal | "not_found" | "forbidden" | "schema_outdated" | "storage_failed";

/** The HTTP status each refusal answers with. */
export const FOLDER_STATUS: Record<FolderFailure, number> = {
  name: 400,
  parent: 400,
  inside_itself: 400,
  too_deep: 400,
  too_many: 409,
  duplicate: 409,
  not_found: 404,
  forbidden: 403,
  schema_outdated: 503,
  storage_failed: 502,
};

const missing = (code?: string): boolean => code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204";

function failureOf(error: { code?: string; message?: string }, what: string): FolderFailure {
  if (missing(error.code)) return "schema_outdated";
  if (error.code === "23505") return "duplicate";
  if (error.code === "22023") return "too_deep";
  if (error.code === "42501") return "forbidden";
  console.error(`${what} failed:`, error.code, error.message);
  return "storage_failed";
}

export async function readFolders(ctx: OrgContext): Promise<Folder[] | { error: FolderFailure }> {
  const { data, error } = await ctx.g.from("document_folders").select("id,name,parent_id").eq("org_id", ctx.org.id).limit(FOLDER_MAX + 1);
  if (error) return { error: failureOf(error, "folder read") };
  return ((data as Array<Record<string, unknown>> | null) ?? []).map((f) => ({ id: String(f.id), name: String(f.name ?? ""), parentId: f.parent_id ? String(f.parent_id) : null }));
}

export async function createFolder(ctx: OrgContext, input: { name: string; parentId: string | null }): Promise<Folder | { error: FolderFailure }> {
  const folders = await readFolders(ctx);
  if ("error" in folders) return folders;
  const refusal = folderRefusal(folders, { id: null, name: input.name, parentId: input.parentId });
  if (refusal) return { error: refusal };
  const name = folderName(input.name);
  const { data, error } = await ctx.g.from("document_folders").insert({ org_id: ctx.org.id, parent_id: input.parentId, name, created_by: ctx.userId }).select("id").single();
  if (error || !data) return { error: failureOf(error ?? {}, "folder insert") };
  return { id: String((data as Record<string, unknown>).id), name, parentId: input.parentId };
}

/** A folder renamed, or put inside another (or back at the root). */
export async function changeFolder(ctx: OrgContext, id: string, input: { name?: string; parentId?: string | null }): Promise<Folder | { error: FolderFailure }> {
  const folders = await readFolders(ctx);
  if ("error" in folders) return folders;
  const folder = folders.find((f) => f.id === id);
  if (!folder) return { error: "not_found" };
  const next = { id, name: input.name ?? folder.name, parentId: input.parentId === undefined ? folder.parentId : input.parentId };
  const refusal = folderRefusal(folders, next);
  if (refusal) return { error: refusal };
  const name = folderName(next.name);
  const { data, error } = await ctx.g.from("document_folders").update({ name, parent_id: next.parentId }).eq("org_id", ctx.org.id).eq("id", id).select("id");
  if (error) return { error: failureOf(error, "folder update") };
  if (((data as unknown[] | null) ?? []).length === 0) return { error: "forbidden" };
  return { id, name, parentId: next.parentId };
}

/**
 * A folder taken out, with the folders inside it. No piece goes with it:
 * what it held stays in the register, filed in no folder.
 */
export async function removeFolder(ctx: OrgContext, id: string): Promise<{ removed: true } | { error: FolderFailure }> {
  const { data, error } = await ctx.g.from("document_folders").delete().eq("org_id", ctx.org.id).eq("id", id).select("id");
  if (error) return { error: failureOf(error, "folder removal") };
  if (((data as unknown[] | null) ?? []).length === 0) return { error: "not_found" };
  return { removed: true };
}

export interface ArrangePatch {
  id: string;
  klass?: DocumentClass;
  folderId?: string | null;
  related?: ArrangeableRecord | null;
}

/**
 * What a request's body names as changes, read strictly: at most
 * MATRIX_BATCH_MAX pieces, each once, each with at least one cell. Null
 * when the body is not that.
 */
export function parseArrangement(body: unknown): ArrangePatch[] | null {
  const list = (body as { changes?: unknown } | null)?.changes;
  if (!Array.isArray(list) || list.length === 0 || list.length > MATRIX_BATCH_MAX) return null;
  const seen = new Set<string>();
  const out: ArrangePatch[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id === "" || r.id.length > 64 || seen.has(r.id)) return null;
    seen.add(r.id);
    const patch: ArrangePatch = { id: r.id };
    if (r.class !== undefined) {
      if (typeof r.class !== "string" || !(DOCUMENT_CLASSES as readonly string[]).includes(r.class)) return null;
      patch.klass = r.class as DocumentClass;
    }
    if (r.folderId !== undefined) {
      if (r.folderId !== null && (typeof r.folderId !== "string" || r.folderId === "" || r.folderId.length > 64)) return null;
      patch.folderId = r.folderId as string | null;
    }
    if (r.related !== undefined) {
      if (r.related === null) patch.related = null;
      else {
        const rel = r.related as Record<string, unknown>;
        if (typeof rel !== "object" || typeof rel.type !== "string" || typeof rel.id !== "string" || rel.id === "" || rel.id.length > 64) return null;
        if (!(MATRIX_RECORD_TYPES as readonly string[]).includes(rel.type)) return null;
        patch.related = { type: rel.type as ArrangeableRecord["type"], id: rel.id };
      }
    }
    if (Object.keys(patch).length === 1) return null;
    out.push(patch);
  }
  return out;
}

/**
 * The confirmed changes, written a piece at a time under the caller's
 * token. One piece refused does not hold the others back: the answer names
 * what was written and what was not, and why.
 */
export async function arrangeDocuments(ctx: OrgContext, patches: readonly ArrangePatch[]): Promise<{ done: string[]; refused: Array<{ id: string; error: HousekeepingFailure }> }> {
  const done: string[] = [];
  const refused: Array<{ id: string; error: HousekeepingFailure }> = [];
  for (const patch of patches) {
    const result = await reclassDocument(ctx, patch.id, { klass: patch.klass, folderId: patch.folderId, related: patch.related });
    if ("error" in result) refused.push({ id: patch.id, error: result.error });
    else done.push(patch.id);
  }
  return { done, refused };
}
