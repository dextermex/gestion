import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Property photographs live in a private bucket, so what a row stores is a
 * path, never a URL. A link is always made with the caller's own token: the
 * signature is short-lived and the storage policy has already decided
 * whether this account may see the object at all. The manager's screens name
 * a photograph by the application's own address and let its route sign it
 * when it is shown (`photoHref`, `signPhoto`); the tenant's space, which
 * shows one home, signs its few paths in one batched call (`signMedia`).
 */

export const MEDIA_BUCKET = "gestion-media";

const TTL_SECONDS = 60 * 60;

/** path -> signed URL, for the paths this account is allowed to read. */
export async function signMedia(
  client: SupabaseClient,
  paths: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = [...new Set(paths.filter((p) => p && !p.startsWith("http")))];
  if (wanted.length === 0) return out;
  try {
    const { data, error } = await client.storage.from(MEDIA_BUCKET).createSignedUrls(wanted, TTL_SECONDS);
    if (error) {
      console.error("signing property media failed:", error.message);
      return out;
    }
    for (const row of data ?? []) {
      if (row.signedUrl && row.path) out.set(row.path, row.signedUrl);
    }
  } catch (e) {
    // A storage outage must not take the portfolio down: the cards fall back
    // to the drawn placeholder, which is a complete design in its own right.
    console.error("signing property media threw:", e);
  }
  return out;
}

/** The width of a card's render: enough for a phone's card at 2x, a fraction of an original. */
export const THUMB_WIDTH = 640;

/** A bucket path as the uploads write it: the workspace's id, then folders and a file name. Never a link, never a way up. */
const MEDIA_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/;
export function isMediaPath(path: string): boolean {
  return path.length <= 300 && MEDIA_PATH.test(path);
}

/** Where the application answers for a photograph: the route signs it when a screen actually shows it. */
export const PHOTO_ROUTE = "/api/media/photo";

/**
 * path -> the application's own address for that photograph, at card size or
 * whole. Nothing is asked of the storage here: a portfolio of several hundred
 * photographs used to cost as many requests on every screen, whether or not
 * a single card was looked at. The address is stable, so the browser keeps
 * what it already fetched.
 */
export function photoHref(path: string, card = false): string {
  return `${PHOTO_ROUTE}?p=${encodeURIComponent(path)}${card ? "&v=card" : ""}`;
}

/** paths -> their addresses in the application, for the paths that are bucket paths. */
export function photoHrefs(paths: string[], card = false): Map<string, string> {
  const out = new Map<string, string>();
  for (const path of paths) if (isMediaPath(path)) out.set(path, photoHref(path, card));
  return out;
}

/**
 * One photograph's signed link, whole or as a card-sized render, made with
 * the caller's own token: the storage policy decides whether this account
 * may see the object at all. Null when it may not, or when the storage does
 * not answer.
 */
export async function signPhoto(client: SupabaseClient, path: string, card: boolean, width = THUMB_WIDTH): Promise<string | null> {
  if (!isMediaPath(path)) return null;
  try {
    const bucket = client.storage.from(MEDIA_BUCKET);
    const { data, error } = card
      ? await bucket.createSignedUrl(path, TTL_SECONDS, { transform: { width, height: Math.round((width * 3) / 4), resize: "cover", quality: 75 } })
      : await bucket.createSignedUrl(path, TTL_SECONDS);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

/** How long a browser may reuse the answer of the photograph route: a little less than the signature lives. */
export const PHOTO_REUSE_SECONDS = TTL_SECONDS - 10 * 60;
