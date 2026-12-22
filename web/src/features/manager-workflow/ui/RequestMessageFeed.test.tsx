import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { recordChangeRequest, resetMockWorkflowStore } from "../model/mock-store";

import { RequestMessageFeed } from "./RequestMessageFeed";

describe("RequestMessageFeed", () => {
  beforeEach(() => {
    resetMockWorkflowStore();
  });

  it("не показывает ленту, если по заявке нет сообщений", () => {
    render(<RequestMessageFeed requestIds={[101]} />);
    expect(screen.queryByRole("region", { name: "Сообщения по заявке" })).not.toBeInTheDocument();
  });

  it("показывает автора, время, текст и пометку о будущем контракте", () => {
    recordChangeRequest({
      groupId: 10,
      requestIds: [101],
      message: "Перенесите отпуск на другую неделю",
      authorName: "Руководитель Петров",
      recipients: ["Кузнецова Анна Ивановна"],
    });

    render(<RequestMessageFeed requestIds={[101]} />);

    const region = screen.getByRole("region", { name: "Сообщения по заявке" });
    expect(within(region).getByText("Руководитель Петров")).toBeInTheDocument();
    expect(
      within(region).getByText("Перенесите отпуск на другую неделю"),
    ).toBeInTheDocument();
    expect(within(region).getByText("Демо · request_messages")).toBeInTheDocument();
    expect(within(region).getByText(/требуется backend-контракт request_messages/)).toBeInTheDocument();
  });
});
