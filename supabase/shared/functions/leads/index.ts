// A landlord finished signing up: the team is told once, on Telegram, so that
// someone can call while the person still has the product in mind.
//
// Called by the database (gestion.leads_post, migration 0037) when an
// account's sign-up reaches "complete" with the landlord role, with the
// shared secret the notify function already uses (vault secret
// `notify_secret`, read back through gestion.notify_secret()). Deployed with
// verify_jwt off: the caller is the database, not a signed-in person.
//
// Function secrets: TELEGRAM_BOT_TOKEN (the bot's token from BotFather) and
// TELEGRAM_CHAT_ID (the group or person the bot writes to). Without both the
// function answers "not_configured" and sends nothing. LEADS_ALERT_CONTACT=1
// adds the name, the address and the number to the alert; without it the
// alert carries the domain, the size and the difficulty only.
import { createClient } from "npm:@supabase/supabase-js@2";
import { alertText, leadFrom } from "./logic.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";
const WITH_CONTACT = Deno.env.get("LEADS_ALERT_CONTACT") === "1";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = "signup_complete";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = (await req.json().catch(() => null)) as { user_id?: unknown } | null;
  const userId = typeof body?.user_id === "string" && UUID.test(body.user_id) ? body.user_id : null;
  if (!userId) return json({ error: "invalid" }, 400);

  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const g = db.schema("gestion");
  const { data: secret } = await g.rpc("notify_secret");
  if (!secret || req.headers.get("x-notify-secret") !== secret) return json({ error: "forbidden" }, 403);
  if (!BOT_TOKEN || !CHAT_ID) return json({ ok: true, skipped: "not_configured" });

  // Once per account: the row is the claim, taken before anything is sent.
  const claim = await g.from("lead_alerts").insert({ user_id: userId, kind: KIND }).select("user_id").maybeSingle();
  if (claim.error) return json({ ok: true, skipped: claim.error.code === "23505" ? "already_sent" : "claim_failed" });

  const release = () => g.from("lead_alerts").delete().eq("user_id", userId).eq("kind", KIND);
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data.user) {
    await release();
    return json({ error: "not_found" }, 404);
  }
  const lead = leadFrom(data.user);
  if (lead.role !== "landlord") {
    await release();
    return json({ ok: true, skipped: "not_a_landlord" });
  }
  try {
    const sent = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT_ID, text: alertText(lead, { contact: WITH_CONTACT }), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    if (!sent.ok) {
      // The status only: Telegram's answer can quote the message.
      console.error("leads: telegram refused the alert:", sent.status);
      await release();
      return json({ error: "send_failed" }, 502);
    }
  } catch (e) {
    console.error("leads: telegram unreachable:", e instanceof Error ? e.name : "error");
    await release();
    return json({ error: "send_failed" }, 502);
  }
  return json({ ok: true, sent: true });
});
