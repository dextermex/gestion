import { NextResponse, type NextRequest } from "next/server";
import { BILLED_UNIT_KINDS } from "@/domain/billing/pricing";
import { withOrg } from "@/lib/gestion/api";
import { getDatasetId } from "@/lib/demo";
import { getI18n } from "@/lib/i18n";
import { getSession } from "@/lib/supabase/server";
import { euros, formatDate } from "@/lib/types";
import { cachedSnapshot, within } from "@/lib/billing/cache";
import { dayOf } from "@/lib/billing/format";
import { exemptOrgs } from "@/lib/billing/provider";
import { portfolioRents } from "@/lib/billing/route";
import { priceEffect } from "@/lib/billing/service";
import { stripeClient } from "@/lib/billing/stripe";
import { canManageBilling } from "@/lib/billing/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const nothing = () => NextResponse.json({ applies: false }, { headers: { "Cache-Control": "no-store" } });

/**
 * What letting a lot at a rent does to the workspace's subscription, said in
 * the rental's last step before it is activated: `?lot=<unit id>&loyer=<rent
 * in cents, excluding charges>`. Answers `{ applies: false }` whenever there
 * is nothing to say (subscriptions off, the sample cabinet, a member who does
 * not manage the subscription, a lot that is not billed, no subscription
 * priced here running), so the rental never waits on it. Read only: nothing
 * changes at Stripe by asking; the price itself follows once the lot is let.
 * Amounts and the date come back written in the member's language.
 */
export async function GET(req: NextRequest) {
  const ctx = await withOrg();
  if (ctx instanceof NextResponse) return ctx;
  const unitId = (req.nextUrl.searchParams.get("lot") ?? "").slice(0, 64);
  const rent = Number(req.nextUrl.searchParams.get("loyer"));
  if (!unitId || !Number.isSafeInteger(rent) || rent < 0) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (!stripeClient() || !canManageBilling(ctx.org.role) || exemptOrgs().has(ctx.org.id.toLowerCase()) || (await getDatasetId()) !== "real") return nothing();

  const { data: unit } = await ctx.g.from("units").select("id,kind").eq("org_id", ctx.org.id).eq("id", unitId).maybeSingle();
  if (!unit || !(BILLED_UNIT_KINDS as readonly string[]).includes(String(unit.kind))) return nothing();
  const portfolio = await portfolioRents(ctx);
  if (portfolio instanceof NextResponse) return nothing();

  const session = await getSession();
  let effect: ReturnType<typeof priceEffect> = null;
  try {
    effect = priceEffect(await within(cachedSnapshot(ctx.org.id, session?.email ?? ""), 5000), portfolio.rents, rent, Math.floor(Date.now() / 1000));
  } catch {
    // Stripe did not answer in time: the rental goes on without the note.
    return nothing();
  }
  if (!effect) return nothing();
  const { locale } = await getI18n();
  return NextResponse.json(
    {
      applies: true,
      trial: effect.trialing,
      same: effect.beforeMonthly === effect.afterMonthly,
      before: euros(effect.beforeMonthly, locale),
      after: euros(effect.afterMonthly, locale),
      date: effect.firstChargeAt ? formatDate(dayOf(effect.firstChargeAt), locale) : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
