import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ChevronDown, Save, X } from "lucide-react";
import { flushSync } from "react-dom";
import { type FieldErrors, useForm } from "react-hook-form";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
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
  USD_SETTLEMENT_LABELS,
} from "@/config/tokens";
import { useUserSettings } from "@/features/auth/useAuth";
import {
  type CardStatementForDate,
  useCards,
  useStatementForDate,
} from "@/features/cards/useCards";
import { ExpensePreview } from "@/features/expenses/ExpensePreview";
import { ParentExpenseField } from "@/features/expenses/ParentExpenseField";
import {
  type Category,
  type Expense,
  type ExpensePreviewPayload,
  type ExpenseTemplate,
  type Tag,
  useCreateExpenseMutation,
  useExpenseSuggestion,
  useUpdateExpenseMutation,
} from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import {
  formatMonthAr,
  getCurrentMonthAr,
  formatDateAr,
  getTodayArIso,
  isValidPositiveDecimal,
  MAX_EXCHANGE_RATE,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";
import { useDebouncedValue } from "@/utils/useDebouncedValue";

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
    parent_expense_id: z.string(),
    payment_method: z.enum(["cash", "debit", "transfer_wallet", "credit_card"]),
    card_id: z.string(),
    expense_origin: z.enum([
      "local_usd",
      "foreign_goods_travel",
      "foreign_digital_service",
      "foreign_game",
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

const PAYMENT_METHODS = ["debit", "cash", "transfer_wallet", "credit_card"] as const;

/** Fields under "Más opciones" that can have an error. */
const MORE_OPTIONS_FIELDS = ["manual_exchange_rate", "expense_date", "notes"] as const;

/** Whether "Más opciones" has something the person should see from the start. */
function hasMoreOptions(values: ExpenseFormValues): boolean {
  return (
    values.currency === "USD" ||
    values.entry_type === "refund" ||
    values.tag_ids.length > 0 ||
    values.notes !== "" ||
    values.expense_date !== getTodayArIso()
  );
}

function toPreviewPayload(
  values: ExpenseFormValues,
  enabledRuleIds: string[] | null,
  expenseId: string | null,
): ExpensePreviewPayload | null {
  const isUsd = values.currency === "USD";
  const manualRate = isUsd ? normalizeDecimalInput(values.manual_exchange_rate) : "";
  if (
    !isValidPositiveDecimal(values.amount, 2) ||
    (manualRate !== "" && !isValidPositiveDecimal(values.manual_exchange_rate, 4, MAX_EXCHANGE_RATE)) ||
    values.expense_date.length !== 10
  ) {
    return null;
  }
  return {
    amount: normalizeDecimalInput(values.amount),
    currency: values.currency,
    payment_method: values.payment_method,
    expense_origin: isUsd ? values.expense_origin : null,
    usd_settlement: isUsd ? values.usd_settlement : null,
    expense_date: values.expense_date,
    manual_exchange_rate: manualRate || null,
    enabled_charge_rule_ids: enabledRuleIds,
    card_id: values.payment_method === "credit_card" ? values.card_id || null : null,
    expense_id: expenseId,
  };
}

function emptyFormValues(currency: "ARS" | "USD"): ExpenseFormValues {
  return {
    concept: "",
    amount: "",
    currency,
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
  };
}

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
    : "La conversión y los impuestos se calculan solos. Los ves abajo mientras completás los datos.";
}

function describeStatement(statement: CardStatementForDate): string {
  const month = formatMonthAr(
    `${statement.statement_year}-${String(statement.statement_month).padStart(2, "0")}`,
  );
  return statement.status === "paid"
    ? `El resumen de ${month} ya está pagado. Reabrilo para cargar esta compra.`
    : `Entra en el resumen de ${month}: cierra el ${formatDateAr(statement.closing_date)} y vence el ${formatDateAr(statement.due_date)}.`;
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
  const cardsQuery = useCards();
  const settingsQuery = useUserSettings();
  const defaultCurrency = settingsQuery.data?.default_currency ?? "ARS";
  const [enabledRuleIds, setEnabledRuleIds] = useState<string[] | null>(null);
  const [showMore, setShowMore] = useState(false);
  /** Fields that the person filled in, so a suggestion does not replace them. */
  const chosenFields = useRef(new Set<"category" | "payment">());

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setFocus,
    formState: { errors },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema),
    defaultValues: emptyFormValues(defaultCurrency),
  });

  useEffect(() => {
    const fill = (values: ExpenseFormValues, ruleIds: string[] | null) => {
      reset(values);
      setEnabledRuleIds(ruleIds);
      setShowMore(hasMoreOptions(values));
      chosenFields.current.clear();
    };
    if (editingExpense) {
      fill(
        toFormValues(editingExpense),
        editingExpense.currency === "USD" ? getChargeRuleIds(editingExpense) : null,
      );
    } else if (repeatedExpense) {
      // Without charges the user had turned them off; if all their rules are gone, use the defaults.
      const ruleIds = getChargeRuleIds(repeatedExpense);
      fill(
        { ...toFormValues(repeatedExpense), expense_date: getTodayArIso() },
        ruleIds.length > 0 || repeatedExpense.charges.length === 0 ? ruleIds : null,
      );
    } else if (selectedTemplate) {
      fill(
        {
          ...emptyFormValues(selectedTemplate.currency),
          concept: selectedTemplate.concept,
          amount: toDecimalInput(selectedTemplate.amount ?? ""),
          payment_method: selectedTemplate.payment_method,
          card_id: selectedTemplate.card_id ?? "",
          expense_origin: selectedTemplate.expense_origin ?? "foreign_digital_service",
          usd_settlement: selectedTemplate.usd_settlement ?? "own_usd",
          category_id: selectedTemplate.category_id ?? "",
          tag_ids: selectedTemplate.tag_ids ?? [],
          notes: selectedTemplate.notes ?? "",
        },
        null,
      );
    } else {
      fill(emptyFormValues(defaultCurrency), null);
    }
  }, [editingExpense, repeatedExpense, selectedTemplate, defaultCurrency, reset]);

  const values = watch();
  const {
    tag_ids: selectedTagIds,
    currency: currentCurrency,
    entry_type: currentEntryType,
    payment_method: currentPaymentMethod,
  } = values;

  const isBlankForm = !editingExpense && !repeatedExpense && !selectedTemplate;
  const concept = useDebouncedValue(values.concept.trim(), 300);
  const { data: suggestion } = useExpenseSuggestion(isBlankForm ? concept : "");
  useEffect(() => {
    if (!isBlankForm || suggestion === undefined) return;
    // Without a match, the values of a previous one go away too
    if (!chosenFields.current.has("category")) {
      setValue("category_id", suggestion?.category_id ?? "");
    }
    if (!chosenFields.current.has("payment")) {
      setValue("payment_method", suggestion?.payment_method ?? "debit");
      setValue("card_id", suggestion?.card_id ?? "");
    }
  }, [isBlankForm, suggestion, setValue]);
  const suggestedCategory = categories.find(
    (category) => category.id === suggestion?.category_id && category.id === values.category_id,
  );
  const suggestedValues = [
    suggestedCategory?.name,
    suggestion && suggestion.payment_method === currentPaymentMethod
      ? PAYMENT_METHOD_LABELS[currentPaymentMethod]
      : undefined,
  ].filter(Boolean);

  const activeCard = cardsQuery.data?.find((card) => card.id === values.card_id);
  const { data: statement } = useStatementForDate(
    currentPaymentMethod === "credit_card" && activeCard ? activeCard.id : "",
    values.expense_date,
  );

  const toggleTag = (tagId: string) => {
    const next = selectedTagIds.includes(tagId)
      ? selectedTagIds.filter((id) => id !== tagId)
      : [...selectedTagIds, tagId];
    setValue("tag_ids", next, { shouldDirty: true });
  };

  const openMoreOptionsOnError = (formErrors: FieldErrors<ExpenseFormValues>) => {
    const firstError = Object.keys(formErrors)[0];
    const hiddenField = MORE_OPTIONS_FIELDS.find((field) => field === firstError);
    if (!hiddenField || showMore) return;
    flushSync(() => setShowMore(true));
    setFocus(hiddenField);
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
        // The list opens on the current month, so an expense of another one is not in sight
        const month = values.expense_date.slice(0, 7);
        toast.success(
          month === getCurrentMonthAr()
            ? "Gasto registrado correctamente."
            : `Gasto registrado en ${formatMonthAr(month)}.`,
        );
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el gasto.");
    }
  };

  const activeError =
    createMutation.error?.message ?? updateMutation.error?.message;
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
      <form onSubmit={handleSubmit(onSubmit, openMoreOptionsOnError)} noValidate>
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
            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-amount">
                {currentCurrency === "USD" ? "Monto (USD)" : "Monto (ARS)"}
              </Label>
              <Input
                id="expense-amount"
                inputMode="decimal"
                placeholder={currentCurrency === "USD" ? "100,00" : "12.500,50"}
                {...fieldErrorProps("expense-amount", errors.amount)}
                {...register("amount")}
              />
              <FieldError fieldId="expense-amount" message={errors.amount?.message} />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-concept">Concepto</Label>
              <Input
                id="expense-concept"
                placeholder={
                  currentCurrency === "USD" ? "Ej. Spotify / Netflix" : "Ej. Supermercado Día"
                }
                {...fieldErrorProps("expense-concept", errors.concept)}
                {...register("concept")}
              />
              <FieldError fieldId="expense-concept" message={errors.concept?.message} />
            </div>

            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="expense-category">Categoría</Label>
              <Select
                id="expense-category"
                {...register("category_id", {
                  onChange: () => chosenFields.current.add("category"),
                })}
              >
                <option value="">Sin categoría</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </Select>
            </div>

            <fieldset className="flex flex-col gap-2 sm:col-span-2">
              <legend className="mb-2 text-sm font-medium leading-none">Medio de pago</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PAYMENT_METHODS.map((method) => (
                  <label
                    key={method}
                    className="relative flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-input px-2 py-1 text-center text-sm transition-colors hover:bg-accent has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-background"
                  >
                    <input
                      type="radio"
                      value={method}
                      className="absolute inset-0 size-full cursor-pointer opacity-0"
                      {...register("payment_method", {
                        onChange: () => chosenFields.current.add("payment"),
                      })}
                    />
                    {PAYMENT_METHOD_LABELS[method]}
                  </label>
                ))}
              </div>
            </fieldset>

            {currentPaymentMethod === "credit_card" ? (
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Label htmlFor="expense-card">Tarjeta</Label>
                <Select
                  id="expense-card"
                  {...fieldErrorProps("expense-card", errors.card_id)}
                  {...register("card_id", {
                    onChange: () => chosenFields.current.add("payment"),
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
                {statement ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {describeStatement(statement)}
                  </p>
                ) : null}
              </div>
            ) : null}

            {suggestedValues.length > 0 ? (
              <p role="status" className="text-sm text-muted-foreground sm:col-span-2">
                Como en tu último «{concept}»: {suggestedValues.join(" y ")}. Podés cambiarlo.
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto min-h-11 justify-start gap-2 self-start whitespace-normal px-2 text-left"
              aria-expanded={showMore}
              aria-controls="expense-more-options"
              onClick={() => setShowMore((prev) => !prev)}
            >
              <ChevronDown
                className={cn(
                  "shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                  showMore && "rotate-180",
                )}
              />
              <span>
                Más opciones
                <span className="block text-xs font-normal text-muted-foreground">
                  Moneda, fecha, reintegro, etiquetas y notas
                </span>
              </span>
            </Button>
            {showMore ? (
              <div id="expense-more-options" className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="expense-currency">Moneda</Label>
                    <Select
                      id="expense-currency"
                      {...register("currency", {
                        onChange: () => setEnabledRuleIds(null),
                      })}
                    >
                      <option value="ARS">Pesos (ARS)</option>
                      <option value="USD">Dólares (USD)</option>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Label htmlFor="expense-date">Fecha</Label>
                    <Input
                      id="expense-date"
                      type="date"
                      {...fieldErrorProps("expense-date", errors.expense_date)}
                      {...register("expense_date")}
                    />
                    <FieldError fieldId="expense-date" message={errors.expense_date?.message} />
                  </div>

                  {currentCurrency === "USD" ? (
                    <>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="expense-origin">Origen del gasto USD</Label>
                        <Select
                          id="expense-origin"
                          {...register("expense_origin", {
                            onChange: () => setEnabledRuleIds(null),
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
                            onChange: () => setEnabledRuleIds(null),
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
                          {...register("manual_exchange_rate")}
                        />
                        <FieldError fieldId="expense-manual-rate" message={errors.manual_exchange_rate?.message} />
                      </div>
                    </>
                  ) : null}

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
                    <ParentExpenseField
                      value={values.parent_expense_id}
                      onChange={(id) => setValue("parent_expense_id", id, { shouldDirty: true })}
                      excludedId={editingExpense?.id}
                    />
                  ) : null}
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
              </div>
            ) : null}
          </div>

          <ExpensePreview
            payload={toPreviewPayload(values, enabledRuleIds, editingExpense?.id ?? null)}
            enabledRuleIds={enabledRuleIds}
            onEnabledRuleIdsChange={setEnabledRuleIds}
          />
        </CardContent>
        <CardFooter className="justify-end">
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
