import { z } from "zod";

/** A stored blog post proposal: what to write, then the job and the draft it became. */
const payloadSchema = z.object({
  websiteId: z.string().min(1),
  host: z.string(),
  keyword: z.string().min(2).max(120),
  notes: z.string().max(2000).default(""),
  jobId: z.string().optional(),
  postId: z.string().optional(),
});
export type BlogPostPayload = z.infer<typeof payloadSchema>;

export function parseBlogPayload(payload: unknown): BlogPostPayload | null {
  const p = payloadSchema.safeParse(payload);
  return p.success ? p.data : null;
}

export interface BlogPostView {
  websiteId: string;
  keyword: string;
  /** The finished draft, once there is one. */
  postId: string | null;
  /** While it is being written. */
  progress?: number;
  step?: string | null;
  /** Before approval: AI posts left this month; null when unlimited. */
  left?: number | null;
  /** Before approval: the business details still need confirming. */
  needsSetup?: boolean;
}
