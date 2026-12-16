import { describe, expect, it } from "vitest";

import { maskDateInput } from "@/shared/lib/date-mask";

describe("maskDateInput", () => {
  it("ставит точку после дня и месяца", () => {
    expect(maskDateInput("1")).toBe("1");
    expect(maskDateInput("10")).toBe("10.");
    expect(maskDateInput("10.0")).toBe("10.0");
    expect(maskDateInput("10.05")).toBe("10.05.");
    expect(maskDateInput("10.05.2026")).toBe("10.05.2026");
  });

  it("отбрасывает нецифровые символы и лишние цифры", () => {
    expect(maskDateInput("abc")).toBe("");
    expect(maskDateInput("10-05-2026")).toBe("10.05.2026");
    expect(maskDateInput("101520261")).toBe("10.15.2026");
  });

  it("не возвращает точку, которую стерли Backspace", () => {
    expect(maskDateInput("10", "10.")).toBe("10");
    expect(maskDateInput("10.05", "10.05.")).toBe("10.05");
  });

  it("дописывает цифры после стертой точки", () => {
    expect(maskDateInput("10.0", "10")).toBe("10.0");
  });
});
