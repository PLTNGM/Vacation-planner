import { useContext, useMemo, useState, type ReactNode } from "react";

import { useCalendarQuery } from "@/entities/calendar";

import { AuthContext } from "./auth-context";
import { YearContext, type YearContextValue } from "./year-context";

type YearProviderProps = {
  children: ReactNode;
  defaultYear?: number;
  enabled?: boolean;
};

/** Провайдер выбранного года планирования и доступных годов из производственного календаря. */
export function YearProvider({ children, defaultYear, enabled }: YearProviderProps) {
  const auth = useContext(AuthContext);
  const [currentYear] = useState<number>(() => defaultYear ?? new Date().getFullYear());
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  const shouldFetch = enabled ?? (auth ? Boolean(auth.user) : true);
  const { data, isLoading } = useCalendarQuery(
    { year: currentYear },
    { enabled: shouldFetch },
  );

  const availableYears = useMemo(() => {
    const serverYears = data?.years.map((item) => item.year) ?? [];
    return Array.from(new Set([...serverYears, currentYear, currentYear + 1])).sort(
      (a, b) => a - b,
    );
  }, [data?.years, currentYear]);

  const value = useMemo<YearContextValue>(
    () => ({
      selectedYear,
      availableYears,
      setSelectedYear,
      isLoading: shouldFetch ? isLoading : false,
    }),
    [selectedYear, availableYears, shouldFetch, isLoading],
  );

  return <YearContext.Provider value={value}>{children}</YearContext.Provider>;
}
