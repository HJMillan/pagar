export const ROUTES = {
  home: "/",
  login: "/login",
  register: "/register",
  dashboard: "/dashboard",
  expenses: "/expenses",
  cards: "/cards",
  budgets: "/budgets",
  incomes: "/incomes",
  dueDates: "/due-dates",
  exchangeRates: "/exchange-rates",
  statistics: "/statistics",
  settings: "/settings",
} as const;

/** Opens the expense list with an empty form. */
export const NEW_EXPENSE_PATH = `${ROUTES.expenses}?new=1`;
