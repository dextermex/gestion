import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { refuseCrossOrigin } from "@/lib/gestion/api";
import { isSampleData } from "@/lib/demo";
import { getI18n } from "@/lib/i18n";
import { authedClient, getSession } from "@/lib/supabase/server";
import { recordChoice } from "@/lib/marketing/consent";

/**
 * The person's choice about Morada's tips and offers, changed from "Mon
 * compte": by e-mail, by SMS, each on its own. A new row is written under the
 * person's own token (src/lib/marketing/consent.ts); withdrawing takes the
 * same click as agreeing.
 */
const input = z.object({ email: z.boolean(), sms: z.boolean() });

export async function POST(request: NextRequest) {
  const refused = refuseCrossOrigin(request);
  if (refused) return refused;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  // A sample cabinet is only ever rendered: the form answers, nothing is written.
  if (await isSampleData()) return NextResponse.json({ ok: true, sample: true });
  const { locale } = await getI18n();
  const saved = await recordChoice(authedClient(session.accessToken).schema("gestion"), { userId: session.userId, choice: parsed.data, locale, source: "web_account" });
  return saved ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "save_failed" }, { status: 502 });
}
