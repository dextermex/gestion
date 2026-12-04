import Link from "next/link";
import { Icon, type IconName } from "@/components/pro/icons";
import { SCORE_CRITERIA, type ScoreCell, type ScoreCriterion, type ScoreRow, type ScoreState } from "@/domain/compliance/score";
import { SCORE_ICON, scoreHref } from "@/lib/gestion/score-view";
import { fmt } from "@/lib/i18n/config";

export interface ScoreMatrixLabels {
  caption: string;
  property: string;
  criteria: Record<ScoreCriterion, string>;
  states: Record<ScoreState, string>;
  /** "{criterion}, {property} : {reason}" */
  cellAria: string;
  /** "{ok}/{n}" */
  rowScore: string;
  legendAria: string;
}

const STATE_ICON: Record<ScoreState, IconName | null> = { ok: "check", soon: "clock", todo: "plus", late: "alert", na: null };
const LEGEND: ScoreState[] = ["ok", "soon", "todo", "late", "na"];

function Mark({ state }: { state: ScoreState }) {
  const icon = STATE_ICON[state];
  return (
    <span className={`score-mark is-${state}`} aria-hidden>
      {icon ? <Icon name={icon} size={14} /> : null}
    </span>
  );
}

/**
 * The compliance matrix: a property per line, a criterion per column, a
 * symbol per cell. Every cell that applies opens where it is acted on, and
 * says in words why it reads as it does (title and accessible name).
 *
 * The roles are written out because a phone lays a line out as a grid (the
 * name over its cells), and a table whose display changes can lose its
 * semantics for a screen reader.
 */
export default function ScoreMatrix({
  rows,
  labels,
  reasonOf,
}: {
  rows: ScoreRow[];
  labels: ScoreMatrixLabels;
  /** The cell's reason in words, dates printed in the reader's language. */
  reasonOf: (cell: ScoreCell) => string;
}) {
  return (
    <div data-score-matrix>
      <div className="score-scroll">
        <table className="score-table" role="table">
          <caption className="sr-only">{labels.caption}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader" className="score-th-name">
                {labels.property}
              </th>
              {SCORE_CRITERIA.map((c) => (
                <th key={c} scope="col" role="columnheader" title={labels.criteria[c]}>
                  <span className="score-th">
                    <Icon name={SCORE_ICON[c]} size={15} aria-hidden />
                    <span className="score-th-label">{labels.criteria[c]}</span>
                  </span>
                </th>
              ))}
              <td role="presentation" className="score-th-total" aria-hidden />
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((row) => (
              <tr key={row.propertyId} role="row" data-score-row={row.propertyId}>
                <th scope="row" role="rowheader" className="score-name">
                  <Link href={`/app/biens/${encodeURIComponent(row.propertyId)}`}>{row.name}</Link>
                </th>
                {SCORE_CRITERIA.map((c) => {
                  const cell = row.cells[c];
                  const reason = reasonOf(cell);
                  const name = fmt(labels.cellAria, { criterion: labels.criteria[c], property: row.name, reason });
                  return (
                    <td key={c} role="cell" data-score-cell={c} data-score-state={cell.state}>
                      {cell.state === "na" ? (
                        <span className="score-cell" title={reason}>
                          <Mark state="na" />
                          <span className="sr-only">{name}</span>
                        </span>
                      ) : (
                        <Link href={scoreHref(c, row)} className="score-cell tactile" title={reason} aria-label={name}>
                          <Mark state={cell.state} />
                        </Link>
                      )}
                    </td>
                  );
                })}
                <td role="cell" className="score-total">{fmt(labels.rowScore, { ok: row.ok, n: row.applicable })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="score-legend" aria-label={labels.legendAria}>
        {LEGEND.map((s) => (
          <li key={s}>
            <Mark state={s} />
            {labels.states[s]}
          </li>
        ))}
      </ul>
    </div>
  );
}
