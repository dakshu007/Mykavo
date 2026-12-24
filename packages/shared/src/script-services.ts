/**
 * Known third-party script services (spec §21).
 * Single source of truth for mapping a script URL to a recognizable service
 * name - used by the free tools and the comparison engine. Keep the list
 * ordered: more specific patterns (e.g. gtag.js) before broader ones (GTM).
 *
 * A name here also means "not an unknown script": adding one of these is LOW,
 * where a script nobody recognises is MEDIUM. List only services that are
 * common and identifiable by their own domain, never a general file host.
 */

export const SCRIPT_SERVICES: ReadonlyArray<readonly [RegExp, string]> = [
  [/googletagmanager\.com\/gtag\//i, "Google Analytics"],
  [/googletagmanager\.com/i, "Google Tag Manager"],
  [/google-analytics\.com|googleanalytics/i, "Google Analytics"],
  [/connect\.facebook\.net/i, "Meta Pixel"],
  [/js\.stripe\.com/i, "Stripe"],
  [/hotjar\.com/i, "Hotjar"],
  [/intercom(?:cdn)?\.(io|com)/i, "Intercom"],
  [/hs-scripts\.com|hubspot/i, "HubSpot"],
  [/clarity\.ms/i, "Microsoft Clarity"],
  [/plausible\.io/i, "Plausible"],
  // Google's ad network loads helpers from several domains, and which ones
  // appear depends on the ad served: one service, not five unknown scripts.
  [/\/\/([\w-]+\.)*(googlesyndication\.com|doubleclick\.net|googleadservices\.com|adtrafficquality\.google|adservice\.google\.com)\//i, "Google Ads"],
  [/\/\/([\w-]+\.)*simpleanalytics(cdn)?\.com\//i, "Simple Analytics"],
  [/\/\/([\w-]+\.)*posthog\.com\//i, "PostHog"],
  [/\/\/([\w-]+\.)*usefathom\.com\//i, "Fathom"],
  [/\/\/([\w-]+\.)*(mxpnl|mixpanel)\.com\//i, "Mixpanel"],
  [/\/\/([\w-]+\.)*amplitude\.com\//i, "Amplitude"],
  [/\/\/([\w-]+\.)*segment\.com\//i, "Segment"],
  [/\/\/([\w-]+\.)*cloudflareinsights\.com\//i, "Cloudflare Web Analytics"],
  [/\/\/analytics\.tiktok\.com\//i, "TikTok Pixel"],
  [/\/\/snap\.licdn\.com\//i, "LinkedIn Insight Tag"],
  [/\/\/s\.pinimg\.com\/ct\//i, "Pinterest Tag"],
  [/\/\/static\.ads-twitter\.com\//i, "X Pixel"],
  [/\/\/bat\.bing\.(com|net)\//i, "Microsoft Ads"],
  [/\/\/([\w-]+\.)*paypal(objects)?\.com\//i, "PayPal"],
  [/\/\/cdn\.paddle\.com\//i, "Paddle"],
  [/\/\/checkout\.razorpay\.com\//i, "Razorpay"],
  [/\/\/([\w-]+\.)*crisp\.chat\//i, "Crisp"],
  [/\/\/([\w-]+\.)*tawk\.to\//i, "Tawk.to"],
  [/\/\/static\.zdassets\.com\//i, "Zendesk"],
  [/\/\/([\w-]+\.)*klaviyo\.com\//i, "Klaviyo"],
  [/\/\/([\w-]+\.)*calendly\.com\//i, "Calendly"],
  [/\/\/([\w-]+\.)*(recaptcha\.net|google\.com)\/recaptcha\/|\/\/www\.gstatic\.com\/recaptcha\//i, "reCAPTCHA"],
  [/\/\/([\w-]+\.)*hcaptcha\.com\//i, "hCaptcha"],
  [/\/\/challenges\.cloudflare\.com\//i, "Cloudflare Turnstile"],
  [/\/\/www\.youtube(-nocookie)?\.com\//i, "YouTube"],
  [/\/\/player\.vimeo\.com\//i, "Vimeo"],
  [/\/\/maps\.google(apis)?\.com\//i, "Google Maps"],
];

/** Services whose loss costs measurement or money: losing one is worth an email. */
const VITAL_SERVICES: ReadonlySet<string> = new Set([
  "Google Analytics",
  "Google Tag Manager",
  "Meta Pixel",
  "Stripe",
  "Hotjar",
  "HubSpot",
  "Intercom",
  "Microsoft Clarity",
  "Plausible",
  "Simple Analytics",
  "PostHog",
  "Fathom",
  "Mixpanel",
  "Amplitude",
  "Segment",
  "TikTok Pixel",
  "LinkedIn Insight Tag",
  "Pinterest Tag",
  "X Pixel",
  "Microsoft Ads",
  "PayPal",
  "Paddle",
  "Razorpay",
]);

/** Vital, but payments and support chat rather than analytics or marketing tags. */
const NOT_ANALYTICS: ReadonlySet<string> = new Set(["Stripe", "PayPal", "Paddle", "Razorpay", "Intercom"]);

/** Identify a known service from a script URL. Returns null when unknown. */
export function identifyScriptService(src: string): string | null {
  return SCRIPT_SERVICES.find(([re]) => re.test(src))?.[1] ?? null;
}

/** True when losing this service breaks measurement or payments. */
export function isVitalScriptService(service: string | null): boolean {
  return service !== null && VITAL_SERVICES.has(service);
}

/**
 * True for analytics, tag manager and marketing tags whose loss is worth an
 * email. Sites often load these only after the first interaction or some
 * seconds after load, so a missing one is looked for a little longer.
 */
export function isAnalyticsScriptService(service: string | null): boolean {
  return service !== null && isVitalScriptService(service) && !NOT_ANALYTICS.has(service);
}
