import { useSyncExternalStore } from "react";

import {
  getMockWorkflowSnapshot,
  subscribeMockWorkflow,
  type MockWorkflowState,
} from "./mock-store";

/** Подписка на локальный mock-слой статусов, сообщений и истории заявок. */
export function useMockWorkflow(): MockWorkflowState {
  return useSyncExternalStore(
    subscribeMockWorkflow,
    getMockWorkflowSnapshot,
    getMockWorkflowSnapshot,
  );
}
