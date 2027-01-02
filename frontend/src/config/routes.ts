export const ROUTES = {
  home: "/",
  login: "/login",
  register: "/register",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  verifyEmail: "/verify-email",
  help: "/help",
  terms: "/terms",
  privacy: "/privacy",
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

/** Opens the expense list on a month and view and, optionally, one of its expenses. */
export function getExpensesPath(
  month: string,
  view: "accrual" | "cash",
  expenseId?: string,
): string {
  const path = `${ROUTES.expenses}?month=${month}&view=${view}`;
  return expenseId ? `${path}&expense=${expenseId}` : path;
}
