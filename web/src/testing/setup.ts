import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.get(String(key)) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(String(key));
  }

  setItem(key: string, value: string): void {
    this.store.set(String(key), String(value));
  }
}

function isUsableStorage(candidate: unknown): candidate is Storage {
  if (!candidate || typeof candidate !== "object") return false;
  const storage = candidate as Storage;
  return (
    typeof storage.getItem === "function" &&
    typeof storage.setItem === "function" &&
    typeof storage.removeItem === "function" &&
    typeof storage.clear === "function"
  );
}

function ensureStorage(name: "localStorage" | "sessionStorage"): void {
  const jsdomWindow = (globalThis as { jsdom?: { window?: Record<string, unknown> } }).jsdom?.window;
  const jsdomStorage = jsdomWindow?.[name];
  const current = Object.getOwnPropertyDescriptor(globalThis, name)?.value;
  const resolved = isUsableStorage(jsdomStorage)
    ? jsdomStorage
    : isUsableStorage(current)
      ? current
      : new MemoryStorage();

  Object.defineProperty(globalThis, name, {
    value: resolved,
    configurable: true,
    writable: true,
  });

  if (typeof window !== "undefined" && window !== globalThis) {
    Object.defineProperty(window, name, {
      value: resolved,
      configurable: true,
      writable: true,
    });
  }
}

ensureStorage("localStorage");
ensureStorage("sessionStorage");

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
