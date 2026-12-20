import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";

import { useCampaignLifecycleActions } from "./useCampaignLifecycleActions";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type ActionsHandle = ReturnType<typeof useCampaignLifecycleActions>;

function TestHarness({ onReady }: { onReady: (actions: ActionsHandle) => void }) {
  const actions = useCampaignLifecycleActions();
  useEffect(() => {
    onReady(actions);
  }, [actions, onReady]);
  return null;
}

function renderLifecycleHarness() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  let current!: ActionsHandle;

  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TestHarness
          onReady={(actions) => {
            current = actions;
          }}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );

  return { getActions: () => current };
}

describe("useCampaignLifecycleActions", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("публикует, завершает и удаляет кампанию с показом тостов успеха и ошибок 409", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: "Уже есть активная кампания" }, 409))
      .mockResolvedValueOnce(jsonResponse({ id: 10, year: 2028, status: "active" }))
      .mockResolvedValueOnce(jsonResponse({ id: 10, year: 2028, status: "done" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const { getActions } = renderLifecycleHarness();

    let ok = true;
    await act(async () => {
      ok = await getActions().publishCampaign({ id: 10, year: 2028 });
    });
    expect(ok).toBe(false);
    expect(screen.getByText("Не удалось опубликовать кампанию")).toBeInTheDocument();
    expect(screen.getByText("Уже есть активная кампания")).toBeInTheDocument();

    await act(async () => {
      ok = await getActions().publishCampaign({ id: 10, year: 2028 });
    });
    expect(ok).toBe(true);
    expect(screen.getByText("Кампания 2028 опубликована")).toBeInTheDocument();

    await act(async () => {
      ok = await getActions().completeCampaign({ id: 10, year: 2028 });
    });
    expect(ok).toBe(true);
    expect(screen.getByText("Кампания 2028 завершена")).toBeInTheDocument();

    await act(async () => {
      ok = await getActions().deleteCampaign({ id: 10, year: 2028 });
    });
    expect(ok).toBe(true);
    expect(screen.getByText("Черновик 2028 удалён")).toBeInTheDocument();
  });

  it("делегирует обработку ошибки в custom onError, если он передан", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: "Конфликт публикации" }, 409));
    const onError = vi.fn();

    const { getActions } = renderLifecycleHarness();

    let ok = true;
    await act(async () => {
      ok = await getActions().publishCampaign({ id: 12, year: 2029 }, { onError });
    });

    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Не удалось опубликовать кампанию")).not.toBeInTheDocument();
  });
});
