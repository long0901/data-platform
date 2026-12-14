"use client";

import { ReactNode } from "react";

export interface MasterDetailLayoutProps {
  sidebar: ReactNode;
  children: ReactNode;
  className?: string;
}

export function MasterDetailLayout({
  sidebar,
  children,
  className = "",
}: MasterDetailLayoutProps) {
  return (
    <div className={`flex h-screen-minus-topbar overflow-hidden ${className}`}>
      {/* Left Tree Panel */}
      {sidebar}

      {/* Main Content Area */}
      <div className="flex flex-1 min-w-0 flex-col gap-5 overflow-y-auto overflow-x-hidden bg-bg-app p-6">
        {children}
      </div>
    </div>
  );
}
