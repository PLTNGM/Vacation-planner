import type { EmployeeVacationStatus } from "@/shared/api/types";

/**
 * Локальный mock-слой заявок сотрудника (C2–C4).
 *
 * Хранит черновики, отправку, отзыв и доработку в localStorage, пока backend
 * не поддерживает multi-period заявки, статусы draft/revision и эндпоинты #99.
 * Все записи помечаются в UI как демо.
 */

export type EmployeePeriodDraft = {
  id: string;
  startDate: string;
  endDate: string;
  calendarDays?: number;
  vacationDays?: number;
  excludedHolidays?: number;
};

export type LocalEmployeeRequest = {
  id: number;
  employeeId: number;
  employeeName: string;
  year: number;
  status: EmployeeVacationStatus;
  periods: EmployeePeriodDraft[];
  comment: string | null;
  reviewerName: string | null;
  decisionComment: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  source: "local";
};

export type EmployeeStoreState = {
  requests: LocalEmployeeRequest[];
  nextId: number;
};

const STORAGE_KEY = "vacation-planner:employee-vacations:v1";
const EMPTY_STATE: EmployeeStoreState = { requests: [], nextId: 900_001 };

function readStorage(): EmployeeStoreState {
  if (typeof window === "undefined") return EMPTY_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<EmployeeStoreState>;
    if (!parsed || !Array.isArray(parsed.requests)) return EMPTY_STATE;
    const nextId =
      typeof parsed.nextId === "number" && parsed.nextId > 900_000
        ? parsed.nextId
        : 900_001;
    return { requests: parsed.requests as LocalEmployeeRequest[], nextId };
  } catch {
    return EMPTY_STATE;
  }
}

let state: EmployeeStoreState = readStorage();
const listeners = new Set<() => void>();

function emit(next: EmployeeStoreState) {
  state = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // localStorage недоступен — состояние остаётся в памяти.
    }
  }
  for (const listener of listeners) listener();
}

export function subscribeEmployeeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getEmployeeStoreSnapshot(): EmployeeStoreState {
  return state;
}

export function resetEmployeeStore(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  emit({ ...EMPTY_STATE, requests: [] });
}

export type SaveEmployeeDraftInput = {
  id?: number | null;
  employeeId: number;
  employeeName: string;
  year: number;
  periods: EmployeePeriodDraft[];
  comment?: string | null;
  initialStatus?: EmployeeVacationStatus;
};

export function saveEmployeeDraft(input: SaveEmployeeDraftInput): LocalEmployeeRequest {
  const now = new Date().toISOString();
  const existing =
    input.id != null
      ? state.requests.find(
          (request) => request.id === input.id && request.employeeId === input.employeeId,
        )
      : undefined;

  const comment = input.comment?.trim() || null;
  let saved: LocalEmployeeRequest;
  let requests: LocalEmployeeRequest[];

  if (existing) {
    saved = {
      ...existing,
      periods: input.periods,
      comment,
      updatedAt: now,
    };
    requests = state.requests.map((request) =>
      request.id === saved.id ? saved : request,
    );
  } else {
    const id = input.id ?? state.nextId;
    saved = {
      id,
      employeeId: input.employeeId,
      employeeName: input.employeeName,
      year: input.year,
      status: input.initialStatus ?? "draft",
      periods: input.periods,
      comment,
      reviewerName: null,
      decisionComment: null,
      createdAt: now,
      updatedAt: now,
      submittedAt: null,
      source: "local",
    };
    requests = [saved, ...state.requests];
  }

  emit({
    requests,
    nextId: existing ? state.nextId : Math.max(state.nextId + 1, (input.id ?? 0) + 1),
  });
  return saved;
}

export function submitEmployeeRequest(id: number): LocalEmployeeRequest | null {
  const existing = state.requests.find((request) => request.id === id);
  if (!existing || (existing.status !== "draft" && existing.status !== "revision")) {
    return null;
  }
  const now = new Date().toISOString();
  const updated: LocalEmployeeRequest = {
    ...existing,
    status: "pending",
    submittedAt: now,
    updatedAt: now,
  };
  emit({
    ...state,
    requests: state.requests.map((request) => (request.id === id ? updated : request)),
  });
  return updated;
}

export function withdrawEmployeeRequest(id: number): LocalEmployeeRequest | null {
  const existing = state.requests.find((request) => request.id === id);
  if (!existing || existing.status !== "pending") return null;
  const now = new Date().toISOString();
  const updated: LocalEmployeeRequest = {
    ...existing,
    status: "withdrawn",
    updatedAt: now,
  };
  emit({
    ...state,
    requests: state.requests.map((request) => (request.id === id ? updated : request)),
  });
  return updated;
}

export function deleteEmployeeDraft(id: number): boolean {
  const existing = state.requests.find((request) => request.id === id);
  if (!existing || (existing.status !== "draft" && existing.status !== "revision")) {
    return false;
  }
  emit({
    ...state,
    requests: state.requests.filter((request) => request.id !== id),
  });
  return true;
}

export function getLocalEmployeeRequests(
  employeeId: number,
  year: number,
): LocalEmployeeRequest[] {
  return state.requests.filter(
    (request) => request.employeeId === employeeId && request.year === year,
  );
}
