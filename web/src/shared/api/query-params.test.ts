import { describe, expect, it } from "vitest";

import { buildQueryString } from "./query-params";

describe("buildQueryString", () => {
  it("сериализует строки, числа и boolean, пропуская undefined, null и пустые строки", () => {
    expect(
      buildQueryString({
        status: "active",
        q: "",
        department: undefined,
        note: null,
        control_group_id: 0,
        is_active: false,
        limit: 200,
        offset: 0,
      }),
    ).toBe("status=active&control_group_id=0&is_active=false&limit=200&offset=0");
  });

  it("возвращает пустую строку при отсутствии непустых параметров", () => {
    expect(buildQueryString({ q: "", limit: undefined, filter: null })).toBe("");
  });
});
