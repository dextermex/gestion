"use client";

import { useEffect, useRef } from "react";
import { onNavigationStart } from "@/lib/navigation-signal";

/**
 * A sheet, a dialog or a drawer laid over a page is a step of the browser's
 * history: the phone's back gesture and the browser's back button close it,
 * and the page under it stays as it was (same address, same scroll, nothing
 * fetched again). Without this, "back" left the page with the sheet still
 * open, and whatever was typed in it was lost.
 *
 * Each open layer stands on an entry of its own, at the address of the page,
 * marked in its state (`KEY`). The rules, all of them in this module:
 *
 * - Opening a layer adds its entry. Closing it from the screen (its button,
 *   Escape, a tap outside, a pull) takes the entry back off, so the next
 *   "back" leaves the page as it always did: no dead step.
 * - "Back" while layers are open closes the ones above the entry it lands
 *   on. The router is not told (the address did not change), nor are the
 *   page's own history keepers (a wizard's step, a conversation).
 * - A layer that gives way to another in the same moment (a menu's sheet to
 *   the editor it opens) hands its entry over: no step is added or lost.
 * - A page opened from a layer (a link in a sheet, a search result) takes the
 *   layer's entry: "back" from that page returns to the page under the layer.
 * - While an entry is being taken off, what the router writes waits for the
 *   browser to be back on the page's entry, then follows in order.
 * - While the router is opening a page (a link in a sheet, a search result,
 *   "Ouvrir le bail" once a lease is recorded), no entry is taken off: a step
 *   back then would lose the page being opened. The page takes the closed
 *   layer's entry when it arrives; if it never changes the address, the entry
 *   goes once the router is done (`src/lib/navigation-signal.ts`).
 * - An entry no open layer stands on (left by a reload, or by a page that went
 *   back before its layer was closed) is stepped over.
 *
 * Every write to the history goes through the wrappers installed here, so the
 * mark is only ever on an open layer's entry: a write in place keeps it, a new
 * entry never carries it.
 */

const KEY = "__mrdLayer";

interface Layer {
  token: string;
  close: () => void;
  /** Its entry is in the history, under the person or below. */
  inHistory: boolean;
  /** Closed on the screen (or by "back"): its entry is to go. */
  closed: boolean;
  /** The component still shows it. */
  shown: boolean;
}

type HistoryFn = (data: unknown, unused: string, url?: string | URL | null) => void;
type Waiting = { kind: "layer"; layer: Layer } | { kind: "push" | "replace"; data: unknown; unused: string; url?: string | URL | null };

let stack: Layer[] = [];
let pendingPops = 0;
let waiting: Waiting[] = [];
let installed = false;
let generation = 0;
let push: HistoryFn = () => undefined;
let replace: HistoryFn = () => undefined;
let lastHref = "";
let lastIndex: number | null = null;
let settling = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let uninstall: (() => void) | null = null;
/** The page the router is opening, while it is on its way. */
let opening: { target: string; timer: ReturnType<typeof setTimeout> } | null = null;

/** How long a page the router opens may take before a closed layer's entry is taken off anyway. */
const NAVIGATION_TIMEOUT_MS = 8000;

/** How long a "back" of ours may take before what waits on it goes ahead anyway. */
const POP_TIMEOUT_MS = 1500;

const markerOf = (state: unknown): string | null => {
  const v = state && typeof state === "object" ? (state as Record<string, unknown>)[KEY] : null;
  return typeof v === "string" && v !== "" ? v : null;
};

function withMarker(data: unknown, token: string): Record<string, unknown> {
  return { ...(data && typeof data === "object" ? (data as Record<string, unknown>) : {}), [KEY]: token };
}

function withoutMarker(data: unknown): unknown {
  if (!data || typeof data !== "object" || !(KEY in (data as Record<string, unknown>))) return data;
  const copy = { ...(data as Record<string, unknown>) };
  delete copy[KEY];
  return copy;
}

const newToken = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** The open layer whose entry the browser is on, if any. */
function currentLayer(): Layer | undefined {
  const m = markerOf(window.history.state);
  return m ? stack.find((l) => l.token === m && l.inHistory) : undefined;
}

/** The entry's place in the tab's history, where the platform says it (the Navigation API). */
function entryIndex(): number | null {
  const nav = (window as unknown as { navigation?: { currentEntry?: { index: number } | null } }).navigation;
  const i = nav?.currentEntry?.index;
  return typeof i === "number" && i >= 0 ? i : null;
}

