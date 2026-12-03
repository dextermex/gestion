// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetTrail, goBack, installTrail, notePageTitle, resetTrailForTests, subscribeTrail, trailState, wayBack } from "@/lib/trail";

/**
 * The trail behind a sheet's "back": the pages this tab went through, kept
 * in step with the browser's own history. What it must never do is name a
 * page that is not really under the one on screen: every doubt has to end
 * on "no way back", which leaves the link to the list, as before.
 */

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The app router's own entry: its state carries its marks, and it rewrites that state as it goes. */
const routerState = (tree = "t") => ({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: tree });
const go = (url: string) => window.history.pushState(routerState(url), "", url);
const swap = (url: string) => window.history.replaceState(routerState(url), "", url);

/** The page's heading, as the shell draws it, then noted the way the keeper does once the page is on screen. */
function heading(text: string | null) {
  document.body.innerHTML = text === null ? "<main></main>" : `<main><h1>${text}</h1></main>`;
  notePageTitle();
}

/** One entry back or forward, the way the browser's buttons do it, and the event delivered. */
async function traverse(delta: number) {
  const moved = new Promise<void>((resolve) => window.addEventListener("popstate", () => resolve(), { once: true }));
  window.history.go(delta);
  await moved;
}

/** A document that starts on `url`, as the router leaves its first entry. */
function start(url: string) {
  window.history.replaceState(routerState(url), "", url);
  installTrail();
}

beforeEach(() => {
  resetTrailForTests();
  window.sessionStorage.clear();
  heading(null);
  // Each test starts above whatever earlier tests left in jsdom's history.
  window.history.pushState(null, "", "/");
});
afterEach(() => {
  vi.restoreAllMocks();
  resetTrailForTests();
  Reflect.deleteProperty(window, "navigation");
});

