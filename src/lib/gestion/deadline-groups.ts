import type { DeadlineStatus } from "@/domain/compliance/deadlines";

/** The sections of the deadlines calendar, in reading order. */
export const DEADLINE_GROUPS = ["act", "upcoming", "done"] as const;
export type DeadlineGroup = (typeof DEADLINE_GROUPS)[number];

const GROUP_OF: Record<DeadlineStatus, DeadlineGroup> = { overdue: "act", due_soon: "act", upcoming: "upcoming", done: "done" };

/**
 * The calendar in three sections: what to act on first (late, then close),
 * what is ahead, what is done. Rows keep the order they come in, an empty
 * section is left out.
 */
export function groupDeadlines<T extends { status: DeadlineStatus }>(rows: T[]): Array<{ key: DeadlineGroup; rows: T[] }> {
  return DEADLINE_GROUPS.map((key) => ({
    key,
    rows:
      key === "act"
        ? [...rows.filter((r) => r.status === "overdue"), ...rows.filter((r) => r.status === "due_soon")]
        : rows.filter((r) => GROUP_OF[r.status] === key),
  })).filter((g) => g.rows.length > 0);
}