function noteWhere(): void {
  lastHref = window.location.href;
  lastIndex = entryIndex();
}

function arm(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    if (pendingPops === 0) return;
    // The browser never said it moved: nothing waits for it any longer.
    pendingPops = 0;
    resume();
  }, POP_TIMEOUT_MS);
}

/** Steps back over `n` entries of ours; the router and the page never hear of it. */
function popOurs(n: number): void {
  pendingPops += 1;
  arm();
  window.history.go(-n);
}

function pushLayer(layer: Layer): void {
  if (!layer.shown) return;
  push(withMarker(window.history.state, layer.token), "");
  layer.inHistory = true;
  noteWhere();
}

const pathAndQuery = (href: string): string => {
  const u = new URL(href, window.location.href);
  return u.pathname + u.search;
};

function navigationStarted(href: string, kind: string): void {
  // The browser's own back and forward are not a page being opened.
  if (kind === "traverse") return;
  if (opening) clearTimeout(opening.timer);
  opening = { target: pathAndQuery(href), timer: setTimeout(navigationEnded, NAVIGATION_TIMEOUT_MS) };
}

function navigationEnded(): void {
  if (!opening) return;
  clearTimeout(opening.timer);
  opening = null;
  settle();
}

/** The router wrote the page it was opening: it has arrived. */
function noteArrival(): void {
  if (opening && pathAndQuery(window.location.href) === opening.target) navigationEnded();
}

/** The closed layers at the top of the stack lose their entries, in one move. */
function settle(): void {
  // Not while a step back is under way, nor while the router is opening a page.
  if (pendingPops > 0 || opening) return;
  let n = 0;
  let topToken: string | null = null;
  while (stack.length > 0 && stack[stack.length - 1].closed) {
    const layer = stack.pop()!;
    if (layer.inHistory) {
      if (topToken === null) topToken = layer.token;
      n += 1;
    }
    layer.inHistory = false;
  }
  // Only from the entry of the layer just closed: anything else is a page the person is on.
  if (n > 0 && topToken !== null && markerOf(window.history.state) === topToken) popOurs(n);
}

function scheduleSettle(): void {
  if (settling) return;
  settling = true;
  queueMicrotask(() => {
    settling = false;
    settle();
  });
}

/** Once the browser is back on the page's entry: what waited goes ahead, in order. */
function resume(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const todo = waiting;
  waiting = [];
  for (const w of todo) {
    if (pendingPops > 0) {
      waiting.push(w);
      continue;
    }
    if (w.kind === "layer") {
      if (w.layer.shown && !w.layer.closed) pushLayer(w.layer);
    } else if (w.kind === "push") onPush(w.data, w.unused, w.url);
    else onReplace(w.data, w.unused, w.url);
  }
  settle();
}

function onPush(data: unknown, unused: string, url?: string | URL | null): void {
  if (pendingPops > 0) {
    waiting.push({ kind: "push", data, unused, url });
    return;
  }
  const clean = withoutMarker(data);
  const layer = currentLayer();
  const target = url == null ? null : new URL(String(url), window.location.href).href;
  if (layer && target !== null && target !== window.location.href) {
    // A page opened from a layer stands in the layer's place: "back" from it returns to the page under the layer.
    for (const l of stack.slice(stack.indexOf(layer))) l.inHistory = false;
    replace(clean, unused, url);
  } else {
    push(clean, unused, url);
  }
  noteWhere();
  noteArrival();
}

function onReplace(data: unknown, unused: string, url?: string | URL | null): void {
  if (pendingPops > 0) {
    waiting.push({ kind: "replace", data, unused, url });
    return;
  }
  const layer = currentLayer();
  // The router rewrites its entry after a refresh without what it did not write: the mark stays on an open layer's entry.
  replace(layer ? withMarker(data, layer.token) : withoutMarker(data), unused, url);
  noteWhere();
  noteArrival();
}

