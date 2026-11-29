import type { Locale } from "@/lib/i18n/config";

/**
 * The person's choice about Morada's own marketing (tips and offers by
 * e-mail and by SMS), asked by an unticked box at sign-up and changed from
 * the account. It is separate from accepting the terms: nobody is taken to
 * have agreed by signing up, and withdrawing is as easy as agreeing. Each
 * decision is one more row of gestion.marketing_consents (migration 0038),
 * dated by the database, with the wording the person answered; the state is
 * the latest row, and no row means no marketing.
 *
 * Messages about the account itself (codes, receipts, the trial's reminders)
 * are not marketing and do not depend on this choice.
 */
export const MARKETING_WORDING = "2026-11";
export type ConsentSource = "web_signup" | "web_account";
export interface MarketingChoice {
  email: boolean;
  sms: boolean;
}

interface Rows {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => PromiseLike<{ error: { code?: string } | null }>;
  };
}

/** The table is not on this project yet: nothing is recorded, and nothing is sent to anybody. */
const MISSING_TABLE = new Set(["42P01", "PGRST205", "PGRST106"]);

/**
 * Records a decision under the person's own token. Never throws and never
 * blocks what it follows: a decision that could not be recorded leaves the
 * person without marketing, which is the safe side.
 */
export async function recordChoice(g: Rows, input: { userId: string; choice: MarketingChoice; locale: Locale; source: ConsentSource }): Promise<boolean> {
  try {
    const { error } = await g.from("marketing_consents").insert({ user_id: input.userId, email: input.choice.email, sms: input.choice.sms, wording: MARKETING_WORDING, locale: input.locale, source: input.source });
    if (error && !MISSING_TABLE.has(String(error.code))) console.error("marketing choice not recorded:", error.code ?? "unknown");
    return !error;
  } catch {
    return false;
  }
}
