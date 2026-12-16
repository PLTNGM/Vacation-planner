import { createContext } from "react";

export type YearContextValue = {
  selectedYear: number;
  availableYears: number[];
  setSelectedYear: (year: number) => void;
  isLoading: boolean;
};

export const YearContext = createContext<YearContextValue | null>(null);
