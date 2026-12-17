"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

interface ToastMessage {
  id: string;
  type: "success" | "error" | "warning" | "info";
  message: string;
  leaving?: boolean;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastMessage["type"]) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const EXIT_ANIMATION_MS = 320;

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const isVisible = entered && !toast.leaving;

  return (
    <div
      role={toast.type === "error" ? "alert" : "status"}
      className={`flex items-center justify-between rounded-lg border p-3 text-sm shadow-md backdrop-blur-sm transition-all duration-300 ease-in-out ${
        isVisible ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-3 scale-95 opacity-0"
      } ${
        toast.type === "success"
          ? "border-success-border bg-success-light text-success"
          : toast.type === "error"
          ? "border-danger-border bg-danger-light text-danger"
          : toast.type === "warning"
          ? "border-warning-border bg-warning-light text-warning"
          : "border-border bg-surface text-text-primary"
      }`}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="ml-2 font-bold opacity-60 transition-opacity hover:opacity-100 cursor-pointer"
      >
        ✕
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, EXIT_ANIMATION_MS);
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastMessage["type"] = "info") => {
      const id = Math.random().toString(36).substring(2, 9);
      setToasts((prev) => [...prev.slice(-2), { id, type, message }]);

      const duration = type === "error" ? 7000 : type === "warning" ? 5000 : 3500;
      setTimeout(() => {
        dismissToast(id);
      }, duration);
    },
    [dismissToast]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed right-4 top-4 z-toast flex w-full max-w-sm flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismissToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
