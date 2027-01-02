/** Keeps the currency and its amount on the same line. */
const NBSP = "\u00a0";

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
  if (Math.abs(num) < 1e-9) return `$${NBSP}${arsFormatter.format(0)}`;
  return num < 0
    ? `-${NBSP}$${NBSP}${arsFormatter.format(Math.abs(num))}`
    : `$${NBSP}${arsFormatter.format(num)}`;
}

export function formatUsd(amount: string): string {
  const num = parseDecimalString(amount);
  if (Math.abs(num) < 1e-9) return `USD${NBSP}${arsFormatter.format(0)}`;
  return num < 0
    ? `-${NBSP}USD${NBSP}${arsFormatter.format(Math.abs(num))}`
    : `USD${NBSP}${arsFormatter.format(num)}`;
}

/** Formats a backend percentage string ("17.99") as "17,99%". */
export function formatPercentAr(value: string): string {
  return `${arsFormatter.format(parseDecimalString(value))}%`;
}

export function formatRateAr(rate: string): string {
  return `$${NBSP}${rateFormatter.format(parseDecimalString(rate))}`;
}

export function formatDateAr(isoDate: string): string {
  const datePart = isoDate.split("T")[0] ?? isoDate;
  const [year, month, day] = datePart.split("-");
  if (!year || !month || !day) {
    return isoDate;
  }
  return `${day}/${month}/${year}`;
}

const arDateTimeFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Formats a UTC timestamp as "02/01/2027, 15:30" in Argentina. */
export function formatDateTimeAr(timestamp: string): string {
  return arDateTimeFormatter.format(new Date(timestamp));
}

const arMonthFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

/** Formats "2026-12" as "diciembre de 2026". */
export function formatMonthAr(isoMonth: string): string {
  const date = new Date(`${isoMonth}-01T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? isoMonth : arMonthFormatter.format(date);
}

/** First and last day of a month: "2027-02" is "2027-02-01" to "2027-02-28". */
export function getMonthBounds(isoMonth: string): { from: string; to: string } {
  const lastDay = new Date(`${isoMonth}-01T00:00:00Z`);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  return { from: `${isoMonth}-01`, to: lastDay.toISOString().slice(0, 10) };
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

export const MAX_MONEY_AMOUNT = 999_999_999_999.99;
export const MAX_EXCHANGE_RATE = 9_999_999_999.9999;

const THOUSANDS_ONLY_REGEX = /^[1-9]\d{0,2}(\.\d{3}){2,}$/;
const AMBIGUOUS_DOT_REGEX = /^[1-9]\d{0,2}\.\d{3}$/;
const AR_DECIMAL_REGEX = /^(\d+|[1-9]\d{0,2}(?:\.\d{3})+),(\d+)$/;

/**
 * Converts what the user typed to the decimal string the API expects, without going through
 * a float. Accepts es-AR ("1.234,56", "1.234.567", "1234,56") and plain decimals
 * ("1234.56"). Anything else is returned trimmed, so validators reject it.
 */
export function normalizeDecimalInput(raw: string): string {
  const trimmed = raw.trim();
  const arDecimal = AR_DECIMAL_REGEX.exec(trimmed);
  if (arDecimal?.[1] && arDecimal[2]) {
    return `${arDecimal[1].replaceAll(".", "")}.${arDecimal[2]}`;
  }
  if (THOUSANDS_ONLY_REGEX.test(trimmed)) {
    return trimmed.replaceAll(".", "");
  }
  return trimmed;
}

/** Shows a backend decimal string ("12500.50") in an editable field as "12500,50". */
export function toDecimalInput(value: string): string {
  return value.replace(".", ",");
}

/** Rejects "1.050": it could mean 1050 or 1,05, and guessing wrong is a 1000x error. */
export function isValidPositiveDecimal(
  raw: string,
  maxDecimals = 2,
  maxValue = MAX_MONEY_AMOUNT,
): boolean {
  const normalized = normalizeDecimalInput(raw);
  if (!normalized || AMBIGUOUS_DOT_REGEX.test(raw.trim())) {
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
