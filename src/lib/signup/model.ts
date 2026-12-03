import { z } from "zod";
import type { User } from "@supabase/supabase-js";
import { offerSchema } from "./offer";
import { quizSchema } from "./quiz";
import { dashboardSchema } from "./dashboard";

export const roleSchema = z.enum(["landlord", "tenant"]);
export const preferenceSchema = z.object({
  properties: z.enum(["0", "1", "2-5", "6-10", "11+"]).nullable(),
  challenge: z.enum(["maintenance", "compliance", "rent", "documents", "finances"]).nullable(),
  involvement: z.enum(["1", "5", "20", "40"]).nullable(),
});
export type Preferences = z.infer<typeof preferenceSchema>;
export type SignupRole = z.infer<typeof roleSchema>;
/** What the offer screen came to, in the app's words (`morada_mobile.quiz.offer`). */
export const OFFER_OUTCOMES = ["paywall", "winback", "declined"] as const;
export type OfferOutcome = (typeof OFFER_OUTCOMES)[number];
export const EMPTY_PREFERENCES: Preferences = { properties: null, challenge: null, involvement: null };

export const profileInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("details"), firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60), role: roleSchema, locale: z.enum(["fr", "en", "de", "lu"]) }),
  // `marketing` is the optional box under the address (tips and offers by e-mail and SMS): absent or false, nothing is recorded.
  // `confirm` is an invitation's sign-up: it waits for the address to be confirmed, so its mail goes out at once.
  z.object({ action: z.literal("email"), email: z.string().trim().email().max(160), marketing: z.boolean().optional(), confirm: z.boolean().optional() }),
  // Kept for an invitation's sign-up, which waits for the address to be confirmed (its acceptance reads it).
  z.object({ action: z.literal("email_confirmed") }),
  // The confirmation mail, asked for again by the person (the pending address only; nothing is typed).
  z.object({ action: z.literal("email_resend") }),
  // Supabase stores only a bcrypt hash; 72 bytes is bcrypt's limit.
  z.object({ action: z.literal("password"), password: z.string().min(8).max(72) }),
  // The questions' answers, in the iPhone app's keys: `morada_signup.preferences` (the web's shape), `morada_mobile.quiz` and `morada_mobile.dashboard`.
  z.object({ action: z.literal("complete"), preferences: preferenceSchema, quiz: quizSchema.optional(), dashboard: dashboardSchema.optional() }),
  // What the offer screen came to (`morada_mobile.quiz.offer`) and the price it quoted (`morada_mobile.offer`): bookkeeping, never access.
  z.object({ action: z.literal("offer"), outcome: z.enum(OFFER_OUTCOMES), offer: offerSchema }),
]);

export type SignupStep =
  | "login" | "password" | "phone" | "verify" | "role" | "name" | "email" | "email-code" | "create-password"
  /** The eleven questions (`?q=` names one); the name is the one `resumeStep` has always returned for them. */
  | "properties"
  | "interests" | "potential" | "reviews" | "setup" | "ready" | "try" | "reminder" | "offer" | "winback"
  /** Who the workspace is (a person or a company, the name, the address), asked once on the way to the payment page. */
  | "billing"
  | "welcome" | "existing" | "reset";

/**
 * Account creation, in the iPhone app's order: phone code, role, name,
 * email (recorded, not verified here: the confirmation mail goes out on its
 * own), password, then (landlords) the eleven questions, the plan, the
 * trial and the offer. `morada_signup.stage` records the last step the
 * server accepted: role, email, password, tailor, complete (`email_code`
 * on accounts from before October 2026, and on an invitation's sign-up,
 * which still confirms its address).
 */
export type SignupStage = "role" | "email" | "email_code" | "password" | "tailor" | "complete";

/**
 * `ref` is the public site's placement tag the account arrived with (`/inscription?ref=`), when it carried one.
 * `email_typed` is the address given at the e-mail step of an account that has no password yet: it is handed to
 * the account system right after the password is set, so one confirmation mail goes out and its link works
 * (setting a password withdraws every confirmation pending before it).
 */
