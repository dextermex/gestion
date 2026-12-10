import { describe, expect, it } from "vitest";
import { buildRealDataFrom, type GestionReader } from "@/lib/demo/data-real";
import { orgFromWorkspace } from "@/lib/demo/data-empty";
import { FakeDb } from "./helpers/fake-postgrest";
import { ORG, isoToday, seedProperty } from "./helpers/tenancy";

/**
 * A register longer than one answer is read in pages, and a filter over many
 * ids in chunks. Both travel a few at a time: the portfolio must still arrive
 * whole, each row once, and never with more requests in flight than the
 * loader allows itself.
 */
const org = orgFromWorkspace({ id: ORG, name: "Cabinet Test", kind: "owner" });

/** Counts the requests in flight on the reader, and remembers the most seen together. */
function watched(g: GestionReader): { reader: GestionReader; peak: () => number; asked: (table: string) => number } {
  let flying = 0;
  let peak = 0;
  const asked = new Map<string, number>();
  const wrap = (builder: object, table: string): object =>
    new Proxy(builder, {
      get(target, prop, receiver) {
        if (prop === "then") {
          return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
            flying += 1;
            peak = Math.max(peak, flying);
            asked.set(table, (asked.get(table) ?? 0) + 1);
            // A real answer never arrives in the same tick: let the others take off first.
            return new Promise((done) => setTimeout(done, 1))
              .then(() => (target as PromiseLike<unknown>).then((v) => v))
              .finally(() => {
                flying -= 1;
              })
              .then(resolve, reject);
          };
        }
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          const next = value.apply(target, args);
          return next === target ? wrap(target, table) : next && typeof next === "object" ? wrap(next, table) : next;
        };
      },
    });
  const reader = new Proxy(g as object, {
    get(target, prop, receiver) {
      if (prop === "from") return (name: string) => wrap((target as GestionReader).from(name) as unknown as object, name);
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as GestionReader;
  return { reader, peak: () => peak, asked: (table) => asked.get(table) ?? 0 };
}

describe("a portfolio longer than one answer", () => {
  it("arrives whole, each row once, its pages read together", async () => {
    const db = new FakeDb(isoToday());
    seedProperty(db);
    const before = (await buildRealDataFrom(db.client(), org, async () => new Map())).CONTACTS.length;
    for (let i = 0; i < 2350; i += 1) db.insertRow("contacts", { org_id: ORG, kind: "person", first_name: "Anna", last_name: `Weber ${i}` });

    const seen = watched(db.client());
    const data = await buildRealDataFrom(seen.reader, org, async () => new Map());

    expect(data.DEGRADED).toEqual([]);
    expect(data.CONTACTS).toHaveLength(before + 2350);
    expect(new Set(data.CONTACTS.map((c) => c.id)).size).toBe(before + 2350);
    // The counted first answer, then three pages.
    expect(seen.asked("contacts")).toBe(4);
  });

  it("never has more than a handful of requests in flight for one read", async () => {
    const db = new FakeDb(isoToday());
    seedProperty(db);
    for (let i = 0; i < 9500; i += 1) db.insertRow("contacts", { org_id: ORG, kind: "person", first_name: "Anna", last_name: `Weber ${i}` });

    const only = watched(db.client());
    const reader = new Proxy(only.reader as object, {
      get(target, prop, receiver) {
        // Every other table answers at once and is not counted: the measure is one read's own pages.
        if (prop === "from") return (name: string) => (name === "contacts" ? (target as GestionReader).from(name) : db.client().from(name));
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as GestionReader;
    const data = await buildRealDataFrom(reader, org, async () => new Map());

    expect(data.DEGRADED).toEqual([]);
    expect(only.asked("contacts")).toBe(11);
    expect(only.peak()).toBeGreaterThan(1);
    expect(only.peak()).toBeLessThanOrEqual(6);
  });
});

describe("the pieces produced for a whole portfolio", () => {
  /** One tenancy with more sources hanging off it than three chunks carry. */
  function manySources(db: FakeDb): { leaseId: string; sessionId: string } {
    const { unitId } = seedProperty(db);
    const lease = db.insertRow("leases", { org_id: ORG, unit_id: unitId, seq: 1, lease_type: "residential", status: "active", start_date: "2025-01-01", rent_cents: 125000, charges_cents: 15000, payment_day: 1 });
    let sessionId = "";
    for (let i = 0; i < 320; i += 1) sessionId = String(db.insertRow("edl_sessions", { org_id: ORG, lease_id: lease.id, kind: "entry", status: "draft" }).id);
    return { leaseId: String(lease.id), sessionId };
  }
  /** A produced piece and the document it is: the screens show a piece only with its document. */
  const produced = (db: FakeDb, n: number, sourceId: string, kind = "rent_receipt") => {
    db.insertRow("documents", { id: `doc-${n}`, org_id: ORG, class: "other", retention_class: "accounting_10y", name: `doc-${n}.pdf`, storage_path: `${ORG}/documents/doc-${n}.pdf`, sealed: false });
    db.insertRow("generated_documents", { org_id: ORG, document_id: `doc-${n}`, kind, lang: "fr", template_version: "1", source_type: "lease", source_id: sourceId, payload_sha256: "x" });
  };

  it("reads a register that fits in one answer once, and keeps what its sources name", async () => {
    const db = new FakeDb(isoToday());
    const { leaseId, sessionId } = manySources(db);
    produced(db, 1, leaseId);
    produced(db, 2, sessionId);
    produced(db, 3, "a-source-not-on-screen");

    const seen = watched(db.client());
    const data = await buildRealDataFrom(seen.reader, org, async () => new Map());

    expect(data.DEGRADED).toEqual([]);
    expect(data.GENERATED.map((g) => g.sourceId).sort()).toEqual([leaseId, sessionId].sort());
    expect(seen.asked("generated_documents")).toBe(1);
  });

  it("reads a longer register by its sources", async () => {
    const db = new FakeDb(isoToday());
    const { leaseId, sessionId } = manySources(db);
    produced(db, 1, leaseId);
    produced(db, 2, sessionId);
    for (let i = 0; i < 1100; i += 1) produced(db, 10 + i, `elsewhere-${i}`);

    const seen = watched(db.client());
    const data = await buildRealDataFrom(seen.reader, org, async () => new Map());

    expect(data.DEGRADED).toEqual([]);
    expect(data.GENERATED.map((g) => g.sourceId).sort()).toEqual([leaseId, sessionId].sort());
    // The attempt at the whole register, then one request per chunk of sources.
    expect(seen.asked("generated_documents")).toBeGreaterThan(1);
    expect(seen.asked("generated_documents")).toBeLessThanOrEqual(6);
  });
});

describe("a register of more pieces than one answer carries", () => {
  it("counts every shelf over the whole register", async () => {
    const db = new FakeDb(isoToday());
    seedProperty(db);
    for (let i = 0; i < 1500; i += 1) {
      db.insertRow("documents", { org_id: ORG, class: i < 1200 ? "lease" : "invoice", retention_class: "accounting_10y", name: `piece-${i}.pdf`, storage_path: `${ORG}/documents/piece-${i}.pdf`, sealed: i % 3 === 0 });
    }

    const data = await buildRealDataFrom(db.client(), org, async () => new Map());

    expect(data.DEGRADED).toEqual([]);
    expect(data.DOCUMENT_SUMMARY.total).toBe(1500);
    expect(data.DOCUMENT_SUMMARY.byGroup.tenancy).toBe(1200);
    expect(data.DOCUMENT_SUMMARY.byGroup.money).toBe(300);
    expect(data.DOCUMENT_SUMMARY.sealed).toBe(500);
  });
});
