import { useState } from "react";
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
import { toast } from "@/components/ui/toast";
import {
  type CardStatement,
  type StatementStatus,
  useCards,
  useCardStatementDetail,
  useCardStatements,
  useConfirmStatementMutation,
  useMarkStatementPaidMutation,
  useReopenStatementMutation,
} from "@/features/cards/useCards";
import { formatArs, formatDateAr, formatRateAr, formatUsd } from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const STATEMENT_STATUS_LABELS: Record<StatementStatus, string> = {
  open: "Abierto",
  closed: "Confirmado",
  paid: "Pagado",
};

function StatementExpensesList({ statementId }: { statementId: string }) {
  const detailQuery = useCardStatementDetail(statementId);

  if (detailQuery.isPending) {
    return <p className="text-xs text-muted-foreground">Cargando consumos...</p>;
  }
  const items = detailQuery.data?.expenses ?? [];
  if (items.length === 0) {
    return <p className="text-xs text-muted-foreground">Sin movimientos en este resumen.</p>;
  }

  return (
    <div className="flex flex-col gap-1.5 border-t border-border/70 pt-3">
      {items.map((exp) => (
        <div
          key={exp.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-background/50 px-3 py-2 text-xs"
        >
          <div className="flex flex-col">
            <span className="font-medium">{exp.concept}</span>
            <span className="text-muted-foreground">
              {formatDateAr(exp.expense_date)} · {exp.status}
            </span>
          </div>
          <div className="flex flex-col items-end">
            {exp.currency === "USD" ? (
              <span className="font-medium">{formatUsd(exp.amount)}</span>
            ) : null}
            <span className="text-muted-foreground">{formatArs(exp.total_ars)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function StatementCard({ statement }: { statement: CardStatement }) {
  const [rateInput, setRateInput] = useState(statement.official_exchange_rate ?? "");
  const [expanded, setExpanded] = useState(false);

  const confirmMutation = useConfirmStatementMutation();
  const markPaidMutation = useMarkStatementPaidMutation();
  const reopenMutation = useReopenStatementMutation();

  const periodLabel = `${String(statement.statement_month).padStart(2, "0")}/${statement.statement_year}`;

  const handleConfirm = async () => {
    const normalized = rateInput.replace(",", ".").trim();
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
                placeholder="Ej. 1050.0000"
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

        {expanded ? <StatementExpensesList statementId={statement.id} /> : null}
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
        <p className="text-sm text-muted-foreground">Cargando resúmenes...</p>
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
            <StatementCard key={`${stmt.id}-${stmt.status}-${stmt.official_exchange_rate ?? ""}`} statement={stmt} />
          ))}
        </div>
      )}
    </div>
  );
}
