import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatusChip } from "./StatusChip";

describe("StatusChip", () => {
  it("поддерживает тон accentSoft (bg-accent-soft text-ink) и остальные системные тона", () => {
    render(
      <>
        <StatusChip tone="accentSoft">Черновик</StatusChip>
        <StatusChip tone="accent">Активна</StatusChip>
        <StatusChip tone="dark">Согласована</StatusChip>
        <StatusChip tone="muted">Завершена</StatusChip>
        <StatusChip tone="outline">На проверке</StatusChip>
      </>,
    );

    expect(screen.getByText("Черновик")).toHaveClass("bg-accent-soft", "text-ink");
    expect(screen.getByText("Активна")).toHaveClass("bg-accent", "text-ink");
    expect(screen.getByText("Согласована")).toHaveClass("bg-ink", "text-onDark");
    expect(screen.getByText("Завершена")).toHaveClass("bg-surface-muted", "text-muted");
    expect(screen.getByText("На проверке")).toHaveClass("border-line", "bg-surface", "text-ink-soft");
  });
});
