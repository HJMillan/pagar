export const COLOR_TOKEN_OPTIONS = [
  { value: "category-1", label: "Azul" },
  { value: "category-2", label: "Verde" },
  { value: "category-3", label: "Ámbar" },
  { value: "category-4", label: "Coral" },
  { value: "category-5", label: "Violeta" },
  { value: "category-6", label: "Cian" },
  { value: "category-7", label: "Lima" },
  { value: "category-8", label: "Rosa" },
  { value: "category-9", label: "Pizarra" },
  { value: "category-10", label: "Neutro" },
  { value: "card-neutral", label: "Tarjeta" },
] as const;

export const COLOR_TOKEN_BADGE_CLASSES: Record<string, string> = {
  "category-1": "border-transparent bg-category-1/15 text-category-1",
  "category-2": "border-transparent bg-category-2/15 text-category-2",
  "category-3": "border-transparent bg-category-3/15 text-category-3",
  "category-4": "border-transparent bg-category-4/15 text-category-4",
  "category-5": "border-transparent bg-category-5/15 text-category-5",
  "category-6": "border-transparent bg-category-6/15 text-category-6",
  "category-7": "border-transparent bg-category-7/15 text-category-7",
  "category-8": "border-transparent bg-category-8/15 text-category-8",
  "category-9": "border-transparent bg-category-9/15 text-category-9",
  "category-10": "border-transparent bg-category-10/15 text-category-10",
  "card-neutral": "border-transparent bg-card-neutral/15 text-card-neutral",
};

export const COLOR_TOKEN_DOT_CLASSES: Record<string, string> = {
  "category-1": "bg-category-1",
  "category-2": "bg-category-2",
  "category-3": "bg-category-3",
  "category-4": "bg-category-4",
  "category-5": "bg-category-5",
  "category-6": "bg-category-6",
  "category-7": "bg-category-7",
  "category-8": "bg-category-8",
  "category-9": "bg-category-9",
  "category-10": "bg-category-10",
  "card-neutral": "bg-card-neutral",
};

export const COLOR_TOKEN_CSS_VARS: Record<string, string> = {
  "category-1": "var(--category-1)",
  "category-2": "var(--category-2)",
  "category-3": "var(--category-3)",
  "category-4": "var(--category-4)",
  "category-5": "var(--category-5)",
  "category-6": "var(--category-6)",
  "category-7": "var(--category-7)",
  "category-8": "var(--category-8)",
  "category-9": "var(--category-9)",
  "category-10": "var(--category-10)",
  "card-neutral": "var(--card-neutral)",
};

export function getColorBadgeClass(colorToken: string): string {
  return COLOR_TOKEN_BADGE_CLASSES[colorToken] ?? COLOR_TOKEN_BADGE_CLASSES["category-10"]!;
}

export function getColorDotClass(colorToken: string): string {
  return COLOR_TOKEN_DOT_CLASSES[colorToken] ?? COLOR_TOKEN_DOT_CLASSES["category-10"]!;
}

export function getColorCssVar(colorToken: string): string {
  return COLOR_TOKEN_CSS_VARS[colorToken] ?? COLOR_TOKEN_CSS_VARS["category-10"]!;
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Efectivo",
  debit: "Débito",
  transfer_wallet: "Transferencia / Billetera",
  credit_card: "Tarjeta de crédito",
};

export const EXPENSE_STATUS_LABELS: Record<string, string> = {
  scheduled: "Programada",
  pending_confirmation: "Estimado",
  confirmed: "Confirmado",
  paid: "Pagado",
  cancelled: "Anulado",
};

export const EXPENSE_ORIGIN_LABELS: Record<string, string> = {
  local_usd: "USD local (Argentina)",
  foreign_goods_travel: "Bienes o viajes en el exterior",
  foreign_digital_service: "Servicio digital del exterior",
  foreign_game: "Juegos del exterior",
  exempt: "Exento legal",
};

export const USD_SETTLEMENT_LABELS: Record<string, string> = {
  own_usd: "Dólares propios",
  ars_card: "Dólar tarjeta (ARS)",
};

export const RATE_SOURCE_LABELS: Record<string, string> = {
  bna_scraper: "BNA oficial (pizarra)",
  dolarapi: "DolarAPI (respaldo)",
  argentinadatos: "ArgentinaDatos (respaldo)",
  manual_admin: "Carga manual (admin)",
  manual_user: "Cotización manual",
  statement_official: "Resumen oficial",
};

export const CALCULATION_BASE_LABELS: Record<string, string> = {
  BASE_AMOUNT: "Base sin impuestos",
  AMOUNT_WITH_TAX: "Base + impuestos previos",
};

export const INCOME_SOURCE_LABELS: Record<string, string> = {
  salary: "Sueldo",
  freelance: "Freelance",
  investment: "Inversiones",
  rental: "Alquiler",
  gift: "Regalo",
  other: "Otros",
};

export const BUDGET_STATUS_LABELS: Record<string, string> = {
  ok: "En regla",
  warning: "Alerta",
  exceeded: "Excedido",
};

export const RECURRING_KIND_LABELS: Record<string, string> = {
  recurring: "Recurrente",
  subscription: "Suscripción",
};

export const RECURRING_FREQUENCY_LABELS: Record<string, string> = {
  weekly: "Semanal",
  biweekly: "Quincenal",
  monthly: "Mensual",
  quarterly: "Trimestral",
  semiannual: "Semestral",
  annual: "Anual",
};

export const DUE_STATUS_LABELS: Record<string, string> = {
  overdue: "Vencido",
  due_today: "Vence hoy",
  due_soon: "Próximo",
  upcoming: "En término",
  completed: "Completado",
};

export const DUE_SOURCE_LABELS: Record<string, string> = {
  recurring_expense: "Recurrente",
  subscription: "Suscripción",
  card_closing: "Cierre tarjeta",
  card_due: "Vto. tarjeta",
  reminder: "Recordatorio",
};

export const REMINDER_STATUS_LABELS: Record<string, string> = {
  pending: "Pendiente",
  completed: "Completado",
  dismissed: "Descartado",
};

export const ENTRY_TYPE_LABELS: Record<string, string> = {
  expense: "Gasto",
  refund: "Reintegro",
};

export const VIEW_MODE_TABS = [
  { id: "accrual", label: "Devengado" },
  { id: "cash", label: "Caja" },
] as const;

/** What each view means, in plain words. */
export const VIEW_MODE_HINTS = {
  accrual: "Devengado: cada gasto cuenta en el mes en que lo hiciste, y cada cuota en el suyo.",
  cash: "Caja: lo que pagás con tarjeta cuenta en el mes en que vence el resumen.",
} as const;
