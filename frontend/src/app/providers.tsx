"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@/components/ui/overlays/Toast";
import { SidebarProvider } from "@/lib/context/SidebarContext";
import { ThemeProvider } from "@/lib/context/ThemeContext";
import { createQueryClient } from "@/shared/config/query-client";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      createQueryClient()
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <SidebarProvider>{children}</SidebarProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
