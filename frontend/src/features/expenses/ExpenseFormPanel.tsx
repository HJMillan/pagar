import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Calculator, CalendarClock, Save, X } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import {
  EXPENSE_ORIGIN_LABELS,
  getColorDotClass,
  PAYMENT_METHOD_LABELS,
  RATE_SOURCE_LABELS,
  USD_SETTLEMENT_LABELS,
} from "@/config/tokens";
import { useUserSettings } from "@/features/auth/useAuth";
import { useCards } from "@/features/cards/useCards";
import {
  type Category,
  type Expense,
  type ExpenseTemplate,
  type Tag,
  useCreateExpenseMutation,
  usePreviewExpenseMutation,
  useUpdateExpenseMutation,
} from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import {
  formatArs,
  formatDateAr,
  formatPercentAr,
  formatRateAr,
  formatUsd,
  getTodayArIso,
  isValidPositiveDecimal,
  isValidUuid,
  MAX_EXCHANGE_RATE,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

const expenseFormSchema = z
  .object({
    concept: z.string().trim().min(1, "Ingresá el concepto.").max(160),
    amount: z
      .string()
      .trim()
      .min(1, "Ingresá un monto.")
      .refine((val) => isValidPositiveDecimal(val, 2), "Ingresá un importe positivo con hasta 2 decimales."),
    currency: z.enum(["ARS", "USD"]),
    entry_type: z.enum(["expense", "refund"]),
    parent_expense_id: z
      .string()
      .trim()
      .refine(
        (val) => !val || isValidUuid(val),
        "Ingresá un UUID válido para el gasto original.",
      ),
    payment_method: z.enum(["cash", "debit", "transfer_wallet", "credit_card"]),
    card_id: z.string(),
    expense_origin: z.enum([
      "local_usd",
      "foreign_goods_travel",
      "foreign_digital_service",
      "exempt",
    ]),
    usd_settlement: z.enum(["own_usd", "ars_card"]),
    manual_exchange_rate: z
      .string()
      .trim()
      .refine(
        (val) => !val || isValidPositiveDecimal(val, 4, MAX_EXCHANGE_RATE),
        "Ingresá una cotización positiva con hasta 4 decimales.",
      ),
    category_id: z.string(),
    expense_date: z.string().min(10, "Elegí una fecha válida."),
    tag_ids: z.array(z.string()),
    notes: z.string().max(1000, "Las notas no pueden superar 1000 caracteres."),
  })
  .superRefine((data, ctx) => {
    if (data.payment_method === "credit_card" && !data.card_id) {
      ctx.addIssue({
        code: "custom",
        path: ["card_id"],
        message: "Seleccioná una tarjeta.",
      });
    }
  });

type ExpenseFormValues = z.infer<typeof expenseFormSchema>;

function toFormValues(expense: Expense): ExpenseFormValues {
  return {
    concept: expense.concept,
    amount: toDecimalInput(expense.amount),
    currency: expense.currency,
    entry_type: expense.entry_type ?? "expense",
    parent_expense_id: expense.parent_expense_id ?? "",
    payment_method: expense.payment_method,
    card_id: expense.card_id ?? "",
    expense_origin: expense.expense_origin ?? "foreign_digital_service",
    usd_settlement: expense.usd_settlement ?? "own_usd",
    manual_exchange_rate:
      expense.is_manual_rate && expense.exchange_rate ? toDecimalInput(expense.exchange_rate) : "",
    category_id: expense.category?.id ?? "",
    expense_date: expense.expense_date,
    tag_ids: expense.tags.map((t) => t.id),
    notes: expense.notes ?? "",
  };
}

function getChargeRuleIds(expense: Expense): string[] {
  return expense.charges.map((c) => c.charge_rule_id).filter((id): id is string => Boolean(id));
}

function getFormDescription(
  repeatedExpense: Expense | null,
  selectedTemplate: ExpenseTemplate | null,
): string {
  if (repeatedExpense) {
    return repeatedExpense.payment_method === "credit_card" && !repeatedExpense.card_id
      ? "Copia con fecha de hoy. La tarjeta original fue eliminada: elegí otra."
      : "Copia con fecha de hoy. Ajustá lo que necesites antes de guardar.";
  }
  return selectedTemplate
    ? `Precargado desde la plantilla «${selectedTemplate.name}».`
    : "La conversión y los impuestos se calculan solos. Podés revisarlos en la vista previa.";
}

interface ExpenseFormPanelProps {
  categories: Category[];
  tags: Tag[];
  editingExpense: Expense | null;
  /** Copy of an expense without what can no longer be used: a deleted card, category or tag. */
  repeatedExpense: Expense | null;
  selectedTemplate: ExpenseTemplate | null;
  onClose: () => void;
}

export function ExpenseFormPanel({
  categories,
  tags,
  editingExpense,
  repeatedExpense,
  selectedTemplate,
  onClose,
}: ExpenseFormPanelProps) {
  const createMutation = useCreateExpenseMutation();
  const updateMutation = useUpdateExpenseMutation();
  const previewMutation = usePreviewExpenseMutation();
  const cardsQuery = useCards();
  const settingsQuery = useUserSettings();
  const defaultCurrency = settingsQuery.data?.default_currency ?? "ARS";
  const [enabledRuleIds, setEnabledRuleIds] = useState<string[] | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    watch,
    setValue,
    trigger,
    formState: { errors },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema),
    defaultValues: {
      concept: "",
      amount: "",
      currency: defaultCurrency,
      entry_type: "expense",
      parent_expense_id: "",
      payment_method: "debit",
      card_id: "",
      expense_origin: "foreign_digital_service",
      usd_settlement: "own_usd",
      manual_exchange_rate: "",
      category_id: "",
      expense_date: getTodayArIso(),
      tag_ids: [],
      notes: "",
    },
  });

  useEffect(() => {
    previewMutation.reset();
    if (editingExpense) {
      reset(toFormValues(editingExpense));
      setEnabledRuleIds(editingExpense.currency === "USD" ? getChargeRuleIds(editingExpense) : null);
      return;
    }
    if (repeatedExpense) {
      reset({ ...toFormValues(repeatedExpense), expense_date: getTodayArIso() });
      // Without charges the user had turned them off; if all their rules are gone, use the defaults.
      const ruleIds = getChargeRuleIds(repeatedExpense);
      setEnabledRuleIds(ruleIds.length > 0 || repeatedExpense.charges.length === 0 ? ruleIds : null);
      return;
    }
    if (selectedTemplate) {
      reset({
        concept: selectedTemplate.concept,
        amount: toDecimalInput(selectedTemplate.amount ?? ""),
        currency: selectedTemplate.currency,
        entry_type: "expense",
        parent_expense_id: "",
        payment_method: selectedTemplate.payment_method,
        card_id: selectedTemplate.card_id ?? "",
        expense_origin: selectedTemplate.expense_origin ?? "foreign_digital_service",
        usd_settlement: selectedTemplate.usd_settlement ?? "own_usd",
        manual_exchange_rate: "",
        category_id: selectedTemplate.category_id ?? "",
        expense_date: getTodayArIso(),
        tag_ids: selectedTemplate.tag_ids ?? [],
        notes: selectedTemplate.notes ?? "",
      });
      setEnabledRuleIds(null);
      return;
    }
    reset({
      concept: "",
      amount: "",
      currency: defaultCurrency,
      entry_type: "expense",
      parent_expense_id: "",
      payment_method: "debit",
      card_id: "",
      expense_origin: "foreign_digital_service",
      usd_settlement: "own_usd",
      manual_exchange_rate: "",
      category_id: "",
      expense_date: getTodayArIso(),
      tag_ids: [],
      notes: "",
    });
    setEnabledRuleIds(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingExpense, repeatedExpense, selectedTemplate, defaultCurrency, reset]);

  const selectedTagIds = watch("tag_ids");
  const currentAmount = watch("amount");
  const currentCurrency = watch("currency");
  const currentEntryType = watch("entry_type");
  const currentPaymentMethod = watch("payment_method");
  const currentOrigin = watch("expense_origin");
  const currentSettlement = watch("usd_settlement");
  const currentManualRate = watch("manual_exchange_rate");
  const currentDate = watch("expense_date");

  const toggleTag = (tagId: string) => {
    const next = selectedTagIds.includes(tagId)
      ? selectedTagIds.filter((id) => id !== tagId)
      : [...selectedTagIds, tagId];
    setValue("tag_ids", next, { shouldDirty: true });
  };

  const runPreview = async (overrideEnabledIds?: string[] | null) => {
    const fieldsToCheck: Array<"amount" | "manual_exchange_rate"> =
      currentCurrency === "USD" ? ["amount", "manual_exchange_rate"] : ["amount"];
    if (!(await trigger(fieldsToCheck, { shouldFocus: true }))) {
      return;
    }
    const normalized = normalizeDecimalInput(currentAmount);
    const normalizedManualRate = normalizeDecimalInput(currentManualRate);
    const effectiveEnabledIds =
      overrideEnabledIds !== undefined ? overrideEnabledIds : enabledRuleIds;
    try {
      const data = await previewMutation.mutateAsync({
        amount: normalized,
        currency: currentCurrency,
        payment_method: currentPaymentMethod,
        expense_origin: currentCurrency === "USD" ? currentOrigin : null,
        usd_settlement: currentCurrency === "USD" ? currentSettlement : null,
        expense_date: currentDate,
        manual_exchange_rate:
          currentCurrency === "USD" && normalizedManualRate ? normalizedManualRate : null,
        enabled_charge_rule_ids: effectiveEnabledIds,
        card_id: currentPaymentMethod === "credit_card" ? getValues("card_id") || null : null,
        expense_id: editingExpense?.id ?? null,
      });
      if (overrideEnabledIds === undefined) {
        const activeIds = data.charges
          .filter((c) => c.enabled && c.charge_rule_id)
          .map((c) => c.charge_rule_id as string);
        setEnabledRuleIds(activeIds);
      }
    } catch {
      // Displayed via previewMutation.error
    }
  };

  const toggleChargeRule = async (ruleId: string, currentlyEnabled: boolean) => {
    const currentList =
      enabledRuleIds ??
      (previewMutation.data?.charges
        .filter((c) => c.enabled && c.charge_rule_id)
        .map((c) => c.charge_rule_id as string) ?? []);
    const nextIds = currentlyEnabled
      ? currentList.filter((id) => id !== ruleId)
      : [...new Set([...currentList, ruleId])];
    setEnabledRuleIds(nextIds);
    await runPreview(nextIds);
  };

  const onSubmit = async (values: ExpenseFormValues) => {
    const normalizedManualRate = normalizeDecimalInput(values.manual_exchange_rate);
    const payload = {
      concept: values.concept,
      amount: normalizeDecimalInput(values.amount),
      currency: values.currency,
      entry_type: values.entry_type,
      parent_expense_id:
        values.entry_type === "refund" ? values.parent_expense_id.trim() || null : null,
      payment_method: values.payment_method,
      card_id:
        values.payment_method === "credit_card" ? values.card_id || null : null,
      expense_origin: values.currency === "USD" ? values.expense_origin : null,
      usd_settlement: values.currency === "USD" ? values.usd_settlement : null,
      manual_exchange_rate:
        values.currency === "USD" && normalizedManualRate ? normalizedManualRate : null,
      enabled_charge_rule_ids: enabledRuleIds,
      category_id: values.category_id || null,
      tag_ids: values.tag_ids,
      expense_date: values.expense_date,
      notes: values.notes.trim() || null,
    };

    try {
      if (editingExpense) {
        await updateMutation.mutateAsync({ id: editingExpense.id, payload });
        toast.success("Gasto actualizado correctamente.");
      } else {
        await createMutation.mutateAsync(payload);
        toast.success("Gasto registrado correctamente.");
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el gasto.");
    }
  };

  const activeError =
    createMutation.error?.message ??
    updateMutation.error?.message ??
    previewMutation.error?.message;
  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>
            {editingExpense
              ? "Editar gasto"
              : repeatedExpense
                ? "Repetir gasto"
                : currentCurrency === "USD"
                  ? "Nuevo gasto en USD"
                  : "Nuevo gasto en ARS"}
          </CardTitle>
          <CardDescription>
            {getFormDescription(repeatedExpense, selectedTemplate)}
          </CardDescription>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar formulario">
          <X />
        </Button>
      </CardHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <CardContent className="flex flex-col gap-4">
          {activeError ? (
            <Alert variant="destructive">
              <AlertDescription className="flex items-center gap-2">
                <AlertCircle className="size-4 shrink-0" />
                <span>{activeError}</span>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="expense-concept">Concepto</Label>
              <Input
                id="expense-concept"
                placeholder={
                  currentCurrency === "USD" ? "Ej. Steam / Spotify" : "Ej. Supermercado Día"
                }
                {...fieldErrorProps("expense-concept", errors.concept)}
                {...register("concept")}
              />
              <FieldError fieldId="expense-concept" message={errors.concept?.message} />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-entry-type">Tipo de movimiento</Label>
              <Select
                id="expense-entry-type"
                {...register("entry_type")}
              >
                <option value="expense">Gasto</option>
                <option value="refund">Reintegro / devolución</option>
              </Select>
            </div>

            {currentEntryType === "refund" ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="expense-parent-id">Gasto original ID (opcional)</Label>
                <Input
                  id="expense-parent-id"
                  placeholder="UUID del gasto original"
                  {...fieldErrorProps("expense-parent-id", errors.parent_expense_id)}
                  {...register("parent_expense_id")}
                />
                <FieldError fieldId="expense-parent-id" message={errors.parent_expense_id?.message} />
              </div>
            ) : null}

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-currency">Moneda</Label>
              <Select
                id="expense-currency"
                {...register("currency", {
                  onChange: () => {
                    setEnabledRuleIds(null);
                    previewMutation.reset();
                  },
                })}
              >
                <option value="ARS">Pesos (ARS)</option>
                <option value="USD">Dólares (USD)</option>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-amount">
                {currentCurrency === "USD" ? "Monto (USD)" : "Monto (ARS)"}
              </Label>
              <Input
                id="expense-amount"
                inputMode="decimal"
                placeholder={currentCurrency === "USD" ? "100,00" : "12.500,50"}
                {...fieldErrorProps("expense-amount", errors.amount)}
                {...register("amount", {
                  onChange: () => {
                    previewMutation.reset();
                  },
                })}
              />
              <FieldError fieldId="expense-amount" message={errors.amount?.message} />
            </div>

            {currentCurrency === "USD" ? (
              <>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="expense-origin">Origen del gasto USD</Label>
                  <Select
                    id="expense-origin"
                    {...register("expense_origin", {
                      onChange: () => {
                        setEnabledRuleIds(null);
                        previewMutation.reset();
                      },
                    })}
                  >
                    {Object.entries(EXPENSE_ORIGIN_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="expense-usd-settlement">Liquidación</Label>
                  <Select
                    id="expense-usd-settlement"
                    {...register("usd_settlement", {
                      onChange: () => {
                        setEnabledRuleIds(null);
                        previewMutation.reset();
                      },
                    })}
                  >
                    {Object.entries(USD_SETTLEMENT_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-col gap-2 sm:col-span-2">
                  <Label htmlFor="expense-manual-rate">
                    Cotización manual sin impuestos (opcional)
                  </Label>
                  <Input
                    id="expense-manual-rate"
                    inputMode="decimal"
                    placeholder="Dejar vacío para usar pizarra BNA"
                    {...fieldErrorProps("expense-manual-rate", errors.manual_exchange_rate)}
                    {...register("manual_exchange_rate", {
                      onChange: () => {
                        previewMutation.reset();
                      },
                    })}
                  />
                  <FieldError fieldId="expense-manual-rate" message={errors.manual_exchange_rate?.message} />
                </div>
              </>
            ) : null}

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-date">Fecha</Label>
              <Input
                id="expense-date"
                type="date"
                {...fieldErrorProps("expense-date", errors.expense_date)}
                {...register("expense_date", {
                  onChange: () => {
                    previewMutation.reset();
                  },
                })}
              />
              <FieldError fieldId="expense-date" message={errors.expense_date?.message} />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-payment-method">Medio de pago</Label>
              <Select
                id="expense-payment-method"
                {...register("payment_method", {
                  onChange: () => {
                    previewMutation.reset();
                  },
                })}
              >
                <option value="debit">{PAYMENT_METHOD_LABELS.debit}</option>
                <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
                <option value="transfer_wallet">{PAYMENT_METHOD_LABELS.transfer_wallet}</option>
                <option value="credit_card">{PAYMENT_METHOD_LABELS.credit_card}</option>
              </Select>
            </div>

            {currentPaymentMethod === "credit_card" ? (
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Label htmlFor="expense-card">Tarjeta</Label>
                <Select
                  id="expense-card"
                  {...fieldErrorProps("expense-card", errors.card_id)}
                  {...register("card_id", {
                    onChange: () => {
                      previewMutation.reset();
                    },
                  })}
                >
                  <option value="">Seleccioná una tarjeta</option>
                  {(cardsQuery.data ?? []).map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.name}
                    </option>
                  ))}
                </Select>
                <FieldError fieldId="expense-card" message={errors.card_id?.message} />
              </div>
            ) : null}

            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="expense-category">Categoría</Label>
              <Select
                id="expense-category"
                {...register("category_id")}
              >
                <option value="">Sin categoría</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {tags.length > 0 ? (
            <div className="flex flex-col gap-2">
              <Label>Etiquetas</Label>
              <div className="flex flex-wrap gap-2">
                {tags.map((tag) => {
                  const active = selectedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      aria-pressed={selectedTagIds.includes(tag.id)}
                      onClick={() => toggleTag(tag.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-secondary/40 text-foreground hover:bg-accent",
                      )}
                    >
                      <span className={cn("size-2 shrink-0 rounded-full", getColorDotClass(tag.color_token))} />
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <Label htmlFor="expense-notes">Notas (opcional)</Label>
            <Input
              id="expense-notes"
              placeholder="Detalle adicional"
              {...fieldErrorProps("expense-notes", errors.notes)}
              {...register("notes")}
            />
            <FieldError fieldId="expense-notes" message={errors.notes?.message} />
          </div>

          {previewMutation.data ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-secondary/40 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">Así queda tu gasto</span>
                  <span className="text-xs text-muted-foreground">
                    {previewMutation.data.exchange_rate && previewMutation.data.rate_date
                      ? `Cotización base: ${formatRateAr(previewMutation.data.exchange_rate)} (${RATE_SOURCE_LABELS[previewMutation.data.rate_source ?? ""] ?? previewMutation.data.rate_source} · ${formatDateAr(previewMutation.data.rate_date)})`
                      : `Base: ${formatArs(previewMutation.data.base_amount_ars)} · Impuestos: ${formatArs(previewMutation.data.charges_ars)}`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {previewMutation.data.is_fallback_date ? (
                    <Badge variant="outline">
                      <CalendarClock className="mr-1 size-3.5" />
                      Última hábil
                    </Badge>
                  ) : null}
                  <Badge variant="success">
                    Total <NumberOdometer value={formatArs(previewMutation.data.total_ars)} />
                  </Badge>
                </div>
              </div>

              {previewMutation.data.charges.length > 0 ? (
                <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
                  <span className="text-xs font-medium text-muted-foreground">
                    Impuestos aplicables (activables por gasto)
                  </span>
                  {previewMutation.data.charges.map((charge) => (
                    <label
                      key={charge.charge_rule_id ?? charge.name}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border/60 bg-background/60 px-3 py-2 text-xs"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={charge.enabled}
                          disabled={!charge.charge_rule_id || previewMutation.isPending}
                          onChange={() => {
                            if (charge.charge_rule_id) {
                              void toggleChargeRule(charge.charge_rule_id, charge.enabled);
                            }
                          }}
                        />
                        <span>
                          {charge.name} ({formatPercentAr(charge.percentage)})
                        </span>
                      </span>
                      <span className="font-mono font-medium whitespace-nowrap tabular-nums">
                        {formatArs(charge.amount_ars)}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}

              {previewMutation.data.currency === "USD" ? (
                <div className="grid gap-2 border-t border-border/60 pt-3 sm:grid-cols-3">
                  <div className="flex flex-col gap-0.5 rounded-md bg-background/60 p-2.5">
                    <span className="text-xs text-muted-foreground">Capital real</span>
                    <NumberOdometer
                      value={
                        previewMutation.data.real_cashflow.capital_currency === "USD"
                          ? formatUsd(previewMutation.data.real_cashflow.capital_amount)
                          : formatArs(previewMutation.data.real_cashflow.capital_amount)
                      }
                      className="font-semibold"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-md bg-background/60 p-2.5">
                    <span className="text-xs text-muted-foreground">Impuestos (ARS)</span>
                    <NumberOdometer
                      value={formatArs(previewMutation.data.real_cashflow.taxes_ars)}
                      className="font-semibold"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-md bg-background/60 p-2.5">
                    <span className="text-xs text-muted-foreground">Total equiv. (ARS)</span>
                    <NumberOdometer
                      value={formatArs(previewMutation.data.total_ars)}
                      className="font-semibold"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => void runPreview()}
            disabled={previewMutation.isPending}
          >
            <Calculator data-icon="inline-start" />
            {previewMutation.isPending ? "Calculando..." : "Vista previa"}
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              <Save data-icon="inline-start" />
              {isSubmitting
                ? "Guardando..."
                : editingExpense
                  ? "Guardar cambios"
                  : "Guardar gasto"}
            </Button>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
}
