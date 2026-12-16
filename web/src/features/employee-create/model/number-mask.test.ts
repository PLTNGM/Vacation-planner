import { describe, expect, it } from "vitest";

import { maskDaysInput } from "./number-mask";

const INT = { maxIntegerDigits: 2 };

describe("maskDaysInput", () => {
  it("оставляет только цифры и ограничивает длину", () => {
    expect(maskDaysInput("28", INT)).toBe("28");
    expect(maskDaysInput("004217", INT)).toBe("00");
    expect(maskDaysInput("2a8", INT)).toBe("28");
    expect(maskDaysInput("ab", INT)).toBe("");
  });

  it("для остатка пропускает один знак после запятой", () => {
    const fraction = { maxIntegerDigits: 2, allowFraction: true };
    expect(maskDaysInput("4,5", fraction)).toBe("4,5");
    expect(maskDaysInput("4.5", fraction)).toBe("4,5");
    expect(maskDaysInput("4,52", fraction)).toBe("4,5");
    expect(maskDaysInput("12,", fraction)).toBe("12,");
    expect(maskDaysInput("123,4", fraction)).toBe("12,4");
    expect(maskDaysInput(",4", fraction)).toBe(",4");
  });
});
