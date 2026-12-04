import Link from "next/link";
import ScoreGauge from "@/components/gestion/ScoreGauge";
import { Icon } from "@/components/pro/icons";

/**
 * The file's score on the dashboard, as one ticket: its name and band, the
 * dial, what is in order in a line, the matrix one tap away, then, under the
 * perforation, the one thing that would raise it. Every word comes from the
 * page; the card computes nothing.
 */
export default function ScoreCard({
  score,
  title,
  band,
  bandClass,
  gaugeLabel,
  fact,
  matrix,
  matrixNote,
  tip,
  tipHref,
  className,
}: {
  score: number;
  title: string;
  band: string;
  bandClass: string;
  gaugeLabel: string;
  fact: string;
  matrix: string;
  matrixNote: string;
  tip: string;
  tipHref?: string;
  className?: string;
}) {
  const tipBody = (
    <>
      <span className="score-ticket-bulb" aria-hidden>
        <Icon name="bulb" size={18} />
      </span>
      <span className="min-w-0 flex-1">{tip}</span>
      {tipHref && <Icon name="chevron-right" size={16} className="shrink-0 text-ink-soft/70" />}
    </>
  );
  return (
    <section className={className} aria-labelledby="score-ticket-title">
      <div className="score-ticket" data-score={score}>
        <div className="score-ticket-top">
          <div className="flex items-center justify-between gap-3">
            <h2 id="score-ticket-title" className="font-display text-lg font-bold text-ink">
              {title}
            </h2>
            <span className={`score-ticket-band ${bandClass}`} data-score-band>
              {band}
            </span>
          </div>
          <ScoreGauge score={score} label={gaugeLabel} className="score-gauge" />
          <p className="score-ticket-fact">{fact}</p>
          <Link href="/app/conformite/score" className="score-ticket-matrix" data-score-matrix>
            <span className="min-w-0 truncate font-semibold text-ink">{matrix}</span>
            <span className="score-ticket-matrix-note">{matrixNote}</span>
            <Icon name="chevron-right" size={16} className="shrink-0 text-ink-soft/70" />
          </Link>
        </div>
        <div className="score-ticket-cut" aria-hidden />
        {tipHref ? (
          <Link href={tipHref} className="score-ticket-tip" data-score-tip>
            {tipBody}
          </Link>
        ) : (
          <p className="score-ticket-tip" data-score-tip>
            {tipBody}
          </p>
        )}
      </div>
    </section>
  );
}
