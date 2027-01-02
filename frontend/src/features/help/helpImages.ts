import installmentsDark from "@/features/help/images/installments-dark.webp";
import installmentsLight from "@/features/help/images/installments-light.webp";
import statementDark from "@/features/help/images/statement-dark.webp";
import statementLight from "@/features/help/images/statement-light.webp";
import usdExpenseDark from "@/features/help/images/usd-expense-dark.webp";
import usdExpenseLight from "@/features/help/images/usd-expense-light.webp";
import type { HelpImageId } from "@/features/help/helpContent";

interface HelpImage {
  light: string;
  dark: string;
  width: number;
  height: number;
}

/** Captures of the phone layout, with made-up data. */
export const HELP_IMAGES: Record<HelpImageId, HelpImage> = {
  "usd-expense": { light: usdExpenseLight, dark: usdExpenseDark, width: 636, height: 1074 },
  installments: { light: installmentsLight, dark: installmentsDark, width: 636, height: 974 },
  statement: { light: statementLight, dark: statementDark, width: 736, height: 1248 },
};
