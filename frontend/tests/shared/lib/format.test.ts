import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatBytes,
  formatDate,
  formatNumber,
  formatRelativeTime,
} from "@/lib/format";

describe("format utilities", () => {
  afterEach(() => vi.useRealTimers());

  it("formats negative and large byte values with a valid unit", () => {
    expect(formatBytes(-1024)).toBe("-1 KB");
    expect(formatBytes(1024 ** 5)).toBe("1 PB");
    expect(formatBytes(Number.NaN)).toBe("—");
  });

  it("preserves safe output for invalid dates and numbers", () => {
    expect(formatDate("not-a-date")).toBe("not-a-date");
    expect(formatNumber(-1234)).toBe("-1.234");
  });

  it("uses stable English relative time thresholds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-08T12:00:00Z"));
    expect(formatRelativeTime("2026-09-08T11:59:01Z")).toBe("just now");
    expect(formatRelativeTime("2026-09-08T11:59:00Z")).toBe("1m ago");
    expect(formatRelativeTime("2026-09-08T11:00:00Z")).toBe("1h ago");
    expect(formatRelativeTime("2026-09-07T12:00:00Z")).toBe("1d ago");
  });
});
