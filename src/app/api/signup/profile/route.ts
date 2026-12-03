import { NextRequest, NextResponse } from "next/server";
import { refuseCrossOrigin } from "@/lib/gestion/api";
import { RATE, refuseOverRate } from "@/lib/gestion/rate-limit";
import { authedClient, getSession } from "@/lib/supabase/server";
import { updateSignupUser } from "@/lib/signup/update-user";
import { emailConfirmed, emailGiven, profileInput, providerAccount, resumeStep, stageAfter } from "@/lib/signup/model";
import { recordChoice } from "@/lib/marketing/consent";
import { LOCALES, type Locale } from "@/lib/i18n/config";

export async function POST(request: NextRequest) {
  const refused = refuseCrossOrigin(request);
  if (refused) return refused;
  const input = profileInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "session_expired" }, { status: 401 });
  const db = authedClient(session.accessToken);
  // Always use a verified server-side identity. Metadata is personalization only.
  const { data: auth, error: authError } = await db.auth.getUser(session.accessToken);
  const user = auth.user;
  // A verified phone, or an Apple or Google identity (the iPhone app's rule: those accounts skip the phone). `app_metadata` is Auth's own, never the person's.
  if (authError || !user || (!user.phone_confirmed_at && !providerAccount(user))) return NextResponse.json({ error: "phone_required" }, { status: 403 });

  try {
    const body = input.data;
    const prior = user.user_metadata?.morada_signup ?? {};
    if (body.action === "details") {
      const { error, data } = await db.from("profiles").update({
        first_name: body.firstName, last_name: body.lastName,
        phone: user.phone, preferred_language: body.locale,
      }).eq("id", user.id).select("id").single();
      if (error || !data) return NextResponse.json({ error: "save_failed" }, { status: 502 });
      const saved = await updateSignupUser(session.accessToken, { data: {
        first_name: body.firstName, last_name: body.lastName, preferred_language: body.locale,
        // The name corrected later moves nothing back, and a finished account keeps the role it finished with.
        morada_signup: { ...prior, version: 1, role: prior.completed_at && prior.role ? prior.role : body.role, stage: stageAfter(prior, "email") },
      } });
      if (saved.error) return NextResponse.json({ error: "save_failed" }, { status: 502 });
      return NextResponse.json({ ok: true });
    }

    // A direct API call cannot mark an account complete before the details exist.
    const profile = await db.from("profiles").select("first_name,last_name").eq("id", user.id).single();
    if (profile.error || !profile.data?.first_name || !profile.data?.last_name || !["landlord", "tenant"].includes(prior.role)) {
      return NextResponse.json({ error: "details_required" }, { status: 400 });
    }
    if (body.action === "email") {
      const email = body.email.toLowerCase();
      const already = emailConfirmed(user) && user.email === email;
      // The account system mails its confirmation as soon as it is given the address, and setting a
      // password afterwards withdraws that confirmation: the mail's link and code stop working. So an
      // account that still has its password to create keeps the address on its sign-up record, and the
      // password step hands it over (one mail, whose link works). It goes at once when nothing later
      // would send it: the account has its password or signs in with Apple or Google, or the caller
      // waits for the confirmation before going on (an invitation's sign-up).
      const atOnce = body.confirm === true || !!prior.password_set_at || providerAccount(user);
      if (!already && (atOnce ? user.new_email !== email : prior.email_typed !== email)) {
        // A confirmation mail will go to the address typed: counted on the person, once per address given.
        const limited = await refuseOverRate(db.schema("gestion"), RATE.mailAccount, null);
        if (limited) return limited;
      }
      if (!already && atOnce && user.new_email !== email) {
        const changed = await updateSignupUser(session.accessToken, { email });
        if (changed.error) {
          const code = changed.error.code;
          // An address the account system will not attach to this account (another account holds
          // it) is said, as the iPhone app says it: the person gives another address or signs in
          // to the account they have. Nothing is recorded and the step is not passed, so no
          // account goes on without an address. The caller is signed in with a verified phone
          // and every attempt is counted above.
          if (code === "email_exists" || code === "user_already_exists") return NextResponse.json({ error: "email_exists" }, { status: 409 });
          return NextResponse.json({ error: code === "over_email_send_rate_limit" || code === "over_request_rate_limit" ? "rate_limited" : "save_failed" }, { status: 400 });
        }
      }
      // The address is recorded; the funnel does not wait for its confirmation (the owner's rule of
      // October 2026, the iPhone app's). A stage already past the password is never moved back.
      const { email_typed: _earlier, ...kept } = prior;
      void _earlier;
      const signup = { ...kept, stage: stageAfter(prior, "password"), ...(!already && !atOnce ? { email_typed: email } : {}) };
      const saved = await updateSignupUser(session.accessToken, { data: { morada_signup: signup } });
      if (saved.error) return NextResponse.json({ error: "save_failed" }, { status: 502 });
      // Where the account goes on from here, by the one rule: the password for a new account, and
      // for an account that gave its address late, whatever it still lacks (or nothing).
      // The box under the address, ticked: recorded as the person's own decision. Unticked, nothing is written (no row is no marketing).
      if (body.marketing === true && prior.role === "landlord") {
        const locale = (LOCALES as readonly string[]).includes(String(user.user_metadata?.preferred_language)) ? (user.user_metadata!.preferred_language as Locale) : "fr";
        await recordChoice(db.schema("gestion"), { userId: user.id, choice: { email: true, sms: true }, locale, source: "web_signup" });
      }
      const next = resumeStep({ ...user, new_email: already ? user.new_email : email, user_metadata: { ...user.user_metadata, morada_signup: signup } });
      return NextResponse.json({ ok: true, emailPending: !already, next });
    }

    if (body.action === "email_confirmed") {
      // Auth, not the client, says whether the code or the link was accepted.
      if (!emailConfirmed(user)) return NextResponse.json({ error: "email_unconfirmed" }, { status: 409 });
      const signup = { ...prior, stage: stageAfter(prior, "password") };
      if (signup.stage !== prior.stage) {
        const saved = await updateSignupUser(session.accessToken, { data: { morada_signup: signup } });
        if (saved.error) return NextResponse.json({ error: "save_failed" }, { status: 502 });
      }
      return NextResponse.json({ ok: true, next: resumeStep({ ...user, user_metadata: { ...user.user_metadata, morada_signup: signup } }) });
    }

    if (body.action === "email_resend") {
      // The pending address only: nothing typed, nothing an attacker could aim elsewhere.
      if (emailConfirmed(user)) return NextResponse.json({ ok: true, confirmed: true });
      if (!user.new_email) return NextResponse.json({ error: "email_unconfirmed" }, { status: 409 });
      const limited = await refuseOverRate(db.schema("gestion"), RATE.mailAccount, null);
      if (limited) return limited;
      // Asking for the same address again makes the account system mail a fresh confirmation; the earlier one stops working.
      const again = await updateSignupUser(session.accessToken, { email: user.new_email });
      if (again.error) {
        const code = again.error.code;
        return NextResponse.json({ error: code.includes("rate_limit") ? "rate_limited" : "save_failed" }, { status: code.includes("rate_limit") ? 429 : 502 });
      }
      return NextResponse.json({ ok: true });
    }

    // Past the e-mail step only: an address given (confirmed or pending, as Auth holds it), or a
    // stage this route recorded past it (accounts from before the address was required to be held).
    if (!emailGiven(user) && !["email_code", "password", "tailor", "complete"].includes(prior.stage)) return NextResponse.json({ error: "email_unconfirmed" }, { status: 409 });

    if (body.action === "password") {
      // The first password only. Changing one goes through the reset link the
      // account's address receives, never through a session alone.
      if (prior.password_set_at) return NextResponse.json({ error: "password_set" }, { status: 409 });
      // Tenants have no tailoring questions; accounts finished before
      // passwords existed stay finished.
      const finished = prior.stage === "complete" || prior.role === "tenant";
      // The address typed at the e-mail step waits on the sign-up record (see the e-mail action); a
      // confirmation left pending by an earlier visit, or by the iPhone app, is asked again too.
      const typed = typeof prior.email_typed === "string" && prior.email_typed ? prior.email_typed : null;
      const address = typed ?? user.new_email ?? null;
      const signup = { ...prior, stage: finished ? "complete" : "tailor", password_set_at: new Date().toISOString(),
        ...(finished && !prior.completed_at ? { completed_at: new Date().toISOString(), preferences: null } : {}) };
      const saved = await updateSignupUser(session.accessToken, { password: body.password, data: { morada_signup: signup } });
      if (saved.error) {
        const code = saved.error.code;
        return NextResponse.json({ error: ["weak_password", "same_password"].includes(code) ? code : code === "reauthentication_needed" ? "session_expired" : "save_failed" }, { status: code === "reauthentication_needed" ? 401 : 400 });
      }
      // Now, and only now, the account system is given the address: setting the password has just
      // withdrawn every confirmation pending before it, so the one mail it sends here is the one
      // whose link and code work. Never a reason to fail the password, which is set: an address
      // another account holds is said (`exists`, the person gives another), and a mail that could
      // not go out (`unsent`) leaves the address on the sign-up record, asked again on a later visit.
      const { email_typed: _typed, ...handed } = signup;
      void _typed;
      let email: "sent" | "exists" | "unsent" | "none" = "none";
      if (address && !(emailConfirmed(user) && user.email === address)) {
        const sent = await updateSignupUser(session.accessToken, { email: address, data: { morada_signup: handed } });
        email = !sent.error ? "sent" : sent.error.code === "email_exists" || sent.error.code === "user_already_exists" ? "exists" : "unsent";
        if (email === "unsent") console.error("signup: the address's confirmation did not go out after the password:", sent.error?.code);
      } else if (typed) {
        // The address typed is the one the account already has, confirmed: nothing to send, nothing to keep.
        await updateSignupUser(session.accessToken, { data: { morada_signup: handed } });
      }
      return NextResponse.json({ ok: true, stage: finished ? "complete" : "tailor", email });
    }

    // An Apple or Google account may finish without a password of its own (the app's second departure).
    if (!prior.password_set_at && !providerAccount(user)) return NextResponse.json({ error: "password_required" }, { status: 400 });
    const mobile = (user.user_metadata?.morada_mobile as Record<string, unknown> | undefined) ?? {};
    if (body.action === "offer") {
      // What the offer screen came to, kept as the app keeps it: bookkeeping beside the answers, never access (that is the subscription's).
      if (prior.role !== "landlord" || prior.stage !== "complete") return NextResponse.json({ error: "details_required" }, { status: 400 });
      const quiz = (mobile.quiz as Record<string, unknown> | undefined) ?? {};
      const noted = await updateSignupUser(session.accessToken, { data: { morada_mobile: {
        ...mobile, quiz: { ...quiz, offer: body.outcome }, offer: { ...body.offer, addon: false },
      } } });
      if (noted.error) return NextResponse.json({ error: "save_failed" }, { status: 502 });
      return NextResponse.json({ ok: true });
    }
    const landlord = prior.role === "landlord";
    const saved = await updateSignupUser(session.accessToken, { data: {
      morada_signup: { ...prior, stage: "complete", completed_at: prior.completed_at ?? new Date().toISOString(), preferences: landlord ? body.preferences : null },
      // The answers the iPhone app keeps (`morada_mobile.quiz`, `.dashboard`), in its shape, so either surface reads them.
      ...(landlord && (body.quiz || body.dashboard) ? { morada_mobile: {
        ...mobile,
        ...(body.quiz ? { quiz: { ...body.quiz, offer: (mobile.quiz as Record<string, unknown> | undefined)?.offer ?? null } } : {}),
        ...(body.dashboard ? { dashboard: body.dashboard } : {}),
      } } : {}),
    } });
    if (saved.error) return NextResponse.json({ error: "save_failed" }, { status: 502 });
    // The management space is opened by POST /api/espace/creer (the funnel calls it next) or by /app on first entry.
    // A tenant preference never grants access to a tenancy or creates an owner workspace.
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "save_failed" }, { status: 502 });
  }
}
