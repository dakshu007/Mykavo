/**
 * Typed API client for the MyKavo backend.
 *
 * Native: attaches the Better Auth session cookie (from SecureStore) plus
 * the app-managed workspace-selection cookie on every request - the backend
 * authenticates exactly as it does for the web dashboard. Web (dev preview):
 * browsers forbid manual Cookie headers, so requests rely on real browser
 * cookies instead.
 *
 * Session-expiry recovery: when an authenticated endpoint answers 401 the
 * client notifies subscribers (the tab shell signs out and returns to the
 * login screen) instead of leaving the user stranded on error states.
 */

import Constants from "expo-constants";
import { Platform } from "react-native";

import { API_BASE, authClient } from "./auth";
import { buildQuery } from "./query";
import { safeSecureStorage, WORKSPACE_KEY } from "./secure-storage";
import type {
  AccountDeletionResponse,
  AdminPulse,
  ApiErrorBody,
  WriterHomeResponse,
  WriterJobStatus,
  WriterPostResponse,
  WriterSiteResponse,
  WpDraftView,
  AutomationsResponse,
  BlogListResponse,
  MarketingResponse,
  TrackingResponse,
  TrackingShow,
  UserTrackingResponse,
  BlogPostStatus,
  BlogStatusResponse,
  AppAccessStatus,
  DiscoveryResponse,
  ChangeAction,
  ChangeDetailResponse,
  ChangesListResponse,
  MeResponse,
  OverviewResponse,
  ScanDetailResponse,
  ScansListResponse,
  ScanTriggerResponse,
  SearchConsoleResponse,
  UsageResponse,
  UsersResponse,
  AppRequestsResponse,
  WebsiteDetailResponse,
  WebsitesListResponse,
} from "./types";

export class ApiError extends Error {
  status: number;
  code?: string;
  scanId?: string;

