import { NextResponse } from "next/server";
import { withOrg } from "@/lib/gestion/api";
import { getSession } from "@/lib/supabase/server";
import { accessFor } from "@/lib/billing/access";
import { portfolioRents } from "@/lib/billing/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Whether the signed-in account's active workspace may enter, for the
 * sign-up and the guided entry: `{ configured, access, reason, trialOffered, rents }`.
 * A deployment without a Stripe key always answers open, so no payment step
 * shows there. Read only: nothing is created at Stripe by asking.
 *
 * `rents` are the rents of the lots the workspace already lets, read under
 * the member's own rights and sent only where an offer is shown (a locked
 * workspace): the offer is quoted on them, at their own rents, so a
 * workspace with nine lots let is never shown the price of one. Empty for a
 * new space; empty too when they could not be read, and Checkout, which
 * reads them again, then refuses a figure the screen did not show.
 */
export async function GET() {
  const ctx = await withOrg();
  if (ctx instanceof NextResponse) return ctx;
  const answer = await accessFor(ctx.org, await getSession());
  let rents: number[] = [];
  if (answer.configured && answer.access === "locked") {
    const portfolio = await portfolioRents(ctx);
    if (!(portfolio instanceof NextResponse)) rents = portfolio.rents;
  }
  return NextResponse.json(
    { configured: answer.configured, access: answer.access, reason: answer.reason, trialOffered: answer.trialOffered, rents },
    { headers: { "Cache-Control": "no-store" } },
  );
}
