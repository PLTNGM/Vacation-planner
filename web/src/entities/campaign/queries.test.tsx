import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAuthClientState, setAuthTokens } from "@/shared/api/auth-storage";
import type {
  CampaignCurrentResponse,
  CampaignDetailResponse,
  CampaignPreviewResponse,
  CampaignPublicResponse,
  CampaignResponse,
} from "@/shared/api/types";

import {
  campaignKeys,
  useAllCampaignsQuery,
  useCampaignPreviewQuery,
  useCampaignQuery,
  useCampaignsQuery,
  useCompleteCampaignMutation,
  useCreateCampaignMutation,
  useCurrentCampaignQuery,
  useDeleteCampaignMutation,
  usePublicCurrentCampaignQuery,
  usePublishCampaignMutation,
  useUpdateCampaignMutation,
} from "./index";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeCampaign(overrides: Partial<CampaignResponse> = {}): CampaignResponse {
  return {
    id: 1,
    year: 2026,
    status: "active",
    intake_start_date: "2025-10-01",
    intake_end_date: "2025-10-31",
    approval_start_date: "2025-11-01",
    approval_end_date: "2025-11-15",
    min_continuous_days: 14,
    max_periods: 3,
    responsible_account_id: 1,
    responsible_display_name: "Иванов Иван Иванович",
    active_employees_total: 10,
    active_groups_total: 2,
    filled_employees_count: 6,
    progress_percent: 60.0,
    published_at: "2025-09-25T10:00:00Z",
    completed_at: null,
    created_at: "2025-09-20T08:00:00Z",
    updated_at: "2025-09-25T10:00:00Z",
    ...overrides,
  };
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe("entities/campaign queries", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    resetAuthClientState();
  });

  afterEach(() => {
    resetAuthClientState();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("usePublicCurrentCampaignQuery запрашивает /campaigns/public-current без Authorization даже при наличии токена", async () => {
    setAuthTokens({
      accessToken: "jwt-token",
      refreshToken: "refresh-token",
      rememberMe: false,
    });

    const publicCampaign: CampaignPublicResponse = {
      id: 7,
      year: 2026,
      status: "active",
      intake_start_date: "2025-10-01",
      intake_end_date: "2025-10-31",
      approval_start_date: "2025-11-01",
      approval_end_date: "2025-11-15",
    };

    fetchMock.mockResolvedValueOnce(jsonResponse({ campaign: publicCampaign }));

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => usePublicCurrentCampaignQuery(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual({ campaign: publicCampaign });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/campaigns/public-current");
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Authorization")).toBeNull();
    expect(campaignKeys.publicCurrent()).toEqual(["campaigns", "public-current"]);
  });

  it("useCurrentCampaignQuery запрашивает /campaigns/current с Bearer-токеном", async () => {
    setAuthTokens({
      accessToken: "jwt-token",
      refreshToken: "refresh-token",
      rememberMe: false,
    });

    const currentCampaign: CampaignCurrentResponse = {
      id: 7,
      year: 2026,
      status: "active",
      intake_start_date: "2025-10-01",
      intake_end_date: "2025-10-31",
      approval_start_date: "2025-11-01",
      approval_end_date: "2025-11-15",
      min_continuous_days: 14,
      max_periods: 3,
      active_employees_total: 20,
      active_groups_total: 3,
      filled_employees_count: 15,
      progress_percent: 75.0,
    };

    fetchMock.mockResolvedValueOnce(jsonResponse({ campaign: currentCampaign }));

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useCurrentCampaignQuery(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual({ campaign: currentCampaign });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/campaigns/current");
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Authorization")).toBe(
      "Bearer jwt-token",
    );
    expect(campaignKeys.current()).toEqual(["campaigns", "current"]);
  });

  it("useCampaignsQuery передаёт параметры фильтрации и пагинации, а useAllCampaignsQuery догружает все страницы", async () => {
    const campaign2026 = makeCampaign({ id: 1, year: 2026, status: "active" });
    const campaign2025 = makeCampaign({ id: 2, year: 2025, status: "done" });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          items: [campaign2026],
          total: 1,
          limit: 10,
          offset: 0,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [campaign2026],
          total: 2,
          limit: 200,
          offset: 0,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [campaign2025],
          total: 2,
          limit: 200,
          offset: 1,
        }),
      );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = createWrapper(queryClient);

    const { result: listResult } = renderHook(
      () => useCampaignsQuery({ status: "active", q: "2026", limit: 10, offset: 0 }),
      { wrapper },
    );

    await waitFor(() => expect(listResult.current.isSuccess).toBe(true));
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/v1/campaigns?status=active&q=2026&limit=10&offset=0",
    );
    expect(listResult.current.data?.items).toEqual([campaign2026]);

    const { result: allResult } = renderHook(() => useAllCampaignsQuery({}), { wrapper });

    await waitFor(() => expect(allResult.current.isSuccess).toBe(true));
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/campaigns?limit=200&offset=0");
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/v1/campaigns?limit=200&offset=1");
    expect(allResult.current.data).toEqual({
      items: [campaign2026, campaign2025],
      total: 2,
    });
  });

  it("useCampaignQuery и useCampaignPreviewQuery загружают карточку/предпросмотр и отключены при невалидном id", async () => {
    const detail: CampaignDetailResponse = {
      ...makeCampaign({ id: 12, year: 2027, status: "draft", published_at: null }),
      events: [
        {
          id: 1,
          event_type: "created",
          actor_account_id: 1,
          actor_display_name: "Администратор",
          comment: null,
          changes: {},
          created_at: "2026-09-01T10:00:00Z",
        },
      ],
    };

    const preview: CampaignPreviewResponse = {
      campaign: detail,
      active_employees_total: 10,
      active_groups_total: 2,
      roles_count: 4,
      unassigned_employees_count: 1,
      calendar_loaded: false,
      calendar_edition: null,
      groups: [{ id: 5, name: "Платёжный контур", active_members_count: 9, roles_count: 4 }],
      other_active_campaign_year: null,
      can_publish: true,
      blocking_reasons: [],
      warnings: [
        {
          code: "calendar_not_loaded",
          message: "Производственный календарь за 2027 год ещё не загружен",
          count: null,
        },
      ],
    };

    fetchMock
      .mockResolvedValueOnce(jsonResponse(detail))
      .mockResolvedValueOnce(jsonResponse(preview));

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = createWrapper(queryClient);

    const { result: disabledDetail } = renderHook(() => useCampaignQuery(undefined), { wrapper });
    const { result: disabledPreview } = renderHook(() => useCampaignPreviewQuery(0), { wrapper });
    expect(disabledDetail.current.fetchStatus).toBe("idle");
    expect(disabledPreview.current.fetchStatus).toBe("idle");
    expect(fetchMock).not.toHaveBeenCalled();

    const { result: detailResult } = renderHook(() => useCampaignQuery(12), { wrapper });
    await waitFor(() => expect(detailResult.current.isSuccess).toBe(true));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/campaigns/12");
    expect(detailResult.current.data).toEqual(detail);

    const { result: previewResult } = renderHook(() => useCampaignPreviewQuery(12), { wrapper });
    await waitFor(() => expect(previewResult.current.isSuccess).toBe(true));
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/campaigns/12/preview");
    expect(previewResult.current.data).toEqual(preview);
  });
});

