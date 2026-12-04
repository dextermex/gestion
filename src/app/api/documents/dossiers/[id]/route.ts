import { NextRequest, NextResponse } from "next/server";
import { withOrg } from "@/lib/gestion/api";
import { FOLDER_STATUS, changeFolder, removeFolder } from "@/lib/gestion/document-folders";

/**
 * One folder of the active workspace's register: renamed or put inside
 * another (PATCH), or taken out with the folders inside it (DELETE). No
 * piece is ever removed with a folder.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await withOrg("write");
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.slice(0, 200) : undefined;
  const parentId = body.parentId === null ? null : typeof body.parentId === "string" && body.parentId !== "" ? body.parentId.slice(0, 64) : undefined;
  if (name === undefined && parentId === undefined) return NextResponse.json({ error: "name" }, { status: 400 });
  const result = await changeFolder(ctx, id, { name, parentId });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: FOLDER_STATUS[result.error] });
  return NextResponse.json({ ok: true, folder: result });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await withOrg("write");
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  const result = await removeFolder(ctx, id);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: FOLDER_STATUS[result.error] });
  return NextResponse.json({ ok: true });
}
