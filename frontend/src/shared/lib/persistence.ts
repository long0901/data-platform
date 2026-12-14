import { useEffect, useState } from "react";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readPersistentValue<T>(storage: StorageLike | null | undefined, key: string, initialValue: T): T {
  if (!storage) return initialValue;
  try {
    const rawValue = storage.getItem(key);
    return rawValue === null ? initialValue : JSON.parse(rawValue) as T;
  } catch {
    return initialValue;
  }
}

export function writePersistentValue<T>(storage: StorageLike | null | undefined, key: string, value: T): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable in private browsing or restricted iframes.
  }
}

export function usePersistentState<T>(key: string, initialValue: T): readonly [T, (value: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setValue(readPersistentValue(window.localStorage, key, initialValue));
    });
    return () => {
      active = false;
    };
  }, [initialValue, key]);

  const setPersistentValue = (nextValue: T | ((current: T) => T)) => {
    setValue((current) => {
      const resolved = typeof nextValue === "function"
        ? (nextValue as (current: T) => T)(current)
        : nextValue;
      writePersistentValue(window.localStorage, key, resolved);
      return resolved;
    });
  };

  return [value, setPersistentValue] as const;
}

export function useTreePanelCollapse(key: string, defaultCollapsed = false) {
  const [isCollapsed, setIsCollapsed] = usePersistentState<boolean>(key, defaultCollapsed);
  const toggleCollapse = () => setIsCollapsed((prev) => !prev);
  return { isCollapsed, toggleCollapse, setIsCollapsed };
}
