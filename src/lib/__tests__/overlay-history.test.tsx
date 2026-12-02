// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installOverlayHistory, overlayState, resetOverlayHistoryForTests, useOverlayHistory } from "@/lib/overlay-history";
import { noteNavigationStart } from "@/lib/navigation-signal";

/**
 * A sheet, a dialog or a drawer is a step of the browser's history: "back"
 * closes it and leaves the page as it was; closing it on the screen takes
 * its step off, so the next "back" leaves the page with no dead step; a page
 * opened from it takes its step; what the router writes meanwhile keeps the
 * order the browser needs.
 */
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "__mrdLayer";
let host: HTMLDivElement;
let root: Root;
const marker = () => (window.history.state as Record<string, unknown> | null)?.[KEY] ?? null;
/** Lets the browser finish a move through the history (jsdom moves on a later task). */
const settle = () => act(async () => {
  await new Promise((r) => setTimeout(r, 30));
});

function Layer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useOverlayHistory(open, onClose);
  return createElement("p", { "data-open": String(open) });
}

type Api = { open: (which: "a" | "b", v: boolean) => void; state: { a: boolean; b: boolean } };
let api: Api;
const closed: string[] = [];
let holdB = false;

function Page() {
  const [state, setState] = useState({ a: false, b: false });
  api = { open: (which, v) => setState((s) => ({ ...s, [which]: v })), state };
  return createElement(
    "div",
    null,
    createElement(Layer, { open: state.a, onClose: () => { closed.push("a"); setState((s) => ({ ...s, a: false })); } }),
    createElement(Layer, { open: state.b, onClose: () => { closed.push("b"); if (!holdB) setState((s) => ({ ...s, b: false })); } }),
  );
}

beforeEach(async () => {
  closed.length = 0;
  holdB = false;
  resetOverlayHistoryForTests();
  window.history.replaceState({ page: 1 }, "", "/app/biens/p-1");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Page)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  await settle();
  resetOverlayHistoryForTests();
  vi.restoreAllMocks();
});

