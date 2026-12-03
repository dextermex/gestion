// @vitest-environment jsdom
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PropertyPhoto from "@/components/gestion/PropertyPhoto";
import { coverOf } from "@/lib/gestion/cover";

const cover = (id: string, kind: "building" | "house" | "apartment" | "commercial", lots = 8) =>
  coverOf({ id, name: "Résidence Beaulieu", address: "12, rue de la Gare", kind, lots });

/** The frame as the server sends it: the cover is drawn before any script runs. */
function render(node: ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(node);
  return { container };
}

describe("PropertyPhoto without a photograph", () => {
  it("draws the property's own cover and says its plate", () => {
    const c = cover("p-1", "building", 40);
    const { container } = render(<PropertyPhoto url={null} kind="building" cover={c} plate alt="Photo de Résidence Beaulieu" />);
    const frame = container.querySelector('[role="img"][aria-label="Photo de Résidence Beaulieu"]')!;
    expect(frame.getAttribute("data-shape")).toBe("tower");
    expect(frame.getAttribute("data-ground")).toBe(String(c.ground));
    expect(container.querySelector("svg.place-art")).not.toBeNull();
    expect(container.querySelector("[data-cover-plate]")?.textContent).toBe("12");
  });

  it("keeps the plate off the small frames", () => {
    const { container } = render(<PropertyPhoto url={null} kind="apartment" cover={cover("p-2", "apartment")} alt="" />);
    expect(container.querySelector("[data-cover-plate]")).toBeNull();
  });

  it("draws more storeys for a larger building", () => {
    const small = render(<PropertyPhoto url={null} kind="building" cover={cover("p-3", "building", 3)} alt="a" />);
    const large = render(<PropertyPhoto url={null} kind="building" cover={cover("p-3", "building", 200)} alt="b" />);
    const panes = (c: HTMLElement) => c.querySelectorAll("svg.place-art polygon").length;
    expect(panes(large.container)).toBeGreaterThan(panes(small.container));
  });

  it("keeps the house for a house, and the plain drawing when no cover is given", () => {
    const house = render(<PropertyPhoto url={null} kind="house" cover={cover("p-4", "house", 1)} alt="h" />);
    expect(house.container.querySelector("span.place-art[data-shape='house'] svg")).not.toBeNull();
    const plain = render(<PropertyPhoto url={null} kind="house" alt="p" />);
    expect(plain.container.querySelector(".place-art")).toBeNull();
    expect(plain.container.querySelector("svg")).not.toBeNull();
  });

  it("shows the photograph, and no drawing, once there is one", () => {
    const { container } = render(<PropertyPhoto url="https://example.test/a.jpg" kind="building" cover={cover("p-5", "building")} plate alt="Photo" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://example.test/a.jpg");
    expect(container.querySelector(".place-art")).toBeNull();
    expect(container.querySelector("[data-cover-plate]")).toBeNull();
  });
});
