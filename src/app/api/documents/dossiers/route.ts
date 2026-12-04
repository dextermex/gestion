import { NextRequest, NextResponse } from "next/server";
import { withOrg } from "@/lib/gestion/api";
import { FOLDER_STATUS, createFolder } from "@/lib/gestion/document-folders";

/**
 * A folder made in the active workspace's register: a name, and the folder
 * it sits in when it is not at the root.
 */

export async function POST(req: NextRequest) {
  const ctx = await withOrg("write");
  if (ctx instanceof NextResponse) return ctx;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof body.name !== "string") return NextResponse.json({ error: "name" }, { status: 400 });
  const parentId = typeof body.parentId === "string" && body.parentId !== "" ? body.parentId.slice(0, 64) : null;
  const result = await createFolder(ctx, { name: body.name.slice(0, 200), parentId });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: FOLDER_STATUS[result.error] });
  return NextResponse.json({ ok: true, folder: result });
}
