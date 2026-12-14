import { useEffect } from "react";

export function shouldIgnoreShortcutTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }
  const element = target as Partial<Pick<HTMLElement, "isContentEditable" | "tagName">>;
  return element.isContentEditable === true ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName ?? "");
}

function matchesShortcut(event: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.toLowerCase().split("+").map((part) => part.trim());
  const key = parts.at(-1);
  if (!key || event.key.toLowerCase() !== key) return false;
  const wantsModifier = parts.includes("mod");
  return (wantsModifier ? event.ctrlKey || event.metaKey : event.ctrlKey === parts.includes("ctrl")) &&
    (wantsModifier || event.metaKey === parts.includes("meta")) &&
    event.altKey === parts.includes("alt") &&
    event.shiftKey === parts.includes("shift");
}

export function useKeyboardShortcut(
  shortcut: string,
  handler: (event: KeyboardEvent) => void,
  options: { ignoreEditable?: boolean; preventDefault?: boolean } = {},
): void {
  const { ignoreEditable = true, preventDefault = true } = options;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (ignoreEditable && shouldIgnoreShortcutTarget(event.target)) return;
      if (!matchesShortcut(event, shortcut)) return;
      if (preventDefault) event.preventDefault();
      handler(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handler, ignoreEditable, preventDefault, shortcut]);
}
