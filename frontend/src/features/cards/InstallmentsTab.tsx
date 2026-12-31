import { useState } from "react";
import { Ban, Plus } from "lucide-react";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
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
import { EXPENSE_ORIGIN_LABELS, USD_SETTLEMENT_LABELS } from "@/config/tokens";
import {
  useCancelInstallmentPlanMutation,
  useCards,
  useCreateInstallmentPlanMutation,
  useInstallmentCommitments,
  useInstallmentPlans,
} from "@/features/cards/useCards";
import {
  formatArs,
  formatUsd,
  getCurrentMonthAr,
  getTodayArIso,
  isValidPositiveDecimal,
  normalizeDecimalInput,
} from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const PLAN_STATUS_LABELS: Record<string, string> = {
  active: "Activo",
  completed: "Completado",
  cancelled: "Anulado",
};

export function InstallmentsTab() {
  const currentMonthAr = getCurrentMonthAr();
  const cardsQuery = useCards();
  const plansQuery = useInstallmentPlans();
  const commitmentsQuery = useInstallmentCommitments();
  const createMutation = useCreateInstallmentPlanMutation();
  const cancelMutation = useCancelInstallmentPlanMutation();
  const { confirm, confirmDialog } = useConfirm();

  const [cardId, setCardId] = useState("");
  const [concept, setConcept] = useState("");
  const [currency, setCurrency] = useState<"ARS" | "USD">("ARS");
  const [inputMode, setInputMode] = useState<"total" | "per_installment">("total");
  const [amountValue, setAmountValue] = useState("");
  const [totalInstallments, setTotalInstallments] = useState("12");
  const [startingInstallment, setStartingInstallment] = useState("1");
  const [firstYear, setFirstYear] = useState(currentMonthAr.slice(0, 4));
  const [firstMonth, setFirstMonth] = useState(String(Number(currentMonthAr.slice(5, 7))));
  const [purchaseDate, setPurchaseDate] = useState(getTodayArIso);
  const [expenseOrigin, setExpenseOrigin] = useState<
    "local_usd" | "foreign_goods_travel" | "foreign_digital_service" | "exempt"
  >("foreign_digital_service");
  const [usdSettlement, setUsdSettlement] = useState<"own_usd" | "ars_card">("ars_card");

  const cards = cardsQuery.data ?? [];
  const effectiveCardId = cardId || cards[0]?.id || "";

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedConcept = concept.trim();
    if (!effectiveCardId || !trimmedConcept || trimmedConcept.length > 160) {
      toast.error("Seleccioná una tarjeta e ingresá un concepto válido (hasta 160 caracteres).");
      return;
    }
    if (!isValidPositiveDecimal(amountValue, 2)) {
      toast.error("Ingresá un importe positivo con hasta 2 decimales.");
      return;
    }
    const parsedTotal = Number(totalInstallments);
    const parsedStart = Number(startingInstallment);
    const parsedYear = Number(firstYear);
    const parsedMonth = Number(firstMonth);
    if (!Number.isInteger(parsedTotal) || parsedTotal < 2 || parsedTotal > 120) {
      toast.error("La cantidad total de cuotas debe estar entre 2 y 120.");
      return;
    }
    if (!Number.isInteger(parsedStart) || parsedStart < 1 || parsedStart > parsedTotal) {
      toast.error("La cuota inicial debe estar entre 1 y la cantidad total.");
      return;
    }
    if (
      !Number.isInteger(parsedYear) ||
      parsedYear < 2000 ||
      parsedYear > 2100 ||
      !Number.isInteger(parsedMonth) ||
      parsedMonth < 1 ||
      parsedMonth > 12
    ) {
      toast.error("Indicá un mes y año de primer resumen válidos.");
      return;
    }

    const normalizedAmount = normalizeDecimalInput(amountValue);
    try {
      await createMutation.mutateAsync({
        card_id: effectiveCardId,
        concept: trimmedConcept,
        purchase_date: purchaseDate,
        currency,
        input_mode: inputMode,
        total_amount: inputMode === "total" ? normalizedAmount : null,
        installment_amount: inputMode === "per_installment" ? normalizedAmount : null,
        total_installments: parsedTotal,
        starting_installment: parsedStart,
        first_statement_year: parsedYear,
        first_statement_month: parsedMonth,
        expense_origin: currency === "USD" ? expenseOrigin : null,
        usd_settlement: currency === "USD" ? usdSettlement : null,
      });
      setConcept("");
      setAmountValue("");
      toast.success("Plan de cuotas creado correctamente.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo crear el plan de cuotas.");
    }
  };

  const handleCancelPlan = async (id: string, name: string) => {
    const accepted = await confirm({
      title: `¿Anular las cuotas pendientes de «${name}»?`,
      description: "Las cuotas ya pagadas se conservan. Un plan anulado no se puede reactivar.",
      confirmLabel: "Anular cuotas",
    });
    if (!accepted) return;
    try {
      await cancelMutation.mutateAsync(id);
      toast.success(`Cuotas pendientes de «${name}» anuladas.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo anular el plan.");
    }
  };

  const plans = plansQuery.data ?? [];
  const commitments = commitmentsQuery.data ?? [];

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Nueva compra en cuotas</CardTitle>
          <CardDescription>
            Admite planes nuevos o ya en curso (por ejemplo, cuota inicial 5 de 12). La diferencia
            de centavos se ajusta en la última cuota.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {cards.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Primero creá una tarjeta en la pestaña «Tarjetas».
            </p>
          ) : (
            <form
              onSubmit={(e) => void handleCreatePlan(e)}
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="plan-card">Tarjeta</Label>
                <select
                  id="plan-card"
                  className={SELECT_CLASS_NAME}
                  value={effectiveCardId}
                  onChange={(e) => setCardId(e.target.value)}
                >
                  {cards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="plan-concept">Concepto</Label>
                <Input
                  id="plan-concept"
                  placeholder="Ej. Notebook"
                  value={concept}
                  onChange={(e) => setConcept(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="plan-purchase-date">Fecha de compra</Label>
                <Input
                  id="plan-purchase-date"
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="plan-currency">Moneda</Label>
                <select
                  id="plan-currency"
                  className={SELECT_CLASS_NAME}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as "ARS" | "USD")}
                >
                  <option value="ARS">ARS</option>
                  <option value="USD">USD</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="plan-input-mode">Modo de ingreso</Label>
                <select
                  id="plan-input-mode"
                  className={SELECT_CLASS_NAME}
                  value={inputMode}
                  onChange={(e) =>
                    setInputMode(e.target.value as "total" | "per_installment")
                  }
                >
                  <option value="total">Monto total</option>
                  <option value="per_installment">Valor por cuota</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="plan-amount">
                  {inputMode === "total" ? "Total" : "Valor cuota"} ({currency})
                </Label>
                <Input
                  id="plan-amount"
                  inputMode="decimal"
                  placeholder="1.200,00"
                  value={amountValue}
                  onChange={(e) => setAmountValue(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-total-installments">Cuotas</Label>
                  <Input
                    id="plan-total-installments"
                    type="number"
                    min={2}
                    max={120}
                    value={totalInstallments}
                    onChange={(e) => setTotalInstallments(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-starting">Cuota inicial</Label>
                  <Input
                    id="plan-starting"
                    type="number"
                    min={1}
                    max={Number(totalInstallments) || 120}
                    value={startingInstallment}
                    onChange={(e) => setStartingInstallment(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="plan-first-year">Año 1er resumen</Label>
                <Input
                  id="plan-first-year"
                  type="number"
                  min={2000}
                  max={2100}
                  value={firstYear}
                  onChange={(e) => setFirstYear(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="plan-first-month">Mes 1er resumen</Label>
                <Input
                  id="plan-first-month"
                  type="number"
                  min={1}
                  max={12}
                  value={firstMonth}
                  onChange={(e) => setFirstMonth(e.target.value)}
                />
              </div>

              {currency === "USD" ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="plan-origin">Origen USD</Label>
                    <select
                      id="plan-origin"
                      className={SELECT_CLASS_NAME}
                      value={expenseOrigin}
                      onChange={(e) =>
                        setExpenseOrigin(
                          e.target.value as
                            | "local_usd"
                            | "foreign_goods_travel"
                            | "foreign_digital_service"
                            | "exempt",
                        )
                      }
                    >
                      {Object.entries(EXPENSE_ORIGIN_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="plan-settlement">Liquidación USD</Label>
                    <select
                      id="plan-settlement"
                      className={SELECT_CLASS_NAME}
                      value={usdSettlement}
                      onChange={(e) =>
                        setUsdSettlement(e.target.value as "own_usd" | "ars_card")
                      }
                    >
                      {Object.entries(USD_SETTLEMENT_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : null}

              <div className="flex items-end lg:col-span-4">
                <Button type="submit" disabled={createMutation.isPending}>
                  <Plus data-icon="inline-start" />
                  {createMutation.isPending ? "Generando cuotas..." : "Crear plan de cuotas"}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Active & historical plans */}
      <Card>
        <CardHeader>
          <CardTitle>Planes de cuotas</CardTitle>
          <CardDescription>
            Al anular un plan solo se cancelan las cuotas pendientes sin tocar las pagadas.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {plansQuery.isPending ? (
            <PageSectionSkeleton rows={3} label="Cargando planes..." />
          ) : plans.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no tenés planes de cuotas.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{plan.concept}</span>
                      <Badge variant="outline">{plan.card.name}</Badge>
                      <Badge variant="secondary">
                        Desde {plan.starting_installment}/{plan.total_installments}
                      </Badge>
                      <Badge
                        variant={
                          plan.status === "cancelled"
                            ? "destructive"
                            : plan.status === "completed"
                              ? "success"
                              : "outline"
                        }
                      >
                        {PLAN_STATUS_LABELS[plan.status] ?? plan.status}
                      </Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Pagadas: {plan.paid_count} · Pendientes: {plan.pending_count} · Anuladas:{" "}
                      {plan.cancelled_count}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex flex-col items-end">
                      <span className="text-xs text-muted-foreground">Saldo pendiente</span>
                      <NumberOdometer
                        value={
                          plan.currency === "USD"
                            ? formatUsd(plan.remaining_amount)
                            : formatArs(plan.remaining_amount)
                        }
                        className="font-semibold"
                      />
                    </div>
                    {plan.status === "active" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={cancelMutation.isPending}
                        onClick={() => void handleCancelPlan(plan.id, plan.concept)}
                      >
                        <Ban data-icon="inline-start" />
                        Anular pendientes
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Monthly commitments */}
      <Card>
        <CardHeader>
          <CardTitle>Compromiso mensual futuro</CardTitle>
          <CardDescription>
            Proyección de cuotas pendientes agrupadas por mes de vencimiento del resumen.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {commitmentsQuery.isPending ? (
            <PageSectionSkeleton rows={3} label="Calculando compromisos..." />
          ) : commitments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay cuotas pendientes proyectadas.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {commitments.map((item) => (
                <div
                  key={`${item.year}-${item.month}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 text-sm"
                >
                  <div className="flex flex-col">
                    <span className="font-mono font-medium tabular-nums">
                      {String(item.month).padStart(2, "0")}/{item.year}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {item.installment_count}{" "}
                      {item.installment_count === 1 ? "cuota pendiente" : "cuotas pendientes"}
                    </span>
                  </div>
                  <div className="flex flex-col items-end">
                    <NumberOdometer
                      value={formatArs(item.total_ars)}
                      className="font-semibold"
                    />
                    {Number(item.total_usd_capital) > 0 ? (
                      <span className="text-xs text-muted-foreground">
                        Incluye {formatUsd(item.total_usd_capital)}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {confirmDialog}
    </div>
  );
}
