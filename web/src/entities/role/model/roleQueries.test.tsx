import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { controlGroupKeys } from "@/entities/control-group";
import { employeeKeys } from "@/entities/employee";

import { roleKeys, useDeleteRoleMutation, useUpdateRoleMutation } from "./roleQueries";

describe("roleQueries invalidation", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("инвалидирует кэш ролей, контрольных групп и сотрудников при обновлении и удалении роли", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 1,
            name: "Аналитик",
            description: null,
            color: "#FFD000",
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    function wrapper({ children }: { children: ReactNode }) {
      return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    }

    const { result: updateResult } = renderHook(() => useUpdateRoleMutation(), { wrapper });
    await act(async () => {
      await updateResult.current.mutateAsync({ roleId: 1, payload: { name: "Аналитик" } });
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: roleKeys.all });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: controlGroupKeys.all });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: employeeKeys.all });

    invalidateSpy.mockClear();

    const { result: deleteResult } = renderHook(() => useDeleteRoleMutation(), { wrapper });
    await act(async () => {
      await deleteResult.current.mutateAsync(1);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: roleKeys.all });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: controlGroupKeys.all });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: employeeKeys.all });
  });
});
