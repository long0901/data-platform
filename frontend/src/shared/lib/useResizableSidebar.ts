"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const widthStore = new Map<string, number>();
const listeners = new Map<string, Set<() => void>>();

function subscribeKey(key: string, cb: () => void): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
  };
}

function emitKey(key: string): void {
  listeners.get(key)?.forEach((cb) => cb());
}

function readWidth(key: string, defaultWidth: number, minWidth: number, maxWidth: number): number {
  const cached = widthStore.get(key);
  if (cached !== undefined) return cached;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isNaN(parsed) && parsed >= minWidth && parsed <= maxWidth) {
        widthStore.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  widthStore.set(key, defaultWidth);
  return defaultWidth;
}

function writeWidth(key: string, next: number, persist: boolean): void {
  widthStore.set(key, next);
  if (persist) {
    try {
      window.localStorage.setItem(key, String(next));
    } catch {
      // ignore storage errors
    }
  }
  emitKey(key);
}

export function useResizableSidebar(
  storageKey: string,
  {
    defaultWidth = 280,
    minWidth = 220,
    maxWidth = 600,
  }: {
    defaultWidth?: number;
    minWidth?: number;
    maxWidth?: number;
  } = {},
) {
  const [isResizing, setIsResizing] = useState(false);

  const width = useSyncExternalStore(
    useCallback((cb) => subscribeKey(storageKey, cb), [storageKey]),
    () => readWidth(storageKey, defaultWidth, minWidth, maxWidth),
    () => defaultWidth,
  );

  const handleStartResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsResizing(true);
      const startX = e.clientX;
      const startWidth = readWidth(storageKey, defaultWidth, minWidth, maxWidth);

      const onMouseMove = (moveEvent: MouseEvent) => {
        const nextWidth = Math.max(minWidth, Math.min(maxWidth, startWidth + (moveEvent.clientX - startX)));
        writeWidth(storageKey, nextWidth, false);
      };

      const onMouseUp = (upEvent: MouseEvent) => {
        const finalWidth = Math.max(minWidth, Math.min(maxWidth, startWidth + (upEvent.clientX - startX)));
        writeWidth(storageKey, finalWidth, true);
        setIsResizing(false);
        document.body.style.cursor = "";
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
      };

      document.body.style.cursor = "col-resize";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [storageKey, defaultWidth, minWidth, maxWidth],
  );

  const handleResetWidth = useCallback(() => {
    writeWidth(storageKey, defaultWidth, true);
  }, [storageKey, defaultWidth]);

  return {
    width,
    isResizing,
    handleStartResize,
    handleResetWidth,
  };
}
