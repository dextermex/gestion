import { describe, expect, it } from "vitest";
import { groupDeadlines } from "@/lib/gestion/deadline-groups";

const row = (id: string, status: "upcoming" | "due_soon" | "overdue" | "done") => ({ id, status });

describe("the deadlines calendar in sections", () => {
  it("puts what is late and what is close first, then what is ahead, then what is done", () => {
    const groups = groupDeadlines([row("a", "upcoming"), row("b", "due_soon"), row("c", "done"), row("d", "overdue"), row("e", "upcoming")]);
    expect(groups.map((g) => g.key)).toEqual(["act", "upcoming", "done"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(["d", "b"]);
    expect(groups[1].rows.map((r) => r.id)).toEqual(["a", "e"]);
    expect(groups[2].rows.map((r) => r.id)).toEqual(["c"]);
  });

  it("leaves an empty section out", () => {
    expect(groupDeadlines([row("a", "upcoming")]).map((g) => g.key)).toEqual(["upcoming"]);
    expect(groupDeadlines([])).toEqual([]);
  });

  it("loses no row and repeats none", () => {
    const rows = [row("a", "overdue"), row("b", "overdue"), row("c", "due_soon"), row("d", "done"), row("e", "upcoming")];
    const out = groupDeadlines(rows).flatMap((g) => g.rows.map((r) => r.id));
    expect(out.sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
});
