import { fold } from "@/lib/fold";
import { pageInfo, type PageInfo, type PageRequest } from "@/lib/demo/scope";

/**
 * What a list needs once a portfolio no longer fits on a screen: the words of
 * a search, a page of rows, an address that keeps every choice. Pure, so the
 * pages and their tests read the same code; nothing here knows a table.
 */

/** The words of a search box, as lists match them: folded (no case, no accent), at most six. */
export function queryWords(q: string | undefined | null): string[] {
  if (!q) return [];
  return fold(q)
    .split(/[\s,;]+/)
    .map((w) => w.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 6);
}

/** Every word is somewhere in the text. `hay` is already folded (`fold()`), once per row. */
export function matchesAll(hay: string, words: readonly string[]): boolean {
  for (const w of words) if (!hay.includes(w)) return false;
  return true;
}

/**
 * One page of a list held whole. A page past the end (a filter narrowed the
 * list while the address still said page 4) becomes the last one, so the
 * person never lands on an empty page of a list that has rows.
 */
export function paginate<T>(rows: readonly T[], req: PageRequest): { rows: T[]; paging: PageInfo } {
  const info = pageInfo(req, rows.length);
  const page = Math.min(info.page, info.pages);
  const from = (page - 1) * info.size;
  return { rows: rows.slice(from, from + info.size), paging: { ...info, page } };
}

/** An address with its choices: empty ones are left out, so the plain list keeps its plain address. */
export function addressOf(base: string, params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    q.set(key, String(value));
  }
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

/** A sort the address may name: anything else is the list's own order. */
export function sortOf<K extends string>(value: string | undefined, allowed: readonly K[], fallback: K): K {
  return (allowed as readonly string[]).includes(value ?? "") ? (value as K) : fallback;
}

/** Names and labels in the order a person expects: "Apt 2" before "Apt 10", accents beside their letters. */
export function byLabel(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** A list shorter than this needs no search box and no order: every row is already on the screen. */
export const TOOLS_FROM = 8;
/** Photograph cards to a page (Biens): two dozen fill a screen several times over and load at once. */
export const CARDS_PAGE = 24;
