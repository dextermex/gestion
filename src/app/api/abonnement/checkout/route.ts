import { NextResponse, type NextRequest } from "next/server";
import { MAX_LOTS, isRhythm, quote, type Quote } from "@/domain/billing/pricing";
import { anyRowRuns, firstChargeOn, trialOffered } from "@/domain/billing/trial";
import { fmt } from "@/lib/i18n/config";
import { formatDate, euros } from "@/lib/types";
import { WINBACK_PCT, offerQuote, offerSchema, type Offer } from "@/lib/signup/offer";
import { billingProvider } from "@/lib/billing/provider";
import { dayOf } from "@/lib/billing/format";
import { recordedRows } from "@/lib/billing/access";
import { billingRoute, portfolioRents, stripeFailure } from "@/lib/billing/route";
import { applyIdentity, createCheckout, ensureSnapshot, type CheckoutSource } from "@/lib/billing/service";
import { IDENTITY_COLUMNS, euVat, identityComplete, identityFromRow, stripeAddress, type IdentityRow } from "@/lib/billing/identity";

export const runtime = "nodejs";

/**
 * The address of a Stripe Checkout page that takes the card and creates the
 * subscription, with the thirty free days for a workspace that never had a
 * subscription (charged at once otherwise). Two bodies:
 *
 *  - `{ source: "signup" | "resume", units, band, billing, winback?, expected? }`:
 *    the offer screen's choice (the lots counted, the rent band, by the month
 *    or by the year). It is priced here on the lots the workspace already
 *    lets, each at its own rent, then on the band for every lot counted
 *    beyond them (src/lib/signup/offer.ts): the rents are read here, never
 *    taken from the browser. `expected` is the charge the screen showed, in
 *    cents: when the price worked out here differs (a lot let or freed
 *    meanwhile), nothing opens and the answer carries the rents, so the
 *    screen shows the right figure before anybody pays (`price_changed`);
 *  - `{ rhythm }`: the subscription page, priced from the rents of the lots
 *    let, read here too.
 *
 * The workspace's Stripe customer is created here, at its first Checkout, and
 * given what the workspace said of itself beforehand (POST /api/espace/identite:
 * a person or a company, the name, the address), with the VAT number the
 * request carries (`vat`, never stored on our side): Stripe's page then opens
 * with these details instead of asking for them.
 */
export async function POST(req: NextRequest) {
  if (!billingProvider().configured) return NextResponse.json({ error: "billing_unavailable" }, { status: 503 });
  const r = await billingRoute(req);
  if (r instanceof NextResponse) return r;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;

  let q: Quote;
  let offer: Offer | null = null;
  let source: CheckoutSource;
  let winback = false;
  if (body?.source === "signup" || body?.source === "resume") {
    const parsed = offerSchema.safeParse(body);
    const expected = body.expected;
    if (!parsed.success || (body.winback !== undefined && typeof body.winback !== "boolean") || (expected !== undefined && !(typeof expected === "number" && Number.isInteger(expected) && expected >= 0))) {
      return NextResponse.json({ error: "invalid" }, { status: 400 });
    }
    const portfolio = await portfolioRents(r.ctx);
    if (portfolio instanceof NextResponse) return portfolio;
    // Never fewer lots than the workspace lets: the offer is recorded as it is priced.
    offer = { ...parsed.data, units: Math.max(parsed.data.units, Math.min(portfolio.rents.length, MAX_LOTS)) };
    q = offerQuote(offer, portfolio.rents);
    if (expected !== undefined && expected !== q.charged) return NextResponse.json({ error: "price_changed", rents: portfolio.rents }, { status: 409 });
    source = body.source;
    winback = body.winback === true;
  } else if (isRhythm(body?.rhythm)) {
    const portfolio = await portfolioRents(r.ctx);
    if (portfolio instanceof NextResponse) return portfolio;
    q = quote(portfolio.rents, body.rhythm, 1);
    source = "page";
  } else {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  // A subscription taken in the iPhone app already opens the workspace: no second one here.
  try {
    if (anyRowRuns(await recordedRows(r.ctx.g, r.ctx.org.id), Math.floor(Date.now() / 1000))) return NextResponse.json({ error: "already_subscribed" }, { status: 409 });
  } catch {
    /* The record unread: Stripe's own check below still refuses a second Stripe subscription. */
  }

  const now = Math.floor(Date.now() / 1000);
  try {
    // Read afresh, never from the cache: a subscription made a minute ago must not be made twice.
    const snapshot = await ensureSnapshot(r.stripe, {
      orgId: r.ctx.org.id, orgName: r.ctx.org.name, email: r.email, userId: r.ctx.userId, locale: r.locale, rhythm: q.rhythm,
    });
    // Who the workspace is, written on its customer before the page opens. Read under the caller's own rights;
    // unread, incomplete or refused by Stripe, the payment goes on and Stripe's page asks what it needs.
    if (!snapshot.everSubscribed) {
      try {
        const { data } = await r.ctx.g.from("workspace_settings").select(IDENTITY_COLUMNS).eq("org_id", r.ctx.org.id).maybeSingle();
        const row = data as IdentityRow | null;
        const identity = identityComplete(row) ? identityFromRow(row) : null;
        if (identity) {
          const vat = identity.kind === "legal" && typeof body?.vat === "string" ? euVat(body.vat.slice(0, 24), identity.country) : null;
          await applyIdentity(r.stripe, snapshot, { name: identity.name, address: stripeAddress(identity), vat, email: r.email || r.pendingEmail });
        }
      } catch (error) {
        console.error("billing identity unread before checkout:", (error as { code?: string })?.code ?? "error");
      }
    }
    const offered = trialOffered(snapshot.everSubscribed);
    const chargeOn = formatDate(dayOf(firstChargeOn(now, offered)), r.locale);
    const submitMessage = offered
      ? fmt(r.d.billing.checkoutNoteTrial, { date: chargeOn, amount: euros(winback ? Math.round((q.charged * (100 - WINBACK_PCT)) / 100) : q.charged, r.locale) })
      : r.d.billing.checkoutNoteNow;
    const result = await createCheckout(r.stripe, {
      snapshot, orgId: r.ctx.org.id, quote: q, offer, source, winback,
      locale: r.locale, origin: r.origin, tax: billingProvider().tax, submitMessage,
    });
    if ("error" in result) return NextResponse.json(result, { status: 409 });
    return NextResponse.json(result);
  } catch (error) {
    return stripeFailure("checkout", error);
  }
}
