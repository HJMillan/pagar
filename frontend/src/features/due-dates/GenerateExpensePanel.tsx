import { useState } from "react";
import { CheckCircle2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { describePriceChange, type GenerateTarget } from "@/features/due-dates/dueDateHelpers";
import { useGenerateRecurringMutation } from "@/features/due-dates/useDueDates";
import {
  formatArs,
  isValidPositiveDecimal,
  MAX_EXCHANGE_RATE,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

interface GenerateExpensePanelProps {
  target: GenerateTarget;
  onClose: () => void;
  onSaved: () => void;
}

export function GenerateExpensePanel({ target, onClose, onSaved }: GenerateExpensePanelProps) {
  const [amount, setAmount] = useState(() => toDecimalInput(target.amount));
  const [date, setDate] = useState(target.dueDate);
  const [manualRate, setManualRate] = useState("");
  const generateRecurring = useGenerateRecurringMutation();

  const handleConfirmGenerate = async () => {
    const normalizedAmount = normalizeDecimalInput(amount);
    if (!isValidPositiveDecimal(amount, 2)) {
      toast.error("Ingresá un monto válido mayor a 0.");
      return;
    }
    const normalizedRate = manualRate.trim() ? normalizeDecimalInput(manualRate) : undefined;
    if (
      normalizedRate !== undefined &&
      !isValidPositiveDecimal(manualRate, 4, MAX_EXCHANGE_RATE)
    ) {
      toast.error("La cotización manual debe ser mayor a 0.");
      return;
    }

    try {
      const result = await generateRecurring.mutateAsync({
        id: target.id,
        body: {
          amount: normalizedAmount,
          expense_date: date || undefined,
          manual_exchange_rate: normalizedRate,
        },
      });
      const priceChange = describePriceChange(result.recurring);
      toast.success(
        `Gasto "${result.expense.concept}" registrado (${formatArs(result.expense.total_ars)}).` +
          (priceChange ? ` ${priceChange}.` : ""),
      );
      onClose();
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo registrar el gasto.");
    }
  };

  return (
    <Card className="border-primary/40">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <div>
          <CardTitle className="text-base">
            Registrar gasto: {target.title}
          </CardTitle>
          <CardDescription>
            Ajustá el importe real si es variable antes de confirmar.
            {target.currency === "USD"
              ? " Se usa la cotización vigente del Banco Nación y tus reglas fiscales activas."
              : ""}
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Cerrar panel de registro"
          onClick={onClose}
        >
          <X />
        </Button>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="gen-amount">
            Importe real ({target.currency})
          </Label>
          <Input
            id="gen-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="gen-date">Fecha del gasto</Label>
          <Input
            id="gen-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        {target.currency === "USD" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gen-rate">Cotización manual (opcional)</Label>
            <Input
              id="gen-rate"
              inputMode="decimal"
              placeholder="BNA vigente"
              value={manualRate}
              onChange={(e) => setManualRate(e.target.value)}
            />
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <Button
            type="button"
            // Stays disabled while the panel folds away: a second click would register the next cycle.
            disabled={generateRecurring.isPending || generateRecurring.isSuccess}
            onClick={handleConfirmGenerate}
          >
            <CheckCircle2 data-icon="inline-start" />
            Confirmar gasto
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
