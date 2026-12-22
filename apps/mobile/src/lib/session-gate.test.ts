import { describe, expect, it } from "vitest";

import { carriesSession, sessionGate } from "@/lib/session-gate";

const base = { hasSession: false, isPending: false, failedStatus: null, hasCookie: false, isOpen: false };

describe("sessionGate", () => {
  it("opens the app for a session and asks for sign-in when the server says there is none", () => {
    expect(sessionGate({ ...base, hasSession: true })).toBe("app");
    expect(sessionGate({ ...base, hasCookie: true })).toBe("login");
    expect(sessionGate({ ...base, hasCookie: true, failedStatus: 401 })).toBe("login");
  });

  it("opens the saved app when nobody could be asked", () => {
    expect(sessionGate({ ...base, hasCookie: true, failedStatus: 0 })).toBe("app");
    expect(sessionGate({ ...base, hasCookie: true, failedStatus: 503 })).toBe("app");
    expect(sessionGate({ ...base, failedStatus: 0 })).toBe("login");
  });

  it("stays open while it checks again", () => {
    expect(sessionGate({ ...base, isPending: true, hasCookie: true })).toBe("loading");
    expect(sessionGate({ ...base, isPending: true, hasCookie: true, isOpen: true })).toBe("app");
    expect(sessionGate({ ...base, isPending: true, isOpen: true })).toBe("loading");
  });
});

describe("carriesSession", () => {
  it("knows a session cookie from the others", () => {
    expect(carriesSession("__Secure-better-auth.session_token=abc; other=1")).toBe(true);
    expect(carriesSession("better-auth.two_factor=abc; better-auth.trust_device=1")).toBe(false);
    expect(carriesSession("better-auth.session_token=")).toBe(false);
    expect(carriesSession(null)).toBe(false);
  });
});
