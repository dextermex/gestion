import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/pro/ui";
import { buttonClass } from "@/components/pro/button-class";
import { Pagination } from "@/components/gestion/bits";
import ScoreGauge from "@/components/gestion/ScoreGauge";
import ScoreMatrix from "@/components/gestion/ScoreMatrix";
import { Icon } from "@/components/pro/icons";
import { SCORE_CRITERIA } from "@/domain/compliance/score";
import { getDemo } from "@/lib/demo";
import { pageInfo, pageRequest } from "@/lib/demo/scope";
import { SCORE_BAND_COLOR, SCORE_ICON, scoreBand, workspaceScore } from "@/lib/gestion/score-view";
import { scoreMatrixLabels, scoreReason, scoreSummary } from "@/lib/gestion/score-labels";
import { getI18n } from "@/lib/i18n";
import { fmt, plural } from "@/lib/i18n/config";

/**
 * The compliance matrix of the whole portfolio: every property a line, the
 * one with the most to act on first, a page at a time. The figures are the
 * dashboard's, from the same engine.
 */
export default async function ScorePage({ searchParams }: { searchParams: Promise<{ page?: string; taille?: string }> }) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const demo = await getDemo();
  const t = d.score;
  const back = (
    <Link href="/app/conformite" className={buttonClass("secondary", "md")}>
      <Icon name="chevron-left" size={16} />
      {t.back}
    </Link>
  );
  const score = workspaceScore(demo);
  if (score.score === null)
    return (
      <div>
        <PageHeader title={t.matrixTitle} subtitle={t.lead} actions={back} />
        <EmptyState icon="shield-check" title={t.ringNone} body={d.common.emptyBody} />
      </div>
    );
  const request = pageRequest(params, 25);
  const paging = pageInfo(request, score.rows.length);
  const page = Math.min(paging.page, paging.pages);
  const rows = score.rows.slice((page - 1) * request.size, page * request.size);
  const line = scoreSummary(d, locale, score);
  const href = (n: number) => {
    const p = new URLSearchParams();
    if (n > 1) p.set("page", String(n));
    if (params.taille) p.set("taille", params.taille);
    const qs = p.toString();
    return `/app/conformite/score${qs ? `?${qs}` : ""}`;
  };

  return (
    <div data-score-page>
      <PageHeader title={t.matrixTitle} subtitle={t.lead} actions={back} />
      <div className="score-card" data-score={score.score}>
        <div className="score-side">
          <div className="score-side-head">
            <p className="font-display text-base font-bold text-ink">{t.title}</p>
            <span className={`score-ticket-band ${SCORE_BAND_COLOR[scoreBand(score.score)]}`} data-score-band>
              {t.bands[scoreBand(score.score)]}
            </span>
          </div>
          <ScoreGauge score={score.score} label={fmt(t.gaugeAria, { score: score.score })} className="score-gauge" />
          <div className="score-side-fact">
            <p className="text-[15px] font-semibold text-ink">{line.label}</p>
            {line.sub && <p className="mt-0.5 text-sm text-ink-soft">{line.sub}</p>}
          </div>
          <p className="score-note">{t.note}</p>
        </div>
        <div className="min-w-0">
          <ScoreMatrix rows={rows} labels={scoreMatrixLabels(d)} reasonOf={scoreReason(d, locale)} />
          <div className="crm-doc-foot">
            <p className="crm-bank-count">{plural(locale, score.rows.length, t.propertiesOne, t.propertiesMany)}</p>
            <Pagination page={page} pages={paging.pages} hrefFor={href} labels={{ prev: d.common.pagePrev, next: d.common.pageNext, pageOf: fmt(d.common.pageOf, { page, pages: paging.pages }) }} />
          </div>
        </div>
      </div>

      <section className="mt-9" data-score-how>
        <h2 className="px-1 font-display text-lg font-bold text-ink">{t.howTitle}</h2>
        <p className="mt-1 px-1 text-sm text-ink-soft">{t.howLead}</p>
        <ul className="score-how mt-3 rounded-3xl border border-sand-200/80 bg-white/75 px-5 py-1.5">
          {SCORE_CRITERIA.map((c) => (
            <li key={c}>
              <span className="score-how-well" aria-hidden>
                <Icon name={SCORE_ICON[c]} size={17} />
              </span>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-ink">{t.criteria[c]}</p>
                <p className="mt-0.5 text-sm text-ink-soft">{t.how[c]}</p>
              </div>
              <span className="score-how-count">{fmt(t.rowScore, { ok: score.byCriterion[c].ok, n: score.byCriterion[c].applicable })}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
