/**
 * The score as a half dial of ticks: lit up to the score and graded along
 * the arc, quiet beyond it, the figure in the middle and the two ends named.
 * Drawn on the server; the picture has one name for a screen reader.
 */

const TICKS = 41;
const CX = 120;
const CY = 118;
const R_IN = 80;
const R_OUT = 106;

/** The arc's colours, by position and not by score: the low end reads red, the high end green. */
const STOPS: Array<[number, [number, number, number]]> = [
  [0, [220, 38, 38]],
  [0.3, [234, 88, 12]],
  [0.55, [234, 179, 8]],
  [0.8, [101, 163, 13]],
  [1, [16, 122, 87]],
];

/** The colour at a share of the arc, between its two nearest stops. */
export function gaugeColor(at: number): string {
  const x = Math.max(0, Math.min(1, at));
  let i = 0;
  while (i < STOPS.length - 2 && x > STOPS[i + 1][0]) i += 1;
  const [a, ca] = STOPS[i];
  const [b, cb] = STOPS[i + 1];
  const t = b === a ? 0 : (x - a) / (b - a);
  const mix = (k: 0 | 1 | 2) => Math.round(ca[k] + (cb[k] - ca[k]) * t);
  return `rgb(${mix(0)} ${mix(1)} ${mix(2)})`;
}

/** How many of the ticks a score lights: none at zero, all of them at a hundred, at least one above zero. */
export function litTicks(score: number, ticks = TICKS): number {
  const s = Math.max(0, Math.min(100, score));
  if (s === 0) return 0;
  return Math.max(1, Math.round((s / 100) * ticks));
}

export default function ScoreGauge({ score, label, className }: { score: number; label: string; className?: string }) {
  const lit = litTicks(score);
  const ticks = Array.from({ length: TICKS }, (_, i) => {
    const share = i / (TICKS - 1);
    const angle = Math.PI * (1 - share);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const p = (r: number) => [(CX + r * cos).toFixed(2), (CY - r * sin).toFixed(2)];
    const [x1, y1] = p(R_IN);
    const [x2, y2] = p(R_OUT);
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={i < lit ? gaugeColor(share) : "rgb(15 40 52 / 0.1)"} />;
  });
  return (
    <svg viewBox="0 0 240 144" className={className} role="img" aria-label={label} data-score-gauge>
      <g strokeWidth="5.25" strokeLinecap="round" fill="none">
        {ticks}
      </g>
      <text x={CX} y={CY - 6} textAnchor="middle" className="score-gauge-value">
        {score}
      </text>
      <text x={CX - (R_IN + R_OUT) / 2} y="140" textAnchor="middle" className="score-gauge-end">
        0
      </text>
      <text x={CX + (R_IN + R_OUT) / 2} y="140" textAnchor="middle" className="score-gauge-end">
        100
      </text>
    </svg>
  );
}
