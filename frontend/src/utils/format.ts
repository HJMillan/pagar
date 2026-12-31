const arsFormatter = new Intl.NumberFormat("es-AR", {
  style: "decimal",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const rateFormatter = new Intl.NumberFormat("es-AR", {
  style: "decimal",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

function parseDecimalString(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatArs(amount: string): string {
  const num = parseDecimalString(amount);
  if (Math.abs(num) < 1e-9) return `$ ${arsFormatter.format(0)}`;
  return num < 0
    ? `- $ ${arsFormatter.format(Math.abs(num))}`
    : `$ ${arsFormatter.format(num)}`;
}

export function formatUsd(amount: string): string {
  const num = parseDecimalString(amount);
  if (Math.abs(num) < 1e-9) return `USD ${arsFormatter.format(0)}`;
  return num < 0
    ? `- USD ${arsFormatter.format(Math.abs(num))}`
    : `USD ${arsFormatter.format(num)}`;
}

export function formatRateAr(rate: string): string {
  return `$ ${rateFormatter.format(parseDecimalString(rate))}`;
}

export function formatDateAr(isoDate: string): string {
  const datePart = isoDate.split("T")[0] ?? isoDate;
  const [year, month, day] = datePart.split("-");
  if (!year || !month || !day) {
    return isoDate;
  }
  return `${day}/${month}/${year}`;
}

const arDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function getTodayArIso(referenceDate: Date = new Date()): string {
  return arDateFormatter.format(referenceDate);
}

export function getCurrentMonthAr(referenceDate: Date = new Date()): string {
  return getTodayArIso(referenceDate).slice(0, 7);
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_MONEY_AMOUNT = 999_999_999_999.99;
export const MAX_EXCHANGE_RATE = 9_999_999_999.9999;

export function isValidPositiveDecimal(
  raw: string,
  maxDecimals = 2,
  maxValue = MAX_MONEY_AMOUNT,
): boolean {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) {
    return false;
  }
  const intDigits = maxDecimals === 4 ? 10 : 12;
  const pattern = new RegExp(`^\\d{1,${intDigits}}(\\.\\d{1,${maxDecimals}})?$`);
  if (!pattern.test(normalized)) {
    return false;
  }
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 && num <= maxValue;
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}
