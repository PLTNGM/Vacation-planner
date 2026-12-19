import { describe, expect, it } from "vitest";

import { cn } from "./cn";

describe("cn", () => {
  it("сохраняет цвет текста при кастомном размере шрифта", () => {
    const result = cn("bg-ink text-onDark h-6 px-3 text-micro font-semibold");
    expect(result).toContain("text-onDark");
    expect(result).toContain("text-micro");
  });

  it("по-прежнему разрешает конфликт двух цветов текста", () => {
    expect(cn("text-ink", "text-danger")).toBe("text-danger");
  });

  it("по-прежнему разрешает конфликт двух размеров шрифта", () => {
    expect(cn("text-micro", "text-caption")).toBe("text-caption");
  });
});
