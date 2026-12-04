/**
 * The cover a property shows until its own photograph is uploaded.
 *
 * Forty cards carrying the same drawing cannot be told apart at a glance, so
 * the placeholder is derived from the property itself: its shape and height
 * from what it is and how many lots it holds, its ground and a few details
 * from a stable number computed on its id, and a plate carrying its street
 * number (or the initials of its name). Nothing is random: the same property
 * shows the same cover on every screen and after every reload, and nothing
 * here asks the network for an image.
 */

/** The number of grounds the stylesheet defines (`.property-cover[data-ground]`). */
export const COVER_GROUNDS = 6;

export type CoverShape = "house" | "block" | "tower" | "shop";

export interface Cover {
  shape: CoverShape;
  /** Storeys drawn, ground floor included. */
  floors: number;
  /** Window columns on the long face. */
  bays: number;
  /** One of `COVER_GROUNDS` grounds. */
  ground: number;
  /** The drawing turned to face the other way. */
  mirrored: boolean;
  /** What stands on the roof: nothing, a plant room, or a pair of chimneys. */
  roof: 0 | 1 | 2;
  /** The plate: a street number or initials, four characters at most; empty when neither can be read. */
  mark: string;
  /** A lot inside the building: the window that is lit, by storey (0 is the ground floor) and column. */
  lit?: { floor: number; bay: number } | null;
}

export interface CoverSource {
  id: string;
  name: string;
  /** The declared street number, when the address was entered in parts. */
  number?: string | null;
  address?: string | null;
  kind: "building" | "house" | "apartment" | "commercial";
  /** Lots that can be let. */
  lots: number;
}

/**
 * FNV-1a over the id, then a final mix: stable, and the same in the browser
 * and on the server. Without the mix, ids that differ by their last characters
 * (a sequence, two rows created together) share their low bits, and the low
 * bits are what picks the ground.
 */
export function coverSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const SMALL_WORDS = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "an", "am", "der", "die", "das", "the", "of", "a", "au", "aux", "vum", "vun", "op"]);

/** "Résidence Beaulieu" gives "RB"; one word gives its first two letters. */
export function initialsOf(name: string): string {
  const words = name
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0 && !SMALL_WORDS.has(w.toLowerCase()));
  if (words.length === 0) return "";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** The street number at the head of a one-line address ("12, rue de la Gare" or "12A rue..."), never a postal code. */
export function streetNumberOf(address: string): string {
  const m = /^\s*(\d{1,3}\s?[A-Za-z]?)(?=\s*,|\s+\p{L})/u.exec(address);
  return m ? m[1].replace(/\s+/g, "").toUpperCase() : "";
}

export function coverMark(source: Pick<CoverSource, "name" | "number" | "address">): string {
  const declared = (source.number ?? "").trim();
  if (declared && declared.length <= 4) return declared.toUpperCase();
  const read = source.address ? streetNumberOf(source.address) : "";
  return read || initialsOf(source.name);
}

/** Storeys a building of `lots` lots is drawn with: its size is legible, its exact count is not claimed. */
export function floorsFor(lots: number): number {
  if (lots <= 4) return 3;
  if (lots <= 10) return 4;
  if (lots <= 24) return 5;
  if (lots <= 60) return 6;
  return 7;
}

export function coverOf(source: CoverSource): Cover {
  const seed = coverSeed(source.id);
  const ground = seed % COVER_GROUNDS;
  const mirrored = ((seed >>> 3) & 1) === 1;
  const roof = (((seed >>> 5) % 3) as 0 | 1 | 2);
  const mark = coverMark(source);
  if (source.kind === "house") {
    return { shape: "house", floors: 2, bays: 2, ground, mirrored, roof, mark };
  }
  if (source.kind === "commercial") {
    return { shape: "shop", floors: source.lots > 4 ? 3 : 2, bays: 3 + ((seed >>> 8) % 2), ground, mirrored, roof, mark };
  }
  if (source.kind === "apartment") {
    return { shape: "block", floors: 3 + ((seed >>> 8) % 2), bays: 3 + ((seed >>> 10) % 2), ground, mirrored, roof, mark };
  }
  const floors = floorsFor(source.lots);
  return {
    shape: floors >= 5 ? "tower" : "block",
    floors,
    bays: floors >= 5 ? 3 : 3 + ((seed >>> 10) % 3),
    ground,
    mirrored,
    roof,
    mark,
  };
}

/** "Apt 2A" gives "2A", "Parking P12" gives "P12"; a label without a number gives its initials. */
export function lotMark(label: string): string {
  const tokens = label.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (/\d/.test(tokens[i]) && tokens[i].length <= 4) return tokens[i].toUpperCase();
  }
  return initialsOf(label);
}

/** The storey a lot's floor names ("RDC" is 0, "3e" is 3); null below ground or when it says nothing. */
export function storeyOf(floor: string): number | null {
  const text = floor.trim().toLowerCase();
  if (!text || text.startsWith("-")) return null;
  if (/^(rdc|rez|ground|eg|erdgeschoss|parterre)/.test(text)) return 0;
  const m = /\d{1,2}/.exec(text);
  return m ? Number(m[0]) : null;
}

/**
 * A lot inside a building: the building's own drawing, so the lots of one
 * address read as one family, with the lot's window lit on its storey and its
 * label on the plate. Two flats on one floor light different windows.
 */
export function lotCoverOf(building: Cover, lot: { id: string; label: string; floor?: string | null }): Cover {
  const seed = coverSeed(lot.id);
  const storey = lot.floor ? storeyOf(lot.floor) : null;
  const floor = storey === null ? null : Math.min(storey, building.floors - 1);
  const bays = Math.max(2, Math.min(5, building.bays));
  let bay = seed % bays;
  // The middle column of the ground floor is the door.
  if (floor === 0 && bay === Math.floor(bays / 2)) bay = (bay + 1) % bays;
  return {
    ...building,
    mark: lotMark(lot.label),
    lit: floor === null || building.shape === "house" ? null : { floor, bay },
  };
}
