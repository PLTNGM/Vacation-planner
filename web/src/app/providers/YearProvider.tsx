import { useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { useCalendarQuery } from "@/entities/calendar";
import { useAllCampaignsQuery, useCurrentCampaignQuery } from "@/entities/campaign";

import { AuthContext } from "./auth-context";
import { YearContext, type YearContextValue } from "./year-context";

type YearProviderProps = {
  children: ReactNode;
  defaultYear?: number;
  enabled?: boolean;
};

/** Провайдер выбранного года планирования и доступных годов из календаря и кампаний. */
export function YearProvider({ children, defaultYear, enabled }: YearProviderProps) {
  const auth = useContext(AuthContext);
  const [currentYear] = useState<number>(() => defaultYear ?? new Date().getFullYear());
  const [manualSelectedYear, setManualSelectedYear] = useState<number | null>(null);

  const shouldFetch = enabled ?? (auth ? Boolean(auth.user) : true);
  const calendarQuery = useCalendarQuery({ year: currentYear }, { enabled: shouldFetch });
  const currentCampaignQuery = useCurrentCampaignQuery({ enabled: shouldFetch });
  const campaignsQuery = useAllCampaignsQuery({}, { enabled: shouldFetch });

  const activeCampaignYear = currentCampaignQuery.data?.campaign?.year;
  const selectedYear = manualSelectedYear ?? defaultYear ?? activeCampaignYear ?? currentYear;

  const handleSetSelectedYear = useCallback((year: number) => {
    setManualSelectedYear(year);
  }, []);

  const availableYears = useMemo(() => {
    const calendarYears = calendarQuery.data?.years?.map((item) => item.year) ?? [];
    const campaignYears = campaignsQuery.data?.items?.map((item) => item.year) ?? [];
    return Array.from(
      new Set([...calendarYears, ...campaignYears, selectedYear, currentYear, currentYear + 1]),
    ).sort((a, b) => a - b);
  }, [calendarQuery.data?.years, campaignsQuery.data?.items, selectedYear, currentYear]);

  const isLoading = shouldFetch
    ? calendarQuery.isLoading || currentCampaignQuery.isLoading || campaignsQuery.isLoading
    : false;

  const value = useMemo<YearContextValue>(
    () => ({
      selectedYear,
      availableYears,
      setSelectedYear: handleSetSelectedYear,
      isLoading,
    }),
    [selectedYear, availableYears, handleSetSelectedYear, isLoading],
  );

  return <YearContext.Provider value={value}>{children}</YearContext.Provider>;
}
