import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { isOneOf, isString, useSessionState } from "./useSessionState";

describe("useSessionState", () => {
  it("восстанавливает значение после размонтирования до закрытия вкладки", () => {
    const first = renderHook(() => useSessionState("vp:test:filter", "all", isString));
    expect(first.result.current[0]).toBe("all");

    act(() => {
      first.result.current[1]("pending");
    });
    first.unmount();

    const second = renderHook(() => useSessionState("vp:test:filter", "all", isString));
    expect(second.result.current[0]).toBe("pending");
  });

  it("использует значение по умолчанию при некорректных данных в хранилище", () => {
    window.sessionStorage.setItem("vp:test:status", '"unknown"');

    const { result } = renderHook(() =>
      useSessionState("vp:test:status", "all", isOneOf("all", "pending")),
    );

    expect(result.current[0]).toBe("all");
  });

  it("игнорирует сохранённое значение, если передан ignoreStored", () => {
    window.sessionStorage.setItem("vp:test:deep-link", JSON.stringify(42));

    const { result } = renderHook(() =>
      useSessionState("vp:test:deep-link", 7, undefined, { ignoreStored: true }),
    );

    expect(result.current[0]).toBe(7);
    expect(window.sessionStorage.getItem("vp:test:deep-link")).toBe("7");
  });
});
