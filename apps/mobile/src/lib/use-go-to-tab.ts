/**
 * Go to a tab from anywhere. Inside the tabs that is a plain switch; from a
 * screen above them it closes back down to the tabs, because `navigate` would
 * stack a second copy of the whole tab bar on top of the first.
 */

import { useRouter, type Href } from "expo-router";
import { useCallback } from "react";

import { useAppShell } from "@/components/app-shell";

export function useGoToTab(): (href: Href) => void {
  const router = useRouter();
  const inTabs = useAppShell() !== null;
  return useCallback(
    (href: Href) => {
      if (inTabs || !router.canDismiss()) router.navigate(href);
      else router.dismissTo(href);
    },
    [inTabs, router],
  );
}