  constructor(status: number, body: ApiErrorBody | null) {
    super(body?.error || `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.code = body?.code;
    this.scanId = body?.scanId;
  }
}

/* ------------------------- session-expiry signal -------------------------- */

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/** Subscribe to "the backend no longer accepts our session" events. */
export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // A listener must never break the API client.
    }
  }
}

/* --------------------------------- fetch ---------------------------------- */

function authHeaders(): Record<string, string> {
  if (Platform.OS === "web") return {};
  const parts: string[] = [];
  const sessionCookie = authClient.getCookie();
  if (sessionCookie) parts.push(sessionCookie);
  // The active-workspace cookie is set by the server via Set-Cookie, which
  // plain fetch does not persist on native - we mirror the selection locally
  // and replay it so every workspace-scoped endpoint sees it.
  const workspaceId = safeSecureStorage.getItem(WORKSPACE_KEY);
  if (workspaceId) parts.push(`mykavo-workspace=${workspaceId}`);
  return parts.length > 0 ? { Cookie: parts.join("; ") } : {};
}

/**
 * Tells MyKavo which app build is calling ("android/1.0.2"), so the team can
 * see who uses the app and on which version. Native only: the web preview
 * is a browser.
 */
function clientHeaders(): Record<string, string> {
  if (Platform.OS === "web") return {};
  return { "X-MyKavo-Client": `${Platform.OS}/${Constants.expoConfig?.version ?? "0"}` };
}

/**
 * The headers every authenticated request carries (session and workspace
 * cookies, client build). For callers that cannot use request() - the Ask
 * Kavo stream reads a body as it arrives.
 */
export function requestHeaders(): Record<string, string> {
  return { ...clientHeaders(), ...authHeaders() };
}

/** Tell the shell the session is gone (a 401 from a caller outside request()). */
export function reportUnauthorized(): void {
  notifyUnauthorized();
}

/**
 * Report which screen is open, for MyKavo's own usage tracking. The screen's
 * name only - nothing on it. Fire-and-forget: never delays or breaks the UI.
 */
export function reportScreen(name: string): void {
  if (Platform.OS === "web") return;
  void fetch(`${API_BASE}/api/activity`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...clientHeaders(), ...authHeaders() },
    body: JSON.stringify({ screen: name }),
  }).catch(() => undefined);
}

async function request<T>(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...clientHeaders(),
      ...authHeaders(),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...(Platform.OS === "web" ? { credentials: "include" as const } : {}),
  });

  if (!res.ok) {
    let body: ApiErrorBody | null = null;
    try {
      body = (await res.json()) as ApiErrorBody;
    } catch {
      // Non-JSON error body (e.g. HTML error page) - fall through.
    }
    if (res.status === 401) notifyUnauthorized();
    throw new ApiError(res.status, body);
  }

  return (await res.json()) as T;
}

const deletePath = (userId?: string) =>
  userId ? `/api/admin/users/${encodeURIComponent(userId)}/delete` : "/api/account/delete";

/* --------------------------------- reads --------------------------------- */

export const api = {
  me: () => request<MeResponse>("/api/mobile/me"),

  overview: () => request<OverviewResponse>("/api/mobile/overview"),

  websites: () => request<WebsitesListResponse>("/api/websites"),

  websiteDetail: (id: string) =>
    request<WebsiteDetailResponse>(`/api/mobile/websites/${id}`),

  changes: (filters?: {
    status?: "open" | "all";
    severity?: string;
    category?: string;
    websiteId?: string;
  }) =>
    request<ChangesListResponse>(
      `/api/mobile/changes${buildQuery({
        status: filters?.status,
        severity: filters?.severity,
        category: filters?.category,
        websiteId: filters?.websiteId,
      })}`,
    ),

  changeDetail: (id: string) =>
    request<ChangeDetailResponse>(`/api/mobile/changes/${id}`),

  scans: (websiteId?: string) =>
    request<ScansListResponse>(`/api/mobile/scans${buildQuery({ websiteId })}`),

  scanDetail: (id: string) =>
    request<ScanDetailResponse>(`/api/mobile/scans/${id}`),

  /* ------------------------------ mutations ------------------------------ */

  runScan: (websiteId: string) =>
    request<ScanTriggerResponse>(`/api/websites/${websiteId}/scan`, {
      method: "POST",
    }),

  triageChange: (id: string, action: ChangeAction) =>
    request<{ change: unknown }>(`/api/changes/${id}`, {
      method: "PATCH",
      body: { action },
    }),

  updateBaselineFromChange: (id: string) =>
    request<{ ok: true }>(`/api/changes/${id}/update-baseline`, {
      method: "POST",
    }),

  approveScan: (id: string) =>
    request<{ pagesBaselined: number; approvedChanges: number }>(
      `/api/scans/${id}/approve`,
      { method: "POST" },
    ),

  switchWorkspace: async (workspaceId: string) => {
    const result = await request<{ ok: true }>("/api/workspace/switch", {
      method: "POST",
      body: { workspaceId },
    });
    // Mirror the server's httpOnly cookie locally so native requests carry it.
    safeSecureStorage.setItem(WORKSPACE_KEY, workspaceId);
    return result;
  },

  /* --------------------------- adding a website -------------------------- */

  createWebsite: (input: { url: string; name?: string }) =>
    request<{ website: { id: string; name: string; url: string } }>("/api/websites", {
      method: "POST",
      body: input,
    }),

  discoverPages: (websiteId: string) =>
    request<DiscoveryResponse>(`/api/websites/${websiteId}/discover`, { method: "POST" }),

  setMonitoredPages: (websiteId: string, pages: { url: string; name?: string }[]) =>
    request<{ pages: unknown[] }>(`/api/websites/${websiteId}/pages`, {
      method: "PUT",
      body: { pages },
    }),

  /* ------------------------------- push --------------------------------- */

  registerPushDevice: (input: {
    token: string;
    platform: "ios" | "android";
    deviceName?: string;
  }) =>
    request<{ device: { id: string; enabled: boolean } }>("/api/mobile/push/register", {
      method: "POST",
      body: input,
    }),

  /** Ask the backend to push a test alert to this user's own devices. */
  sendTestPush: () =>
    request<{ queued: true; devices: number }>("/api/mobile/push/test", {
      method: "POST",
    }),

  unregisterPushDevice: (token: string) =>
    request<{ removed: number }>("/api/mobile/push/register", {
      method: "DELETE",
      body: { token },
    }),

  pauseWebsite: (id: string, paused: boolean) =>
    request<{ website: unknown }>(`/api/websites/${id}`, {
      method: "PATCH",
      body: { paused },
    }),

  /** Operator-only. 404s for everyone else - the gate is server-side. */
  usage: () => request<UsageResponse>("/api/mobile/usage"),

  /** Operator-only, same gate. Who has signed up, newest first. */
  users: () => request<UsersResponse>("/api/mobile/users"),

  /** Operator-only. Android app requests, pending first. */
  appRequests: () => request<AppRequestsResponse>("/api/mobile/app-requests"),

  /**
   * Approve or decline one request. Hits the SAME route the web dashboard
   * does, so a decision made on a phone is identical to one made at a desk -
   * including sending the approval email.
   */
  decideAppRequest: (id: string, action: "approve" | "decline") =>
    request<{ request: { id: string; status: AppAccessStatus }; emailSent: boolean }>(
      `/api/app-access/${encodeURIComponent(id)}`,
      { method: "PATCH", body: { action } },
    ),

  blogPosts: () => request<BlogListResponse>("/api/mobile/blog"),

  /** Operator-only. Who uses MyKavo where, filtered like the web Tracking page. */
  tracking: (filters?: { show?: TrackingShow; internal?: boolean }) =>
    request<TrackingResponse>(
      `/api/mobile/tracking${buildQuery({
        show: filters?.show && filters.show !== "all" ? filters.show : undefined,
        internal: filters?.internal ? "1" : undefined,
      })}`,
    ),

  /** Operator-only. One person's channels, timeline, pages and devices. */
  trackingUser: (userId: string) =>
    request<UserTrackingResponse>(`/api/mobile/tracking/${encodeURIComponent(userId)}`),

  /** What deleting an account removes. `userId`: someone else's, operator-only. */
  accountDeletion: (userId?: string) => request<AccountDeletionResponse>(deletePath(userId)),

  /** Delete the signed-in account, or (operator-only) someone who asked. */
  deleteAccount: (
    input: { confirm: string; reason?: string; feedback?: string; notify?: boolean },
    userId?: string,
  ) => request<{ ok: true; emailed?: boolean }>(deletePath(userId), { method: "POST", body: input }),

  /** Operator-only. Automated emails, flows and update emails. */
  automations: () => request<AutomationsResponse>("/api/mobile/automations"),

  /** Switch one automated email on or off - the web dashboard's own route. */
  setAutomationEnabled: (key: string, enabled: boolean) =>
    request<unknown>(`/api/admin/automations/${encodeURIComponent(key)}`, {
      method: "PATCH",
      body: { enabled },
    }),

  /** Turn a custom flow on or pause it - the web dashboard's own route. */
  setFlowStatus: (id: string, status: "ACTIVE" | "PAUSED") =>
    request<unknown>(`/api/admin/flows/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { status },
    }),

