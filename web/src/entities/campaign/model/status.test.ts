import { describe, expect, it } from "vitest";

import {
  CAMPAIGN_EVENT_TYPE_LABELS,
  CAMPAIGN_STATUS_META,
  CAMPAIGN_TRACKED_FIELD_LABELS,
  getCampaignTrackedFieldLabel,
} from "../index";

describe("entities/campaign status and audit mappings", () => {
  it("сопоставляет все статусы кампании с русскими подписями и тонами StatusChip", () => {
    expect(CAMPAIGN_STATUS_META).toEqual({
      draft: { label: "Черновик", tone: "accentSoft" },
      active: { label: "Активна", tone: "accent" },
      done: { label: "Завершена", tone: "muted" },
    });
  });

  it("сопоставляет все типы событий аудита кампании с русскими подписями", () => {
    expect(CAMPAIGN_EVENT_TYPE_LABELS).toEqual({
      created: "Черновик создан",
      updated: "Параметры изменены",
      published: "Кампания опубликована",
      completed: "Кампания завершена",
      reminded: "Напоминания отправлены",
    });
  });

  it("сопоставляет все отслеживаемые поля diff и безопасно возвращает имя неизвестного поля", () => {
    expect(Object.keys(CAMPAIGN_TRACKED_FIELD_LABELS).sort()).toEqual([
      "approval_end_date",
      "approval_start_date",
      "intake_end_date",
      "intake_start_date",
      "max_periods",
      "min_continuous_days",
      "responsible_account_id",
      "year",
    ]);

    expect(getCampaignTrackedFieldLabel("intake_start_date")).toBe("Начало приёма пожеланий");
    expect(getCampaignTrackedFieldLabel("min_continuous_days")).toBe(
      "Минимальная непрерывная часть",
    );
    expect(getCampaignTrackedFieldLabel("max_periods")).toBe("Максимум заявок за год");
    expect(getCampaignTrackedFieldLabel("custom_field")).toBe("custom_field");
    expect(getCampaignTrackedFieldLabel("toString")).toBe("toString");
  });
});
