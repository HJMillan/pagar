import { useEffect, useState } from "react";
import { CheckCircle2, LockOpen, ReceiptText } from "lucide-react";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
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
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import {
  type CardStatement,
  type StatementStatus,
  useCards,
  useCardStatementDetail,
  useCardStatements,
  useConfirmStatementExpenseMutation,
  useConfirmStatementMutation,
  useMarkStatementPaidMutation,
  useReopenStatementMutation,
} from "@/features/cards/useCards";
import { ENTRY_TYPE_LABELS, EXPENSE_STATUS_LABELS } from "@/config/tokens";
import {
  formatArs,
  formatDateAr,
  formatRateAr,
  formatUsd,
  isValidPositiveDecimal,
  MAX_EXCHANGE_RATE,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const STATEMENT_STATUS_LABELS: Record<StatementStatus, string> = {
  open: "Abierto",
  closed: "Confirmado",
  paid: "Pagado",
};

function StatementExpensesList({
  statementId,
  statementStatus,
}: {
  statementId: string;
  statementStatus: StatementStatus;
}) {
  const detailQuery = useCardStatementDetail(statementId);
  const confirmExpenseMutation = useConfirmStatementExpenseMutation();
  const [rates, setRates] = useState<Record<string, string>>({});
  const [settlements, setSettlements] = useState<Record<string, "own_usd" | "ars_card">>({});

  if (detailQuery.isPending) {
    return <PageSectionSkeleton rows={2} label="Cargando consumos..." />;
  }
  const items = detailQuery.data?.expenses ?? [];
  if (items.length === 0) {
    return <p className="text-xs text-muted-foreground">Sin movimientos en este resumen.</p>;
  }

  const handleConfirmSingle = async (
    expenseId: string,
    defaultRate: string | null,
    defaultSettlement: "own_usd" | "ars_card" | null,
  ) => {
    const rawRate = normalizeDecimalInput(
      rates[expenseId] ?? toDecimalInput(defaultRate ?? ""),
    );
    if (!isValidPositiveDecimal(rawRate, 4, MAX_EXCHANGE_RATE)) {
      toast.error("Ingresá una cotización oficial válida mayor a 0.");
      return;
    }
    const effectiveSettlement = settlements[expenseId] ?? defaultSettlement ?? null;
    try {
      await confirmExpenseMutation.mutateAsync({
        statementId,
        expenseId,
        officialExchangeRate: rawRate,
        usdSettlement: effectiveSettlement,
      });
      toast.success("Consumo USD confirmado individualmente.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo confirmar el consumo USD.");
    }
  };

  return (
    <div className="flex flex-col gap-2 border-t border-border/70 pt-3">
      {items.map((exp) => {
        const canConfirmIndividual =
          statementStatus !== "paid" && exp.currency === "USD" && exp.status !== "cancelled";
        return (
          <div
            key={exp.id}
            className="flex flex-col gap-2 rounded-md bg-background/50 px-3 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{exp.concept}</span>
                  {exp.entry_type === "refund" ? (
                    <Badge variant="success" className="px-1.5 py-0 text-xs">
                      {ENTRY_TYPE_LABELS.refund}
                    </Badge>
                  ) : null}
                </div>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {formatDateAr(exp.expense_date)} ·{" "}
                  {EXPENSE_STATUS_LABELS[exp.status] ?? exp.status}
                  {exp.exchange_rate ? ` · TC ${formatRateAr(exp.exchange_rate)}` : ""}
                </span>
              </div>
              <div className="flex flex-col items-end font-mono tabular-nums">
                {exp.currency === "USD" ? (
                  <span className="font-medium">
                    {exp.entry_type === "refund" ? "- " : ""}
                    {formatUsd(exp.amount)}
                  </span>
                ) : null}
                <span className={exp.entry_type === "refund" ? "text-success" : "text-muted-foreground"}>
                  {exp.entry_type === "refund" ? "- " : ""}
                  {formatArs(exp.total_ars)}
                </span>
              </div>
            </div>

            {canConfirmIndividual ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
                <Input
                  aria-label={`Cotización individual ${exp.concept}`}
                  inputMode="decimal"
                  placeholder="TC oficial"
                  className="h-8 w-28 text-xs"
                  value={rates[exp.id] ?? toDecimalInput(exp.exchange_rate ?? "")}
                  onChange={(e) =>
                    setRates((prev) => ({ ...prev, [exp.id]: e.target.value }))
                  }
                />
                <select
                  aria-label={`Liquidación USD ${exp.concept}`}
                  className="flex h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={settlements[exp.id] ?? exp.usd_settlement ?? "ars_card"}
                  onChange={(e) =>
                    setSettlements((prev) => ({
                      ...prev,
                      [exp.id]: e.target.value as "own_usd" | "ars_card",
                    }))
                  }
                >
                  <option value="ars_card">Dólar tarjeta</option>
                  <option value="own_usd">Dólares propios</option>
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  disabled={confirmExpenseMutation.isPending}
                  onClick={() =>
                    void handleConfirmSingle(exp.id, exp.exchange_rate ?? null, exp.usd_settlement ?? null)
                  }
                >
                  Confirmar USD
                </Button>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function StatementCard({ statement }: { statement: CardStatement }) {
  const [rateInput, setRateInput] = useState(toDecimalInput(statement.official_exchange_rate ?? ""));
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setRateInput(toDecimalInput(statement.official_exchange_rate ?? ""));
  }, [statement.official_exchange_rate]);

  const confirmMutation = useConfirmStatementMutation();
  const markPaidMutation = useMarkStatementPaidMutation();
  const reopenMutation = useReopenStatementMutation();

  const periodLabel = `${String(statement.statement_month).padStart(2, "0")}/${statement.statement_year}`;

  const handleConfirm = async () => {
    const normalized = normalizeDecimalInput(rateInput);
    if (normalized && !isValidPositiveDecimal(rateInput, 4, MAX_EXCHANGE_RATE)) {
      toast.error("Ingresá una cotización oficial válida mayor a 0.");
      return;
    }
    try {
      await confirmMutation.mutateAsync({
        id: statement.id,
        officialExchangeRate: normalized || null,
      });
      toast.success(`Resumen ${periodLabel} confirmado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo confirmar el resumen.");
    }
  };

  const handleMarkPaid = async () => {
    try {
      await markPaidMutation.mutateAsync(statement.id);
      toast.success(`Resumen ${periodLabel} marcado como pagado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo marcar como pagado.");
    }
  };

  const handleReopen = async () => {
    try {
      await reopenMutation.mutateAsync(statement.id);
      toast.success(`Resumen ${periodLabel} reabierto.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo reabrir el resumen.");
    }
  };

  return (
    <article aria-label={`Resumen ${statement.card.name} ${periodLabel}`}>
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle className="text-base">
            {statement.card.name} · {periodLabel}
          </CardTitle>
          <CardDescription>
            Cierre: {formatDateAr(statement.closing_date)} · Vence:{" "}
            {formatDateAr(statement.due_date)}
            {statement.official_exchange_rate
              ? ` · Oficial: ${formatRateAr(statement.official_exchange_rate)}`
              : ""}
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {statement.pending_usd_count > 0 ? (
            <Badge variant="outline">
              {statement.pending_usd_count} USD pendientes
            </Badge>
          ) : null}
          <Badge
            variant={
              statement.status === "paid"
                ? "success"
                : statement.status === "closed"
                  ? "secondary"
                  : "outline"
            }
          >
            {STATEMENT_STATUS_LABELS[statement.status]}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border/70 bg-secondary/30 p-3">
            <span className="text-xs text-muted-foreground">Total equiv. (ARS)</span>
            <div>
              <NumberOdometer
                value={formatArs(statement.total_ars)}
                className="text-lg font-semibold"
              />
            </div>
          </div>
          <div className="rounded-lg border border-border/70 bg-secondary/30 p-3">
            <span className="text-xs text-muted-foreground">Capital USD</span>
            <div>
              <NumberOdometer
                value={formatUsd(statement.total_usd_capital)}
                className="text-lg font-semibold"
              />
            </div>
          </div>
          <div className="rounded-lg border border-border/70 bg-secondary/30 p-3">
            <span className="text-xs text-muted-foreground">Movimientos</span>
            <p className="text-lg font-semibold">{statement.expense_count}</p>
          </div>
        </div>

        {statement.status !== "paid" ? (
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-border p-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`stmt-rate-${statement.id}`}>
                Cotización oficial resumen ({periodLabel})
              </Label>
              <Input
                id={`stmt-rate-${statement.id}`}
                inputMode="decimal"
                placeholder="Ej. 1.050,0000"
                className="w-48"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={confirmMutation.isPending}
              onClick={() => void handleConfirm()}
            >
              <CheckCircle2 data-icon="inline-start" />
              Confirmar cotización USD
            </Button>
          </div>
        ) : null}

        {expanded ? (
          <StatementExpensesList statementId={statement.id} statementStatus={statement.status} />
        ) : null}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setExpanded((prev) => !prev)}
        >
          <ReceiptText data-icon="inline-start" />
          {expanded ? "Ocultar consumos" : "Ver consumos"}
        </Button>

        <div className="flex items-center gap-2">
          {statement.status === "paid" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reopenMutation.isPending}
              onClick={() => void handleReopen()}
            >
              <LockOpen data-icon="inline-start" />
              Reabrir
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={markPaidMutation.isPending}
              onClick={() => void handleMarkPaid()}
            >
              <CheckCircle2 data-icon="inline-start" />
              Marcar pagado
            </Button>
          )}
        </div>
      </CardFooter>
    </Card>
    </article>
  );
}

export function StatementsTab() {
  const [cardId, setCardId] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatementStatus | "">("");

  const cardsQuery = useCards();
  const statementsQuery = useCardStatements(cardId, statusFilter);
  const statements = statementsQuery.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Filtrar resúmenes por tarjeta"
          className={SELECT_CLASS_NAME}
          value={cardId}
          onChange={(e) => setCardId(e.target.value)}
        >
          <option value="">Todas las tarjetas</option>
          {(cardsQuery.data ?? []).map((card) => (
            <option key={card.id} value={card.id}>
              {card.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar resúmenes por estado"
          className={SELECT_CLASS_NAME}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatementStatus | "")}
        >
          <option value="">Todos los estados</option>
          <option value="open">Abierto</option>
          <option value="closed">Confirmado</option>
          <option value="paid">Pagado</option>
        </select>
      </div>

      {statementsQuery.isPending ? (
        <PageSectionSkeleton rows={3} label="Cargando resúmenes..." />
      ) : statements.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Todavía no hay resúmenes generados. Se crean automáticamente al cargar un gasto o plan
            de cuotas con tarjeta.
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {statements.map((stmt) => (
            <StatementCard key={stmt.id} statement={stmt} />
          ))}
        </div>
      )}
    </div>
  );
}
