"use client";

/**
 * The trail: the pages this tab went through, in the order the browser's own
 * history holds them, so a sheet's "back" can return to the page the person
 * came from instead of always naming one fixed list.
 *
 * The browser keeps that history but shows a page nothing of it: not what is
 * under the current entry, not whether a move was a new entry or a change of
 * the one in place. So every entry carries a small key in its state, written
 * as the entry is made, and the trail keeps the keys in order. A new entry
 * (`pushState`) cuts the trail after the current key and adds one; a change
 * in place (`replaceState`) keeps the key; the back and forward buttons land
 * on an entry whose key says where in the trail it is. Nothing is inferred:
 * an entry the trail does not know starts a new trail, and "back" then falls
 * back to the list, exactly as it did before.
 *
 * What is kept is addresses, for this tab, until it closes. A page's title is
 * kept in memory only, never stored: it can name a tenant. It is noted once
 * the page is drawn (`notePageTitle`), so it is always that page's own.
 */

export interface TrailEntry {
  key: string;
  /** Path and query, as the address bar shows them. */
  url: string;
  /** The page's heading, read as the person left it. In memory only. */
  title?: string;
}

/** Where "back" leads from the page on screen, and how many entries down it is. */
export interface WayBack {
  url: string;
  steps: number;
  title: string | null;
}

const STORE = "morada_trail";
const STAMP = "__mrd";
const MAX = 60;

let entries: TrailEntry[] = [];
let pos = -1;
let installed = false;
let version = 0;
let telling = false;
/** Which install the wrappers belong to: one left behind by an earlier install passes calls through untouched. */
let generation = 0;
let uninstall: (() => void) | null = null;
const listeners = new Set<() => void>();

type HistoryFn = (data: unknown, unused: string, url?: string | URL | null) => void;

