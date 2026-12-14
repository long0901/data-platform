import { describe, expect, it } from "vitest";
import { shouldIgnoreShortcutTarget } from "@/shared/lib/keyboard";

describe("keyboard shortcut targets", () => {
  it.each([
    ["INPUT", true],
    ["TEXTAREA", true],
    ["SELECT", true],
  ])("ignores %s controls", (tagName, shouldIgnore) => {
    expect(shouldIgnoreShortcutTarget({ tagName } as HTMLElement)).toBe(shouldIgnore);
  });

  it("ignores contenteditable targets", () => {
    expect(shouldIgnoreShortcutTarget({ tagName: "DIV", isContentEditable: true } as HTMLElement)).toBe(true);
  });

  it("allows ordinary buttons and null targets", () => {
    expect(shouldIgnoreShortcutTarget({ tagName: "BUTTON" } as HTMLElement)).toBe(false);
    expect(shouldIgnoreShortcutTarget(null)).toBe(false);
  });
});
