import { dayOfInstant } from "@/lib/types";

/**
 * The change history, day by day. The database hands the entries newest
 * first; a day is a calendar day on Luxembourg's clock, so a write made at
 * 00:30 belongs to the day the person lived it on.
 */
export interface HistoryEntry {
  id: string;
  at: string;
  actor: string | null;
  verb: string;
  objectType: string;
}

export interface HistoryDay<T extends HistoryEntry> {
  day: string;
  entries: T[];
}

export function historyDays<T extends HistoryEntry>(entries: readonly T[]): HistoryDay<T>[] {
  const sorted = [...entries].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const days: HistoryDay<T>[] = [];
  for (const entry of sorted) {
    const day = dayOfInstant(entry.at);
    const last = days[days.length - 1];
    if (last && last.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}
