"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { fmt, plural, type Locale } from "@/lib/i18n/config";
import type { SignupCopy } from "@/lib/i18n/signup";
import { MAX_LOTS, RENT_BANDS, TRIAL_DAYS } from "@/domain/billing/pricing";
import { price } from "@/lib/billing/format";
import { clampUnits, WINBACK_PCT, type Offer } from "@/lib/signup/offer";
import { EMOJI, optionsOf, type Challenge, type QuizAnswers, type QuizStep } from "@/lib/signup/quiz";
import { HORIZONS, WATCHES, WIDGETS, type Horizon, type Watch, type Widget } from "@/lib/signup/dashboard";
import { REMINDER_DAY, priceLine, winbackLine, type OfferDraft } from "@/lib/signup/flow";
import { averageStars, type Testimonial } from "@/lib/signup/reviews";
import SegmentedSwitch from "./SegmentedSwitch";

/**
 * The screens of the sign-up after the account, the iPhone app's
 * (`app/(onboarding)/*.tsx`) laid out for the funnel's centred column:
 * the questions with an emoji per answer, the interests as chips, the
 * first month as a rising curve, the count while the space is created,
 * the plan, the three trial screens and the one-time offer. The funnel
 * (SignupFunnel.tsx) holds the state and the calls; these only draw.
 */


