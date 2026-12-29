import { describe, expect, it } from "vitest";

import { formatArs, formatDateAr, formatUsd } from "@/utils/format";

describe("format utils (es-AR)", () => {
  it("formats ARS decimal strings with dot thousands and comma decimals", () => {
    expect(formatArs("1234.56")).toBe("$ 1.234,56");
    expect(formatArs("153000.00")).toBe("$ 153.000,00");
    expect(formatArs("0.00")).toBe("$ 0,00");
  });

  it("formats USD decimal strings", () => {
    expect(formatUsd("100.00")).toBe("USD 100,00");
    expect(formatUsd("1250.50")).toBe("USD 1.250,50");
  });

  it("formats ISO dates to DD/MM/YYYY", () => {
    expect(formatDateAr("2026-12-28")).toBe("28/12/2026");
    expect(formatDateAr("2026-01-05T15:30:00Z")).toBe("05/01/2026");
  });
});
