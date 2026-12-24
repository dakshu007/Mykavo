import { describe, expect, it } from "vitest";
import { isAnalyticsScriptService } from "./script-services";

describe("isAnalyticsScriptService", () => {
  it.each(["Google Analytics", "Google Tag Manager", "Meta Pixel", "Microsoft Clarity", "Plausible"])("%s is one", (s) => {
    expect(isAnalyticsScriptService(s)).toBe(true);
  });

  it.each(["Stripe", "PayPal", "Intercom", "YouTube", "reCAPTCHA", null])("%s is not", (s) => {
    expect(isAnalyticsScriptService(s)).toBe(false);
  });
});
