/** Пути API v1. Строки не собираются в компонентах — только здесь. */
export const endpoints = {
  health: "/health",
  calendar: {
    list: "/calendar",
    day: (date: string) => `/calendar/days/${date}`,
    import: "/calendar/import",
    holidays: "/calendar/holidays",
    holiday: (id: number | string) => `/calendar/holidays/${id}`,
    year: (year: number | string) => `/calendar/years/${year}`,
  },
  vacations: {
    calculate: "/vacations/calculate",
  },
} as const;