describe("a layer as a step of the history", () => {
  it("adds one step at the page's address when it opens, and takes it off when closed on the screen", async () => {
    const push = vi.spyOn(window.history, "pushState");
    await act(async () => api.open("a", true));
    expect(push).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe("/app/biens/p-1");
    expect(marker()).not.toBeNull();
    // What the page kept in its entry is still there.
    expect((window.history.state as { page: number }).page).toBe(1);
    await act(async () => api.open("a", false));
    await settle();
    expect(marker()).toBeNull();
    expect((window.history.state as { page: number }).page).toBe(1);
    expect(overlayState()).toEqual({ layers: 0, pendingPops: 0, waiting: 0 });
    expect(closed).toEqual([]);
  });

  it("closes on back, and nobody else hears of that step: the page and the router stay as they are", async () => {
    await act(async () => api.open("a", true));
    const heard = vi.fn();
    window.addEventListener("popstate", heard);
    await act(async () => window.history.back());
    await settle();
    window.removeEventListener("popstate", heard);
    expect(closed).toEqual(["a"]);
    expect(api.state.a).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    expect(marker()).toBeNull();
    expect(window.location.pathname).toBe("/app/biens/p-1");
    expect(overlayState().layers).toBe(0);
  });

  it("closes only the top one of two, then the other", async () => {
    await act(async () => api.open("a", true));
    await act(async () => api.open("b", true));
    await act(async () => window.history.back());
    await settle();
    expect(closed).toEqual(["b"]);
    expect(api.state).toEqual({ a: true, b: false });
    await act(async () => window.history.back());
    await settle();
    expect(closed).toEqual(["b", "a"]);
    expect(marker()).toBeNull();
  });

  it("hands its step to the layer that replaces it in the same moment (a menu giving way to its editor)", async () => {
    await act(async () => api.open("a", true));
    const withA = window.history.length;
    const go = vi.spyOn(window.history, "go");
    await act(async () => {
      api.open("a", false);
      api.open("b", true);
    });
    await settle();
    expect(go).not.toHaveBeenCalled();
    expect(window.history.length).toBe(withA);
    expect(marker()).not.toBeNull();
    await act(async () => window.history.back());
    await settle();
    expect(closed).toEqual(["b"]);
    expect(marker()).toBeNull();
  });

  it("lets a page opened from a layer take its step: back from that page returns to the page under the layer", async () => {
    await act(async () => api.open("a", true));
    const length = window.history.length;
    // The router opens a record from a link in the sheet.
    await act(async () => window.history.pushState({ page: 2 }, "", "/app/baux/l-1"));
    expect(window.history.length).toBe(length);
    expect(marker()).toBeNull();
    // The sheet goes with the page it was on: nothing to take back.
    const go = vi.spyOn(window.history, "go");
    await act(async () => api.open("a", false));
    await settle();
    expect(go).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/app/baux/l-1");
    await act(async () => window.history.back());
    await settle();
    expect(window.location.pathname).toBe("/app/biens/p-1");
  });

  it("keeps the mark when the router rewrites its entry in place, and never puts it on a new entry", async () => {
    await act(async () => api.open("a", true));
    const token = marker();
    // A refresh: the router rewrites the entry with only what it keeps.
    await act(async () => window.history.replaceState({ page: 1, refreshed: true }, "", window.location.href));
    expect(marker()).toBe(token);
    await act(async () => window.history.back());
    await settle();
    expect(closed).toEqual(["a"]);
    // A step a page pushes from a copy of an entry carrying the mark (a wizard does that) comes without it.
    await act(async () => api.open("a", true));
    const copy = window.history.state;
    await act(async () => api.open("a", false));
    await settle();
    await act(async () => window.history.pushState(copy, "", "/app/biens/p-1?etape=2"));
    expect(marker()).toBeNull();
  });

  it("holds what the router writes while its step is being taken off, then writes it in order", async () => {
    await act(async () => api.open("a", true));
    // The browser takes its time to step back: the router writes before it has.
    const realGo = window.history.go.bind(window.history);
    let land: () => void = () => undefined;
    vi.spyOn(window.history, "go").mockImplementation((n?: number) => {
      land = () => realGo(n);
    });
    // Closed from the palette as a search result opens.
    await act(async () => api.open("a", false));
    expect(overlayState().pendingPops).toBe(1);
    await act(async () => window.history.pushState({ page: 3 }, "", "/app/contacts/c-1"));
    expect(overlayState().waiting).toBe(1);
    expect(window.location.pathname).toBe("/app/biens/p-1");
    land();
    await settle();
    expect(window.location.pathname).toBe("/app/contacts/c-1");
    expect(overlayState()).toEqual({ layers: 0, pendingPops: 0, waiting: 0 });
    vi.restoreAllMocks();
    await act(async () => window.history.back());
    await settle();
    // No dead step: one back returns to the page the search was opened on.
    expect(window.location.pathname).toBe("/app/biens/p-1");
    expect(marker()).toBeNull();
  });

  it("takes no step back while the router opens a page from a closing sheet: the page takes the sheet's entry", async () => {
    await act(async () => api.open("a", true));
    const length = window.history.length;
    const go = vi.spyOn(window.history, "go");
    // A link in the sheet: the sheet closes on the tap, the router starts opening the page.
    await act(async () => {
      noteNavigationStart("/app/contacts", "push");
      api.open("a", false);
    });
    await settle();
    expect(go).not.toHaveBeenCalled();
    // The page arrives: it takes the sheet's entry, nothing is lost and no step is left behind.
    await act(async () => window.history.pushState({ page: 4 }, "", "/app/contacts"));
    await settle();
    expect(go).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/app/contacts");
    expect(window.history.length).toBe(length);
    expect(overlayState()).toEqual({ layers: 0, pendingPops: 0, waiting: 0 });
    vi.restoreAllMocks();
    await act(async () => window.history.back());
    await settle();
    expect(window.location.pathname).toBe("/app/biens/p-1");
  });

  it("takes the step off once the router is done, when the page it opened is the one on the screen", async () => {
    await act(async () => api.open("a", true));
    const go = vi.spyOn(window.history, "go");
    await act(async () => {
      noteNavigationStart("/app/biens/p-1", "push");
      api.open("a", false);
    });
    await settle();
    expect(go).not.toHaveBeenCalled();
    // The router writes the same address in place: it has arrived, and the closed sheet's entry goes.
    await act(async () => window.history.replaceState({ page: 1, again: true }, "", "/app/biens/p-1"));
    await settle();
    expect(go).toHaveBeenCalledWith(-1);
    expect(marker()).toBeNull();
  });

  it("gives its step back to a layer that would not close", async () => {
    holdB = true;
    await act(async () => api.open("b", true));
    await act(async () => window.history.back());
    await settle();
    expect(closed).toEqual(["b"]);
    expect(api.state.b).toBe(true);
    expect(marker()).not.toBeNull();
    holdB = false;
    await act(async () => window.history.back());
    await settle();
    expect(api.state.b).toBe(false);
    expect(marker()).toBeNull();
  });

  it("steps over an entry no open layer stands on (left by a reload)", async () => {
    // The page starts again on a layer's entry: nothing is open, the entries stay.
    resetOverlayHistoryForTests();
    window.history.pushState({ page: 1, [KEY]: "old-1" }, "", "/app/biens/p-1");
    window.history.pushState({ page: 1, [KEY]: "old-2" }, "", "/app/biens/p-1");
    installOverlayHistory();
    await act(async () => window.history.back());
    await settle();
    // One back reaches the page's own entry: no dead step on the way.
    expect(marker()).toBeNull();
    expect((window.history.state as { page: number }).page).toBe(1);
  });
});
