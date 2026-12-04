import { fold } from "@/lib/fold";
import type { SearchHit } from "@/lib/demo/search";

/**
 * The palette's matching, apart from the corpus it matches: this file reaches
 * the browser, the corpus is built on the server (`@/lib/demo/search`).
 */
/** How many results the palette shows, and how many of one kind while other kinds also match. */
export const SEARCH_LIMIT = 24;
const TYPE_ORDER: readonly SearchHit["type"][] = ["property", "lease", "tenant", "contact", "unit"];

/**
 * What a typed text finds. Every word must be somewhere in the entry, in any
 * order ("3b beaulieu" finds "Apt 3B · Résidence Beaulieu"), without case or
 * accent. An entry whose name starts with what was typed comes before one
 * that merely contains it, and no kind fills the list alone: a common word
 * that matches three hundred lots still leaves room for the lease and the
 * person who match it too.
 */
export function searchHits(q: string, index: readonly SearchHit[], limit: number = SEARCH_LIMIT): SearchHit[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (words.join("").length < 2) return [];
  const scored: Array<{ hit: SearchHit; score: number; order: number }> = [];
  index.forEach((hit, order) => {
    for (const w of words) if (!hit.hay.includes(w)) return;
    const label = fold(hit.label);
    const first = words[0];
    const score = label.startsWith(first) ? 0 : words.every((w) => label.split(/[\s·,.'()/-]+/).some((part) => part.startsWith(w))) ? 1 : words.every((w) => label.includes(w)) ? 2 : 3;
    scored.push({ hit, score, order });
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  const kinds = new Set(scored.map((s) => s.hit.type));
  const share = Math.max(1, Math.ceil(limit / Math.max(1, kinds.size)));
  const taken: typeof scored = [];
  const left: typeof scored = [];
  const perKind = new Map<SearchHit["type"], number>();
  for (const s of scored) {
    const n = perKind.get(s.hit.type) ?? 0;
    if (n < share) {
      taken.push(s);
      perKind.set(s.hit.type, n + 1);
    } else left.push(s);
  }
  const all = [...taken, ...left].slice(0, limit);
  return all
    .sort((a, b) => TYPE_ORDER.indexOf(a.hit.type) - TYPE_ORDER.indexOf(b.hit.type) || a.score - b.score || a.order - b.order)
    .map((s) => s.hit);
}
