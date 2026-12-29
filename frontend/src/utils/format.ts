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
  return `$ ${arsFormatter.format(parseDecimalString(amount))}`;
}

export function formatUsd(amount: string): string {
  return `USD ${arsFormatter.format(parseDecimalString(amount))}`;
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
