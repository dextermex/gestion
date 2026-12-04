import { NextRequest, NextResponse } from "next/server";
import { isSampleData } from "@/lib/demo";
import { refuseCrossOrigin } from "@/lib/gestion/api";
import { WEB_PREFS_KEY, parseNavPrefs } from "@/lib/gestion/nav-prefs";
import { updateSignupUser } from "@/lib/signup/update-user";
import { getSession } from "@/lib/supabase/server";

/**
 * A person's own menu (Paramètres, Navigation): the order of its entries and
 * the ones they hid, kept on their account under their own token. It is
 * personalisation and nothing else: what is stored is a list of menu
 * addresses, read back defensively (nav-prefs.ts), and no page is opened or
 * closed by it. Same origin only: the session is a cookie.
 */
export async function PATCH(request: NextRequest) {
  const refused = refuseCrossOrigin(request);
  if (refused) return refused;
  const body = (await request.json().catch(() => null)) as unknown;
  if (body === null || typeof body !== "object") return NextResponse.json({ error: "invalid" }, { status: 400 });
  const raw = body as Record<string, unknown>;
  if (!Array.isArray(raw.order) || !Array.isArray(raw.hidden)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const prefs = parseNavPrefs(raw);
  // Anything that is not a menu address was dropped by the parser: a list that lost entries was not a menu.
  if (prefs.order.length !== raw.order.length) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  // A sample cabinet is only ever rendered: the form answers, nothing is written.
  if (await isSampleData()) return NextResponse.json({ ok: true, sample: true });
  const previous = session.metadata?.[WEB_PREFS_KEY];
  const web = previous !== null && typeof previous === "object" ? (previous as Record<string, unknown>) : {};
  const saved = await updateSignupUser(session.accessToken, { data: { [WEB_PREFS_KEY]: { ...web, nav: prefs } } });
  if (saved.error) return NextResponse.json({ error: "save_failed" }, { status: 502 });
  return NextResponse.json({ ok: true, nav: prefs });
}
