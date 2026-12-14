import React from "react";

export function RoleIdentity({ roleName, isSystem }: { roleName: string; isSystem: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1.5">
        <span className="font-mono text-xs font-semibold text-text-primary">{roleName}</span>
        {isSystem && <span className="rounded border border-border bg-surface-light px-1.5 py-0.5 font-mono text-4xs text-text-secondary">SYSTEM</span>}
      </div>
      <span className="text-3xs text-text-secondary">{isSystem ? "Protected system role" : "Database role"}</span>
    </div>
  );
}
