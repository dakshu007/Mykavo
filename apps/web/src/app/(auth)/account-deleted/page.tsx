import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Account deleted",
  robots: { index: false, follow: false },
};

/** Where Settings sends someone once their account is gone. Says nothing about who. */
export default function AccountDeletedPage() {
  return (
    <div>
      <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">Your account is deleted</h1>
      <p className="mt-3 text-[15px] leading-7 text-ink-secondary">
        Your data is gone and monitoring has stopped. We sent a confirmation to your email, and you will not hear from us
        after that. Thank you for trying MyKavo.
      </p>
      <p className="mt-3 text-[15px] leading-7 text-ink-secondary">
        Anything you want to tell us? Write to{" "}
        <a href="mailto:support@mykavo.app" className="font-medium text-ink underline underline-offset-4">
          support@mykavo.app
        </a>
        .
      </p>
      <ButtonLink href="/" variant="secondary" className="mt-7">
        Back to MyKavo
      </ButtonLink>
    </div>
  );
}
