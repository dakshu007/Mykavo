# MyKavo — Architecture

> Know what changed. Fix what matters.

MyKavo is a website change detection and regression monitoring SaaS. This document describes the target architecture and how the codebase evolves toward it phase-by-phase.

## 1. Architectural Style

**Modular monolith with separate worker processes.**

- One Next.js application serves the marketing site, dashboard, and application APIs.
- Separate worker processes (introduced in Phase 3) execute long-running scans with Playwright.
- Shared logic lives in workspace packages so web and workers consume the same code.
- No microservices. No premature service boundaries.

## 2. High-Level Flow

```
Browser
  ↓
Next.js Web App (marketing + dashboard)
  ↓
API Layer (Next.js Route Handlers)
  ↓
PostgreSQL (Prisma)
  ↓
Background Job System (Trigger.dev or BullMQ + Redis)
  ↓
Scan Workers
  ↓
Playwright Browser Pool
  ↓
Website Scanner → Normalized Page Snapshot
  ↓
Comparison Engine → Change Events
  ↓
Severity Engine
  ↓
Notification Engine → Email (Resend) + Dashboard
```

**Rule: scanning is always asynchronous.** No HTTP request handler ever waits for a full website scan.

## 3. Repository Structure

```
apps/
  web/                 # Next.js app: marketing, dashboard, APIs
  worker/              # Scan workers (Phase 3+)
packages/
  database/            # Prisma schema + client (Phase 1+)
  scanner/             # Playwright scanning + snapshot capture (Phase 3+)
  comparison-engine/   # Deterministic snapshot comparison (Phase 5+)
  severity-engine/     # Centralized severity rules (Phase 5+)
  billing/             # Stripe + plan limits (Phase 8+)
  email/               # Resend + React Email templates (Phase 7+)
  shared/              # URL normalization, SSRF guard, types, utils
  config/              # Shared tsconfig/eslint/plan configuration
infra/                 # Deployment / IaC notes
docs/                  # This documentation
```

Tooling: pnpm workspaces (+ Turborepo when the worker app lands). Phase 0 ships only `apps/web` plus `docs/`.

## 4. Technology Stack

| Concern | Choice |
|---|---|
| Frontend | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Lucide |
| Forms/validation | React Hook Form + Zod |
| Database | PostgreSQL + Prisma |
| Auth | Better Auth |
| Payments | Stripe (Checkout, Portal, Webhooks, Subscriptions) |
| Background jobs | **pg-boss** (PostgreSQL-backed queue — zero extra infra; chosen over BullMQ+Redis to stay zero-budget) |
| Browser automation | Playwright (bundled Chromium) |
| Email | Resend + React Email |
| Object storage | Local disk in dev behind an `ArtifactStorage` interface → Cloudflare R2 free tier in prod. Screenshots never live in Postgres |

## 5. Core Domain Concepts

- **Workspace** — owns websites, subscription, usage, notification settings.
- **Website** — a monitored site with scan frequency and status lifecycle (PENDING → DISCOVERING → BASELINING → ACTIVE / PAUSED / ERROR).
- **MonitoredPage** — a specific URL under a website selected for monitoring.
- **Scan** — one execution (BASELINE / SCHEDULED / MANUAL) producing PageSnapshots.
- **PageSnapshot** — normalized capture: HTTP result, hashes (raw HTML, normalized DOM, visible text), SEO metadata, screenshot key, links, scripts, performance metrics.
- **Baseline** — the approved snapshot for a page. New scans compare against the *approved baseline*, not merely the previous scan.
- **ChangeEvent** — a detected, categorized, severity-scored difference with previous/current values.
- **MonitoredElement** — user-defined conversion element (selector + expectations).

See [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md) for the full model.

## 6. Comparison Model

```
Approved Baseline ── compare ──> Current Scan
                        ↓
                  Change Events (categorized, severity-scored)
                        ↓
        User approves expected change  →  new Baseline version (old → SUPERSEDED)
        User fixes unexpected change   →  next scan resolves the event
```

Detection is **deterministic** — value vs value, hash vs hash, pixel diff vs threshold. No AI in the detection path. Results must be reproducible and explainable.

## 7. Scan Pipeline (Phase 3+)

