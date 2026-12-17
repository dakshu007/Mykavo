# MyKavo mobile app

Native companion app for [mykavo.app](https://mykavo.app) - React Native (Expo SDK 57, expo-router, TypeScript). Android-first, iOS works from the same codebase.

It signs into the SAME backend as the website (Better Auth cookie sessions, including TOTP 2FA and trust-device), reads via the `/api/mobile/*` JSON endpoints, and mutates through the exact same routes the web dashboard uses - so app and dashboard stay in sync in near-real-time (focus refetch + 3-20s polling, matching the web's own auto-refresh cadence).

## Layout

- `src/lib/theme.ts` - fx design tokens, ported 1:1 from `apps/web/src/app/globals.css` (light + dark)
- `src/lib/types.ts` - the `/api/mobile/*` response contract (mirror of `apps/web/src/app/api/mobile/*`)
- `src/lib/auth.ts` - Better Auth Expo client (SecureStore cookie storage); `EXPO_PUBLIC_API_URL` overrides the backend (defaults to production)
- `src/lib/api.ts` - typed API client; `src/lib/live.ts` - the polling/focus/foreground live-sync hook
- `src/components/` - UI kit (cards, badges, buttons) matching the web dashboard components
- `src/lib/push.ts` - push permissions, Expo token registration, tap-to-route (pure routing in `push-route.ts` so it is unit-testable)
- `src/app/` - expo-router screens: `login` (2FA), `(tabs)` Ask Kavo / Home (Overview) / Changes / Websites in the bar, with Scans / Settings / Command Center reached from the menu, plus `website/[id]`, `website/new` (add a site, `?url=` prefills), `change/[id]`, `scan/[id]`
- `src/lib/ask/` + `src/components/ask/` - Ask Kavo (Beta), see below

## Run it

This package is intentionally OUTSIDE the pnpm workspace (Metro prefers its own hoisted node_modules). Use npm here:

```bash
cd apps/mobile
npm install
npx expo start
```

That prints a QR code; open it in Expo Go on your phone. It talks to production.

Against a local backend: copy `.env.example` to `.env`, set `EXPO_PUBLIC_API_URL=http://<your-Mac-LAN-IP>:3010`, run the web dev server, then `npx expo start`.

## Admin-only areas

These screens appear only for accounts on an allowlist, set by environment
variables on the WEB app (they gate the API, not the phone):

| Screen | Where | Allowlist |
| --- | --- | --- |
| **Command Center** | the menu (round button beside the bar) | `ADMIN_EMAILS` |
| **Users** | Settings → Admin → Users | `ADMIN_EMAILS` |
| **Tracking** (list and per-person detail) | Settings → Admin → Tracking | `ADMIN_EMAILS` |
| **App requests** (approve / decline) | Settings → Admin → App requests | `ADMIN_EMAILS` |
| **Automations** (emails and flows on/off, update emails) | Settings → Admin → Automations | `ADMIN_EMAILS` |
| **Email marketing** (Brevo results, campaigns, sync now) | Settings → Admin → Email marketing | `ADMIN_EMAILS` |
| **Blog** (publish / unpublish) | Settings → Admin → Blog | `BLOG_ADMIN_EMAILS` |

Reads come from `/api/mobile/{usage,users,tracking,app-requests,automations,email-marketing,blog}`.
Changes use the website's own admin routes (`/api/app-access/[id]`,
`/api/admin/automations/[key]`, `/api/admin/flows/[id]`,
`/api/admin/email-marketing/sync`), so a change made on the phone is exactly
the one made at a desk. Editing email wording, flow steps and campaigns stays
on the website.

`/api/mobile/me` returns an `admin` object saying which to draw. That is a UX
hint only: `/api/mobile/usage` and `/api/mobile/blog` both re-check the
allowlist and answer 404 to everyone else, so the flags decide what is
rendered, never what is permitted. The field is optional in the mobile types
because a shipped APK can meet a server that predates it — such a build simply
shows no admin areas.

Blog lists posts and publishes or unpublishes them; it is deliberately not an
editor, and `/api/mobile/blog/[id]` accepts a status and nothing else, so the
phone cannot overwrite a post's body. Writing stays in the web editor, which
the screen links out to.

### The floating bar and adding a tab

The bar (`src/components/tab-bar.tsx`) draws exactly the routes in
`BAR_TABS`: Ask Kavo, Home, Changes, Websites. Every other tab route stays
registered (URLs and push links keep working) and is reached from the app
menu (`src/components/app-menu.tsx`), opened by the round button beside the
bar and the menu button in each tab header. To add a bar tab, add it to
`BAR_TABS` and to `SWIPE_ROUTES` in `src/app/(tabs)/_layout.tsx`; four or
five tabs fit a 360dp phone at 44dp or more each (`tab-geometry.test.ts`).

Hold and sweep: press and hold the bar, slide, lift. The gestures are
Reanimated worklets running on the UI thread and calling the pure geometry
in `src/lib/tab-geometry.ts` (every function there is a worklet); JS only
hears about a haptic tick per tab crossed and the final navigation. The
glass is expo-glass-effect's GlassView where the OS has liquid glass (iOS
26+); elsewhere (Android) `src/components/glass.tsx` draws a translucent
tint, hairline and top sheen with an outset `boxShadow` - no live blur,
which on Android costs a full-screen pass every frame.

