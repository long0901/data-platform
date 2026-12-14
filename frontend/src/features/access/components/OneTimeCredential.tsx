"use client";

import { useState } from "react";
import { Check, Clipboard, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface OneTimeCredentialProps {
  username: string;
  password: string;
  onDone: () => void;
}

export function OneTimeCredential({ username, password, onDone }: OneTimeCredentialProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-6">
      <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-text-primary" role="alert">
        <div className="flex items-center gap-2 font-semibold text-warning">
          <ShieldAlert size={16} aria-hidden="true" /> Save this credential now
        </div>
        <p className="mt-1">This password will not be shown again. Store it in your approved secret manager before closing.</p>
      </div>
      <div className="space-y-2 rounded-lg border border-border bg-surface-light p-4">
        <p className="text-xs text-text-secondary">Username</p>
        <p className="font-mono text-sm font-semibold text-text-primary">{username}</p>
        <p className="pt-2 text-xs text-text-secondary">One-time connection password</p>
        <code className="block break-all rounded border border-border bg-surface px-3 py-2 font-mono text-sm text-text-primary">{password}</code>
      </div>
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="secondary" onClick={handleCopy} className="gap-1.5" aria-live="polite">
          {copied ? <Check size={14} /> : <Clipboard size={14} />}
          {copied ? "Copied" : "Copy password"}
        </Button>
        <Button type="button" onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