/** A label quoted inside a sentence: lowercased at its start in French and English, as written in German and Luxembourgish (their nouns keep the capital). */
export const midSentence = (s: string, locale: Locale) => (locale === "de" || locale === "lu" ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** The labels of a question's answers, in its order. */
export function questionOptions(c: SignupCopy, step: QuizStep): { value: string; label: string; description?: string; emoji: string }[] {
  const q = c.onboarding.quiz;
  return optionsOf(step).map((value, i) => {
    switch (step) {
      case "rent": return { value, label: q.rent.options[i], emoji: EMOJI.rent[i] };
      case "time": return { value, label: c.involvement[i], emoji: EMOJI.time[i] };
      case "challenge": {
        const option = q.challenge.options[value as Challenge];
        return { value, label: option.label, description: option.sub, emoji: EMOJI.challenge[value as Challenge] };
      }
      default: {
        const options = q[step].options as Record<string, string>;
        return { value, label: options[value], emoji: (EMOJI[step] as Record<string, string>)[value] };
      }
    }
  });
}

/** One question: the answers as radio rows, an emoji each. Arrow keys move between them, Enter continues. */
export function QuizChoices({ c, step, selected, onSelect }: { c: SignupCopy; step: QuizStep; selected: string | null; onSelect: (value: string) => void }) {
  return <fieldset className="signup-choices signup-quiz" aria-labelledby="signup-title">
    <legend className="sr-only">{c.onboarding.quiz[step].title}</legend>
    {questionOptions(c, step).map((option) => <label key={option.value} className="signup-choice" data-selected={selected === option.value}>
      <input type="radio" name={"quiz-" + step} value={option.value} checked={selected === option.value} onChange={() => onSelect(option.value)} />
      <span className="signup-choice-emoji" aria-hidden="true">{option.emoji}</span>
      <span className="signup-choice-copy"><span>{option.label}</span>{option.description && <small>{option.description}</small>}</span>
    </label>)}
  </fieldset>;
}

export interface InterestsValue { first: Widget[]; horizon: Horizon | null; watch: Watch[] }

const WIDGET_EMOJI: Record<Widget, string> = { arrears: "💶", cashflow: "📈", actions: "📌", costs: "🧾", requests: "🛠️", activity: "🕒" };
const HORIZON_EMOJI: Record<Horizon, string> = { month: "📅", year: "🔭" };
const WATCH_EMOJI: Record<Watch, string> = { arrears: "⏳", vacancy: "🚪", edl_exit: "📋", ticket: "⚠️", invite: "✉️" };
const flip = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

/** The last question: three short groups of chips, each answer changing the home screen. */
export function InterestsChips({ c, value, onChange }: { c: SignupCopy; value: InterestsValue; onChange: (value: InterestsValue) => void }) {
  const k = c.onboarding.interests;
  return <div className="signup-interests">
    <fieldset>
      <legend>{k.groups.first}</legend>
      <div className="signup-chips">{WIDGETS.map((w) => <label key={w} className="signup-chip" data-on={value.first.includes(w)}>
        <input type="checkbox" checked={value.first.includes(w)} onChange={() => onChange({ ...value, first: flip(value.first, w) })} />
        <span aria-hidden="true">{WIDGET_EMOJI[w]}</span>{k.chips[w]}
      </label>)}</div>
    </fieldset>
    <fieldset>
      <legend>{k.groups.horizon}</legend>
      <div className="signup-chips">{HORIZONS.map((h) => <label key={h} className="signup-chip" data-on={value.horizon === h}>
        <input type="radio" name="horizon" checked={value.horizon === h} onChange={() => onChange({ ...value, horizon: h })} />
        <span aria-hidden="true">{HORIZON_EMOJI[h]}</span>{k.horizons[h]}
      </label>)}</div>
    </fieldset>
    <fieldset>
      <legend>{k.groups.watch}</legend>
      <div className="signup-chips">{WATCHES.map((w) => <label key={w} className="signup-chip" data-on={value.watch.includes(w)}>
        <input type="checkbox" checked={value.watch.includes(w)} onChange={() => onChange({ ...value, watch: flip(value.watch, w) })} />
        <span aria-hidden="true">{WATCH_EMOJI[w]}</span>{k.watches[w]}
      </label>)}</div>
    </fieldset>
  </div>;
}

/** How many choices the interests hold, for the button ("Continuer · 3 choisis"). */
export const interestsCount = (v: InterestsValue) => v.first.length + v.watch.length + (v.horizon ? 1 : 0);
export const chosenLabel = (c: SignupCopy, locale: Locale, n: number) => plural(locale, n, c.onboarding.interests.chosen.one, c.onboarding.interests.chosen.many);

// Three points, rising: week 1, week 2, month 1. The curve is the product's own sequence, not a prediction.
const CURVE = { w: 320, h: 150, line: "M24 118 C 92 112, 110 84, 160 86 S 250 40, 296 28", points: [[24, 118], [160, 86], [296, 28]] as const };

/** "Vous avez tout pour y arriver": the first month as a rising curve, drawn in SVG; each point is something the product does. */
export function PotentialCurve({ c }: { c: SignupCopy }) {
  const k = c.onboarding.potential;
  const steps = [{ day: k.steps.w1, body: k.steps.w1Body }, { day: k.steps.w2, body: k.steps.w2Body }, { day: k.steps.m1, body: k.steps.m1Body }];
  return <figure className="signup-curve" aria-label={`${k.chart}. ${steps.map((s) => `${s.day} · ${s.body}`).join(". ")}`}>
    <figcaption>{k.chart}</figcaption>
    <svg viewBox={`0 0 ${CURVE.w} ${CURVE.h}`} role="presentation" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id="signup-rise" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <path d={`${CURVE.line} L 296 ${CURVE.h} L 24 ${CURVE.h} Z`} fill="url(#signup-rise)" className="signup-curve-fill" />
      <path d={CURVE.line} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" pathLength={1} className="signup-curve-line" />
      {CURVE.points.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === 2 ? 8 : 6} className={i === 2 ? "signup-curve-end" : "signup-curve-dot"} />)}
    </svg>
    <div className="signup-curve-axis" aria-hidden="true">{steps.map((s) => <span key={s.day}>{s.day}</span>)}</div>
    <ul>{steps.map((s, i) => <li key={s.day} data-last={i === 2 || undefined}><strong>{s.day} · </strong>{s.body}</li>)}</ul>
  </figure>;
}

/** Landlords' quotes and their average, only ever drawn from a real list (the funnel skips the step while it is empty). */
export function ReviewsWall({ c, locale, list }: { c: SignupCopy; locale: Locale; list: readonly Testimonial[] }) {
  const average = averageStars(list).toLocaleString(locale === "en" ? "en-GB" : "fr-LU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return <div className="signup-reviews">
    <p className="signup-reviews-figure"><strong>{average}</strong><span>{c.onboarding.reviews.rating}</span></p>
    <ul>{list.slice(0, 4).map((r) => <li key={r.name + r.place}>
      <p><strong>{r.lead[locale]} </strong>{r.quote[locale]}</p>
      <span>{r.name} · {r.place}</span>
    </li>)}</ul>
  </div>;
}

/** "Nous créons votre espace": the figure counting to 100 and what is built from the answers, each line ticking as the figure passes it. */
export function SetupCount({ pct, items, label }: { pct: number; items: string[]; label: string }) {
  return <div className="signup-setup">
    <p className="signup-setup-figure" aria-hidden="true">{pct} %</p>
    <div className="signup-setup-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
    <ul>{items.map((item, i) => {
      const done = pct >= ((i + 1) / items.length) * 100 - 1;
      return <li key={item} data-done={done || undefined}><span className="signup-setup-check" aria-hidden="true">{done && <CheckMark />}</span>{item}</li>;
    })}</ul>
  </div>;
}

function CheckMark() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>;
}

