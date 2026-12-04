import { useId } from "react";
import type { Cover } from "@/lib/gestion/cover";
import GlassHouse from "@/components/gestion/GlassHouse";

/**
 * The drawing on a property's cover until its photograph is uploaded: the
 * glass house's family, as a block of flats, a tower or a shop, drawn from the
 * figures in `Cover` (storeys, window columns, what stands on the roof, which
 * way it faces). Decorative: the frame around it carries the label.
 */

const COS = 0.866;
const SIN = 0.5;
const VIEW_W = 260;
const GROUND_Y = 206;

type P = [number, number];

const r = (n: number) => Math.round(n * 10) / 10;
const poly = (points: P[]) => points.map(([x, y]) => `${r(x)},${r(y)}`).join(" ");

interface Volume {
  /** Length of the lit face (to the left of the near corner). */
  d: number;
  /** Length of the shaded face (to the right). */
  w: number;
  /** Height of the ground floor and of every floor above it. */
  ground: number;
  floor: number;
}

const VOLUMES: Record<"block" | "tower" | "shop", Volume> = {
  block: { d: 100, w: 58, ground: 26, floor: 23 },
  tower: { d: 70, w: 50, ground: 20, floor: 17 },
  shop: { d: 108, w: 66, ground: 36, floor: 22 },
};

