import type { Dict } from "@/lib/i18n";
import { dateInWords, fmt, plural, type Locale } from "@/lib/i18n/config";
import { euros, eurosWhole, formatDate } from "@/lib/types";
import type { LeaseStanding } from "@/lib/gestion/ledger";

/**
 * What a card, a tile or a sheet says of a tenancy's standing, in the
 * reader's language. The figures are the ledger's (`leaseStanding`): this
 * only words them, so a badge on Biens, a tile on the property and the
 * detail on the lease can never say different amounts.
 */
export interface StandingText {
  /** Something is unpaid past its due date. */
  behind: boolean;
  /** The amount behind, to the cent ("4.480,00 €"); empty when nothing is. */
  amount: string;
  /** The same amount as a badge ("4.480 € en retard"); empty when nothing is behind. */
  badge: string;
  /** How many rents, in a few words ("2 loyers en retard", "Aucun retard"). */
  short: string;
  /** The same with the date it started ("2 loyers en retard, le plus ancien depuis le 3 juil. 2026"). */
  long: string;
}

/** Whole euros when the amount is whole, cents when it carries any: a badge never rounds a debt. */
export function eurosTight(cents: number, locale: Locale): string {
  return cents % 100 === 0 ? eurosWhole(cents, locale) : euros(cents, locale);
}

export function standingText(standing: LeaseStanding | null, d: Dict, locale: Locale): StandingText {
  const months = standing?.overdue ?? [];
  if (!standing || months.length === 0) {
    return { behind: false, amount: "", badge: "", short: d.bien.owedNoneShort, long: d.bien.owedNoneBody };
  }
  return {
    behind: true,
    amount: euros(standing.overdueCents, locale),
    badge: fmt(d.bien.owedBadge, { amount: eurosTight(standing.overdueCents, locale) }),
    short: plural(locale, months.length, d.bien.owedLateShortOne, d.bien.owedLateShortMany),
    long: fmt(plural(locale, months.length, d.bien.owedLateOne, d.bien.owedLateMany), { date: formatDate(months[0].dueDate, locale) }),
  };
}

/** Where the reminders of a month are sent from: its lot's history in Loyers, that month open. */
export function remindHref(periodId: string): string {
  const id = encodeURIComponent(periodId);
  return `/app/loyers?vue=retard&ouvrir=${id}#${id}`;
}

/** "juillet et août 2026"; a long run reads as a count from its start ("7 mois, depuis mars 2026"). */
export function monthsInWords(periods: readonly string[], d: Dict, locale: Locale): string {
  if (periods.length === 0) return "";
  if (periods.length > 4) return fmt(d.loyers.monthsSince, { n: periods.length, month: dateInWords(new Date(`${periods[0]}-01T00:00:00`), locale, { month: "long", year: "numeric" }) });
  const oneYear = new Set(periods.map((p) => p.slice(0, 4))).size === 1;
  const words = periods.map((p, i) =>
    dateInWords(new Date(`${p}-01T00:00:00`), locale, oneYear && i < periods.length - 1 ? { month: "long" } : { month: "long", year: "numeric" }),
  );
  return words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} ${d.loyers.and} ${words[words.length - 1]}`;
}