function onPop(e: PopStateEvent): void {
  const href = window.location.href;
  const index = entryIndex();
  if (pendingPops > 0) {
    // One of ours: the page is where it was, nobody else is told.
    pendingPops -= 1;
    e.stopImmediatePropagation();
    noteWhere();
    if (pendingPops === 0) resume();
    return;
  }
  const marker = markerOf(window.history.state);
  if (stack.length === 0 && marker === null) {
    noteWhere();
    return;
  }
  const at = marker ? stack.findIndex((l) => l.token === marker && l.inHistory) : -1;
  const left = stack.slice(at + 1);
  stack = stack.slice(0, at + 1);
  const samePage = href === lastHref;
  const forward = index !== null && lastIndex !== null && index > lastIndex;
  noteWhere();
  for (const layer of left.reverse()) {
    layer.inHistory = false;
    if (layer.closed) continue;
    layer.closed = true;
    layer.close();
    // A layer that would not close (a form that holds its sheet) gets its entry back once it has had its say.
    setTimeout(() => {
      if (layer.shown) {
        layer.closed = false;
        stack.push(layer);
        if (pendingPops > 0) waiting.push({ kind: "layer", layer });
        else pushLayer(layer);
      }
    }, 0);
  }
  // The page under the layers did not change: the router and the page's own keepers have nothing to do.
  if (samePage) e.stopImmediatePropagation();
  if (marker !== null && at === -1 && !forward) {
    // An entry no open layer stands on: stepped over, to the page's own entry.
    popOurs(1);
    return;
  }
  settle();
}

/**
 * Takes over the history's writes and the back button for layers. Once per
 * document; the space's layout calls it as it starts (so an entry left by a
 * reload is stepped over), a layer calls it as it opens otherwise.
 */
export function installOverlayHistory(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const mine = ++generation;
  const h = window.history;
  const nativePush = h.pushState.bind(h) as HistoryFn;
  const nativeReplace = h.replaceState.bind(h) as HistoryFn;
  push = nativePush;
  replace = nativeReplace;
  noteWhere();
  h.pushState = function pushState(data: unknown, unused: string, url?: string | URL | null) {
    if (mine !== generation) return nativePush(data, unused, url);
    onPush(data, unused, url);
  };
  h.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    if (mine !== generation) return nativeReplace(data, unused, url);
    onReplace(data, unused, url);
  };
  const listener = (e: PopStateEvent) => {
    if (mine === generation) onPop(e);
  };
  // Before the router's own listener, so that a step of ours never reaches it.
  window.addEventListener("popstate", listener, { capture: true });
  const stopListening = onNavigationStart((href, kind) => {
    if (mine === generation) navigationStarted(href, kind);
  });
  const patchedPush = h.pushState;
  const patchedReplace = h.replaceState;
  uninstall = () => {
    window.removeEventListener("popstate", listener, { capture: true });
    stopListening();
    if (h.pushState === patchedPush) h.pushState = nativePush as History["pushState"];
    if (h.replaceState === patchedReplace) h.replaceState = nativeReplace as History["replaceState"];
  };
}

function register(close: () => void): Layer {
  installOverlayHistory();
  const layer: Layer = { token: newToken(), close, inHistory: false, closed: false, shown: true };
  const top = stack[stack.length - 1];
  if (top && top.closed && top.inHistory && pendingPops === 0 && markerOf(window.history.state) === top.token) {
    // The layer closed in this same moment hands its entry over.
    top.inHistory = false;
    stack[stack.length - 1] = layer;
    replace(withMarker(window.history.state, layer.token), "");
    layer.inHistory = true;
    noteWhere();
    return layer;
  }
  stack.push(layer);
  if (pendingPops > 0) waiting.push({ kind: "layer", layer });
  else pushLayer(layer);
  return layer;
}

function release(layer: Layer): void {
  layer.shown = false;
  if (layer.closed && !layer.inHistory) {
    stack = stack.filter((l) => l !== layer);
    return;
  }
  layer.closed = true;
  if (!layer.inHistory) {
    // Never written (it waited on a "back" of ours), or its entry was taken by a page.
    stack = stack.filter((l) => l !== layer);
    waiting = waiting.filter((w) => !(w.kind === "layer" && w.layer === layer));
    return;
  }
  scheduleSettle();
}

/**
 * Makes an open layer a step of the history: "back" calls `onClose`, and
 * closing it otherwise removes its step. `open` is whether it shows now;
 * `onClose` may be a new function on every render.
 */
export function useOverlayHistory(open: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const layer = register(() => close.current());
    return () => release(layer);
  }, [open]);
}

/** For tests: the layers as they stand, and a clean slate. */
export function overlayState(): { layers: number; pendingPops: number; waiting: number } {
  return { layers: stack.length, pendingPops, waiting: waiting.length };
}
export function resetOverlayHistoryForTests(): void {
  uninstall?.();
  uninstall = null;
  generation += 1;
  stack = [];
  pendingPops = 0;
  waiting = [];
  installed = false;
  settling = false;
  if (timer) clearTimeout(timer);
  timer = null;
  lastHref = "";
  lastIndex = null;
  if (opening) clearTimeout(opening.timer);
  opening = null;
}
