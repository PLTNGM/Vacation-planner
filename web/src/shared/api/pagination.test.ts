import { describe, expect, it, vi } from "vitest";

import { fetchAllPages } from "./pagination";
import type { PaginatedResponse, PaginationParams } from "./types";

describe("fetchAllPages", () => {
  it("загружает все страницы по 200 элементов, когда total > 200", async () => {
    const page1Items = Array.from({ length: 200 }, (_, i) => ({ id: i + 1 }));
    const page2Items = Array.from({ length: 50 }, (_, i) => ({ id: 201 + i }));

    const fetchPage = vi.fn<
      (params: Required<PaginationParams>, signal?: AbortSignal) => Promise<PaginatedResponse<{ id: number }>>
    >(async ({ offset }) => {
      if (offset === 0) {
        return { items: page1Items, total: 250, limit: 200, offset: 0 };
      }
      if (offset === 200) {
        return { items: page2Items, total: 250, limit: 200, offset: 200 };
      }
      throw new Error(`Unexpected offset: ${offset}`);
    });

    const controller = new AbortController();
    const result = await fetchAllPages(fetchPage, { signal: controller.signal });

    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage).toHaveBeenNthCalledWith(1, { limit: 200, offset: 0 }, controller.signal);
    expect(fetchPage).toHaveBeenNthCalledWith(2, { limit: 200, offset: 200 }, controller.signal);
    expect(result.total).toBe(250);
    expect(result.items).toHaveLength(250);
    expect(result.items[0]).toEqual({ id: 1 });
    expect(result.items[249]).toEqual({ id: 250 });
  });

  it("останавливается, если сервер вернул пустую страницу или достигнут лимит страниц", async () => {
    const fetchEmpty = vi.fn(async () => ({ items: [], total: 10, limit: 200, offset: 0 }));
    const emptyResult = await fetchAllPages(fetchEmpty);
    expect(fetchEmpty).toHaveBeenCalledTimes(1);
    expect(emptyResult).toEqual({ items: [], total: 10 });

    const fetchAlwaysOne = vi.fn(async ({ offset }: Required<PaginationParams>) => ({
      items: [{ id: offset }],
      total: 1000,
      limit: 1,
      offset,
    }));
    const cappedResult = await fetchAllPages(fetchAlwaysOne, { limit: 1, maxPages: 3 });
    expect(fetchAlwaysOne).toHaveBeenCalledTimes(3);
    expect(cappedResult.items).toHaveLength(3);
  });
});
