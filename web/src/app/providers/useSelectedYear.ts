import { useContext } from "react";

import { YearContext, type YearContextValue } from "./year-context";

export function useSelectedYear(): YearContextValue {
  const context = useContext(YearContext);

  if (!context) {
    throw new Error("useSelectedYear должен вызываться внутри YearProvider");
  }

  return context;
}