const here = (): string => window.location.pathname + window.location.search;
const pathOf = (url: string): string => url.split(/[?#]/)[0];

function keyOf(state: unknown): string | null {
  const v = state && typeof state === "object" ? (state as Record<string, unknown>)[STAMP] : null;
  return typeof v === "string" && v !== "" ? v : null;
}

function newKey(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function stamped(data: unknown, key: string): Record<string, unknown> {
  return { ...(data && typeof data === "object" ? (data as Record<string, unknown>) : {}), [STAMP]: key };
}

function save(): void {
  try {
    // Addresses and keys only: a title can name a person and stays in memory.
    window.sessionStorage.setItem(STORE, JSON.stringify({ pos, entries: entries.map((e) => ({ key: e.key, url: e.url })) }));
  } catch {
    /* a private window or a full store: the trail lives for this document only */
  }
}

function load(): { pos: number; entries: TrailEntry[] } | null {
  try {
    const raw = window.sessionStorage.getItem(STORE);
    if (!raw) return null;
    const v = JSON.parse(raw) as { pos?: unknown; entries?: unknown };
    if (!Array.isArray(v.entries)) return null;
    const list = v.entries
      .filter((e): e is { key: string; url: string } => Boolean(e) && typeof (e as TrailEntry).key === "string" && typeof (e as TrailEntry).url === "string")
      .map((e) => ({ key: e.key, url: e.url }));
    return { pos: typeof v.pos === "number" ? v.pos : -1, entries: list };
  } catch {
    return null;
  }
}

function changed(): void {
  version += 1;
  cached = undefined;
  save();
  // The router writes its entry while React is committing the page: the
  // readers are told once that is over, still before the screen is painted.
  if (telling) return;
  telling = true;
  queueMicrotask(() => {
    telling = false;
    for (const fn of listeners) fn();
  });
}

/**
 * Notes the heading of the page on screen as the name of the entry it
 * stands on. Called once that page has been drawn (the keeper calls it after
 * each change of route), never while one page is being swapped for another:
 * the name read is then always the page's own.
 */
export function notePageTitle(): void {
  if (!installed || pos < 0 || !entries[pos]) return;
  const h = document.querySelector("main h1");
  const text = h?.textContent?.replace(/\s+/g, " ").trim();
  if (text) entries[pos] = { ...entries[pos], title: text.slice(0, 80) };
}

/** Starts a trail at the entry on screen: nothing is known of what is under it. */
function startHere(replace: HistoryFn): void {
  const state = window.history.state as unknown;
  let key = keyOf(state);
  if (!key) {
    key = newKey();
    // An entry the app router does not own (a jump to an anchor) is left as the browser made it.
    if (state && typeof state === "object") replace(stamped(state, key), "");
  }
  entries = [{ key, url: here() }];
  pos = 0;
}

/**
 * Begins keeping the trail. Called once per document, from the space's
 * layout; a second call does nothing.
 */
export function installTrail(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const mine = ++generation;
  const h = window.history;
  const push = h.pushState.bind(h) as HistoryFn;
  const replace = h.replaceState.bind(h) as HistoryFn;

  // A reload, or a tab restored: the entry on screen still carries its key,
  // and this tab's stored trail says what is under it.
  const key = keyOf(h.state);
  const saved = load();
  const at = key && saved ? saved.entries.findIndex((e) => e.key === key) : -1;
  if (saved && at >= 0) {
    entries = saved.entries;
    pos = at;
    entries[pos] = { ...entries[pos], url: here() };
  } else {
    startHere(replace);
  }
  changed();

  h.pushState = function pushState(data: unknown, unused: string, url?: string | URL | null) {
    if (mine !== generation) return push(data, unused, url);
    const next = newKey();
    push(stamped(data, next), unused, url);
    entries = [...entries.slice(0, pos + 1), { key: next, url: here() }].slice(-MAX);
    pos = entries.length - 1;
    changed();
  };
  h.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    if (mine !== generation) return replace(data, unused, url);
    const current = entries[pos]?.key ?? newKey();
    replace(stamped(data, current), unused, url);
    if (entries[pos]) entries[pos] = { ...entries[pos], key: current, url: here() };
    else {
      entries = [{ key: current, url: here() }];
      pos = 0;
    }
    changed();
  };
  const onPop = (e: PopStateEvent) => {
    if (mine !== generation) return;
    const landed = keyOf(e.state) ?? keyOf(window.history.state);
    const i = landed ? entries.findIndex((x) => x.key === landed) : -1;
    if (i >= 0) {
      pos = i;
      entries[pos] = { ...entries[pos], url: here() };
    } else {
      startHere(replace);
    }
    changed();
  };
  // In the capture phase, so that the trail hears every move, the steps a closing sheet takes as well (src/lib/overlay-history.ts).
  window.addEventListener("popstate", onPop, { capture: true });
  const patchedPush = h.pushState;
  const patchedReplace = h.replaceState;
  uninstall = () => {
    window.removeEventListener("popstate", onPop, { capture: true });
    // Put back what was there only if nothing wrapped these since.
    if (h.pushState === patchedPush) h.pushState = push as History["pushState"];
    if (h.replaceState === patchedReplace) h.replaceState = replace as History["replaceState"];
  };
}

/** The wizards and flows a finished or abandoned visit must not be returned into. */
const FLOWS = ["/app/biens/nouveau", "/app/biens/locataire", "/app/biens/depart", "/app/biens/etat-des-lieux", "/app/banque/retour"];
const isFlow = (path: string): boolean => FLOWS.some((f) => path === f || path.startsWith(`${f}/`));
const inSpace = (path: string): boolean => path === "/app" || path.startsWith("/app/");

/** What the platform itself says is `steps` entries down, where it can say (the Navigation API); null where it cannot. */
function platformUrlAt(steps: number): string | null | undefined {
  const nav = (window as unknown as { navigation?: { currentEntry?: { index: number } | null; entries?: () => Array<{ url: string | null }> } }).navigation;
  const index = nav?.currentEntry?.index;
  if (!nav || typeof nav.entries !== "function" || typeof index !== "number" || index < 0) return undefined;
  const target = nav.entries()[index - steps];
  if (!target || !target.url) return null;
  try {
    const u = new URL(target.url);
    return u.origin === window.location.origin ? u.pathname + u.search : null;
  } catch {
    return null;
  }
}

function compute(): WayBack | null {
  if (!installed || pos <= 0) return null;
  const self = pathOf(entries[pos].url);
  for (let i = pos - 1; i >= 0; i--) {
    const path = pathOf(entries[i].url);
    // The same sheet on another of its tabs, or a step of the same wizard: not a page to go back to.
    if (path === self) continue;
    if (isFlow(path)) {
      // A wizard gone through on the way to this page: stepped over, never re-entered.
      if (!isFlow(self)) continue;
      // From one wizard, another (a property just created, then its first tenant) is never
      // where "back" leads: the wizard's own link decides, as it always did.
      return null;
    }
    // Another space (the tenant's), the door: the list is the safe way back.
    if (!inSpace(path)) return null;
    const steps = pos - i;
    // Where the browser can say what is under the page, it must agree; a doubt sends "back" to the list.
    const real = platformUrlAt(steps);
    if (real !== undefined && real !== entries[i].url) return null;
    return { url: entries[i].url, steps, title: entries[i].title ?? null };
  }
  return null;
}

let cached: WayBack | null | undefined;

/** The way back from the page on screen; null when the list is the way. Stable between changes. */
export function wayBack(): WayBack | null {
  if (cached === undefined) cached = compute();
  return cached;
}

export function subscribeTrail(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Goes back to the page the trail names. False when there is none: the caller follows its own link. */
export function goBack(): boolean {
  const way = wayBack();
  if (!way) return false;
  window.history.go(-way.steps);
  return true;
}

/** Signing out: the next account on this tab starts from nothing of the previous one. */
export function forgetTrail(): void {
  try {
    window.sessionStorage.removeItem(STORE);
  } catch {
    /* nothing stored */
  }
  if (installed) {
    entries = entries[pos] ? [{ key: entries[pos].key, url: entries[pos].url }] : [];
    pos = entries.length - 1;
    version += 1;
    cached = undefined;
    for (const fn of listeners) fn();
  }
}

/** For tests: the trail as it stands, and a clean slate. */
export function trailState(): { entries: readonly TrailEntry[]; pos: number; version: number } {
  return { entries, pos, version };
}
export function resetTrailForTests(): void {
  uninstall?.();
  uninstall = null;
  generation += 1;
  entries = [];
  pos = -1;
  installed = false;
  version = 0;
  telling = false;
  cached = undefined;
  listeners.clear();
}
