// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BackLink, { TrailKeeper } from "@/components/gestion/BackLink";
import { resetTrailForTests } from "@/lib/trail";

/**
 * The link at the top of a sheet. Reached from a list, from another sheet,
 * from a search, it used to name one fixed list and to add a history entry
 * on its way there. It now returns to the page the person came from, by
 * popping the entry, and stays the link to the list on a direct visit.
 */
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routerState = (tree: string) => ({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: tree });
const flush = () => act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 0)); });

let host: HTMLElement;
let root: Root;

/** The shell's main area with a page's heading and its back link under it. */
async function page(heading: string, link: React.ReactNode) {
  await act(async () =>
    root.render(
      <>
        <TrailKeeper />
        <h1>{heading}</h1>
        {link}
      </>,
    ),
  );
  await flush();
}

const anchor = () => host.querySelector("a")!;

beforeEach(() => {
  resetTrailForTests();
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/");
  host = document.createElement("main");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  resetTrailForTests();
});

describe("the way back at the top of a sheet", () => {
  it("is the link to the list on a direct visit", async () => {
    window.history.replaceState(routerState("lease"), "", "/app/baux/l-1");
    await page("Apt 2A", <BackLink href="/app/baux" label="Baux" backLabel="Retour" />);
    expect(anchor().getAttribute("href")).toBe("/app/baux");
    expect(anchor().textContent).toBe("Baux");
    expect(anchor().dataset.back).toBe("list");
  });

  it("names the page the person came from and leads there", async () => {
    window.history.replaceState(routerState("rents"), "", "/app/loyers");
    await page("Loyers", null);
    // The router opens the lease: a new entry, then the sheet is drawn.
    await act(async () => window.history.pushState(routerState("lease"), "", "/app/baux/l-1"));
    await page("Apt 2A", <BackLink href="/app/baux" label="Baux" backLabel="Retour" />);
    expect(anchor().textContent).toBe("Loyers");
    expect(anchor().getAttribute("href")).toBe("/app/loyers");
    expect(anchor().dataset.back).toBe("trail");
  });

  it("pops the entry on a plain click, and adds none", async () => {
    window.history.replaceState(routerState("rents"), "", "/app/loyers");
    await page("Loyers", null);
    await act(async () => window.history.pushState(routerState("lease"), "", "/app/baux/l-1"));
    await page("Apt 2A", <BackLink href="/app/baux" label="Baux" backLabel="Retour" />);
    const length = window.history.length;
    const push = vi.spyOn(window.history, "pushState");
    const moved = new Promise<void>((resolve) => window.addEventListener("popstate", () => resolve(), { once: true }));
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    await act(async () => {
      anchor().dispatchEvent(click);
      await moved;
    });
    await flush();
    expect(click.defaultPrevented).toBe(true);
    expect(window.location.pathname).toBe("/app/loyers");
    expect(window.history.length).toBe(length);
    expect(push).not.toHaveBeenCalled();
  });

  it("leaves a click that asks for a new tab to the browser", async () => {
    window.history.replaceState(routerState("rents"), "", "/app/loyers");
    await page("Loyers", null);
    await act(async () => window.history.pushState(routerState("lease"), "", "/app/baux/l-1"));
    await page("Apt 2A", <BackLink href="/app/baux" label="Baux" backLabel="Retour" />);
    const go = vi.spyOn(window.history, "go");
    // The browser would open the tab: here the click simply ends, after the link has seen it.
    const stop = (e: Event) => e.preventDefault();
    document.body.addEventListener("click", stop);
    await act(async () => {
      anchor().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true }));
      anchor().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 1 }));
    });
    document.body.removeEventListener("click", stop);
    expect(go).not.toHaveBeenCalled();
  });

  it("says Retour of a page it cannot name, and keeps a wizard's own wording", async () => {
    window.history.replaceState(routerState("sheet"), "", "/app/biens/p-1");
    // No heading on the page being left.
    await act(async () => root.render(<TrailKeeper />));
    await flush();
    await act(async () => window.history.pushState(routerState("wizard"), "", "/app/biens/depart?bail=l-1"));
    await act(async () =>
      root.render(
        <>
          <TrailKeeper />
          <BackLink href="/app/biens/p-1" label="Retour au bien" backLabel="Retour" />
          <BackLink href="/app/biens/p-1" label="Retour" backLabel="Retour" icon={false}>
            Retour
          </BackLink>
        </>,
      ),
    );
    await flush();
    const [named, fixed] = Array.from(host.querySelectorAll("a"));
    expect(named.textContent).toBe("Retour");
    expect(named.getAttribute("href")).toBe("/app/biens/p-1");
    expect(fixed.textContent).toBe("Retour");
    expect(fixed.querySelector("svg")).toBeNull();
  });
});