type SignupMeta = { version?: number; stage?: SignupStage; role?: SignupRole; password_set_at?: string; completed_at?: string; ref?: string; email_typed?: string };

export const signupMeta = (user: Pick<User, "user_metadata">): SignupMeta | null => user.user_metadata?.morada_signup ?? null;

const STAGE_ORDER: SignupStage[] = ["role", "email", "email_code", "password", "tailor", "complete"];

/**
 * The stage a step leaves the account at: the step's own, never one behind
 * what the account already holds. A step submitted again (the name corrected
 * after the questions, an address given later) keeps the account where it
 * was. What the account's own records prove counts too: a finished sign-up
 * stays finished, and an account with its password is past the password.
 */
export function stageAfter(prior: SignupMeta, reached: "email" | "password"): SignupStage {
  const proven: SignupStage | null = prior.completed_at ? "complete" : prior.password_set_at ? (prior.role === "tenant" ? "complete" : "tailor") : null;
  const rank = (stage: SignupStage | null | undefined) => (stage ? STAGE_ORDER.indexOf(stage) : -1);
  return STAGE_ORDER[Math.max(rank(reached), rank(prior.stage), rank(proven))];
}
export const emailConfirmed = (user: Pick<User, "email" | "email_confirmed_at" | "new_email">) => !!user.email && !!user.email_confirmed_at && !user.new_email;

/** An account opened with Apple or Google (Supabase lists the identity's provider). */
export const providerAccount = (user: Pick<User, "app_metadata">): boolean => {
  const providers = (user.app_metadata?.providers as string[] | undefined) ?? [];
  return providers.includes("apple") || providers.includes("google") || user.app_metadata?.provider === "apple" || user.app_metadata?.provider === "google";
};

/** The address the funnel took, confirmed or still pending (the confirmation mail goes out, nothing waits on it). */
export const emailGiven = (user: Pick<User, "email" | "email_confirmed_at" | "new_email">) => emailConfirmed(user) || !!user.new_email;

/**
 * Where an account continues: the iPhone app's `resumeStep`, word for word
 * (docs/WEB-ONBOARDING.md, A.6), so an account started on one surface goes
 * on at the same step on the other. Its two departures from the web's
 * former rules (the owner's decision of October 2026): an Apple or Google
 * account skips the phone and the password, and the e-mail is asked but
 * never verified in the funnel (a pending address does not send a finished
 * account back to a code). One line differs from the app's: the last rule
 * never sends an account that has its password to the password step.
 */
export function resumeStep(user: Pick<User, "user_metadata" | "app_metadata" | "phone_confirmed_at" | "email" | "email_confirmed_at" | "new_email">): SignupStep {
  const meta = signupMeta(user);
  // Accounts from the email registration (or morada.lu) were never in this funnel.
  if (!meta) return "existing";
  const provider = providerAccount(user);
  if (!user.phone_confirmed_at && !provider) return "phone";
  if (!meta.role || !meta.stage || meta.stage === "role") return "role";
  if (meta.stage === "email" || !emailGiven(user)) return "email";
  if (!meta.password_set_at && !provider) return "create-password";
  if (meta.stage === "tailor" && meta.role === "landlord") return "properties";
  if (meta.stage === "email_code" || meta.stage === "password") {
    if (provider) return "properties";
    // Reached with a password already set only (see above). The web's password step sets the first
    // password and refuses a second, so it is never opened for such an account: the questions for a
    // landlord who has not answered them, otherwise nothing is left.
    return meta.role === "landlord" && !meta.completed_at ? "properties" : "existing";
  }
  return "existing";
}

/**
 * A phone account with nothing else: no sign-up record, no name, no address, no Apple or Google identity. The
 * iPhone app creates the account before it records the sign-up's first stage; when that second write is lost,
 * `resumeStep` reads the account as one "from before the funnel" although it has the whole funnel left to do.
 */
