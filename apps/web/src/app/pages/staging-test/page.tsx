import type { Metadata } from "next";
import { GardenLanding } from "@/components/landing-next/landing";
import { homeFaqJsonLd, homeJsonLd, homeMetadata } from "@/config/home";

/**
 * The redesigned homepage, for the founder to test before it replaces the
 * live one. It carries the homepage's own title, description and structured
 * data so they can be checked here, and is kept out of search: noindex, not
 * in the sitemap, linked from nowhere.
 */
export const metadata: Metadata = {
  ...homeMetadata,
  alternates: { canonical: "/pages/staging-test" },
  robots: { index: false, follow: true },
};

export default function StagingTestPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeFaqJsonLd) }} />
      <GardenLanding />
    </>
  );
}
