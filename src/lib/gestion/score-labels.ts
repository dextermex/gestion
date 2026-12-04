import type { ScoreCell, ScoreResult } from "@/domain/compliance/score";
import type { ScoreMatrixLabels } from "@/components/gestion/ScoreMatrix";
import type { Dict } from "@/lib/i18n/fr";
import { fmt, plural, type Locale } from "@/lib/i18n/config";
import { formatDate } from "@/lib/types";

/** The matrix's wording, from the active dictionary: the dashboard and the matrix page share it. */
export function scoreMatrixLabels(d: Dict): ScoreMatrixLabels {
  const t = d.score;
  return { caption: t.matrixTitle, property: t.colProperty, criteria: t.criteria, states: t.states, cellAria: t.cellAria, rowScore: t.rowScore, legendAria: t.legendAria };
}

/** A cell's reason in words, its date printed in the reader's language. */
export function scoreReason(d: Dict, locale: Locale): (cell: ScoreCell) => string {
  return (cell) => fmt(d.score.reasons[cell.reason], { date: cell.date ? formatDate(cell.date, locale) : "" });
}

/** The two lines beside the ring: what is in order, and what is left to act on. */
export function scoreSummary(d: Dict, locale: Locale, score: ScoreResult): { value: string; label: string; sub: string } {
  const t = d.score;
  if (score.score === null) return { value: "", label: t.ringNone, sub: "" };
  const open =
    score.open === 0
      ? [t.allGood, score.soon > 0 ? plural(locale, score.soon, t.soonOne, t.soonMany) : null]
      : [plural(locale, score.open, t.openOne, t.openMany), score.late > 0 ? plural(locale, score.late, t.lateOne, t.lateMany) : null];
  return { value: String(score.score), label: fmt(t.ringLabel, { ok: score.ok, n: score.applicable }), sub: open.filter(Boolean).join(", ") };
}
