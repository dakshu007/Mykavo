import { describe, expect, it } from "vitest";
import { createErrorReporter, errorAlarmDsn } from "./error-reporter";

const DSN = "https://0123456789abcdef0123456789abcdef@o1.ingest.example.com/2";

function setup(status = 200) {
  const sent: string[] = [];
  const reporter = createErrorReporter({
    dsn: DSN,
    release: "abc123",
    send: async (_url, body) => {
      sent.push(typeof body === "string" ? body : new TextDecoder().decode(body));
      return status;
    },
  });
  return { sent, reporter };
}

describe("createErrorReporter", () => {
  it("sends one cleaned event with its stack, release and group", async () => {
    const { sent, reporter } = setup();
    reporter.report("ask: apply failed", { proposalId: "p1", email: "dana@example.com" }, new Error("no answer for dana@example.com"));
    await reporter.flush();
    expect(sent).toHaveLength(1);
    const event = JSON.parse(sent[0]!.split("\n")[2]!) as Record<string, never>;
    expect(event).toMatchObject({
      release: "abc123",
      environment: "production",
      fingerprint: ["ask: apply failed", "Error", ""],
      extra: { proposalId: "p1" },
      exception: { values: [{ type: "ask: apply failed", value: "no answer for [email]" }] },
    });
    expect(sent[0]).toContain("error-reporter.test.ts");
    expect(sent[0]).not.toContain("dana@");
    for (const field of ["request", "user", "breadcrumbs", "vars", "server_name"]) expect(sent[0]).not.toContain(`"${field}"`);
  });

  it("does not flood: a repeating failure is sent a few times", async () => {
    const { sent, reporter } = setup();
    for (let i = 0; i < 50; i++) reporter.report("pg-boss error", {}, new Error("down"));
    await reporter.flush();
    expect(sent).toHaveLength(5);
  });

  it("never throws, whatever it is given or the network does", async () => {
    const { reporter } = setup(500);
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(() => reporter.report("x", loop, loop)).not.toThrow();
    await expect(reporter.flush()).resolves.toBeUndefined();
  });
});

describe("errorAlarmDsn", () => {
  const live = { NODE_ENV: "production", APP_URL: "https://mykavo.app" };
  it("is on only for the real site", () => {
    expect(errorAlarmDsn("web", live)).toMatch(/^https:/);
    expect(errorAlarmDsn("worker", { ...live, APP_URL: "https://mykavo.app/" })).toMatch(/^https:/);
    expect(errorAlarmDsn("web", { ...live, NODE_ENV: "development" })).toBeNull();
    expect(errorAlarmDsn("web", { ...live, APP_URL: "http://localhost:3000" })).toBeNull();
    expect(errorAlarmDsn("web", { ...live, CI: "true" })).toBeNull();
    expect(errorAlarmDsn("web", { ...live, SENTRY_DSN: "off" })).toBeNull();
    expect(errorAlarmDsn("web", { ...live, SENTRY_DSN: DSN })).toBe(DSN);
  });
});