export default function PlaceArt({ cover, className = "" }: { cover: Cover; className?: string }) {
  const id = useId().replace(/:/g, "");
  if (cover.shape === "house") {
    return (
      <span className={`place-art ${className}`} data-shape="house" data-mirrored={cover.mirrored || undefined}>
        <GlassHouse />
      </span>
    );
  }

  const v = VOLUMES[cover.shape];
  const floors = Math.max(2, Math.min(7, cover.floors));
  const height = v.ground + (floors - 1) * v.floor;
  const ox = VIEW_W / 2 - ((v.w - v.d) * COS) / 2;
  const at = (x: number, y: number, z: number): P => [ox + (x - y) * COS, GROUND_Y - (x + y) * SIN - z];
  // The lit face runs along y, the shaded one along x; both start at the near corner.
  const lit = (u: number, z: number) => at(0, u, z);
  const shade = (u: number, z: number) => at(u, 0, z);
  const levelBase = (i: number) => (i === 0 ? 0 : v.ground + (i - 1) * v.floor);
  const levelHeight = (i: number) => (i === 0 ? v.ground : v.floor);

  const bays = Math.max(2, Math.min(5, cover.bays));
  const margin = 9;
  const gap = 6;
  const bayWidth = (v.d - 2 * margin - (bays - 1) * gap) / bays;
  const doorBay = Math.floor(bays / 2);

  const litWindows: P[][] = [];
  const shadeWindows: P[][] = [];
  // A lot's own window, warm among the others.
  let own: P[] | null = null;
  const mine = cover.lit ?? null;
  for (let i = 0; i < floors; i++) {
    const z0 = levelBase(i) + (i === 0 ? 7 : 5);
    const z1 = levelBase(i) + levelHeight(i) - 4;
    if (!(cover.shape === "shop" && i === 0)) {
      for (let b = 0; b < bays; b++) {
        if (i === 0 && b === doorBay) continue;
        const u0 = margin + b * (bayWidth + gap);
        const pane: P[] = [lit(u0, z0), lit(u0 + bayWidth, z0), lit(u0 + bayWidth, z1), lit(u0, z1)];
        if (mine && mine.floor === i && mine.bay === b) own = pane;
        else litWindows.push(pane);
      }
    }
    const side = (v.w - 2 * margin - gap) / 2;
    for (let b = 0; b < 2; b++) {
      const u0 = margin + b * (side + gap);
      shadeWindows.push([shade(u0, z0), shade(u0 + side, z0), shade(u0 + side, z1), shade(u0, z1)]);
    }
  }

  const doorU = margin + doorBay * (bayWidth + gap) + bayWidth * 0.15;
  const doorW = bayWidth * 0.7;
  const door: P[] = [lit(doorU, 0), lit(doorU + doorW, 0), lit(doorU + doorW, v.ground - 6), lit(doorU, v.ground - 6)];

  // A shop's ground floor is one glazed front under an awning.
  const front: P[] = [lit(margin, 4), lit(v.d - margin, 4), lit(v.d - margin, v.ground - 9), lit(margin, v.ground - 9)];
  const awning: P[] = [lit(margin - 3, v.ground - 9), lit(v.d - margin + 3, v.ground - 9), lit(v.d - margin + 3, v.ground - 3), lit(margin - 3, v.ground - 3)];

  // What stands on the roof, as a small volume of its own.
  const box = (x: number, y: number, w: number, d: number, h: number) => ({
    left: [at(x, y, height), at(x, y + d, height), at(x, y + d, height + h), at(x, y, height + h)] as P[],
    right: [at(x, y, height), at(x + w, y, height), at(x + w, y, height + h), at(x, y, height + h)] as P[],
    top: [at(x, y, height + h), at(x + w, y, height + h), at(x + w, y + d, height + h), at(x, y + d, height + h)] as P[],
  });
  const roofBoxes =
    cover.roof === 1
      ? [box(v.w * 0.3, v.d * 0.3, v.w * 0.4, v.d * 0.34, 11)]
      : cover.roof === 2
        ? [box(v.w * 0.22, v.d * 0.16, 9, 9, 13), box(v.w * 0.5, v.d * 0.62, 9, 9, 13)]
        : [];

  const inset = 5;
  const parapet: P[] = [at(inset, inset, height), at(v.w - inset, inset, height), at(v.w - inset, v.d - inset, height), at(inset, v.d - inset, height)];

  return (
    <svg
      className={`place-art glass-house ${className}`}
      data-shape={cover.shape}
      viewBox={`0 0 ${VIEW_W} 230`}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`${id}-lit`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff" stopOpacity=".96" />
          <stop offset=".5" stopColor="#d9f0ff" stopOpacity=".9" />
          <stop offset="1" stopColor="#b4d9f0" stopOpacity=".92" />
        </linearGradient>
        <linearGradient id={`${id}-shade`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#acd9f2" stopOpacity=".8" />
          <stop offset="1" stopColor="#4184ac" stopOpacity=".82" />
        </linearGradient>
        <linearGradient id={`${id}-roof`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".5" stopColor="#d7eeff" />
          <stop offset="1" stopColor="#9cc7e2" />
        </linearGradient>
        <linearGradient id={`${id}-pane`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#83b5d4" />
          <stop offset="1" stopColor="#ecfaff" />
        </linearGradient>
        <linearGradient id={`${id}-own`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#f7a987" />
          <stop offset="1" stopColor="#fddccd" />
        </linearGradient>
        <radialGradient id={`${id}-ground`}>
          <stop stopColor="#307da5" stopOpacity=".3" />
          <stop offset="1" stopColor="#307da5" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform={cover.mirrored ? `translate(${VIEW_W} 0) scale(-1 1)` : undefined}>
        <ellipse cx={VIEW_W / 2} cy={GROUND_Y - (v.w + v.d) * SIN * 0.5 + 6} rx={(v.w + v.d) * COS * 0.62} ry={(v.w + v.d) * SIN * 0.42} fill={`url(#${id}-ground)`} />
        <polygon points={poly([lit(0, 0), lit(v.d, 0), lit(v.d, height), lit(0, height)])} fill={`url(#${id}-lit)`} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
        <polygon points={poly([shade(0, 0), shade(v.w, 0), shade(v.w, height), shade(0, height)])} fill={`url(#${id}-shade)`} stroke="#e3f7ff" strokeWidth="1.5" strokeLinejoin="round" />
        <polygon points={poly([at(0, 0, height), at(v.w, 0, height), at(v.w, v.d, height), at(0, v.d, height)])} fill={`url(#${id}-roof)`} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        <polygon points={poly(parapet)} stroke="#fff" strokeOpacity=".7" strokeWidth="1" strokeLinejoin="round" />

        {litWindows.map((w, i) => (
          <polygon key={`l${i}`} points={poly(w)} fill={`url(#${id}-pane)`} stroke="#f4fcff" strokeWidth="1.5" strokeLinejoin="round" />
        ))}
        {own && <polygon points={poly(own)} fill={`url(#${id}-own)`} stroke="#fff3ec" strokeWidth="1.5" strokeLinejoin="round" />}
        {shadeWindows.map((w, i) => (
          <polygon key={`s${i}`} points={poly(w)} fill="#b8e3f9" fillOpacity=".72" stroke="#e4f6ff" strokeWidth="1.5" strokeLinejoin="round" />
        ))}

        {cover.shape === "shop" ? (
          <>
            <polygon points={poly(front)} fill={mine?.floor === 0 ? `url(#${id}-own)` : `url(#${id}-pane)`} stroke="#f4fcff" strokeWidth="1.5" strokeLinejoin="round" />
            {Array.from({ length: bays - 1 }, (_, b) => {
              const u = margin + (b + 1) * ((v.d - 2 * margin) / bays);
              const [x1, y1] = lit(u, 4);
              const [x2, y2] = lit(u, v.ground - 9);
              return <line key={b} x1={r(x1)} y1={r(y1)} x2={r(x2)} y2={r(y2)} stroke="#f4fcff" strokeWidth="1.5" />;
            })}
            <polygon points={poly(awning)} fill="#f69d7a" fillOpacity=".9" stroke="#fde4d7" strokeWidth="1" strokeLinejoin="round" />
          </>
        ) : (
          <polygon points={poly(door)} fill="#5f9fc4" fillOpacity=".85" stroke="#f4fcff" strokeWidth="1.5" strokeLinejoin="round" />
        )}

        {/* The floors, as the light catches their edges. */}
        {Array.from({ length: floors - 1 }, (_, i) => {
          const z = levelBase(i + 1);
          const [a, b, c] = [lit(v.d, z), lit(0, z), shade(v.w, z)];
          return <polyline key={i} points={poly([a, b, c])} stroke="#fff" strokeOpacity=".55" strokeWidth="1" />;
        })}

        {roofBoxes.map((b, i) => (
          <g key={i}>
            <polygon points={poly(b.left)} fill="#eaf6ff" stroke="#fff" strokeWidth="1" strokeLinejoin="round" />
            <polygon points={poly(b.right)} fill="#8fbfdc" stroke="#e3f7ff" strokeWidth="1" strokeLinejoin="round" />
            <polygon points={poly(b.top)} fill="#fff" stroke="#fff" strokeWidth="1" strokeLinejoin="round" />
          </g>
        ))}
      </g>
    </svg>
  );
}
