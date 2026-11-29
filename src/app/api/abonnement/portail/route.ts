import { NextResponse, type NextRequest } from "next/server";
import { billingRoute, stripeFailure } from "@/lib/billing/route";
import { portalUrl } from "@/lib/billing/service";
import { MORADA_URL } from "@/lib/constants";

export const runtime = "nodejs";

/** The address of Stripe's portal (card, invoices, cancelling), back through the return route. */
export async function POST(req: NextRequest) {
  const r = await billingRoute(req);
  if (r instanceof NextResponse) return r;
  const body = (await req.json().catch(() => null)) as { flow?: unknown } | null;
  const flow = body?.flow === "payment_method_update" ? "payment_method_update" : undefined;
  // No customer yet: nothing to manage until a first Checkout.
  if (!r.snapshot) return NextResponse.json({ error: "no_subscription" }, { status: 409 });
  try {
    // The product's own headline and legal pages (the public site sends each to the visitor's language).
    const words = { locale: r.locale, headline: r.d.billing.portalHeadline, privacyUrl: `${MORADA_URL}/legal/confidentialite`, termsUrl: `${MORADA_URL}/legal/conditions` };
    const url = await portalUrl(r.stripe, r.snapshot.customer.id, `${r.origin}/api/abonnement/retour?portail=1`, words, flow);
    return NextResponse.json({ url });
  } catch (error) {
    return stripeFailure("portal", error);
  }
}
