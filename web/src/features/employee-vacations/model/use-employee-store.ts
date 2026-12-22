import { useSyncExternalStore } from "react";

import {
  getEmployeeStoreSnapshot,
  subscribeEmployeeStore,
  type EmployeeStoreState,
} from "./employee-store";

/** Подписка на локальный mock-слой заявок сотрудника. */
export function useEmployeeStore(): EmployeeStoreState {
  return useSyncExternalStore(
    subscribeEmployeeStore,
    getEmployeeStoreSnapshot,
    getEmployeeStoreSnapshot,
  );
}