/** "Votre plan est prêt": what Morada does about the difficulty named, and the order the home screen opens in. No price. */
export function PlanReady({ c, locale, challenge, goal, sections }: { c: SignupCopy; locale: Locale; challenge: Challenge; goal: QuizAnswers["goal"]; sections: Widget[] }) {
  const k = c.onboarding.ready;
  return <div className="signup-plan-ready">
    {goal && <p className="signup-goal">{fmt(k.goal, { goal: midSentence(c.onboarding.quiz.goal.options[goal], locale) })}</p>}
    <ul>{k.rows[challenge].map((line) => <li key={line}><span className="signup-setup-check" data-done aria-hidden="true"><CheckMark /></span>{line}</li>)}</ul>
    <p className="signup-plan-home">{`${k.home} · ${sections.map((w) => c.onboarding.interests.chips[w]).join(" · ")}`}</p>
  </div>;
}

/**
 * A real picture of the product in the person's language, on the surface they are signing up on: the web
 * app's home screen on a MacBook from 1024 px, the iPhone app's Accueil on an iPhone below. Both are the
 * sample workspace, each inside Apple's own product bezel (Apple Design Resources: MacBook Pro 14-inch
 * and iPhone 18 Pro Max; the licence and its clause are in docs/SIGNUP-FUNNEL.md). The picture sits in
 * the bezel's transparent opening, measured on the file (signup.css); the bezel is drawn over it. Only
 * the device shown is in the page for a reader, and only its two files are loaded. The bezels are served
 * as they are (WebP at twice the size shown): they are already the size needed, and converting one of
 * them again on request did not finish.
 */
export function ProductShot({ locale, phoneAlt, desktopAlt }: { locale: Locale; phoneAlt: string; desktopAlt: string }) {
  return <>
    <div className="signup-device signup-device-phone">
      <div className="signup-device-screen"><Image src={`/signup/home-${locale}.jpg`} alt={phoneAlt} width={880} height={1912} sizes="(max-width: 1023px) 240px, 1px" /></div>
      <Image className="signup-device-bezel" src="/signup/bezel-iphone.webp" alt="" width={720} height={1469} unoptimized />
    </div>
    <div className="signup-device signup-device-mac">
      <div className="signup-device-screen"><Image src={`/signup/desk-${locale}.jpg`} alt={desktopAlt} width={1440} height={900} sizes="(min-width: 1024px) 400px, 1px" /></div>
      <Image className="signup-device-bezel" src="/signup/bezel-macbook.webp" alt="" width={1200} height={726} unoptimized />
    </div>
  </>;
}

/** The bell with its badge: the reminder e-mail before the trial ends. */
export function ReminderBell() {
  return <div className="signup-bell" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5v3.6l-1.7 3.1A1 1 0 0 0 4.7 17h14.6a1 1 0 0 0 .9-1.3l-1.7-3.1V9A6.5 6.5 0 0 0 12 2.5Zm-2.7 15.8a2.8 2.8 0 0 0 5.4 0Z" /></svg>
    <span>1</span>
  </div>;
}

/** The trial as three dated rows: today, the reminder, the day the subscription starts. */
export function TrialRows({ c }: { c: SignupCopy }) {
  const k = c.onboarding.offer.tl;
  const rows = [
    { title: k.today, body: k.todayBody },
    { title: fmt(k.inDays, { days: REMINDER_DAY }), body: k.remindBody },
    { title: fmt(k.inDays, { days: TRIAL_DAYS }), body: k.startBody },
  ];
  return <ol className="signup-trial-rows">{rows.map((row, i) => <li key={row.title} data-first={i === 0 || undefined}>
    <span className="signup-trial-dot" aria-hidden="true" />
    <strong>{row.title}</strong>
    <span>{row.body}</span>
  </li>)}</ol>;
}

/** "par an", "par mois" or "par trimestre": the period one charge covers. */
export const periodLabel = (c: SignupCopy, billing: Offer["billing"]) =>
  billing === "year" ? c.onboarding.offer.periodYear : billing === "month" ? c.onboarding.offer.periodMonth : c.onboarding.offer.periodQuarter;

/**
 * "Essayez 30 jours gratuitement, puis 420 € par an (35 € par mois)", or the price alone when the free days were
 * used. By the month the charge is the month, so nothing follows it. `letRents` are the rents of the lots the
 * workspace already lets: they are priced first, each at its own rent.
 */
