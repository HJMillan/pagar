import { describe, expect, it } from "vitest";

import {
  formatArs,
  formatDateAr,
  formatUsd,
  getCurrentMonthAr,
  getTodayArIso,
  isValidPositiveDecimal,
  isValidUuid,
} from "@/utils/format";

describe("format utils (es-AR)", () => {
  it("formats ARS decimal strings with dot thousands and comma decimals", () => {
    expect(formatArs("1234.56")).toBe("$ 1.234,56");
    expect(formatArs("153000.00")).toBe("$ 153.000,00");
    expect(formatArs("0.00")).toBe("$ 0,00");
    expect(formatArs("-0.00")).toBe("$ 0,00");
    expect(formatArs("-1234.56")).toBe("- $ 1.234,56");
  });

  it("formats USD decimal strings", () => {
    expect(formatUsd("100.00")).toBe("USD 100,00");
    expect(formatUsd("1250.50")).toBe("USD 1.250,50");
    expect(formatUsd("-0.00")).toBe("USD 0,00");
    expect(formatUsd("-50.00")).toBe("- USD 50,00");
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

  it("validates UUID strings", () => {
    expect(isValidUuid("00000000-0000-0000-0000-000000000001")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid("")).toBe(false);
  });
});
