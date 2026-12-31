import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Plus, Trash2, X } from "lucide-react";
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
import { toast } from "@/components/ui/toast";
import { PAYMENT_METHOD_LABELS } from "@/config/tokens";
import {
  type Category,
  type ExpenseTemplate,
  useCreateTemplateMutation,
  useDeleteTemplateMutation,
} from "@/features/expenses/useExpenses";
import {
  formatArs,
  formatUsd,
  isValidPositiveDecimal,
  normalizeDecimalInput,
} from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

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
  payment_method: z.enum(["cash", "debit", "transfer_wallet"]),
  category_id: z.string(),
});

type TemplateFormValues = z.infer<typeof templateSchema>;

interface TemplatesPanelProps {
  templates: ExpenseTemplate[];
  categories: Category[];
  onUseTemplate: (template: ExpenseTemplate) => void;
  onClose: () => void;
}

export function TemplatesPanel({
  templates,
  categories,
  onUseTemplate,
  onClose,
}: TemplatesPanelProps) {
  const createMutation = useCreateTemplateMutation();
  const deleteMutation = useDeleteTemplateMutation();
  const { confirm, confirmDialog } = useConfirm();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TemplateFormValues>({
    resolver: zodResolver(templateSchema),
    defaultValues: {
      name: "",
      concept: "",
      amount: "",
      payment_method: "debit",
      category_id: "",
    },
  });

  const onSubmit = async (values: TemplateFormValues) => {
    const cleanAmount = normalizeDecimalInput(values.amount ?? "");
    try {
      await createMutation.mutateAsync({
        name: values.name,
        concept: values.concept,
        amount: cleanAmount ? cleanAmount : null,
        currency: "ARS",
        payment_method: values.payment_method,
        category_id: values.category_id || null,
        tag_ids: [],
      });
      toast.success(`Plantilla «${values.name}» guardada.`);
      reset();
    } catch {
      // Displayed via createMutation.error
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
      onSuccess: () => toast.success(`Plantilla «${template.name}» eliminada.`),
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
                  <Button size="sm" variant="outline" onClick={() => onUseTemplate(tpl)}>
                    Usar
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
          <h4 className="text-sm font-medium">Nueva plantilla</h4>
          {createMutation.isError ? (
            <Alert variant="destructive">
              <AlertDescription className="flex items-center gap-2">
                <AlertCircle className="size-4 shrink-0" />
                <span>{createMutation.error.message}</span>
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
              <Label htmlFor="tpl-method">Medio de pago</Label>
              <select id="tpl-method" className={SELECT_CLASS_NAME} {...register("payment_method")}>
                <option value="debit">{PAYMENT_METHOD_LABELS.debit}</option>
                <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
                <option value="transfer_wallet">{PAYMENT_METHOD_LABELS.transfer_wallet}</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tpl-category">Categoría</Label>
              <select id="tpl-category" className={SELECT_CLASS_NAME} {...register("category_id")}>
                <option value="">Sin categoría</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Button type="submit" size="sm" disabled={createMutation.isPending}>
              <Plus data-icon="inline-start" />
              Guardar plantilla
            </Button>
          </div>
        </form>
      </CardContent>
      {confirmDialog}
    </Card>
  );
}
