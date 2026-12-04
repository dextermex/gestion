import { getI18n } from "@/lib/i18n";
import { getDemo, isSampleData } from "@/lib/demo";
import { getIdentity } from "@/lib/workspace";
import { getSession } from "@/lib/supabase/server";
import { SettingsHead } from "@/components/gestion/settings/kit";
import BillingPanel from "@/components/gestion/BillingPanel";
import { DEFAULT_RHYTHM, TRIAL_DAYS, billedRents } from "@/domain/billing/pricing";
import { DAY, billingState } from "@/domain/billing/trial";
import { billingPhaseMeta } from "@/lib/types";
import { billingPage, confirmationShown, type BillingPageData } from "@/lib/billing/view";
import { offerQuote, offerSchema } from "@/lib/signup/offer";

/**
 * Abonnement: how to be billed, the price, the card and the invoices. The
 * figures are the published pricing's (src/domain/billing/pricing.ts) over
 * the rents of the lots the account's own rows let; the subscription itself
 * is read from Stripe (src/lib/billing). Only an open workspace reaches it
 * (the layout locks the rest). On a sample cabinet, the cabinet's sample trial.
 */
export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale, d } = await getI18n();
  const params = await searchParams;
  const [demo, sample] = await Promise.all([getDemo({ shell: true }), isSampleData()]);
  const rents = billedRents(demo.UNITS, demo.LEASES);
  const now = Math.floor(Date.now() / 1000);

  let data: BillingPageData;
  if (sample) {
    const trialEnd = now + (TRIAL_DAYS - demo.BILLING.trialDay) * DAY;
    data = {
      status: "ready", mode: null, canManage: true, rhythm: demo.BILLING.rhythm, year: 1, trialOffered: false,
      state: billingState({ now, subscription: { status: "trialing", trialEnd, periodEnd: trialEnd, cancelAtPeriodEnd: false } }), subscription: null,
    };
  } else {
    const [identity, session] = await Promise.all([getIdentity(), getSession()]);
    const org = identity?.active;
    data = !org || !session
      ? { status: "off", mode: null, canManage: false, rhythm: DEFAULT_RHYTHM, year: 1, trialOffered: false, state: null, subscription: null }
      : await billingPage({ org, userId: session.userId, email: session.email, locale }, now);
  }

  // What the sign-up quoted (kept on the account beside the answers), to say beside today's price.
  const recorded = sample ? null : offerSchema.safeParse(((await getSession())?.metadata?.morada_mobile as { offer?: unknown } | undefined)?.offer);
  const estimate = recorded?.success
    ? { units: recorded.data.units, monthly: { month: offerQuote({ ...recorded.data, billing: "month" }).shownMonthly, quarter: offerQuote({ ...recorded.data, billing: "quarter" }).shownMonthly, year: offerQuote({ ...recorded.data, billing: "year" }).shownMonthly } }
    : null;

  const badge = data.state ? billingPhaseMeta(d)[data.state.phase] : null;
  return (
    <>
      <SettingsHead title={d.billing.title} subtitle={d.billing.subtitle} />
      <BillingPanel locale={locale} b={d.billing} data={data} rents={rents} sample={sample} now={now} badge={badge} confirmed={confirmationShown(params.confirme, data, sample)} estimate={estimate} />
    </>
  );
}
