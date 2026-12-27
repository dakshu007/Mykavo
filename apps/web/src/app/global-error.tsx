"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/client-error";

/**
 * The last resort: the whole page failed, styles included, so everything it
 * needs is written here.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => reportClientError("page", error), [error]);
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#FBFAF3",
          color: "#151515",
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        }}
      >
        <title>Something went wrong - MyKavo</title>
        <main role="alert" style={{ maxWidth: 440, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 28, lineHeight: 1.2, margin: 0 }}>This page could not be shown</h1>
          <p style={{ fontSize: 16, lineHeight: 1.6, color: "#5B5B52" }}>
            Something went wrong on our side and we have been told about it. Your monitoring is not affected.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              marginTop: 8,
              padding: "14px 28px",
              fontSize: 16,
              fontWeight: 600,
              color: "#151515",
              background: "#FFD400",
              border: "1.5px solid #151515",
              borderRadius: 999,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
