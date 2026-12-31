import { useState } from "react";
import { AlertCircle, Info, Plus, Save, Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";

import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { CALCULATION_BASE_LABELS } from "@/config/tokens";
import {
  type ChargeRule,
  useChargeRules,
  useCreateChargeRuleMutation,
  useDeleteChargeRuleMutation,
  useUpdateChargeRuleMutation,
} from "@/features/exchange-rates/useExchangeRates";
import { formatDateAr, normalizeDecimalInput, toDecimalInput } from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface RuleRowProps {
  rule: ChargeRule;
  onUpdate: (id: string, payload: { percentage?: string; active?: boolean }) => Promise<void>;
  onDelete: (id: string) => void;
  isUpdating: boolean;
  isDeleting: boolean;
}

function isValidPercentage(raw: string): boolean {
  const normalized = normalizeDecimalInput(raw);
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(normalized)) {
    return false;
  }
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 && num <= 100;
}

function ChargeRuleRow({ rule, onUpdate, onDelete, isUpdating, isDeleting }: RuleRowProps) {
  const [percentage, setPercentage] = useState(toDecimalInput(rule.percentage));

  const handleSave = async () => {
    const normalized = normalizeDecimalInput(percentage);
    if (!isValidPercentage(percentage)) {
      toast.error("El porcentaje debe ser un número entre 0 y 100 (hasta 2 decimales).");
      return;
    }
    await onUpdate(rule.id, { percentage: normalized });
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{rule.name}</span>
          <Badge variant="outline">{rule.code}</Badge>
          <Badge variant="secondary">{rule.applies_to_currency}</Badge>
          {!rule.active ? <Badge variant="destructive">Inactiva</Badge> : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {CALCULATION_BASE_LABELS[rule.calculation_base] ?? rule.calculation_base}
          {rule.valid_from ? ` · Desde ${formatDateAr(rule.valid_from)}` : ""}
          {rule.valid_to ? ` · Hasta ${formatDateAr(rule.valid_to)}` : ""}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          <Label htmlFor={`rule-pct-${rule.id}`} className="sr-only">
            Porcentaje {rule.name}
          </Label>
          <Input
            id={`rule-pct-${rule.id}`}
            aria-label={`Porcentaje ${rule.name}`}
            inputMode="decimal"
            className="w-24 text-right"
            value={percentage}
            onChange={(e) => setPercentage(e.target.value)}
          />
          <span className="text-sm text-muted-foreground">%</span>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`Guardar ${rule.name}`}
          disabled={isUpdating}
          onClick={() => void handleSave()}
        >
          <Save data-icon="inline-start" />
          Guardar
        </Button>

        <Button
          type="button"
          size="sm"
          variant={rule.active ? "secondary" : "outline"}
          disabled={isUpdating}
          onClick={() => void onUpdate(rule.id, { active: !rule.active })}
        >
          {rule.active ? "Desactivar" : "Activar"}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Eliminar regla ${rule.name}`}
          disabled={isDeleting}
          onClick={() => onDelete(rule.id)}
        >
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}

export function ChargeRulesTab() {
  const rulesQuery = useChargeRules();
  const createMutation = useCreateChargeRuleMutation();
  const updateMutation = useUpdateChargeRuleMutation();
  const deleteMutation = useDeleteChargeRuleMutation();
  const { confirm, confirmDialog } = useConfirm();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [percentage, setPercentage] = useState("");
  const [currency, setCurrency] = useState<"USD" | "ARS">("USD");
  const [calculationBase, setCalculationBase] = useState<"BASE_AMOUNT" | "AMOUNT_WITH_TAX">(
    "BASE_AMOUNT",
  );
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");

  const handleUpdate = async (
    id: string,
    payload: { percentage?: string; active?: boolean },
  ) => {
    try {
      await updateMutation.mutateAsync({ id, payload });
      toast.success("Regla fiscal actualizada. Los gastos históricos no se modifican.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar la regla fiscal.");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedCode = code.trim();
    const trimmedName = name.trim();
    if (!trimmedCode || trimmedCode.length > 40) {
      toast.error("El código debe tener entre 1 y 40 caracteres.");
      return;
    }
    if (!trimmedName || trimmedName.length > 100) {
      toast.error("El nombre debe tener entre 1 y 100 caracteres.");
      return;
    }
    if (!isValidPercentage(percentage)) {
      toast.error("El porcentaje debe ser un número entre 0 y 100 (hasta 2 decimales).");
      return;
    }
    if (validFrom && validTo && validTo < validFrom) {
      toast.error("La fecha de fin no puede ser anterior a la fecha de inicio.");
      return;
    }
    try {
      await createMutation.mutateAsync({
        code: trimmedCode,
        name: trimmedName,
        percentage: normalizeDecimalInput(percentage),
        applies_to_currency: currency,
        calculation_base: calculationBase,
        valid_from: validFrom || null,
        valid_to: validTo || null,
        sort_order: 50,
        active: true,
      });
      setCode("");
      setName("");
      setPercentage("");
      setValidFrom("");
      setValidTo("");
      toast.success("Regla fiscal creada correctamente.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo crear la regla fiscal.");
    }
  };

  const handleDelete = async (rule: ChargeRule) => {
    const accepted = await confirm({
      title: `¿Eliminar la regla «${rule.name}»?`,
      description: "Deja de aplicarse en gastos nuevos. Los ya guardados no cambian.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    deleteMutation.mutate(rule.id, {
      onSuccess: () => toast.success(`Regla «${rule.name}» eliminada.`),
      onError: (err) => toast.error(err.message),
    });
  };

  const errorMessage =
    createMutation.error?.message ??
    updateMutation.error?.message ??
    deleteMutation.error?.message;

  return (
    <Card className="max-w-4xl">
      <CardHeader>
        <CardTitle>Reglas fiscales</CardTitle>
        <CardDescription>
          Configurá tus alícuotas personales de impuestos y percepciones.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <Alert>
          <AlertDescription className="flex items-center gap-2">
            <Info className="size-4 shrink-0" />
            <span>
              Modificar una regla fiscal o su porcentaje solo aplica a nuevos gastos; los gastos ya
              guardados conservan su cálculo histórico.
            </span>
          </AlertDescription>
        </Alert>

        {errorMessage ? (
          <Alert variant="destructive">
            <AlertDescription className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{errorMessage}</span>
            </AlertDescription>
          </Alert>
        ) : null}

        {rulesQuery.isPending ? (
          <PageSectionSkeleton rows={3} label="Cargando reglas fiscales..." />
        ) : (
          <div className="flex flex-col gap-3">
            <AnimatePresence initial={false}>
              {(rulesQuery.data ?? []).map((rule) => (
                <DeleteCollapseItem key={rule.id}>
                  <ChargeRuleRow
                    key={`${rule.id}-${rule.percentage}-${rule.active}`}
                    rule={rule}
                    onUpdate={handleUpdate}
                    onDelete={() => void handleDelete(rule)}
                    isUpdating={updateMutation.isPending}
                    isDeleting={deleteMutation.isPending}
                  />
                </DeleteCollapseItem>
              ))}
            </AnimatePresence>
          </div>
        )}

        <form
          onSubmit={(e) => void handleCreate(e)}
          className="flex flex-col gap-4 rounded-lg border border-dashed border-border p-4"
        >
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">Nueva regla personalizada</span>
            <span className="text-xs text-muted-foreground">
              Ej. Impuesto de Sellos en ARS o recargo provincial específico.
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-code">Código</Label>
              <Input
                id="new-rule-code"
                placeholder="Ej. SELLOS"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="new-rule-name">Nombre</Label>
              <Input
                id="new-rule-name"
                placeholder="Ej. Impuesto de Sellos"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-pct">Porcentaje (%)</Label>
              <Input
                id="new-rule-pct"
                inputMode="decimal"
                placeholder="1,20"
                value={percentage}
                onChange={(e) => setPercentage(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-currency">Moneda</Label>
              <select
                id="new-rule-currency"
                className={SELECT_CLASS_NAME}
                value={currency}
                onChange={(e) => setCurrency(e.target.value as "USD" | "ARS")}
              >
                <option value="USD">USD</option>
                <option value="ARS">ARS</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-base">Base de cálculo</Label>
              <select
                id="new-rule-base"
                className={SELECT_CLASS_NAME}
                value={calculationBase}
                onChange={(e) =>
                  setCalculationBase(e.target.value as "BASE_AMOUNT" | "AMOUNT_WITH_TAX")
                }
              >
                <option value="BASE_AMOUNT">Base sin impuestos</option>
                <option value="AMOUNT_WITH_TAX">Base + impuestos previos</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-from">Vigente desde (opcional)</Label>
              <Input
                id="new-rule-from"
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-to">Vigente hasta (opcional)</Label>
              <Input
                id="new-rule-to"
                type="date"
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
              />
            </div>

            <div className="flex items-end">
              <Button type="submit" disabled={createMutation.isPending}>
                <Plus data-icon="inline-start" />
                Agregar regla
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
      {confirmDialog}
    </Card>
  );
}
