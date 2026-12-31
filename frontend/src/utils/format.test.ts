import { describe, expect, it } from "vitest";

import {
  formatArs,
  formatDateAr,
  formatPercentAr,
  formatUsd,
  getCurrentMonthAr,
  getTodayArIso,
  isValidPositiveDecimal,
  isValidUuid,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

describe("format utils (es-AR)", () => {
  it("formats ARS decimal strings with dot thousands and comma decimals", () => {
    expect(formatArs("1234.56")).toBe("$\u00a01.234,56");
    expect(formatArs("153000.00")).toBe("$\u00a0153.000,00");
    expect(formatArs("0.00")).toBe("$\u00a00,00");
    expect(formatArs("-0.00")).toBe("$\u00a00,00");
    expect(formatArs("-1234.56")).toBe("-\u00a0$\u00a01.234,56");
  });

  it("formats USD decimal strings", () => {
    expect(formatUsd("100.00")).toBe("USD\u00a0100,00");
    expect(formatUsd("1250.50")).toBe("USD\u00a01.250,50");
    expect(formatUsd("-0.00")).toBe("USD\u00a00,00");
    expect(formatUsd("-50.00")).toBe("-\u00a0USD\u00a050,00");
  });

  it("resolves Argentina timezone ISO date and month across UTC midnight", () => {
    const utcAfterMidnight = new Date("2026-12-31T01:30:00Z");
    expect(getTodayArIso(utcAfterMidnight)).toBe("2026-12-30");
    expect(getCurrentMonthAr(utcAfterMidnight)).toBe("2026-12");

    const utcNewYear = new Date("2027-01-01T02:00:00Z");
    expect(getTodayArIso(utcNewYear)).toBe("2026-12-31");
    expect(getCurrentMonthAr(utcNewYear)).toBe("2026-12");
  });

  it("formats ISO dates to DD/MM/YYYY", () => {
    expect(formatDateAr("2026-12-28")).toBe("28/12/2026");
    expect(formatDateAr("2026-01-05T15:30:00Z")).toBe("05/01/2026");
  });

  it("validates positive finite decimals within precision and max bounds", () => {
    expect(isValidPositiveDecimal("100.50")).toBe(true);
    expect(isValidPositiveDecimal("100,50")).toBe(true);
    expect(isValidPositiveDecimal("1050.1234", 4, 9_999_999_999.9999)).toBe(true);
    expect(isValidPositiveDecimal("0")).toBe(false);
    expect(isValidPositiveDecimal("-10")).toBe(false);
    expect(isValidPositiveDecimal("Infinity")).toBe(false);
    expect(isValidPositiveDecimal("NaN")).toBe(false);
    expect(isValidPositiveDecimal("1e999")).toBe(false);
    expect(isValidPositiveDecimal("10.123", 2)).toBe(false);
    expect(isValidPositiveDecimal("1000000000000.00", 2)).toBe(false);
  });

  it("formats percentages with decimal comma", () => {
    expect(formatPercentAr("17.99")).toBe("17,99%");
    expect(formatPercentAr("30.00")).toBe("30,00%");
    expect(formatPercentAr("-50.00")).toBe("-50,00%");
    expect(formatPercentAr("1234.50")).toBe("1.234,50%");
  });

  it.each([
    ["1.234,56", "1234.56"],
    ["1.234.567,8", "1234567.8"],
    ["1234,56", "1234.56"],
    ["1234.56", "1234.56"],
    ["1.234.567", "1234567"],
    ["0,5", "0.5"],
    ["0.123", "0.123"],
    ["1050.0000", "1050.0000"],
    [" 80 ", "80"],
  ])("normalizes typed amount %s to %s", (raw, expected) => {
    expect(normalizeDecimalInput(raw)).toBe(expected);
  });

  it("rejects ambiguous or malformed amounts instead of guessing", () => {
    for (const raw of ["1,234.56", "1.23,4", "12.34.56", "1,2,3", "100,", "1.2345,00", "abc"]) {
      expect(isValidPositiveDecimal(raw, 2)).toBe(false);
    }
    // One dot + three digits: 1050 or 1,05? Rejected for amounts and for 4-decimal rates.
    expect(isValidPositiveDecimal("12.500", 2)).toBe(false);
    expect(isValidPositiveDecimal("1.050", 4)).toBe(false);
    expect(isValidPositiveDecimal("0.125", 4)).toBe(true);
    expect(isValidPositiveDecimal("1.234,56", 2)).toBe(true);
    expect(isValidPositiveDecimal("1.050,1234", 4)).toBe(true);
  });

  it("round-trips backend decimals through an editable field", () => {
    for (const value of ["12500.50", "1050.0000", "1.2340", "80"]) {
      expect(normalizeDecimalInput(toDecimalInput(value))).toBe(value);
    }
  });

  it("validates UUID strings", () => {
    expect(isValidUuid("00000000-0000-0000-0000-000000000001")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid("")).toBe(false);
  });
});
