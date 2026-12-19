import { describe, expect, it } from "vitest";

import { daysWord, formatDays, formatNumber, pluralize } from "./format";

describe("pluralize", () => {
  it("выбирает форму по последним цифрам", () => {
    const forms: [string, string, string] = ["строка", "строки", "строк"];

    expect(pluralize(1, forms)).toBe("строка");
    expect(pluralize(2, forms)).toBe("строки");
    expect(pluralize(5, forms)).toBe("строк");
    expect(pluralize(11, forms)).toBe("строк");
    expect(pluralize(21, forms)).toBe("строка");
  });
});

describe("daysWord", () => {
  it("склоняет целые дни отпуска", () => {
    expect(daysWord(1)).toBe("день");
    expect(daysWord(2)).toBe("дня");
    expect(daysWord(5)).toBe("дней");
    expect(daysWord(11)).toBe("дней");
    expect(daysWord(14)).toBe("дней");
    expect(daysWord(21)).toBe("день");
    expect(daysWord(28)).toBe("дней");
  });

  it("для дробного остатка использует «дня»", () => {
    expect(daysWord(4.5)).toBe("дня");
  });
});

describe("formatDays", () => {
  it("не округляет дробный остаток прошлых лет", () => {
    expect(formatDays(48.5)).toBe("48,5 дня");
  });
});

describe("formatNumber", () => {
  it("печатает дробное число через запятую", () => {
    expect(formatNumber(4.5)).toBe("4,5");
  });
});
