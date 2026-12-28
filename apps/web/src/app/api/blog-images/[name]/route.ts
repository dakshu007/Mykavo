import { NextResponse } from "next/server";
import { smallWebp } from "@mykavo/scanner/resize";
import { getDefaultStorage } from "@mykavo/scanner/storage";
import { AVATAR_WIDTH } from "@/lib/blog-authors";

/**
 * Public blog image serving (no auth - images are embedded in public blog
 * posts). Names are strictly validated against the upload route's format, so
 * no path traversal or arbitrary artifact reads are possible.
 *
 * ?w=160 serves a small copy for author photos, which sit on every post at
 * 64 pixels: the original was the heaviest file on most posts. One size only,
 * so nobody can make the server draw endless versions.
 */

const NAME_PATTERN = /^[a-z0-9]+\.(jpe?g|png|webp|gif)$/;

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

type Params = { params: Promise<{ name: string }> };

export async function GET(request: Request, { params }: Params) {
  const { name } = await params;
  if (!NAME_PATTERN.test(name)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const data = await getDefaultStorage().get(`blog-images/${name}`);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const wantsSmall = new URL(request.url).searchParams.get("w") === String(AVATAR_WIDTH);
  const small = wantsSmall ? await smallWebp(new Uint8Array(data), AVATAR_WIDTH) : null;
  if (small) {
    return new NextResponse(new Uint8Array(small), {
      headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable" },
    });
  }

  const extension = name.slice(name.lastIndexOf(".") + 1);
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "content-type": MIME_BY_EXTENSION[extension],
      // A small copy that failed gets another try soon.
      "cache-control": wantsSmall ? "public, max-age=300" : "public, max-age=31536000, immutable",
    },
  });
}
