/**
 * A person's own menu: the order of its entries and the ones they hid.
 *
 * Kept on the account (`morada_web.nav` in the account's metadata), so the
 * menu is the same on every device. It is personalisation, never a
 * permission: a hidden page still opens by its address and from the
 * palette, and what a person may see is decided elsewhere, by the database.
 *
 * The menu is made of groups (a heading and its entries). An entry moves
 * inside its group and never leaves it; the overview stays first; a few
 * entries can never be hidden, the settings among them, or a menu could be
 * emptied with no way back.
 */
export interface NavPrefs {
  /** Top-level addresses, in the order the person chose. An address not listed keeps its place after them. */
  order: string[];
  /** Top-level addresses the person hid. */
  hidden: string[];
}

export const EMPTY_NAV_PREFS: NavPrefs = { order: [], hidden: [] };

/** Entries that are always shown: the overview, the rent, the properties and the way back to this choice. */
export const NAV_ALWAYS: readonly string[] = ["/app", "/app/loyers", "/app/biens", "/app/reglages"];

const ADDRESS = /^\/app(\/[a-z0-9-]{1,40})?$/;
const MAX_ENTRIES = 40;

function addresses(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x === "string" && ADDRESS.test(x) && !out.includes(x)) out.push(x);
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

/** What was stored, read defensively: anything that is not a list of menu addresses is dropped. */
export function parseNavPrefs(raw: unknown): NavPrefs {
  if (raw === null || typeof raw !== "object") return EMPTY_NAV_PREFS;
  const r = raw as Record<string, unknown>;
  return { order: addresses(r.order), hidden: addresses(r.hidden).filter((h) => !NAV_ALWAYS.includes(h)) };
}

/** The account's metadata key the web application keeps its own preferences under. */
export const WEB_PREFS_KEY = "morada_web";

/** The menu stored on an account, from its metadata; the designed menu when nothing valid is there. */
export function storedNavPrefs(metadata: Record<string, unknown> | null | undefined): NavPrefs {
  const web = metadata?.[WEB_PREFS_KEY];
  if (web === null || typeof web !== "object") return EMPTY_NAV_PREFS;
  return parseNavPrefs((web as Record<string, unknown>).nav);
}

export function navPrefsEmpty(prefs: NavPrefs): boolean {
  return prefs.order.length === 0 && prefs.hidden.length === 0;
}

interface Entry {
  href: string;
  section?: string;
}

export interface NavGroup<T extends Entry> {
  /** The heading of the run; undefined for the overview, which stands alone above the groups. */
  heading: string | undefined;
  items: T[];
}

/** The menu as its groups: each entry that carries a heading opens one; the overview is a group of its own. */
export function navGroups<T extends Entry>(items: readonly T[]): NavGroup<T>[] {
  const groups: NavGroup<T>[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (!last || item.section !== undefined || last.heading === undefined) groups.push({ heading: item.section, items: [item] });
    else last.items.push(item);
  }
  return groups;
}

/** The entries of one group in the person's order: the ones they placed first, the others after, as they were. */
export function orderGroup<T extends Entry>(items: readonly T[], order: readonly string[]): T[] {
  const rank = (item: T, index: number) => {
    const at = order.indexOf(item.href);
    return at === -1 ? order.length + index : at;
  };
  return items
    .map((item, index) => ({ item, key: rank(item, index) }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.item);
}

/**
 * The menu a person sees: each group in their order, without what they hid,
 * its heading carried by whichever entry now comes first. A group left with
 * nothing disappears with its heading.
 */
export function applyNavPrefs<T extends Entry>(items: readonly T[], prefs: NavPrefs | null | undefined): T[] {
  if (!prefs || navPrefsEmpty(prefs)) return [...items];
  const out: T[] = [];
  for (const group of navGroups(items)) {
    const shown = orderGroup(group.items, prefs.order).filter((i) => NAV_ALWAYS.includes(i.href) || !prefs.hidden.includes(i.href));
    shown.forEach((item, index) => {
      const { section: _dropped, ...rest } = item;
      void _dropped;
      out.push((index === 0 && group.heading !== undefined ? { ...rest, section: group.heading } : rest) as T);
    });
  }
  return out;
}

/** The order to store after an entry moved one place up or down inside its group. */
export function moveInGroup(group: readonly string[], href: string, by: -1 | 1): string[] {
  const at = group.indexOf(href);
  const to = at + by;
  if (at === -1 || to < 0 || to >= group.length) return [...group];
  const next = [...group];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

/** One entry dropped on another of its group: it takes that place, the rest keep their order. */
export function placeInGroup(group: readonly string[], href: string, onto: string): string[] {
  const from = group.indexOf(href);
  const to = group.indexOf(onto);
  if (from === -1 || to === -1 || from === to) return [...group];
  const next = group.filter((h) => h !== href);
  next.splice(to, 0, href);
  return next;
}
