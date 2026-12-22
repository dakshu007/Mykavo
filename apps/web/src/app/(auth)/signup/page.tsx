import type { Metadata } from "next";
import { withSocial } from "@/lib/social-metadata";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth, googleEnabled } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { safeNextPath } from "@/lib/team";

export const metadata: Metadata = withSocial({
  title: "Create your account",
  description: "Create a free MyKavo account and start monitoring your first website.",
  robots: { index: false },
});

/** The question someone typed into Ask Kavo before signing up. It is sent the moment they are in. */
function askedQuestion(next: string | null): string | null {
  if (!next?.startsWith("/ask?")) return null;
  return new URLSearchParams(next.slice("/ask?".length)).get("q")?.trim() || null;
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; provider?: string }>;
}) {
  // Only same-origin relative paths - never an open redirect.
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(next ?? "/dashboard");

  const question = askedQuestion(next);

  return (
    <AuthForm
      mode="signup"
      googleEnabled={googleEnabled}
      redirectTo={next ?? undefined}
      autoGoogle={params.provider === "google"}
      heading={
        question
          ? {
              eyebrow: "One step to your answer",
              title: "Kavo is ready.",
              subtitle: (
                <>
                  Create your free account and Kavo starts on this right away:{" "}
                  <span className="break-words font-medium text-ink">
                    {question.length > 140 ? `${question.slice(0, 140).trimEnd()}...` : question}
                  </span>
                </>
              ),
            }
          : {
              eyebrow: "Create account",
              title: "Start watching.",
              subtitle: "You start on the Free plan and can upgrade any time. No credit card required.",
            }
      }
    />
  );
}