export const bareAccount = (user: Pick<User, "user_metadata" | "app_metadata" | "phone_confirmed_at" | "email" | "new_email">): boolean =>
  !signupMeta(user) && !!user.phone_confirmed_at && !user.email && !user.new_email && !providerAccount(user) && !String(user.user_metadata?.first_name ?? "").trim();

/**
 * Whether the account still has sign-up steps to take before a space opens: `resumeStep` names one, or the
 * account is bare. The management space asks this before it creates anything for the account.
 */
export const signupUnfinished = (user: Parameters<typeof resumeStep>[0]): boolean => resumeStep(user) !== "existing" || bareAccount(user);

/**
 * The step this browser opens, from `resumeStep`: the same, except that a
 * bare phone account starts the funnel at its first question, and that an
 * account created to accept an invitation still confirms its address with
 * the code before going on, because accepting reads the confirmed address
 * (src/components/gestion/InvitationAccept.tsx).
 */
export function funnelStep(user: Parameters<typeof resumeStep>[0], invited: boolean): SignupStep {
  const step = resumeStep(user);
  if (step === "existing" && bareAccount(user)) return "role";
  // The address typed on this surface waits on the sign-up record until the password is set (src/app/api/signup/profile/route.ts):
  // a page read again between the two steps opens the password, not the address a second time.
  const meta = signupMeta(user);
  if (step === "email" && meta?.stage === "password" && !!meta.email_typed && !meta.password_set_at && !providerAccount(user)) return invited ? "email" : "create-password";
  if (!invited || ["phone", "role", "email"].includes(step) || emailConfirmed(user) || !user.new_email) return step;
  return "email-code";
}

/**
 * How a page was reached from a link the account system mailed, read from the
 * address alone: the confirmation of an address went through (`confirmed`),
 * or the link was refused because it had expired or had been used already
 * (`expired`). Anything else is not a mail link's arrival.
 */
export function mailLinkArrival(url: URL): "confirmed" | "expired" | null {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const read = (key: string) => fragment.get(key) ?? url.searchParams.get(key);
  if (read("error") || read("error_code") || read("error_description")) {
    // The account system names a dead one-time link `otp_expired`; its older releases only said so in words.
    return read("error_code") === "otp_expired" || /invalid or has expired/i.test(read("error_description") ?? "") ? "expired" : null;
  }
  return read("type") === "email_change" ? "confirmed" : null;
}

/** Navigation only. These preferences never confer permissions or tenant access. */
export function safeSignupNext(raw: string | null | undefined, role: SignupRole = "landlord"): string {
  const fallback = role === "tenant" ? "/locataire" : "/app";
  if (!raw || /[\\\u0000-\u0020\u007f]/.test(raw) || raw.startsWith("//")) return fallback;
  // Preserve invitation destinations, never arbitrary origins or auth loops.
  if (!/^\/(app|locataire|invitation)(\/|\?|$)/.test(raw)) return fallback;
  if (role === "tenant" && /^\/app(\/|\?|$)/.test(raw)) return fallback;
  try {
    const url = new URL(raw, "https://app.morada.lu");
    if (url.origin !== "https://app.morada.lu" || /%(2f|5c|2e|0[0-9a-f]|1[0-9a-f]|7f)/i.test(url.pathname)) return fallback;
    if (!/^\/(app|locataire|invitation)(\/|$)/.test(url.pathname)) return fallback;
    if (role === "tenant" && /^\/app(\/|$)/.test(url.pathname)) return fallback;
    return `${url.pathname}${url.search}`;
  } catch { return fallback; }
}

/**
 * Whether this page was opened by the password-recovery link itself: its
 * tokens with their type in the fragment (the default flow), or the code or
 * token hash it is exchanged by. A session that merely exists is not one.
 */
export function arrivedFromRecoveryLink(url: URL): boolean {
  const fragment = new URLSearchParams(url.hash.slice(1));
  return fragment.get("type") === "recovery" || url.searchParams.get("type") === "recovery" || url.searchParams.has("code") || url.searchParams.has("token_hash");
}
