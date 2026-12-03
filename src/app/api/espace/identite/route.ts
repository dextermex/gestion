import { NextRequest, NextResponse } from "next/server";
import { withOrg, dbError, jsonBody, refuseWithout } from "@/lib/gestion/api";
import { IDENTITY_COLUMNS, identityColumns, identityComplete, identityFromRow, parseIdentity, type IdentityRow } from "@/lib/billing/identity";

/**
 * Who the workspace is: a person or a company, its name and its address.
 * Asked by the sign-up right before the first payment, so that Stripe's page
 * opens with these details (src/app/api/abonnement/checkout/route.ts) and the
 * documents the workspace produces carry them from the first day.
 *
 * It is the lessor's identity of `gestion.workspace_settings`, the row the
 * settings screen edits. This route writes the identity's own columns and no
 * others: the bank account, the contact and the contract details a workspace
 * already recorded are never emptied by it (the settings screen's own save
 * rewrites the whole row, which is why this is not that route).
 */
export async function GET() {
  const ctx = await withOrg("read");
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.g.from("workspace_settings").select(IDENTITY_COLUMNS).eq("org_id", ctx.org.id).maybeSingle();
  if (error) return dbError("identity read", error);
  const row = data as IdentityRow | null;
  return NextResponse.json({ identity: identityFromRow(row), complete: identityComplete(row) });
}

/**
 * An "act", not a "write": a workspace that has not subscribed yet is locked
 * for writes, and this is asked of it precisely on its way to subscribing.
 * The database decides who may: `gestion.settings.edit`, asked first so that
 * a role without it is told so.
 */
export async function POST(req: NextRequest) {
  const ctx = await withOrg("act");
  if (ctx instanceof NextResponse) return ctx;
  const { g, org, userId } = ctx;
  const refused = await refuseWithout(ctx, "gestion.settings.edit");
  if (refused) return refused;
  const parsed = parseIdentity(await jsonBody(req));
  if ("problem" in parsed) return NextResponse.json({ error: "invalid", problem: parsed.problem }, { status: 400 });

  const { data: existing, error: readErr } = await g.from("workspace_settings").select("org_id").eq("org_id", org.id).maybeSingle();
  if (readErr) return dbError("identity read", readErr);
  const stamp = { updated_at: new Date().toISOString(), updated_by: userId };
  if (existing) {
    const { data, error } = await g.from("workspace_settings").update({ ...identityColumns(parsed, false), ...stamp }).eq("org_id", org.id).select("org_id");
    if (error) return dbError("identity update", error);
    if (!data?.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
  } else {
    // A new row: every column this route does not name takes the table's own default.
    const { error } = await g.from("workspace_settings").insert({ org_id: org.id, ...identityColumns(parsed, true), ...stamp });
    if (error) return dbError("identity insert", error);
  }
  return NextResponse.json({ ok: true });
}
