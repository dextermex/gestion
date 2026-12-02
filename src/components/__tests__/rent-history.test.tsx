// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HistoryMore, { showMonth } from "@/components/gestion/HistoryMore";

/**
 * A lot's rent history shows its latest months and every month still open;
 * the rest waits behind "see everything". The Actions menu opens a month by
 * its rent period's id, unfolding it first when it was folded away.
 */
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(async () => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  // jsdom has neither of these.
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
  await act(async () =>
    root.render(
      <div data-history>
        <ol>
          <li id="rp-new">
            <details>
              <summary>Août 2026</summary>
            </details>
          </li>
          <li id="rp-old" data-extra="">
            <details>
              <summary>Janvier 2026</summary>
            </details>
          </li>
        </ol>
        <HistoryMore more="Voir tout l'historique" less="Réduire l'historique" />
      </div>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const box = () => host.querySelector("[data-history]")!;
const button = () => host.querySelector("button")!;

describe("the rent history", () => {
  it("folds the older months until asked, then shows them, and folds them again", async () => {
    expect(box().hasAttribute("data-all")).toBe(false);
    expect(button().getAttribute("aria-expanded")).toBe("false");
    await act(async () => button().click());
    expect(box().hasAttribute("data-all")).toBe(true);
    expect(button().textContent).toBe("Réduire l'historique");
    await act(async () => button().click());
    expect(box().hasAttribute("data-all")).toBe(false);
    expect(button().textContent).toBe("Voir tout l'historique");
  });

  it("opens a month asked for by its id, unfolding the history when the month was folded away", async () => {
    await act(async () => showMonth("rp-old"));
    expect(box().hasAttribute("data-all")).toBe(true);
    expect(host.querySelector<HTMLDetailsElement>("#rp-old details")!.open).toBe(true);
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.textContent).toBe("Janvier 2026");
  });

  it("opens a month in view without unfolding the rest", async () => {
    await act(async () => showMonth("rp-new"));
    expect(host.querySelector<HTMLDetailsElement>("#rp-new details")!.open).toBe(true);
    expect(box().hasAttribute("data-all")).toBe(false);
  });

  it("does nothing for a month that is not on screen", async () => {
    await act(async () => showMonth("nobody"));
    expect(box().hasAttribute("data-all")).toBe(false);
  });
});