describe("the trail of a tab", () => {
  it("knows nothing under the page a visit starts on", () => {
    start("/app/baux/l-1");
    expect(wayBack()).toBeNull();
    expect(goBack()).toBe(false);
  });

  it("names the page the person came from, with that page's own heading", () => {
    start("/app/loyers");
    heading("Loyers");
    go("/app/baux/l-1");
    // The next page is drawn: its heading names its own entry, never the one under it.
    heading("Apt 2A");
    expect(wayBack()).toEqual({ url: "/app/loyers", steps: 1, title: "Loyers" });
    expect(trailState().entries.map((e) => e.title)).toEqual(["Loyers", "Apt 2A"]);
  });

  it("goes back by popping the entry, never by adding one", async () => {
    start("/app/loyers");
    go("/app/baux/l-1");
    const length = window.history.length;
    const push = vi.spyOn(window.history, "pushState");
    const moved = new Promise<void>((resolve) => window.addEventListener("popstate", () => resolve(), { once: true }));
    expect(goBack()).toBe(true);
    await moved;
    expect(window.location.pathname).toBe("/app/loyers");
    expect(window.history.length).toBe(length);
    expect(push).not.toHaveBeenCalled();
  });

  it("does not count a change of tab as a page: the entry is replaced, the way back is the same", () => {
    start("/app/biens");
    heading("Biens");
    go("/app/biens/p-1");
    swap("/app/biens/p-1?onglet=location");
    swap("/app/biens/p-1?onglet=documents");
    expect(trailState().entries).toHaveLength(2);
    expect(wayBack()).toEqual({ url: "/app/biens", steps: 1, title: "Biens" });
  });

  it("steps over the sheet's own earlier entries", () => {
    start("/app/biens");
    go("/app/biens/p-1");
    go("/app/biens/p-1?onglet=documents");
    expect(wayBack()).toMatchObject({ url: "/app/biens", steps: 2 });
  });

  it("steps over a wizard gone through on the way, back to the page before it", () => {
    start("/app/biens");
    go("/app/biens/p-1");
    go("/app/biens/locataire?lot=u-1");
    go("/app/biens/locataire?lot=u-1&etape=2");
    go("/app/biens/p-1?onglet=location");
    expect(wayBack()).toMatchObject({ url: "/app/biens", steps: 4 });
  });

  it("leaves a wizard for the page it was opened from", () => {
    start("/app/biens/p-1/lots/u-1?onglet=location");
    heading("Apt 2A");
    go("/app/biens/depart?bail=l-1");
    go("/app/biens/depart?bail=l-1&etape=2");
    expect(wayBack()).toEqual({ url: "/app/biens/p-1/lots/u-1?onglet=location", steps: 2, title: "Apt 2A" });
  });

  it("never leads from one wizard back into another", () => {
    // A property just created, its done screen, then "Ajouter un locataire".
    start("/app/biens");
    go("/app/biens/nouveau");
    swap("/app/biens/nouveau?etape=9");
    go("/app/biens/locataire?lot=u-new");
    expect(wayBack()).toBeNull();
    // Opened on the wizard directly: nothing under it either.
    resetTrailForTests();
    window.sessionStorage.clear();
    start("/app/biens/nouveau?etape=9");
    go("/app/biens/locataire?lot=u-new");
    expect(wayBack()).toBeNull();
  });

  it("follows the browser's own back and forward", async () => {
    start("/app");
    go("/app/loyers");
    go("/app/baux/l-1");
    await traverse(-1);
    expect(trailState().pos).toBe(1);
    expect(wayBack()).toMatchObject({ url: "/app", steps: 1 });
    await traverse(1);
    expect(wayBack()).toMatchObject({ url: "/app/loyers", steps: 1 });
    await traverse(-2);
    expect(wayBack()).toBeNull();
  });

  it("cuts what was ahead when a new page is opened after going back", async () => {
    start("/app");
    go("/app/loyers");
    go("/app/baux/l-1");
    await traverse(-2);
    go("/app/contacts");
    expect(trailState().entries.map((e) => e.url)).toEqual(["/app", "/app/contacts"]);
    expect(wayBack()).toMatchObject({ url: "/app", steps: 1 });
  });

  it("keeps an entry's key when the router rewrites that entry's state", () => {
    start("/app/loyers");
    const key = trailState().entries[0].key;
    // A refresh, a server action: the router writes its own state again, without the key.
    window.history.replaceState(routerState("again"), "", "/app/loyers");
    expect((window.history.state as Record<string, unknown>).__mrd).toBe(key);
    expect((window.history.state as Record<string, unknown>).__NA).toBe(true);
    expect(trailState().entries).toHaveLength(1);
  });

  it("starts again from an entry it does not know, and stops naming what was under it", async () => {
    start("/app");
    go("/app/loyers");
    // A jump to an anchor: an entry the browser made by itself, with no state.
    const moved = new Promise<void>((resolve) => window.addEventListener("hashchange", () => resolve(), { once: true }));
    window.location.hash = "#a-encaisser";
    await moved;
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    expect(trailState().entries).toHaveLength(1);
    expect(wayBack()).toBeNull();
    // The entry the router does not own is left as the browser made it.
    expect(window.history.state ?? null).toBeNull();
  });

  it("does not send back into another space", () => {
    start("/locataire");
    go("/app/baux/l-1");
    expect(wayBack()).toBeNull();
  });

  it("survives a reload: the entry still carries its key and the tab its trail", () => {
    start("/app/loyers");
    heading("Loyers");
    go("/app/baux/l-1");
    // The document is replaced: the module starts again, the history and the tab's storage do not.
    resetTrailForTests();
    installTrail();
    // The title was never stored (it can name a person): the link says "Retour".
    expect(wayBack()).toEqual({ url: "/app/loyers", steps: 1, title: null });
    expect(window.sessionStorage.getItem("morada_trail")).not.toContain("Loyers");
  });

  it("ignores a stored trail the page on screen is not part of (a tab opened from another)", () => {
    start("/app/loyers");
    go("/app/baux/l-1");
    const copied = window.sessionStorage.getItem("morada_trail")!;
    resetTrailForTests();
    // A new tab: the storage came along, the history did not.
    window.sessionStorage.setItem("morada_trail", copied);
    window.history.replaceState(routerState("fresh"), "", "/app/baux/l-1");
    installTrail();
    expect(wayBack()).toBeNull();
  });

  it("believes the browser where the browser can say what is under the page", () => {
    start("/app/loyers");
    go("/app/baux/l-1");
    // The platform's own list disagrees: something else is one entry down.
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: { currentEntry: { index: 1 }, entries: () => [{ url: "https://morada.lu/" }, { url: `${window.location.origin}/app/baux/l-1` }] },
    });
    go("/app/baux/l-1?x=1");
    swap("/app/baux/l-1");
    expect(wayBack()).toBeNull();
    // And agrees: the way back stands.
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: { currentEntry: { index: 2 }, entries: () => [{ url: `${window.location.origin}/app/loyers` }, { url: `${window.location.origin}/app/baux/l-1` }, { url: `${window.location.origin}/app/baux/l-1` }] },
    });
    swap("/app/baux/l-1?onglet=contrat");
    expect(wayBack()).toMatchObject({ url: "/app/loyers", steps: 2 });
  });

  it("forgets everything when the account signs out", () => {
    start("/app/loyers");
    go("/app/baux/l-1");
    forgetTrail();
    expect(window.sessionStorage.getItem("morada_trail")).toBeNull();
    expect(wayBack()).toBeNull();
  });

  it("keeps a bounded trail", () => {
    start("/app");
    for (let i = 0; i < 80; i++) go(`/app/contacts/c-${i}`);
    expect(trailState().entries.length).toBeLessThanOrEqual(60);
    expect(wayBack()).toMatchObject({ url: "/app/contacts/c-78", steps: 1 });
  });

  it("tells its readers after the move, once, and hands them the same answer until the next one", async () => {
    start("/app/loyers");
    await flush();
    const told = vi.fn();
    const stop = subscribeTrail(told);
    go("/app/baux/l-1");
    swap("/app/baux/l-1?onglet=contrat");
    // Not while the router is still writing its entry.
    expect(told).not.toHaveBeenCalled();
    await flush();
    expect(told).toHaveBeenCalledTimes(1);
    expect(wayBack()).toBe(wayBack());
    stop();
  });

  it("is installed once: a second call wraps nothing again", () => {
    start("/app");
    const push = window.history.pushState;
    installTrail();
    expect(window.history.pushState).toBe(push);
    go("/app/loyers");
    expect(trailState().entries).toHaveLength(2);
  });
});
