import { useEffect, useState } from "react";
import { Bell, Plus } from "lucide-react";
import { AnimatePresence } from "motion/react";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TabList, TabPanel } from "@/components/ui/tabs";
import { CalendarTab } from "@/features/due-dates/CalendarTab";
import { GenerateExpensePanel } from "@/features/due-dates/GenerateExpensePanel";
import { RecurringTab } from "@/features/due-dates/RecurringTab";
import { RemindersTab } from "@/features/due-dates/RemindersTab";
import { type GenerateTarget, type CalendarFilters } from "@/features/due-dates/dueDateHelpers";
import { useDueActions } from "@/features/due-dates/useDueActions";
import { useDueCalendar, useRecurringExpenses } from "@/features/due-dates/useDueDates";
import { useRecurringEditor } from "@/features/due-dates/useRecurringEditor";
import { useReminderEditor } from "@/features/due-dates/useReminderEditor";
import { cn } from "@/lib/utils";
import { getCurrentMonthAr } from "@/utils/format";

const DUE_TABS = [
  { id: "calendar", label: "Calendario" },
  { id: "recurring", label: "Recurrentes y suscripciones" },
  { id: "reminders", label: "Recordatorios" },
] as const;

type ActiveTab = (typeof DUE_TABS)[number]["id"];

export function DueDatesPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("calendar");
  const [filters, setFilters] = useState<CalendarFilters>(() => ({
    monthValue: getCurrentMonthAr(),
    includeCompleted: false,
    sourceFilter: "all",
    selectedDay: null,
  }));
  const [generateTarget, setGenerateTarget] = useState<GenerateTarget | null>(null);
  const [showSavedCheck, setShowSavedCheck] = useState(false);

  const handleSaved = () => setShowSavedCheck(true);
  const recurringEditor = useRecurringEditor(handleSaved);
  const reminderEditor = useReminderEditor(handleSaved);
  const actions = useDueActions(handleSaved);

  const [yearStr, monthStr] = filters.monthValue.split("-");
  const year = Number(yearStr) || new Date().getFullYear();
  const month = Number(monthStr) || new Date().getMonth() + 1;

  const calendarQuery = useDueCalendar(year, month, filters.includeCompleted);
  const recurringQuery = useRecurringExpenses();

  useEffect(() => {
    if (!showSavedCheck) return;
    const timer = setTimeout(() => setShowSavedCheck(false), 1800);
    return () => clearTimeout(timer);
  }, [showSavedCheck]);

  const activeRecurringCount = (recurringQuery.data ?? []).filter((r) => r.active).length;
  const overdueCount = calendarQuery.data?.overdue_count ?? 0;
  const dueTodayCount = calendarQuery.data?.due_today_count ?? 0;
  const dueSoonCount = calendarQuery.data?.due_soon_count ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Vencimientos</h1>
            <p className="text-sm text-muted-foreground">
              Calendario unificado de gastos recurrentes, suscripciones, tarjetas y recordatorios.
            </p>
          </div>
          {showSavedCheck ? <CheckmarkDraw className="text-success" size={22} /> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setActiveTab("reminders");
              reminderEditor.openNew();
            }}
          >
            <Bell data-icon="inline-start" />
            Nuevo recordatorio
          </Button>
          <Button
            type="button"
            onClick={() => {
              setActiveTab("recurring");
              recurringEditor.openNew();
            }}
          >
            <Plus data-icon="inline-start" />
            Nuevo recurrente
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Vencidos</CardDescription>
            <CardTitle className={cn("text-2xl font-mono", overdueCount > 0 && "text-destructive")}>
              <NumberOdometer value={String(overdueCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Vencen hoy</CardDescription>
            <CardTitle className={cn("text-2xl font-mono", dueTodayCount > 0 && "text-warning")}>
              <NumberOdometer value={String(dueTodayCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Próximos en alerta</CardDescription>
            <CardTitle className="text-2xl font-mono">
              <NumberOdometer value={String(dueSoonCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Recurrentes activos</CardDescription>
            <CardTitle className="text-2xl font-mono">
              <NumberOdometer value={String(activeRecurringCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <AnimatePresence initial={false}>
        {generateTarget ? (
          <DeleteCollapseItem key="generate-panel">
            <GenerateExpensePanel
              key={`${generateTarget.id}-${generateTarget.dueDate}`}
              target={generateTarget}
              onClose={() => setGenerateTarget(null)}
              onSaved={handleSaved}
            />
          </DeleteCollapseItem>
        ) : null}
      </AnimatePresence>

      <TabList
        ariaLabel="Secciones de vencimientos"
        items={DUE_TABS}
        value={activeTab}
        onValueChange={setActiveTab}
        panelId="due-dates-panel"
        className="w-fit flex-wrap"
        tabClassName="text-sm"
      />

      <TabPanel id="due-dates-panel" value={activeTab} className="flex flex-col gap-4">
        {activeTab === "calendar" ? (
          <CalendarTab
            year={year}
            month={month}
            filters={filters}
            onFiltersChange={(changes) => setFilters((prev) => ({ ...prev, ...changes }))}
            onGenerate={setGenerateTarget}
            actions={actions}
          />
        ) : activeTab === "recurring" ? (
          <RecurringTab
            editor={recurringEditor}
            onGenerate={setGenerateTarget}
            actions={actions}
          />
        ) : (
          <RemindersTab editor={reminderEditor} actions={actions} />
        )}
      </TabPanel>
    </div>
  );
}
