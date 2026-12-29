import { useEffect } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Calculator, Save, X } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getColorDotClass, PAYMENT_METHOD_LABELS } from "@/config/tokens";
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
import { formatArs } from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const expenseFormSchema = z.object({
  concept: z.string().min(1, "Ingresá el concepto.").max(160),
  amount: z
    .string()
    .min(1, "Ingresá un monto.")
    .refine((val) => {
      const normalized = val.replace(",", ".");
      return /^\d+(\.\d{1,2})?$/.test(normalized) && Number(normalized) > 0;
    }, "Ingresá un importe positivo con hasta 2 decimales."),
  payment_method: z.enum(["cash", "debit", "transfer_wallet"]),
  category_id: z.string(),
  expense_date: z.string().min(10, "Elegí una fecha válida."),
  tag_ids: z.array(z.string()),
  notes: z.string(),
});

type ExpenseFormValues = z.infer<typeof expenseFormSchema>;

function getTodayIso(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

interface ExpenseFormPanelProps {
  categories: Category[];
  tags: Tag[];
  editingExpense: Expense | null;
  selectedTemplate: ExpenseTemplate | null;
  onClose: () => void;
}

export function ExpenseFormPanel({
  categories,
  tags,
  editingExpense,
  selectedTemplate,
  onClose,
}: ExpenseFormPanelProps) {
  const createMutation = useCreateExpenseMutation();
  const updateMutation = useUpdateExpenseMutation();
  const previewMutation = usePreviewExpenseMutation();

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema),
    defaultValues: {
      concept: "",
      amount: "",
      payment_method: "debit",
      category_id: "",
      expense_date: getTodayIso(),
      tag_ids: [],
      notes: "",
    },
  });

  useEffect(() => {
    if (editingExpense) {
      reset({
        concept: editingExpense.concept,
        amount: editingExpense.amount,
        payment_method:
          editingExpense.payment_method === "credit_card"
            ? "debit"
            : editingExpense.payment_method,
        category_id: editingExpense.category?.id ?? "",
        expense_date: editingExpense.expense_date,
        tag_ids: editingExpense.tags.map((t) => t.id),
        notes: editingExpense.notes ?? "",
      });
      return;
    }
    if (selectedTemplate) {
      reset({
        concept: selectedTemplate.concept,
        amount: selectedTemplate.amount ?? "",
        payment_method:
          selectedTemplate.payment_method === "credit_card"
            ? "debit"
            : selectedTemplate.payment_method,
        category_id: selectedTemplate.category_id ?? "",
        expense_date: getTodayIso(),
        tag_ids: selectedTemplate.tag_ids ?? [],
        notes: selectedTemplate.notes ?? "",
      });
      return;
    }
    reset({
      concept: "",
      amount: "",
      payment_method: "debit",
      category_id: "",
      expense_date: getTodayIso(),
      tag_ids: [],
      notes: "",
    });
  }, [editingExpense, selectedTemplate, reset]);

  const selectedTagIds = watch("tag_ids");
  const currentAmount = watch("amount");
  const currentPaymentMethod = watch("payment_method");
  const currentDate = watch("expense_date");

  const toggleTag = (tagId: string) => {
    const next = selectedTagIds.includes(tagId)
      ? selectedTagIds.filter((id) => id !== tagId)
      : [...selectedTagIds, tagId];
    setValue("tag_ids", next, { shouldDirty: true });
  };

  const handlePreview = async () => {
    const normalized = currentAmount.replace(",", ".");
    if (!normalized || Number(normalized) <= 0) {
      return;
    }
    try {
      await previewMutation.mutateAsync({
        amount: normalized,
        currency: "ARS",
        payment_method: currentPaymentMethod,
        expense_date: currentDate,
      });
    } catch {
      // Displayed via previewMutation.error
    }
  };

  const onSubmit = async (values: ExpenseFormValues) => {
    const payload = {
      concept: values.concept,
      amount: values.amount.replace(",", "."),
      currency: "ARS" as const,
      payment_method: values.payment_method,
      category_id: values.category_id || null,
      tag_ids: values.tag_ids,
      expense_date: values.expense_date,
      notes: values.notes.trim() || null,
    };

    try {
      if (editingExpense) {
        await updateMutation.mutateAsync({ id: editingExpense.id, payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      onClose();
    } catch {
      // Displayed via mutation error alert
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
          <CardTitle>{editingExpense ? "Editar gasto" : "Nuevo gasto en ARS"}</CardTitle>
          <CardDescription>
            {selectedTemplate
              ? `Precargado desde la plantilla «${selectedTemplate.name}».`
              : "Los cálculos e importes finales se procesan en el backend."}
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
                placeholder="Ej. Supermercado Día"
                aria-invalid={Boolean(errors.concept)}
                {...register("concept")}
              />
              {errors.concept ? (
                <p className="text-xs text-destructive">{errors.concept.message}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-amount">Monto (ARS)</Label>
              <Input
                id="expense-amount"
                inputMode="decimal"
                placeholder="12500.50"
                aria-invalid={Boolean(errors.amount)}
                {...register("amount")}
              />
              {errors.amount ? (
                <p className="text-xs text-destructive">{errors.amount.message}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-date">Fecha</Label>
              <Input
                id="expense-date"
                type="date"
                aria-invalid={Boolean(errors.expense_date)}
                {...register("expense_date")}
              />
              {errors.expense_date ? (
                <p className="text-xs text-destructive">{errors.expense_date.message}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-payment-method">Medio de pago</Label>
              <select
                id="expense-payment-method"
                className={SELECT_CLASS_NAME}
                {...register("payment_method")}
              >
                <option value="debit">{PAYMENT_METHOD_LABELS.debit}</option>
                <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
                <option value="transfer_wallet">{PAYMENT_METHOD_LABELS.transfer_wallet}</option>
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="expense-category">Categoría</Label>
              <select
                id="expense-category"
                className={SELECT_CLASS_NAME}
                {...register("category_id")}
              >
                <option value="">Sin categoría</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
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
                      onClick={() => toggleTag(tag.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-secondary/40 text-foreground hover:bg-accent",
                      )}
                    >
                      <span className={cn("size-2 rounded-full", getColorDotClass(tag.color_token))} />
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
              {...register("notes")}
            />
          </div>

          {previewMutation.data ? (
            <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3 text-sm">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">Vista previa del backend</span>
                <span className="text-xs text-muted-foreground">
                  Base: {formatArs(previewMutation.data.base_amount_ars)} · Impuestos:{" "}
                  {formatArs(previewMutation.data.charges_ars)}
                </span>
              </div>
              <Badge variant="success">Total {formatArs(previewMutation.data.total_ars)}</Badge>
            </div>
          ) : null}
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={handlePreview}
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
