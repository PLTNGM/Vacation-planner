import { describe, expect, it } from "vitest";

import {
  DEFAULT_REPORT_FILTERS,
  DEFAULT_REPORT_TEMPLATE,
  defaultReportFileName,
  normalizeReportTemplate,
  parseReportFilters,
  templateDescriptionFor,
  templateLabelFor,
} from "./report";

describe("report templates (#119)", () => {
  it("нормализует коды и человекочитаемые подписи шаблонов в код API", () => {
    expect(normalizeReportTemplate("t-7")).toBe("t-7");
    expect(normalizeReportTemplate("Унифицированная форма № Т-7")).toBe("t-7");
    expect(normalizeReportTemplate("1c-zup-3.1")).toBe("1c-zup-3.1");
    expect(normalizeReportTemplate("1С: ЗУП 3.1")).toBe("1c-zup-3.1");
    expect(normalizeReportTemplate("неизвестный")).toBe(DEFAULT_REPORT_TEMPLATE);
  });

  it("подбирает подпись, описание и имя файла для шаблона Т-7", () => {
    expect(templateLabelFor("Унифицированная форма № Т-7")).toBe(
      "Унифицированная форма № Т-7",
    );
    expect(templateLabelFor("1С: ЗУП 3.1")).toBe("1С: ЗУП 3.1");
    expect(templateDescriptionFor("t-7")).toBe("Печатная форма «График отпусков»");
    expect(defaultReportFileName(2026, "t-7")).toBe(
      "vacation-schedule-t7-2026.xlsx",
    );
    expect(defaultReportFileName(2026, "1c-zup-3.1")).toBe(
      "vacation-schedule-2026.xlsx",
    );
  });

  it("читает шаблон из URL предпросмотра и откатывается к значению по умолчанию", () => {
    const filters = parseReportFilters(new URLSearchParams("template=t-7"), 2026);
    expect(filters.template).toBe("t-7");
    expect(filters.statusFilter).toBe(DEFAULT_REPORT_FILTERS.statusFilter);

    const fallback = parseReportFilters(new URLSearchParams("template=bad"), 2026);
    expect(fallback.template).toBe(DEFAULT_REPORT_TEMPLATE);
  });
});