export function priceSentence(c: SignupCopy, locale: Locale, offer: Offer, trial: boolean, letRents: readonly number[] = []): { lead: string; amount: string; tail: string } {
  const k = c.onboarding.offer;
  const { perPeriod, monthly } = priceLine(offer, letRents);
  return {
    lead: trial ? fmt(k.tryThen, { days: TRIAL_DAYS }) : "",
    amount: `${price(perPeriod, locale)} ${periodLabel(c, offer.billing)}`,
    tail: offer.billing === "month" ? "" : fmt(k.monthlyEq, { amount: price(monthly, locale) }),
  };
}

/** The price, said again to a screen reader each time a choice changes it. */
export function PriceLine({ c, locale, offer, trial, letRents }: { c: SignupCopy; locale: Locale; offer: Offer; trial: boolean; letRents?: readonly number[] }) {
  const line = priceSentence(c, locale, offer, trial, letRents);
  return <p className="signup-price-line" data-price-line aria-live="polite">{line.lead && <>{line.lead} </>}<strong>{line.amount}</strong>{line.tail && <> {line.tail}</>}</p>;
}

/** "Tarif pour 3 lots · Comprendre mon tarif": the lots quoted and the way into the panel. */
export function UnderstandLink({ c, locale, units, open, onOpen }: { c: SignupCopy; locale: Locale; units: number; open: boolean; onOpen: () => void }) {
  const k = c.onboarding.offer;
  return <p className="signup-understand">{fmt(k.priceFor, { units: plural(locale, units, k.lots.one, k.lots.many) })} · <button type="button" className="signup-inline-button" aria-haspopup="dialog" aria-expanded={open} onClick={onOpen}>{k.understand}</button></p>;
}

/**
 * The lots counted, to the unit: one fewer, one more, or typed. Never under
 * the lots the workspace already lets (those are billed whatever is typed),
 * never over the published terms.
 */
export function LotsField({ c, id, value, least, onChange, disabled = false }: { c: SignupCopy; id: string; value: number; least: number; onChange: (lots: number) => void; disabled?: boolean }) {
  const k = c.onboarding.offer;
  // What is being typed, until the field is left: "1" on the way to "12" is not an answer yet.
  const [typed, setTyped] = useState<string | null>(null);
  const step = (by: number) => { setTyped(null); onChange(clampUnits(value + by, least)); };
  return <div className="signup-field signup-lots">
    <input id={id} name={id} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={2} disabled={disabled}
      role="spinbutton" aria-valuemin={least} aria-valuemax={MAX_LOTS} aria-valuenow={value}
      value={typed ?? String(value)}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, "").slice(0, 2);
        setTyped(digits);
        const n = Number.parseInt(digits, 10);
        if (Number.isFinite(n) && n >= least && n <= MAX_LOTS) onChange(n);
      }}
      onBlur={() => {
        if (typed === null) return;
        const n = Number.parseInt(typed, 10);
        if (Number.isFinite(n)) onChange(clampUnits(n, least));
        setTyped(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp") { event.preventDefault(); step(1); }
        if (event.key === "ArrowDown") { event.preventDefault(); step(-1); }
      }} />
    <label htmlFor={id}>{k.adjustLots}</label>
    <div className="signup-lots-steps">
      <button type="button" aria-label={k.lotsFewer} disabled={disabled || value <= least} onClick={() => step(-1)} data-lots="fewer">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 12h12" /></svg>
      </button>
      <button type="button" aria-label={k.lotsMore} disabled={disabled || value >= MAX_LOTS} onClick={() => step(1)} data-lots="more">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12" /></svg>
      </button>
    </div>
  </div>;
}

/** The average rent of the lots counted beyond those already let: the system's own list, "Choisir" until one is picked. */
export function RentField({ c, id, band, onChange, disabled = false }: { c: SignupCopy; id: string; band: number | null; onChange: (band: number) => void; disabled?: boolean }) {
  const k = c.onboarding.offer;
  return <div className="signup-field signup-select">
    <select id={id} name={id} value={band === null ? "" : String(band)} disabled={disabled} aria-invalid={band === null || undefined}
      onChange={(event) => { if (event.target.value !== "") onChange(Number(event.target.value)); }}>
      {band === null && <option value="" disabled>{k.rentChoose}</option>}
      {c.onboarding.quiz.rent.options.map((label, b) => <option key={label} value={b}>{label}</option>)}
    </select>
    <label htmlFor={id}>{k.adjustRent}</label>
  </div>;
}