```
SCAN_WEBSITE job
  → create Scan row
  → fan out SCAN_PAGE jobs (per monitored page)
      → SSRF validation → Playwright navigation → stabilization
      → extract DOM/text/SEO/links/scripts/perf → screenshot → hashes
      → persist PageSnapshot
  → COMPARE_PAGE jobs (snapshot vs approved baseline)
      → change events + severity
  → scan summary rollup
  → SEND_NOTIFICATIONS (grouped per scan/website)
```

Workers scale horizontally, retry idempotently, tolerate partial failures, and shut down gracefully. Browser concurrency is pooled and capped (max browsers per worker, max pages per browser, restart after N uses).

### Ask Kavo chat (ask.mykavo.app)

- **30 second requests.** The web host ends every request at 30 seconds, whatever `maxDuration` says. An answer is written over several requests: each one starts new work only in its first 15 seconds, saves what it has, and the browser asks `/api/ask/continue` for the rest (`apps/web/src/lib/ask/agent.ts`, `turns.ts`).
- **Models.** Kavo Swift, Kavo Pro and Kavo Max are our names for the Claude models in `apps/web/src/lib/ask/limits.ts`, the only place that maps them. If one is not available to the API key, the version before it answers.
- **The plan beside the chat** (`plan-panel.tsx`, `ui-plan.ts`) is the newest fix list Kavo wrote in the conversation. Nothing extra is stored: ticks live with the conversation in the browser.
- **Findings** (`> [!CRITICAL]` and friends) and a "Do this first" heading in the answer's markdown become cards (`ask-markdown.tsx`).
- **Reading aloud** uses the device's own voices (`listen-player.tsx`, `ui-voices.ts`), so it costs nothing and no text leaves the browser.
- **The site under the box** (`site-picker.tsx`, `chosen-site.ts`) is remembered in the browser and sent with each question as its own marked block, after the server checks the website is in the workspace. A website named in the question wins.
- **Search Console** (`/console`, Connections) reuses the per-website Google sign-in at `/api/gsc/connect`; numbers come from the stored daily sync, never live.
- **Connected services.** `providers.ts` names every service, checks a key before it is stored (AES-256-GCM, `IntegrationCredential`) and makes the calls. The first nine have their own tools (`provider-tools.ts`, `platform-tools.ts`). The rest are read only behind one tool, `connected_service` (`more-services.ts`, `extra-services.ts`, `cloud-services.ts`, `dns-services.ts`, `site-services.ts`, `network-services.ts`, shared helpers in `service-kit.ts`). So are GitHub Actions, GitLab CI/CD, GitHub Pages, Cloudflare Pages and Workers and AWS CodeDeploy, which use the GitHub, GitLab, Cloudflare or AWS connection already there (`more-services.ts`, `linked-services.ts`), so the tool list stays short.
- **Adding a read-only service**: add it to `MORE_PROVIDERS`, `LABELS` and `PROVIDER_GROUPS` (`providers.ts`), its guide and fields (`more-help.ts`), then `SERVICE_READS`, a reader and a check in `more-services.ts` (or the `_READS`, `_READERS` and `_VERIFY` of `extra-services.ts`, `cloud-services.ts`, `dns-services.ts`, `site-services.ts` or `network-services.ts`), its line in `ui-connections.ts`, and its logo. Tests fail until each is there. Rules: ask for the least access, answer field by field (these APIs also return keys, environment variables and people's details), never request orders, customers or contacts, and use `hosted: true` when the host is the customer's own, so the call is pinned to a checked public address. A key can have four parts: `site`, `user`, `team` and the secret `token`.
- **Pictures** (`images.ts`, `image-input.ts`, `ui-images.ts`, `ask-images.tsx`). The browser redraws each picture as a JPEG (which drops hidden file data such as location), keeps it in IndexedDB per person, and names it in the saved conversation. Every request brings the conversation's latest three. The server stores only a `kavo_image` note (id and file name) in `ask_message.content` and swaps the picture in when it calls the model, so no picture reaches PostgreSQL, R2 or the logs. A picture that was not sent becomes a line saying so. If the model refuses a picture, the answer goes on without it. The phone app does not send pictures yet.
- **Per device choices** (sidebar width, plan minimised, answer style, voice) are in `ui-prefs.ts`.

### Check what customers see (Ask Kavo)

A one-page, on-demand check next to the scan pipeline. It reuses the scanner, the browser pool, artifact storage and monitored elements.

```
Question in Ask Kavo
  → check_customer_view tool: plan, role, workspace, same-site and credit checks;
    every expected value must have been said in the chat        apps/web/src/lib/ask/customer-check.ts
  → AskProposal row (kind "customer_check", status "checking")   packages/database/src/customer-check.ts
  → customer-check queue → worker, shared browser pool           apps/worker/src/customer-check.ts
      → robots.txt → scanPage with an `inspect` hook → page view → links followed hop by hop
                                                                 packages/scanner/src/customer-check.ts
      → fixed rules decide pass / fail / could not check         packages/shared/src/customer-check.ts, money.ts
  → result + credits written in one transaction (once per run, free when it could not check)
  → card in the chat                                             apps/web/src/components/ask/customer-check-card.tsx
  → "Keep watching this" → MonitoredPage + MonitoredElement → normal scheduled scans and alerts
```

- The AI only turns the question into checks and explains the result. It never decides one.
- "Could not check" is its own outcome. It is never shown as a pass or a fail.
- Limits and the credit price live in `packages/shared/src/customer-check.ts`. One check runs at a time per workspace.
- "This text is NOT visible" can be checked but not watched: a monitored element follows one spot on a page, not the absence of a text.
- What the check saw is written to the page's active baseline as a `MonitoredElementResult`, so the next scan already compares. No pinned text is saved, so approving an expected change works as usual.

## 8. False-Positive Defense (core feature, not polish)

- Scan stabilization: DOMContentLoaded + fonts + bounded network-quiet + post-load delay; animations/transitions disabled; volatile attributes stripped.
- DOM normalization pipeline before hashing (comments, nonces, hydration attributes, whitespace, configured ignores).
- Screenshot determinism: fixed viewport/scale/browser/locale/timezone, masks, ignored selectors.
- Configurable thresholds; visual diff % alone never sets final severity.
- Grouped alerts ("17 internal links became broken"), consecutive-scan confirmation for flappy signals.
- **From a difference to an alert** (`apps/worker/src/compare-scan.ts`): find differences (`packages/comparison-engine`), score them (`packages/severity-engine`; `null` means nobody can act on it, so it is dropped), look again at what may be a glitch (page errors, broken links; scripts and response times wait for a second scan, brought forward to an hour from now when an important script is missing), then `selectAlerts` (`comparison-engine/src/alerts.ts`) drops what is already open, joins the same change on several pages into one event, and applies what the website's own history says.
- **Grouped changes** have no `monitoredPageId`; their pages are in `metadata.pages`. Read them with `@mykavo/shared/change-groups` (`groupedPages`, `changeLocation`), never by hand.
- **Learning** is a fixed rule over the last 120 days of the same website (`learnFrom`), never AI and never CRITICAL. It lowers the severity below the alert level and records why in `metadata.learned`. "Alert me about this" sets `metadata.keepAlerting`, which wins from then on.
- **Closing**: `closeWhatIsOver` marks an open change RESOLVED when the scan no longer finds it.

## 9. Security Posture

MyKavo fetches user-supplied URLs, so the scanner is treated as hostile territory. Full SSRF pipeline (scheme allowlist, DNS resolution, private/reserved/metadata IP blocking, redirect revalidation, size/time caps, rate limits) is documented in [SECURITY_MODEL.md](./SECURITY_MODEL.md). Every discovered URL is independently re-validated. Scanned HTML is never rendered unsanitized.

## 10. Cost Control

Plan-based caps on pages, frequency, history; browser reuse; screenshot compression + R2 lifecycle rules; scan deduplication (idempotency keys / DB locks); conditional external-link checking; controlled worker concurrency. Cost per scan/page/screenshot/GB is tracked as an operational metric.

## 11. Phase 0 Slice (current)

Phase 0 ships only validation assets inside `apps/web`:

- Marketing landing page + pricing page (SEO metadata, responsive).
- Dashboard **preview** (static mock states, real design system — no backend).
- Waitlist capture (API route + local persistence, swappable to Postgres in Phase 1).
- Free tool #1: **Website Change Detector** (server-side fetch behind the same SSRF guard module the real scanner will use).
- Analytics foundation (`lib/analytics.ts`, pluggable provider).

The SSRF guard and URL normalization modules written in Phase 0 are the seeds of `packages/shared` — they move, they are not rewritten.