## Ask Kavo (Beta)

The same chat as mykavo.app/ask, against the web's own `/api/ask/*` routes
with the session cookie, so conversations, proposals and approvals are
shared with the web. Entry points: the first tab, `mykavo://ask`,
`https://mykavo.app/ask` (Android App Link; `?q=` prefills, `?c=` opens a
chat kept on this phone) and "Ask Kavo about this" on a change.

- Streaming: `expo/fetch` (React Native's fetch buffers bodies) reads the
  NDJSON stream. `src/lib/ask/stream.ts` holds the web's rules - continue
  requests, slow-round counting, reconnect after a drop with the unfinished
  step trimmed, and a give-up message - so a status never hangs. Tested.
- Rendering: streamed text is applied to a ref and flushed to React every
  ~64ms; only the last message changes identity, and every row is memoised.
  Answers are parsed by `src/lib/ask/markdown.ts` (a small, tested parser:
  headings, lists, task lists, code, tables, quotes, the four
  `> [!CRITICAL|WARNING|TIP|OK]` callouts, links limited to http(s)/mailto).
- Storage: conversations, fix-list ticks, the draft and the chosen model
  live on the phone in AsyncStorage under the server's per-person
  `storageKey` (an index entry plus one entry per chat, because Android
  refuses single values much past 2MB). Rules in `local-store-core.ts`.
- Proposals: `src/components/ask/proposal-card.tsx` keeps the web's safety
  gate - nothing happens until Approve, Merge is enabled only when the
  server's `live.pr.gate.ok` is true and asks once more naming the site,
  the production deploy is polled, and rollback is behind a confirm.
- Connections are shown in the Chats sheet; connecting one (tokens) is done
  on mykavo.app. No voice input: SDK 57 has no speech-to-text without a new
  native module.
- App Links: Android verifies `https://mykavo.app/ask` against
  `https://mykavo.app/.well-known/assetlinks.json` (signing certificate
  SHA-256 for `app.mykavo.mobile`). Until the web serves it, the link opens
  in the browser (or asks), and `mykavo://ask` still opens the app.

---

## Build an installable Android APK

CI does this: **Actions -> android-apk -> Run workflow**. It produces a sideload
APK always, and a Play-ready AAB once the signing secrets exist. See
[RELEASING.md](./RELEASING.md) for the one-time setup (upload key, Firebase, EAS
project id) - those steps need accounts and cannot be done from CI.

Locally, if you have Android Studio:

```bash
npx expo run:android --variant release
```

A local build like that is debug-signed: fine for sideloading, rejected by Play.

`app.json` carries the package id (`app.mykavo.mobile`), the `mykavo://` scheme
and the brand icons; `app.config.js` layers on the EAS project id, versionCode
and google-services.json from the environment so switching accounts needs no
commit.

### Signing (do not regress)

Expo's prebuild template signs RELEASE builds with the DEBUG key - the
certificate `CN=Android Debug`, which Play rejects and whose password is public
knowledge. `plugins/with-release-signing.js` replaces it with a real
signingConfig from `ANDROID_KEYSTORE_*` env vars, refuses a partial credential
set rather than falling back, and CI re-reads the certificate off the built APK
so a debug-signed "release" fails the run instead of shipping.

### Licences

`npm run notices` regenerates `THIRD-PARTY-NOTICES.md` and the in-app licences
screen from the real production dependency closure (212 shipped packages). CI
runs `npm run notices:check` and fails if they have drifted - MIT, ISC, BSD and
Apache all require their notices to travel with the APK.

## Push notifications

This is the reason the app exists rather than a bookmark: alerts reach the phone
without anyone opening anything. Settings -> "Alerts on this phone" registers the
device; the worker sends at the same seam as email and Slack
(`apps/worker/src/push.ts`), so muted websites and severity thresholds already
apply. HIGH/CRITICAL ring through on the `critical-changes` Android channel;
everything quieter arrives at normal priority on `changes`.

**Two prerequisites, neither of which can be set from this repo alone. Until both
are done the toggle will refuse to turn on and say why - it never pretends to be
enabled.**

1. **An EAS project id.** Expo issues push tokens per project. Run `eas init` in
   this directory while signed in to the Expo account that owns the app; it
   writes `extra.eas.projectId` into `app.json`. Commit that.
2. **FCM credentials for Android.** A release APK needs Firebase Cloud Messaging
   to receive anything. Create a Firebase project, add an Android app with the
   package id `app.mykavo.mobile`, download `google-services.json` into this
   directory, and upload the FCM V1 service-account key to Expo
   (`eas credentials`). Expo Go dropped Android remote push in SDK 53, so
   testing needs a development or release build, not Expo Go.

`EXPO_ACCESS_TOKEN` on the worker is optional; set it to raise Expo's rate limits
for a high-volume project.

Devices that answer `DeviceNotRegistered` (app uninstalled, token rotated) are
disabled automatically with that reason recorded - Expo requires senders to stop,
and continuing is what gets a project rate-limited. Transient failures only
increment a counter, so a rate-limited send never unsubscribes a working phone.

## Reliability hardening (do not regress)

- `src/lib/secure-storage.ts` - EVERY SecureStore access goes through this crash-proof adapter. The Better Auth client reads the session cache synchronously at bundle evaluation; a raw read that throws (Android Keystore invalidation) is a PERMANENT crash-on-open loop. The adapter returns null and self-heals instead.
- `android.allowBackup: false` in app.json - Android auto-backup restores SecureStore ciphertext without its Keystore key, which is the main trigger for the above.
- Root `ErrorBoundary` in `src/app/_layout.tsx` - render crashes become a branded recovery screen with "Reset app data", never a dead app.
- 401 recovery in `src/app/(tabs)/_layout.tsx` - expired/revoked sessions sign out locally and return to /login instead of stranding the user.
- Tab-swipe gestures use `.runOnJS(true)` - plain JS thread, no release-build worklet risk.
- `src/lib/query.ts` instead of URLSearchParams (React Native's polyfill is partial).
- `src/lib/theme.ts` is a 1:1 port of the dashboard's `--fx-*` tokens. `primary`
  (MyKavo gold) is a BACKGROUND colour - #ffd400 is 1.39:1 as text on white. Gold
  text and icons must use `accent`. `theme-contrast.test.ts` asserts every pairing
  AND walks the screens for `palette.primary` used as a text colour, so this
  cannot come back.
- CI signs every APK with ONE stable key (repo secret `ANDROID_DEBUG_KEYSTORE_B64`, backup copy at `~/.fluxen/mykavo-android-debug.keystore` on the owner's Mac) so installed apps update in place. Replace with a proper keystore before any Play Store release.

## Tests

`npm test` - vitest over the pure logic in `src/lib` (formatters, theme mappings, query builder, poll cadence, storage failure modes). CI runs typecheck + lint + tests before every APK build; a red check means no APK ships.

## Backend coupling

The server side lives in `apps/web`: the `expo()` Better Auth plugin + `mykavo://` / `exp://` trusted origins in `src/lib/auth.ts`, and the read endpoints under `src/app/api/mobile/*`. If you change one of those response shapes, update `src/lib/types.ts` here to match.