/**
 * What the price is made of, each a choice that changes it at once: by the
 * month or by the year (on the offer), the lots to the unit, and the average
 * rent of the lots counted beyond those the workspace already lets. The
 * rent is not asked when every lot counted is let already: those are priced
 * at their own rents.
 */
export function OfferControls({ c, locale, idPrefix, draft, letCount, billing, onBilling, onLots, onBand, disabled = false }: {
  c: SignupCopy; locale: Locale; idPrefix: string; draft: OfferDraft; letCount: number;
  billing?: "month" | "year"; onBilling?: (billing: "month" | "year") => void;
  onLots: (lots: number) => void; onBand: (band: number) => void; disabled?: boolean;
}) {
  const k = c.onboarding.offer;
  return <div className="signup-offer-controls" data-offer-controls={idPrefix}>
    {billing && onBilling && <SegmentedSwitch name={`${idPrefix}-billing`} label={k.rhythm} value={billing} onChange={onBilling} disabled={disabled}
      options={[{ value: "month", label: k.plans.month }, { value: "year", label: k.plans.year, note: k.twoMonths }]} />}
    <LotsField c={c} id={`${idPrefix}-lots`} value={draft.offer.units} least={draft.least} onChange={onLots} disabled={disabled} />
    {draft.usesBand && <RentField c={c} id={`${idPrefix}-rent`} band={draft.band} onChange={onBand} disabled={disabled} />}
    {letCount > 0 && <p className="signup-offer-note" data-let-lots>{plural(locale, letCount, k.letLots.one, k.letLots.many)}</p>}
  </div>;
}

/**
 * "Comprendre mon tarif": how the price is made (a price per lot by its
 * rent, less from the sixth lot), the same lots and rent choices as the
 * screen, and that the subscription then follows the lots really let. A
 * native dialog, opened on the open transition only.
 */
export function PricePanel({ c, locale, open, onClose, draft, letCount, onLots, onBand, result, resultLabel }: {
  c: SignupCopy; locale: Locale; open: boolean; onClose: () => void;
  draft: OfferDraft; letCount: number; onLots: (lots: number) => void; onBand: (band: number) => void;
  /** The price as the screen shows it; empty while it cannot be worked out. */
  result: string; resultLabel: string;
}) {
  const k = c.onboarding.offer;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) {
      dialog.current?.showModal();
      // The title takes the focus, not the first field: opening an explanation must not raise a phone's keyboard.
      heading.current?.focus();
    }
    if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);
  return <dialog ref={dialog} className="signup-confirm-dialog signup-price-panel" aria-labelledby="price-panel-title" onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
    <h2 id="price-panel-title" ref={heading} tabIndex={-1} className="font-display font-bold">{k.scalesTitle}</h2>
    {draft.band !== null && <p className="signup-panel-rule">{fmt(k.perUnitLine, { perUnit: price(RENT_BANDS[Math.min(draft.band, RENT_BANDS.length - 1)].perLot, locale) })}</p>}
    <OfferControls c={c} locale={locale} idPrefix="panel" draft={draft} letCount={letCount} onLots={onLots} onBand={onBand} />
    <p className="signup-panel-rule">{k.follows}</p>
    <div className="signup-panel-foot">
      <div><small>{resultLabel}</small><strong data-panel-result>{result || k.rentNeeded}</strong></div>
      <button type="button" className="signup-panel-done" onClick={onClose}>{k.done}</button>
    </div>
    <p className="signup-panel-note">{k.launchNote}</p>
  </dialog>;
}

/** The one-time offer's card: the yearly plan with a quarter off its first year, the full price struck through. */
export function WinbackCard({ c, locale, offer, trial, letRents }: { c: SignupCopy; locale: Locale; offer: Offer; trial: boolean; letRents?: readonly number[] }) {
  const k = c.onboarding.winback;
  const line = winbackLine(offer, letRents);
  return <div className="signup-winback-card">
    <div className="signup-winback-head"><span>{k.plan}</span>{trial && <span className="signup-zero">{c.onboarding.offer.noPayment}</span>}</div>
    <p className="signup-winback-price"><strong>{price(line.monthly, locale)}</strong><span>{k.perMonth}</span><s>{price(line.fullMonthly, locale)}</s></p>
    <p className="signup-winback-under">{fmt(k.firstYear, { amount: price(line.firstYear, locale), full: price(line.fullYear, locale) })}</p>
  </div>;
}

export const winbackBadge = (c: SignupCopy) => fmt(c.onboarding.winback.badge, { pct: WINBACK_PCT });
