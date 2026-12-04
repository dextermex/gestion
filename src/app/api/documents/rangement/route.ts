import { NextRequest, NextResponse } from "next/server";
import { withOrg } from "@/lib/gestion/api";
import { arrangeDocuments, parseArrangement } from "@/lib/gestion/document-folders";

/**
 * The documents matrix, confirmed: the changes a person prepared and read
 * again (type, folder, record), written a piece at a time. The answer names
 * what was written and what was refused, so the screen keeps the refused
 * cells in its draft.
 */
export async function POST(req: NextRequest) {
  const ctx = await withOrg("write");
  if (ctx instanceof NextResponse) return ctx;
  const patches = parseArrangement(await req.json().catch(() => null));
  if (!patches) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = await arrangeDocuments(ctx, patches);
  return NextResponse.json({ ok: true, ...result });
}
