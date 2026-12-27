import type { Instrumentation } from "next";

/**
 * Turns on the error alarm when the server starts, and reports errors Next.js
 * itself catches: a page that fails to draw, a route or action that throws.
 * Everything we log as an error is reported too (lib/logger.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startErrorAlarm } = await import("./lib/error-alarm");
    startErrorAlarm();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportRequestError } = await import("./lib/error-alarm");
    await reportRequestError(error, request.method, context.routePath);
  }
};