  /** Operator-only. Brevo setup, results, audiences and campaigns. */
  marketing: () => request<MarketingResponse>("/api/mobile/email-marketing"),

  /** Sync contacts to Brevo now - the web dashboard's own route. */
  syncMarketing: () =>
    request<unknown>("/api/admin/email-marketing/sync", { method: "POST", body: {} }),

  /** Every GSC-connected website in one call - the picker switches instantly. */
  searchConsole: () => request<SearchConsoleResponse>("/api/mobile/search-console"),

  /**
   * Publish or unpublish. Sends ONLY the status: the phone never holds a
   * post's markdown, so it cannot overwrite the body by round-tripping it.
   */
  setBlogPostStatus: (id: string, status: BlogPostStatus) =>
    request<BlogStatusResponse>(`/api/mobile/blog/${encodeURIComponent(id)}`, {
      method: "PATCH",
      // request() encodes the body itself; a pre-stringified one arrived as
      // a JSON string and the server rejected every publish.
      body: { status },
    }),

  /* ------------------------------ AI Writer ------------------------------ */

  writerHome: () => request<WriterHomeResponse>("/api/mobile/keywords"),

  writerSite: (websiteId: string) =>
    request<WriterSiteResponse>(`/api/mobile/keywords/${encodeURIComponent(websiteId)}`),

  writerPost: (postId: string) =>
    request<WriterPostResponse>(`/api/mobile/keywords/posts/${encodeURIComponent(postId)}`),

  /** Start keyword ideas ("deep") or a post ("write") - the web's own route. */
  startWriterJob: (websiteId: string, input: { kind: "deep" } | { kind: "write"; keyword: string }) =>
    request<{ jobId: string; reused: boolean }>(`/api/keywords/${encodeURIComponent(websiteId)}/jobs`, {
      method: "POST",
      body: input,
    }),

  writerJob: (jobId: string) =>
    request<WriterJobStatus>(`/api/keywords/jobs/${encodeURIComponent(jobId)}`),

  /** Queue the post as a WordPress draft - the web's own route. */
  sendToWordPress: (postId: string) =>
    request<{ draft: WpDraftView }>(`/api/keywords/posts/${encodeURIComponent(postId)}/wordpress`, {
      method: "POST",
      body: {},
    }),

  /* --------------------------- Command Center ---------------------------- */

  /** Operator-only. Everything the Command Center shows, in one call. */
  pulse: () => request<AdminPulse>("/api/mobile/admin/pulse"),

  /** The AI kill switch - the web dashboard's own route. */
  setAiPaused: (paused: boolean) =>
    request<{ paused: boolean }>("/api/admin/ai-pause", { method: "POST", body: { paused } }),

  muteWebsite: (id: string, muteHours: 1 | 8 | 24 | null) =>
    request<{ website: unknown }>(`/api/websites/${id}`, {
      method: "PATCH",
      body: { muteHours },
    }),
};

/** Source props for an authenticated backend image (screenshots, diffs). */
export function authedImageSource(path: string): {
  uri: string;
  headers?: Record<string, string>;
} {
  const headers = authHeaders();
  return {
    uri: `${API_BASE}${path}`,
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  };
}

export function screenshotPath(snapshotId: string): string {
  return `/api/snapshots/${snapshotId}/screenshot`;
}

export function diffPath(changeId: string): string {
  return `/api/changes/${changeId}/diff`;
}
