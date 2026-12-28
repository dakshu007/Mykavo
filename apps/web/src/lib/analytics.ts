/**
 * Analytics foundation (spec §47). Event names are a stable vocabulary;
 * the provider is pluggable via NEXT_PUBLIC_ANALYTICS_PROVIDER.
 *
 * Phase 0 providers:
 *  - "console": logs events in development
 *  - "plausible": forwards to Plausible if its script is present
 *  - default: no-op
 *
 * No personal information is attached to events.
 */

export type AnalyticsEvent =
  // Product lifecycle (spec §47)
  | "account_created"
  | "onboarding_started"
  | "website_added"
  | "discovery_completed"
  | "baseline_started"
  | "baseline_completed"
  | "monitoring_enabled"
  | "scan_completed"
  | "change_detected"
  | "change_reviewed"
  | "change_approved"
  | "baseline_updated"
  | "change_alerts_kept"
  | "pricing_viewed"
  | "checkout_started"
  | "subscription_started"
  | "subscription_cancelled"
  // Phase 0 validation events
  | "waitlist_joined"
  | "tool_used"
  | "preview_viewed"
  | "cta_clicked"
  // Cookie banner answered. props: choice (all | essential), page
  | "cookie_consent"
  // Free Pro offer (floating Kavo). props: page
  | "pilot_offer_opened"
  | "pilot_applied"
  | "review_sent"
  // Homepage "Email me a free site audit" accepted. props: placement
  | "audit_requested"
  // WordPress plugin page
  | "wp_plugin_viewed"
  | "wp_plugin_downloaded"
  | "wp_plugin_directory_clicked"
  | "blog_ai_summary"
  | "blog_audio_play"
  | "blog_audio_progress"
  // Shopify app page
  | "shopify_app_viewed"
  // Chrome extension page
  | "chrome_extension_viewed"
  | "chrome_store_clicked"
  // Android app page
  | "android_app_viewed"
  // Platforms page
  | "platforms_viewed"
  // A platform card, picker entry or homepage chip was clicked.
  // props: platform (id), placement, status (live | request | soon)
  | "platform_clicked"
  // A call to action around the platforms page was clicked.
  // props: placement, target (signup | pricing | all_platforms | lineup)
  | "platforms_cta_clicked"
  // Video tutorials page
  | "tutorial_played"
  // A time-boxed offer (config/campaign.ts). props: campaign (id), placement
  | "campaign_banner_viewed"
  | "campaign_banner_clicked"
  | "dashboard_card_dismissed"
  | "ai_post_ready_toast_clicked"
  | "campaign_code_copied"
  | "seasonal_snow_toggled"
  | "ask_kavo_playbook"
  | "ask_kavo_keyword"
  | "ask_kavo_seo_fix"
  | "ask_kavo_question"
  | "ask_kavo_picture"
  // The /ask-kavo landing page
  | "ask_kavo_landing_viewed"
  | "ask_kavo_signup_prompt"
  // Black Friday page sections (lib/black-friday-tracking.ts). props: section,
  // and for clicks target (signup | anchor) and label; for the FAQ, question.
  // Every public page and blog post (components/analytics/page-tracker.tsx).
  // props: page, page_type, section; clicks add label, target and to.
  | "section_view"
  | "cta_click"
  | "bf_section_viewed"
  | "bf_cta_clicked"
  | "bf_faq_opened"
  // AI insights (lib/ai). props: changeId, or websiteId
  | "ai_explanation_shown"
  | "ai_weekly_summary_shown";

export type EventProps = Record<string, string | number | boolean>;

interface AnalyticsWindow extends Window {
  plausible?: (event: string, options?: { props?: EventProps }) => void;
  gtag?: (command: "event", name: string, params?: EventProps) => void;
}

export function track(event: AnalyticsEvent, props?: EventProps): void {
  if (typeof window === "undefined") return;

  const provider = process.env.NEXT_PUBLIC_ANALYTICS_PROVIDER;
  const w = window as AnalyticsWindow;

  // Google Analytics (gtag.js is loaded in the root layout in production):
  // product events flow there as GA4 custom events whenever it's present.
  w.gtag?.("event", event, props);

  if (provider === "plausible") {
    w.plausible?.(event, props ? { props } : undefined);
    return;
  }

  if (provider === "console" || process.env.NODE_ENV === "development") {
    console.info(`[analytics] ${event}`, props ?? {});
  }
}
