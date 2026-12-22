import { createHash } from "node:crypto";
import { ASK_ORIGIN } from "@/lib/ask/host";
import { HISTORY_FRAME_SCRIPT } from "@/lib/ask/history-move";

const SCRIPT_HASH = createHash("sha256").update(HISTORY_FRAME_SCRIPT).digest("base64");

/**
 * The hidden frame ask.mykavo.app opens once to bring over the chats this
 * browser saved on mykavo.app. It holds no data itself and may be framed by
 * ask.mykavo.app only, so next.config.ts leaves it out of the site-wide
 * X-Frame-Options and it sends its own headers.
 */
export function GET() {
  return new Response(`<!doctype html><meta charset="utf-8"><title>MyKavo</title><script>${HISTORY_FRAME_SCRIPT}</script>`, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; script-src 'sha256-${SCRIPT_HASH}'; frame-ancestors ${ASK_ORIGIN}`,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "strict-transport-security": "max-age=63072000; includeSubDomains",
      "x-robots-tag": "noindex",
    },
  });
}
