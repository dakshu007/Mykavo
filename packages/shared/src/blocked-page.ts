/**
 * Pages that show a visitor a challenge or a sign-in screen instead of their
 * content. Used by the comparison engine and by "Check what customers see".
 */

/**
 * Titles of bot-protection interstitials served instead of the real page.
 * Matched only when the BASELINE did not carry the same title, so a site that
 * genuinely uses one of these words as its title is never affected.
 */
const BOT_CHALLENGE_TITLES: RegExp[] = [
  /^just a moment\.*$/i, // Cloudflare managed challenge
  /^attention required!? \| cloudflare$/i, // Cloudflare block page
  /^checking your browser/i,
  /^ddos-guard$/i,
  /^please wait while we verify/i,
  /^verifying you are human/i,
  /^human verification$/i,
  /^access denied \| .*cloudflare/i,
];

/** True when a page title is a known bot-protection challenge, not page content. */
export function isBotChallengeTitle(title: string | null): boolean {
  const t = (title ?? "").trim();
  return t !== "" && BOT_CHALLENGE_TITLES.some((re) => re.test(t));
}

/**
 * Sign-in pages a site sends logged-out visitors to: a path segment like
 * /login, /signin, /sign-in, /auth, /sso, /checkpoint or /wp-login.php, or a
 * host like login.example.com / accounts.example.com.
 */
const LOGIN_PATH = /\/(log-?in|sign-?in|signin|auth|sso|checkpoint|wp-login\.php)(\/|\.|$)/i;
const LOGIN_HOST = /^(login|signin|auth|accounts|sso|id)\./i;

/** True when a URL is a sign-in page. */
export function isLoginUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return LOGIN_PATH.test(u.pathname) || LOGIN_HOST.test(u.hostname);
  } catch {
    return false;
  }
}
