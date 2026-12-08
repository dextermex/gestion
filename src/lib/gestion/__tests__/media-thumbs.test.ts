import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMediaPath, photoHref, photoHrefs, signPhoto, THUMB_WIDTH } from "@/lib/gestion/media";
import { signedDocumentUrl } from "@/lib/gestion/documents";

/**
 * A screen names a photograph by the application's address; the route signs
 * one path when it is shown, with the render asked for, and a path the
 * storage refuses has no link. A document link is a download, unless it is
 * to be shown in the tab (a phone).
 */
type Call = { path: string; ttl: number; options: unknown };
function storage(fail: Set<string> = new Set()) {
  const calls: Call[] = [];
  const client = {
    storage: {
      from: () => ({
        createSignedUrl: async (path: string, ttl: number, options: unknown) => {
          calls.push({ path, ttl, options });
          if (fail.has(path)) return { data: null, error: { message: "render refused" } };
          return { data: { signedUrl: `https://x.supabase.co/storage/v1/render/image/sign/gestion-media/${path}?token=t` }, error: null };
        },
      }),
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const ORG = "0c6d0efd-4dda-4a13-8424-7722d212bc1f";
const A = `${ORG}/a1b2c3d4-0000-4000-8000-000000000001/a.jpg`;
const B = `${ORG}/a1b2c3d4-0000-4000-8000-000000000001/b.jpg`;

describe("a photograph's address in the application", () => {
  it("names a bucket path, at card size or whole, without asking the storage", () => {
    expect(photoHref(A)).toBe(`/api/media/photo?p=${encodeURIComponent(A)}`);
    expect(photoHref(A, true)).toBe(`/api/media/photo?p=${encodeURIComponent(A)}&v=card`);
    const out = photoHrefs([A, "", "https://already.signed/x.jpg", "../etc/passwd", `${ORG}/../x.jpg`], true);
    expect([...out.keys()]).toEqual([A]);
  });

  it("takes a bucket path only: a workspace id, then folders and a file name", () => {
    expect(isMediaPath(A)).toBe(true);
    for (const bad of ["", "a.jpg", "org/a.jpg", `${ORG}`, `${ORG}/`, `${ORG}//a.jpg`, `${ORG}/../a.jpg`, `${ORG}/.hidden`, `https://x/${A}`, `${A}?token=1`, `${ORG}/${"a".repeat(300)}.jpg`]) {
      expect(isMediaPath(bad)).toBe(false);
    }
  });
});

describe("one photograph's signed link", () => {
  it("is a cover render of the card's width when the card asks, the original otherwise", async () => {
    const { client, calls } = storage();
    expect(await signPhoto(client, A, true)).toContain("/render/image/sign/");
    await signPhoto(client, A, false);
    expect(calls.map((c) => c.path)).toEqual([A, A]);
    expect(calls[0].options).toEqual({ transform: { width: THUMB_WIDTH, height: 480, resize: "cover", quality: 75 } });
    expect(calls[1].options).toBeUndefined();
  });

  it("is absent when the storage refuses, and nothing is asked for a path that is not one", async () => {
    const { client, calls } = storage(new Set([B]));
    expect(await signPhoto(client, B, true)).toBeNull();
    expect(await signPhoto(client, "org/b.jpg", true)).toBeNull();
    expect(calls.map((c) => c.path)).toEqual([B]);
  });
});

describe("the link to a document's file", () => {
  it("is a download named as the register names it, or shown in the tab when asked", async () => {
    const { client, calls } = storage();
    await signedDocumentUrl(client, "org/bail.pdf", "Bail Apt 3B.pdf");
    await signedDocumentUrl(client, "org/bail.pdf", "Bail Apt 3B.pdf", true);
    expect(calls[0].options).toEqual({ download: "Bail Apt 3B.pdf" });
    expect(calls[1].options).toBeUndefined();
  });
});
