import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { AlertCircle, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import {
  EXPENSE_ORIGIN_LABELS,
  PAYMENT_METHOD_LABELS,
  USD_SETTLEMENT_LABELS,
} from "@/config/tokens";
import type { CreditCard } from "@/features/cards/useCards";
import {
  type Category,
  type ExpenseTemplate,
  useCreateTemplateMutation,
  useDeleteTemplateMutation,
  useUpdateTemplateMutation,
} from "@/features/expenses/useExpenses";
import {
  formatArs,
  formatUsd,
  isValidPositiveDecimal,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

const templateSchema = z.object({
  name: z.string().trim().min(1, "Ingresá un nombre.").max(80),
  concept: z.string().trim().min(1, "Ingresá el concepto.").max(160),
  amount: z
    .string()
    .optional()
    .refine(
      (val) => !val?.trim() || isValidPositiveDecimal(val, 2),
      "Ingresá un monto positivo con hasta 2 decimales.",
    ),
  currency: z.enum(["ARS", "USD"]),
  payment_method: z.enum(["cash", "debit", "transfer_wallet", "credit_card"]),
  card_id: z.string(),
  category_id: z.string(),
  expense_origin: z.enum([
    "local_usd",
    "foreign_goods_travel",
    "foreign_digital_service",
    "foreign_game",
    "exempt",
  ]),
  usd_settlement: z.enum(["own_usd", "ars_card"]),
});

type TemplateFormValues = z.infer<typeof templateSchema>;

const EMPTY_VALUES: TemplateFormValues = {
  name: "",
  concept: "",
  amount: "",
  currency: "ARS",
  payment_method: "debit",
  card_id: "",
  category_id: "",
  expense_origin: "foreign_digital_service",
  usd_settlement: "own_usd",
};

interface TemplatesPanelProps {
  templates: ExpenseTemplate[];
  categories: Category[];
  cards: CreditCard[];
  /** The categories or cards are still loading, so a template cannot be filled in yet. */
  isLoadingOptions: boolean;
  onUseTemplate: (template: ExpenseTemplate) => void;
  onClose: () => void;
}

export function TemplatesPanel({
  templates,
  categories,
  cards,
  isLoadingOptions,
  onUseTemplate,
  onClose,
}: TemplatesPanelProps) {
  const [editing, setEditing] = useState<ExpenseTemplate | null>(null);
  const createMutation = useCreateTemplateMutation();
  const updateMutation = useUpdateTemplateMutation();
  const deleteMutation = useDeleteTemplateMutation();
  const { confirm, confirmDialog } = useConfirm();

  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    watch,
    formState: { errors },
  } = useForm<TemplateFormValues>({
    resolver: zodResolver(templateSchema),
    defaultValues: EMPTY_VALUES,
  });
  const [currency, paymentMethod] = watch(["currency", "payment_method"]);
  const saveError = editing ? updateMutation.error : createMutation.error;

  const startEditing = (template: ExpenseTemplate) => {
    updateMutation.reset();
    // Before reset(), which unregisters the fields until the next render
    setFocus("name");
    setEditing(template);
    reset({
      name: template.name,
      concept: template.concept,
      amount: toDecimalInput(template.amount ?? ""),
      currency: template.currency,
      payment_method: template.payment_method,
      // A deleted card or category is no longer an option
      card_id: cards.find((card) => card.id === template.card_id)?.id ?? "",
      category_id: categories.find((cat) => cat.id === template.category_id)?.id ?? "",
      expense_origin: template.expense_origin ?? EMPTY_VALUES.expense_origin,
      usd_settlement: template.usd_settlement ?? EMPTY_VALUES.usd_settlement,
    });
  };

  const stopEditing = () => {
    setEditing(null);
    reset(EMPTY_VALUES);
  };

  const onSubmit = async (values: TemplateFormValues) => {
    const cleanAmount = normalizeDecimalInput(values.amount ?? "");
    const isUsd = values.currency === "USD";
    const payload = {
      name: values.name,
      concept: values.concept,
      amount: cleanAmount || null,
      currency: values.currency,
      payment_method: values.payment_method,
      card_id: values.payment_method === "credit_card" ? values.card_id || null : null,
      category_id: values.category_id || null,
      expense_origin: isUsd ? values.expense_origin : null,
      usd_settlement: isUsd ? values.usd_settlement : null,
    };
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload });
      } else {
        await createMutation.mutateAsync({ ...payload, tag_ids: [] });
      }
      toast.success(`Plantilla «${values.name}» guardada.`);
      stopEditing();
    } catch {
      // Displayed via saveError
    }
  };

  const handleDelete = async (template: ExpenseTemplate) => {
    const accepted = await confirm({
      title: `¿Eliminar la plantilla «${template.name}»?`,
      description: "Los gastos que cargaste con ella se conservan.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    deleteMutation.mutate(template.id, {
      onSuccess: () => {
        if (editing?.id === template.id) stopEditing();
        toast.success(`Plantilla «${template.name}» eliminada.`);
      },
      onError: (err) => toast.error(err.message),
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>Plantillas de carga rápida</CardTitle>
          <CardDescription>
            Guardá gastos frecuentes para precargar el formulario en un clic.
          </CardDescription>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar plantillas">
          <X />
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no tenés plantillas guardadas.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary/30 px-4 py-3"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">{tpl.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {tpl.concept}
                    {tpl.amount
                      ? ` · ${tpl.currency === "USD" ? formatUsd(tpl.amount) : formatArs(tpl.amount)}`
                      : ""}{" "}
                    · {PAYMENT_METHOD_LABELS[tpl.payment_method]}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isLoadingOptions}
                    onClick={() => onUseTemplate(tpl)}
                  >
                    Usar
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={isLoadingOptions}
                    aria-label={`Editar plantilla ${tpl.name}`}
                    onClick={() => startEditing(tpl)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Eliminar plantilla ${tpl.name}`}
                    onClick={() => void handleDelete(tpl)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4 border-t border-border pt-4" noValidate>
          <h4 className="text-sm font-medium">
            {editing ? `Editar «${editing.name}»` : "Nueva plantilla"}
          </h4>
          {saveError ? (
            <Alert variant="destructive">
              <AlertDescription className="flex items-center gap-2">
                <AlertCircle className="size-4 shrink-0" />
                <span>{saveError.message}</span>
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tpl-name">Nombre</Label>
              <Input id="tpl-name" placeholder="Ej. Café oficina" {...fieldErrorProps("tpl-name", errors.name)} {...register("name")} />
              <FieldError fieldId="tpl-name" message={errors.name?.message} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tpl-concept">Concepto</Label>
              <Input id="tpl-concept" placeholder="Café" {...fieldErrorProps("tpl-concept", errors.concept)} {...register("concept")} />
              <FieldError fieldId="tpl-concept" message={errors.concept?.message} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tpl-amount">Monto sugerido</Label>
              <Input id="tpl-amount" placeholder="3.500,00" {...fieldErrorProps("tpl-amount", errors.amount)} {...register("amount")} />
              <FieldError fieldId="tpl-amount" message={errors.amount?.message} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tpl-currency">Moneda</Label>
              <Select id="tpl-currency" {...register("currency")}>
                <option value="ARS">Pesos (ARS)</option>
                <option value="USD">Dólares (USD)</option>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tpl-method">Medio de pago</Label>
              <Select id="tpl-method" {...register("payment_method")}>
                <option value="debit">{PAYMENT_METHOD_LABELS.debit}</option>
                <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
                <option value="transfer_wallet">{PAYMENT_METHOD_LABELS.transfer_wallet}</option>
                <option value="credit_card">{PAYMENT_METHOD_LABELS.credit_card}</option>
              </Select>
            </div>
            {paymentMethod === "credit_card" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="tpl-card">Tarjeta</Label>
                <Select id="tpl-card" {...register("card_id")}>
                  <option value="">Elegir al cargar el gasto</option>
                  {cards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.name}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            {currency === "USD" ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tpl-origin">Origen del gasto USD</Label>
                  <Select id="tpl-origin" {...register("expense_origin")}>
                    {Object.entries(EXPENSE_ORIGIN_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tpl-settlement">Liquidación</Label>
                  <Select id="tpl-settlement" {...register("usd_settlement")}>
                    {Object.entries(USD_SETTLEMENT_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>
              </>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tpl-category">Categoría</Label>
              <Select id="tpl-category" {...register("category_id")}>
                <option value="">Sin categoría</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={createMutation.isPending || updateMutation.isPending}
            >
              {editing ? <Save data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
              {editing ? "Guardar cambios" : "Guardar plantilla"}
            </Button>
            {editing ? (
              <Button type="button" size="sm" variant="ghost" onClick={stopEditing}>
                Cancelar
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
      {confirmDialog}
    </Card>
  );
}
