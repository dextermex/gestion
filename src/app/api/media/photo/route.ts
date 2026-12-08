import { NextRequest, NextResponse } from "next/server";
import { authedClient, getSession } from "@/lib/supabase/server";
import { isMediaPath, PHOTO_REUSE_SECONDS, signPhoto } from "@/lib/gestion/media";

/**
 * One photograph of the private bucket, for the account that asks.
 *
 * The screens name a photograph by this address instead of carrying a signed
 * link each: the link is made here, when a card is actually shown, with the
 * caller's own token, so the storage policy decides exactly as it did when
 * the page signed everything up front. The answer is a redirect to the
 * signed link, which the browser may reuse for a little less than the
 * signature lives.
 *
 * `v=card` asks for the card-sized render; without it, the original.
 */

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get("p") ?? "";
  if (!isMediaPath(path)) return new NextResponse(null, { status: 400, headers: NO_STORE });
  const session = await getSession();
  if (!session) return new NextResponse(null, { status: 401, headers: NO_STORE });
  const card = req.nextUrl.searchParams.get("v") === "card";
  const url = await signPhoto(authedClient(session.accessToken), path, card);
  if (!url) return new NextResponse(null, { status: 404, headers: NO_STORE });
  return new NextResponse(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": `private, max-age=${PHOTO_REUSE_SECONDS}`, Vary: "Cookie" },
  });
}
