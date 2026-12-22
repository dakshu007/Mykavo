"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonCardHeader, SkeletonListRows } from "@/components/dashboard/skeleton";
import { endNavigation, usePendingPath } from "@/lib/nav-pending";

/** A page already loaded by hovering opens sooner than this, with no flash of grey. */
const GRACE_MS = 90;

/**
 * The part of the dashboard that changes from page to page. From the moment a
 * menu link is clicked until the new page is ready, it shows a loading state
 * in place of the old page (lib/nav-pending.ts).
 */
export function PageArea({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const pending = usePendingPath();
  const [waited, setWaited] = useState<string | null>(null);

  // The new page is here.
  useEffect(() => endNavigation(), [pathname]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      setWaited(pending);
      window.scrollTo({ top: 0 });
    }, GRACE_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  const loading = pending !== null && waited === pending && pending !== pathname;
  return (
    <>
      {loading ? (
        <div role="status" aria-label="Loading page" className="space-y-6">
          <Skeleton className="h-7 w-52" />
          <Card>
            <SkeletonCardHeader />
            <SkeletonListRows rows={6} />
          </Card>
        </div>
      ) : null}
      {/* Kept mounted while hidden, so going nowhere loses nothing. */}
      <div hidden={loading}>{children}</div>
    </>
  );
}
