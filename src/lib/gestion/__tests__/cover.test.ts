import { describe, expect, it } from "vitest";
import { COVER_GROUNDS, coverMark, coverOf, coverSeed, floorsFor, initialsOf, lotCoverOf, lotMark, storeyOf, streetNumberOf } from "@/lib/gestion/cover";

const source = (over: Partial<Parameters<typeof coverOf>[0]> = {}) => ({
  id: "p-1",
  name: "Résidence Beaulieu",
  address: "12, rue de la Gare, L-1611 Luxembourg",
  kind: "building" as const,
  lots: 8,
  ...over,
});

describe("the cover a property shows without a photograph", () => {
  it("is the same on every call: nothing is random", () => {
    expect(coverOf(source())).toEqual(coverOf(source()));
    expect(coverSeed("p-1")).toBe(coverSeed("p-1"));
  });

  it("stays within the grounds the stylesheet defines", () => {
    for (let i = 0; i < 500; i++) {
      const c = coverOf(source({ id: `property-${i}` }));
      expect(c.ground).toBeGreaterThanOrEqual(0);
      expect(c.ground).toBeLessThan(COVER_GROUNDS);
      expect([0, 1, 2]).toContain(c.roof);
      expect(c.bays).toBeGreaterThanOrEqual(2);
      expect(c.bays).toBeLessThanOrEqual(5);
    }
  });

  it("tells a portfolio apart: forty properties do not share one drawing", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const c = coverOf(source({ id: `0b6f${i}c2-77aa-4e1f-9c0${i}`, address: `${i + 1}, rue de Hollerich`, lots: 1 + (i % 30) }));
      seen.add(JSON.stringify(c));
    }
    expect(seen.size).toBe(40);
    const grounds = new Set([...seen].map((s) => (JSON.parse(s) as { ground: number }).ground));
    expect(grounds.size).toBe(COVER_GROUNDS);
  });

  it("draws what the property is", () => {
    expect(coverOf(source({ kind: "house" })).shape).toBe("house");
    expect(coverOf(source({ kind: "commercial" })).shape).toBe("shop");
    expect(coverOf(source({ kind: "apartment" })).shape).toBe("block");
    expect(coverOf(source({ kind: "building", lots: 4 })).shape).toBe("block");
    expect(coverOf(source({ kind: "building", lots: 40 })).shape).toBe("tower");
  });

  it("grows with the number of lots, without claiming a count of storeys", () => {
    expect(floorsFor(1)).toBe(3);
    expect(floorsFor(8)).toBe(4);
    expect(floorsFor(24)).toBe(5);
    expect(floorsFor(60)).toBe(6);
    expect(floorsFor(300)).toBe(7);
    const heights = [1, 8, 24, 60, 300].map(floorsFor);
    expect([...heights].sort((a, b) => a - b)).toEqual(heights);
  });
});

describe("the plate", () => {
  it("reads the street number at the head of an address, never the postal code", () => {
    expect(streetNumberOf("12, rue de la Gare, L-1611 Luxembourg")).toBe("12");
    expect(streetNumberOf("12A rue de la Gare")).toBe("12A");
    expect(streetNumberOf("8 bis, avenue Monterey")).toBe("8");
    expect(streetNumberOf("Rue de la Gare 12")).toBe("");
    expect(streetNumberOf("L-1611 Luxembourg")).toBe("");
    expect(streetNumberOf("1611 Luxembourg")).toBe("");
  });

  it("prefers the declared number, then the address, then the initials of the name", () => {
    expect(coverMark({ name: "Résidence Beaulieu", number: "14b", address: "12, rue de la Gare" })).toBe("14B");
    expect(coverMark({ name: "Résidence Beaulieu", number: null, address: "12, rue de la Gare" })).toBe("12");
    expect(coverMark({ name: "Résidence Beaulieu", number: null, address: "Rue de la Gare" })).toBe("RB");
    expect(coverMark({ name: "Résidence Beaulieu", number: "12 à 18", address: null })).toBe("RB");
  });

  it("takes initials from the words that carry the name", () => {
    expect(initialsOf("Résidence Beaulieu")).toBe("RB");
    expect(initialsOf("Maison de la Gare")).toBe("MG");
    expect(initialsOf("Kirchberg")).toBe("KI");
    expect(initialsOf("Résidence d'Esch")).toBe("RE");
    expect(initialsOf("  ")).toBe("");
  });

  it("names a lot by its number when the label carries one", () => {
    expect(lotMark("Apt 2A")).toBe("2A");
    expect(lotMark("Parking P12")).toBe("P12");
    expect(lotMark("Appartement 3")).toBe("3");
    expect(lotMark("Commerce rez-de-chaussée")).toBe("CR");
    expect(lotMark("Studio")).toBe("ST");
  });
});

describe("a lot inside a building", () => {
  const building = coverOf(source({ lots: 12 }));

  it("is its building's drawing with its own label and its own window", () => {
    const a = lotCoverOf(building, { id: "u-1", label: "Apt 1A", floor: "1er" });
    const b = lotCoverOf(building, { id: "u-2", label: "Apt 3B", floor: "3e" });
    for (const c of [a, b]) {
      expect(c.ground).toBe(building.ground);
      expect(c.shape).toBe(building.shape);
      expect(c.floors).toBe(building.floors);
    }
    expect(a.mark).toBe("1A");
    expect(b.mark).toBe("3B");
    expect(a.lit?.floor).toBe(1);
    expect(b.lit?.floor).toBe(3);
  });

  it("never lights a storey the drawing does not have, nor the door", () => {
    const top = lotCoverOf(building, { id: "u-9", label: "Penthouse", floor: "14e" });
    expect(top.lit?.floor).toBe(building.floors - 1);
    for (let i = 0; i < 60; i++) {
      const ground = lotCoverOf(building, { id: `u-g-${i}`, label: "Studio RDC", floor: "RDC" });
      expect(ground.lit?.floor).toBe(0);
      expect(ground.lit?.bay).not.toBe(Math.floor(building.bays / 2));
      expect(ground.lit!.bay).toBeLessThan(building.bays);
    }
  });

  it("lights nothing for a parking below ground or a floor left blank", () => {
    expect(lotCoverOf(building, { id: "u-p", label: "Parking P1", floor: "-1" }).lit).toBeNull();
    expect(lotCoverOf(building, { id: "u-q", label: "Cave", floor: "" }).lit).toBeNull();
    expect(lotCoverOf(building, { id: "u-r", label: "Maison", floor: "—" }).lit).toBeNull();
  });

  it("reads a storey in the four languages' ways of writing it", () => {
    expect(storeyOf("RDC")).toBe(0);
    expect(storeyOf("Rez-de-chaussée")).toBe(0);
    expect(storeyOf("EG")).toBe(0);
    expect(storeyOf("1er")).toBe(1);
    expect(storeyOf("3e")).toBe(3);
    expect(storeyOf("2. OG")).toBe(2);
    expect(storeyOf("-1")).toBeNull();
    expect(storeyOf("—")).toBeNull();
  });
});
