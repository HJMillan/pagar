import { useMemo } from "react";
import { CalendarClock, CheckCircle2, CreditCard, RotateCcw, SkipForward } from "lucide-react";
import { Link } from "react-router-dom";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/config/routes";
import { DUE_SOURCE_LABELS, DUE_STATUS_LABELS, getColorBadgeClass } from "@/config/tokens";
import {
  buildMonthGridCells,
  formatDaysLabel,
  formatMoney,
  getDueBadgeVariant,
  getDueDotClass,
  type GenerateTarget,
  type CalendarFilters,
} from "@/features/due-dates/dueDateHelpers";
import { type DueActions } from "@/features/due-dates/useDueActions";
import {
  useDueCalendar,
  type DueCalendarItem,
  type DueSourceType,
} from "@/features/due-dates/useDueDates";
import { cn } from "@/lib/utils";
import { formatDateAr, formatMonthAr, getTodayArIso } from "@/utils/format";

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

interface CalendarTabProps {
  year: number;
  month: number;
  filters: CalendarFilters;
  onFiltersChange: (changes: Partial<CalendarFilters>) => void;
  onGenerate: (target: GenerateTarget) => void;
  actions: DueActions;
}

export function CalendarTab({
  year,
  month,
  filters,
  onFiltersChange,
  onGenerate,
  actions,
}: CalendarTabProps) {
  const { monthValue, includeCompleted, sourceFilter, selectedDay } = filters;
  const calendarQuery = useDueCalendar(year, month, includeCompleted);
  const todayIso = getTodayArIso();

  const calendarItems = useMemo(
    () => calendarQuery.data?.items ?? [],
    [calendarQuery.data?.items],
  );
  const filteredCalendarItems = useMemo(() => {
    return calendarItems.filter((item) => {
      if (sourceFilter !== "all" && item.source_type !== sourceFilter) return false;
      if (selectedDay && item.due_date !== selectedDay) return false;
      return true;
    });
  }, [calendarItems, sourceFilter, selectedDay]);

  const itemsByDay = useMemo(() => {
    const map = new Map<string, DueCalendarItem[]>();
    calendarItems.forEach((item) => {
      if (sourceFilter !== "all" && item.source_type !== sourceFilter) return;
      const existing = map.get(item.due_date) ?? [];
      existing.push(item);
      map.set(item.due_date, existing);
    });
    return map;
  }, [calendarItems, sourceFilter]);

  const gridCells = useMemo(() => buildMonthGridCells(year, month), [year, month]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label="Mes del calendario"
            type="month"
            className="min-w-56 flex-1 md:w-52 md:min-w-0 md:flex-none"
            value={monthValue}
            onChange={(e) => {
              if (e.target.value) {
                onFiltersChange({ monthValue: e.target.value, selectedDay: null });
              }
            }}
          />
          <Select
            aria-label="Filtrar por tipo de vencimiento"
            className="w-48"
            value={sourceFilter}
            onChange={(e) => onFiltersChange({ sourceFilter: e.target.value as "all" | DueSourceType })}
          >
            <option value="all">Todas las fuentes</option>
            <option value="recurring_expense">Recurrentes</option>
            <option value="subscription">Suscripciones</option>
            <option value="card_closing">Cierres de tarjeta</option>
            <option value="card_due">Vencimientos de tarjeta</option>
            <option value="reminder">Recordatorios</option>
          </Select>
        </div>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={includeCompleted}
            onChange={(e) => onFiltersChange({ includeCompleted: e.target.checked })}
            className="size-4 accent-primary"
          />
          Incluir completados
        </label>
      </div>

      {calendarQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{calendarQuery.error.message}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Vista mensual</CardTitle>
          <CardDescription>
            Tocá un día para filtrar la agenda inferior.
            {selectedDay ? (
              <button
                type="button"
                className="ml-2 font-medium text-primary underline-offset-4 hover:underline"
                onClick={() => onFiltersChange({ selectedDay: null })}
              >
                Ver todo el mes
              </button>
            ) : null}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} className="py-1">
                {label}
              </div>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {gridCells.map((cellDate, idx) => {
              if (!cellDate) {
                return <div key={`empty-${idx}`} className="h-14 rounded-md bg-muted/20" />;
              }
              const dayNum = Number(cellDate.slice(-2));
              const dayItems = itemsByDay.get(cellDate) ?? [];
              const isToday = cellDate === todayIso;
              const isSelected = cellDate === selectedDay;
              return (
                <button
                  key={cellDate}
                  type="button"
                  aria-label={`${dayNum} de ${formatMonthAr(cellDate.slice(0, 7))} (${dayItems.length} ${dayItems.length === 1 ? "evento" : "eventos"})`}
                  aria-pressed={isSelected}
                  onClick={() => onFiltersChange({ selectedDay: isSelected ? null : cellDate })}
                  className={cn(
                    "flex h-14 flex-col items-center justify-between rounded-md border p-1.5 text-xs transition-colors",
                    isSelected
                      ? "border-primary bg-primary/10 text-foreground"
                      : isToday
                        ? "border-warning/60 bg-secondary/40 text-foreground"
                        : "border-border/60 bg-card hover:bg-accent/50",
                  )}
                >
                  <span className={cn("font-mono", isToday && "font-semibold")}>{dayNum}</span>
                  {dayItems.length > 0 ? (
                    <span className="flex flex-wrap justify-center gap-0.5">
                      {dayItems.slice(0, 4).map((it) => (
                        <span
                          key={it.id}
                          className={cn("size-1.5 shrink-0 rounded-full", getDueDotClass(it.due_status))}
                        />
                      ))}
                    </span>
                  ) : (
                    <span className="h-1.5" />
                  )}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {selectedDay
              ? `Vencimientos del ${formatDateAr(selectedDay)}`
              : "Agenda unificada del mes"}
          </CardTitle>
          <CardDescription>
            {filteredCalendarItems.length === 1
              ? "1 evento listado."
              : `${filteredCalendarItems.length} eventos listados.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {calendarQuery.isPending ? (
            <PageSectionSkeleton rows={4} label="Cargando calendario..." />
          ) : filteredCalendarItems.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <CalendarClock className="size-7 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                No hay vencimientos para los filtros seleccionados.
              </p>
            </div>
          ) : (
            filteredCalendarItems.map((item) => {
              const formattedAmount = formatMoney(item.amount, item.currency);
              const isRecurringSource =
                item.source_type === "recurring_expense" ||
                item.source_type === "subscription";
              const isCardSource =
                item.source_type === "card_closing" || item.source_type === "card_due";
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.title}</span>
                      <Badge variant="outline">
                        {DUE_SOURCE_LABELS[item.source_type] ?? item.source_type}
                      </Badge>
                      <Badge variant={getDueBadgeVariant(item.due_status)}>
                        {DUE_STATUS_LABELS[item.due_status] ?? item.due_status}
                      </Badge>
                      {item.auto_create ? <Badge variant="secondary">Automático</Badge> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-mono">{formatDateAr(item.due_date)}</span>
                      <span>· {formatDaysLabel(item.days_until_due, item.due_status)}</span>
                      {item.category ? (
                        <Badge className={getColorBadgeClass(item.category.color_token)}>
                          {item.category.name}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {formattedAmount ? (
                      <span className="font-mono text-sm font-medium max-sm:w-full">{formattedAmount}</span>
                    ) : null}
                    {isRecurringSource && item.can_action && item.amount && item.currency ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            onGenerate({
                              id: item.entity_id,
                              title: item.title,
                              amount: item.amount!,
                              currency: item.currency!,
                              dueDate: item.due_date,
                            })
                          }
                        >
                          Registrar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={actions.isSkipping}
                          onClick={() => void actions.skipCycle(item.entity_id, item.title)}
                        >
                          <SkipForward data-icon="inline-start" />
                          Omitir ciclo
                        </Button>
                      </>
                    ) : null}
                    {item.source_type === "reminder" && item.can_action ? (
                      item.due_status === "completed" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={actions.isReopening}
                          onClick={() => void actions.reopenReminder(item.entity_id, item.title)}
                        >
                          <RotateCcw data-icon="inline-start" />
                          Reabrir
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          disabled={actions.isCompleting}
                          onClick={() => void actions.completeReminder(item.entity_id, item.title)}
                        >
                          <CheckCircle2 data-icon="inline-start" />
                          Completar
                        </Button>
                      )
                    ) : null}
                    {isCardSource ? (
                      <Link
                        to={ROUTES.cards}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <CreditCard data-icon="inline-start" />
                        Ver tarjetas
                      </Link>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </>
  );
}
