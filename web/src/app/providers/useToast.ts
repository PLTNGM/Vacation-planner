import { useContext } from "react";

import { ToastContext, type ToastContextValue } from "./toast-context";

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);

  if (!context) {
    throw new Error("useToast должен вызываться внутри ToastProvider");
  }

  return context;
}
