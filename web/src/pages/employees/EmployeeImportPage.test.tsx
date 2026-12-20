import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";

import { EmployeeImportPage } from "./EmployeeImportPage";

function renderImportPage() {
  return render(
    <MemoryRouter initialEntries={["/admin/employees/import"]}>
      <ToastProvider>
        <Routes>
          <Route path="/admin/employees/import" element={<EmployeeImportPage />} />
          <Route path="/admin/employees" element={<div>Список сотрудников</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("EmployeeImportPage", () => {
  it("начинает с первого шага без файла и не показывает предпросмотр", () => {
    renderImportPage();

    expect(screen.getByRole("heading", { name: "Импорт сотрудников" })).toBeInTheDocument();
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 1 из 3")).toBeInTheDocument();

    const steps = screen.getByRole("list", { name: "Шаги импорта" });
    const stepItems = within(steps).getAllByRole("listitem");
    expect(stepItems).toHaveLength(3);
    expect(stepItems[0]).toHaveAttribute("aria-current", "step");
    expect(stepItems[1]).not.toHaveAttribute("aria-current");

    expect(screen.getByText("Файл ещё не выбран")).toBeInTheDocument();
    expect(screen.getByText("Ожидает выбора файла")).toBeInTheDocument();
    expect(
      screen.getByText("Поддерживаются .xlsx и .csv · до 5 МБ"),
    ).toBeInTheDocument();
    expect(screen.getByText("Итоги появятся после выбора файла")).toBeInTheDocument();
    expect(screen.queryByText("Строки с ошибками")).not.toBeInTheDocument();

    const importButton = screen.getByRole("button", { name: "Импортировать" });
    expect(importButton).toBeDisabled();
  });

  it("после выбора файла переходит на шаг «Проверка», включает импорт и выполняет его", async () => {
    renderImportPage();

    const input = screen.getByLabelText("Файл для импорта");
    const file = new File([new Uint8Array(1280)], "employees.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    await userEvent.upload(input, file);

    await waitFor(() => {
      expect(screen.getByText("Файл проверен")).toBeInTheDocument();
    });
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 2 из 3")).toBeInTheDocument();
    const steps = screen.getByRole("list", { name: "Шаги импорта" });
    expect(within(steps).getAllByRole("listitem")[1]).toHaveAttribute("aria-current", "step");

    expect(screen.getAllByText("employees.xlsx").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText("Поддерживаются .xlsx и .csv · до 5 МБ"),
    ).toBeInTheDocument();
    expect(screen.getByText("Строки с ошибками")).toBeInTheDocument();
    expect(screen.getByText("Иванов Пётр")).toBeInTheDocument();

    const importButton = screen.getByRole("button", { name: "Импортировать 239" });
    expect(importButton).toBeEnabled();

    await userEvent.click(importButton);
    await waitFor(() => {
      expect(screen.getByText("Список сотрудников")).toBeInTheDocument();
    });
  });

  it("отклоняет файл неподдерживаемого формата и остаётся на первом шаге", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderImportPage();

    const input = screen.getByLabelText("Файл для импорта");
    await user.upload(input, new File(["data"], "employees.txt", { type: "text/plain" }));

    await waitFor(() => {
      expect(screen.getByText("Неподдерживаемый формат файла")).toBeInTheDocument();
    });
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 1 из 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Импортировать" })).toBeDisabled();
  });
});
