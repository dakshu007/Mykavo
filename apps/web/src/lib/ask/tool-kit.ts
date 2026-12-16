import { credentialFor } from "@/lib/ask/connections";
import { asCredential, label, type Credential, type FetchLike, type Provider } from "@/lib/ask/providers";

/** Shared pieces of the Ask Kavo (Beta) connected-service tools. */

export interface ProviderToolResult {
  content: string;
  isError: boolean;
}

export const MAX_CHARS = 14_000;
export const MAX_FILE_CHARS = 40_000;

export interface ToolCtx {
  workspaceId: string;
  fetchImpl?: FetchLike;
  /** Tests inject credentials (or bare tokens); production reads the encrypted credential. */
  tokens?: Partial<Record<Provider, string | Credential | null>>;
}

export async function credentialOf(ctx: Pick<ToolCtx, "workspaceId" | "tokens">, provider: Provider): Promise<Credential | null> {
  if (ctx.tokens && provider in ctx.tokens) {
    const v = ctx.tokens[provider];
    return v ? asCredential(v) : null;
  }
  return credentialFor(ctx.workspaceId, provider);
}

export function ok(value: unknown, cap = MAX_CHARS): ProviderToolResult {
  let content = JSON.stringify(value);
  if (content.length > cap) content = JSON.stringify({ truncated: true, partial: content.slice(0, cap - 200) });
  return { content, isError: false };
}

export function fail(message: string): ProviderToolResult {
  return { content: JSON.stringify({ error: message }), isError: true };
}

export function notConnected(provider: Provider): ProviderToolResult {
  return fail(
    `${label(provider)} is not connected. The user can connect it in Ask Kavo: open Connections in the sidebar and follow the steps for ${label(provider)}.`,
  );
}

/** "https://www.Example.com/x" -> "www.example.com": how a typed site is matched against a service's list. */
export function hostOf(query: string): string {
  return query.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
}

export function clipText(s: string | null | undefined, n: number): string | null {
  if (s === null || s === undefined) return null;
  return s.length > n ? `${s.slice(0, n)}...` : s;
}
