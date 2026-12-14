import { describe, expect, it } from "vitest";
import {
  readPersistentValue,
  writePersistentValue,
  type StorageLike,
} from "@/shared/lib/persistence";

function createStorage(): StorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe("persistent state helpers", () => {
  it("serializes and reads values behind the storage boundary", () => {
    const storage = createStorage();
    writePersistentValue(storage, "sidebar", { collapsed: true });

    expect(readPersistentValue(storage, "sidebar", { collapsed: false })).toEqual({ collapsed: true });
  });

  it("falls back to the initial value for unavailable or invalid storage", () => {
    const initial = { collapsed: false };
    const unavailable: StorageLike = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };

    expect(readPersistentValue(unavailable, "sidebar", initial)).toBe(initial);
    expect(readPersistentValue(createStorageWithValue("sidebar", "not-json"), "sidebar", initial)).toBe(initial);
  });
});

function createStorageWithValue(key: string, value: string): StorageLike {
  return {
    getItem: (requestedKey) => requestedKey === key ? value : null,
    setItem: () => undefined,
  };
}