describe("entities/campaign mutations & invalidation", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    resetAuthClientState();
  });

  afterEach(() => {
    resetAuthClientState();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("create, update, delete, publish и complete вызывают нужные эндпоинты и инвалидируют campaigns, compliance и gantt", async () => {
    const draft = makeCampaign({ id: 21, year: 2027, status: "draft", published_at: null });
    const active = makeCampaign({ id: 21, year: 2027, status: "active" });
    const done = makeCampaign({
      id: 21,
      year: 2027,
      status: "done",
      completed_at: "2026-11-16T10:00:00Z",
    });

    fetchMock
      .mockResolvedValueOnce(jsonResponse(draft, 201))
      .mockResolvedValueOnce(jsonResponse({ ...active, min_continuous_days: 10 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse(active))
      .mockResolvedValueOnce(jsonResponse(done));

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const wrapper = createWrapper(queryClient);

    const { result: createHook } = renderHook(() => useCreateCampaignMutation(), { wrapper });
    await act(async () => {
      await createHook.current.mutateAsync({
        year: 2027,
        intake_start_date: "2026-10-01",
        intake_end_date: "2026-10-31",
        approval_start_date: "2026-11-01",
        approval_end_date: "2026-11-15",
        min_continuous_days: 14,
        max_periods: 3,
      });
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/campaigns");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["campaigns"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["compliance"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["gantt"] });

    invalidateSpy.mockClear();

    const { result: updateHook } = renderHook(() => useUpdateCampaignMutation(), { wrapper });
    await act(async () => {
      await updateHook.current.mutateAsync({
        campaignId: 21,
        payload: {
          min_continuous_days: 10,
          confirm_active_edit: true,
          comment: "Смягчили порог",
        },
      });
    });

    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/campaigns/21");
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("PATCH");
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      min_continuous_days: 10,
      confirm_active_edit: true,
      comment: "Смягчили порог",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["campaigns"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["compliance"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["gantt"] });

    invalidateSpy.mockClear();

    const { result: deleteHook } = renderHook(() => useDeleteCampaignMutation(), { wrapper });
    await act(async () => {
      await deleteHook.current.mutateAsync(21);
    });

    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/v1/campaigns/21");
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe("DELETE");
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["campaigns"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["compliance"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["gantt"] });

    invalidateSpy.mockClear();

    const { result: publishHook } = renderHook(() => usePublishCampaignMutation(), { wrapper });
    await act(async () => {
      await publishHook.current.mutateAsync({
        campaignId: 21,
        payload: { comment: "Старт сбора пожеланий" },
      });
    });

    expect(fetchMock.mock.calls[3]?.[0]).toBe("/api/v1/campaigns/21/publish");
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe("POST");
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      comment: "Старт сбора пожеланий",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["campaigns"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["compliance"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["gantt"] });

    invalidateSpy.mockClear();

    const { result: completeHook } = renderHook(() => useCompleteCampaignMutation(), { wrapper });
    await act(async () => {
      await completeHook.current.mutateAsync({ campaignId: 21 });
    });

    expect(fetchMock.mock.calls[4]?.[0]).toBe("/api/v1/campaigns/21/complete");
    expect(fetchMock.mock.calls[4]?.[1]?.method).toBe("POST");
    expect(fetchMock.mock.calls[4]?.[1]?.body).toBeUndefined();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["campaigns"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["compliance"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["gantt"] });
  });
});
