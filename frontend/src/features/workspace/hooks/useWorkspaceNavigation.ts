"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  buildWorkspaceSearch,
  parseWorkspaceSearch,
  type WorkspaceNavigationState,
} from "../model/workspaceNavigation";

export function useWorkspaceNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const state = parseWorkspaceSearch(searchParams);

  const navigate = useCallback((next: WorkspaceNavigationState) => {
    router.replace(`${pathname}${buildWorkspaceSearch(next)}`, { scroll: false });
  }, [pathname, router]);

  return { ...state, navigate };
}
