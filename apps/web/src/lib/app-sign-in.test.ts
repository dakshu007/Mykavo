import { describe, expect, it } from "vitest";
import { endsInApp, googleSignInState, withoutBrowserSession } from "./app-sign-in";

describe("the app's Google sign-in", () => {
  it("only forwards to Google", () => {
    expect(googleSignInState("https://accounts.google.com/o/oauth2/v2/auth?state=abc")).toBe("abc");
    for (const bad of [
      "https://evil.example/?state=abc",
      "https://accounts.google.com.evil.example/?state=abc",
      "https://accounts.google.com@evil.example/?state=abc",
      "https://user:pw@accounts.google.com/?state=abc",
      "http://accounts.google.com/?state=abc",
      "https://accounts.google.com/?state=abc&state=def",
      "https://accounts.google.com/",
      "javascript:alert(1)",
      undefined,
    ]) {
      expect(googleSignInState(bad), String(bad)).toBeNull();
    }
  });

  it("only plants the cookie for a sign-in the app started", () => {
    expect(endsInApp(JSON.stringify({ callbackURL: "mykavo://" }))).toBe(true);
    expect(endsInApp(JSON.stringify({ callbackURL: "/dashboard" }))).toBe(false);
    expect(endsInApp("not json")).toBe(false);
    expect(endsInApp(null)).toBe(false);
  });

  it("does not leave the browser signed in, and leaves web sign-ins alone", () => {
    const back = (location: string) => new Response(null, { status: 302, headers: { location, "set-cookie": "session=1" } });
    const app = withoutBrowserSession(back("mykavo://?cookie=session"));
    expect(app.headers.get("set-cookie")).toBeNull();
    expect(app.headers.get("location")).toBe("mykavo://?cookie=session");
    expect(app.status).toBe(302);
    expect(withoutBrowserSession(back("/dashboard")).headers.get("set-cookie")).toBe("session=1");
  });
});
