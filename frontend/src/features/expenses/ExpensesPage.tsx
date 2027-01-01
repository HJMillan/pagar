import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { AnimatePresence } from "motion/react";

import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
import { SwipeActionRow } from "@/components/motion/SwipeActionRow";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import {
  ENTRY_TYPE_LABELS,
  EXPENSE_STATUS_LABELS,
  getColorBadgeClass,
  getColorDotClass,
  PAYMENT_METHOD_LABELS,
  VIEW_MODE_HINTS,
} from "@/config/tokens";
import { useCards } from "@/features/cards/useCards";
import { CsvImportPanel } from "@/features/expenses/CsvImportPanel";
import { useExportExpensesCsvMutation } from "@/features/reports/useReports";
import { ExpenseFiltersPanel } from "@/features/expenses/ExpenseFiltersPanel";
import { ExpenseFormPanel } from "@/features/expenses/ExpenseFormPanel";
import { TemplatesPanel } from "@/features/expenses/TemplatesPanel";
import {
  type Expense,
  type ExpenseTemplate,
  useCategories,
  useDeleteExpenseMutation,
  useExpenseDetail,
  useExpenses,
  useExpenseTemplates,
  useRestoreExpenseMutation,
  useTags,
} from "@/features/expenses/useExpenses";
import {
  countActiveFilters,
  DEFAULT_EXPENSE_FILTERS,
  describePeriod,
  type ExpenseListFilters,
  toExpenseQuery,
  useExpenseFilters,
} from "@/features/expenses/useExpenseFilters";
import { cn } from "@/lib/utils";
import { formatArs, formatDateAr, formatUsd } from "@/utils/format";
import { useDebouncedValue } from "@/utils/useDebouncedValue";

/** Columns apply when the list itself has room, regardless of the sidebar being collapsed. */
const WIDE_COLUMNS =
  "@min-[52rem]:grid-cols-[84px_minmax(0,1fr)_130px_132px_100px_120px]";

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export function ExpensesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useExpenseFilters();
  const debouncedSearch = useDebouncedValue(filters.search, 250);
  /** Expense that another screen asked to open. */
  const [linkedExpenseId, setLinkedExpenseId] = useState("");

  const [showFilters, setShowFilters] = useState(false);
  const [showForm, setShowForm] = useState(false);
  /** Counts requests, so asking again brings back a form that is open but out of sight. */
  const [newFormRequests, setNewFormRequests] = useState(0);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [repeatedExpense, setRepeatedExpense] = useState<Expense | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<ExpenseTemplate | null>(null);
  const formContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = formContainerRef.current;
    if (!showForm || !container) return;
    if (!editingExpense) {
      container.querySelector<HTMLElement>("#expense-amount")?.focus({ preventScroll: true });
    }
    if (typeof container.scrollIntoView === "function") {
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // On a phone the form can be taller than the screen: "nearest" would not bring its top back
      const block = container.getBoundingClientRect().top < 0 ? "start" : "nearest";
      container.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block });
    }
  }, [showForm, editingExpense, repeatedExpense, selectedTemplate, newFormRequests]);

  const categoriesQuery = useCategories();
  const tagsQuery = useTags();
  const cardsQuery = useCards();
  const templatesQuery = useExpenseTemplates();
  const linkedExpenseQuery = useExpenseDetail(linkedExpenseId);
  const expensesQuery = useExpenses({
    ...toExpenseQuery(filters, debouncedSearch),
    page,
    pageSize: 10,
  });

  const activeFilterCount = countActiveFilters(filters);

  const updateFilters = (changes: Partial<ExpenseListFilters>) => {
    setFilters((current) => ({ ...current, ...changes }));
    setPage(1);
  };

  const deleteMutation = useDeleteExpenseMutation();
  const restoreMutation = useRestoreExpenseMutation();
  const { confirm, confirmDialog } = useConfirm();
  const exportCsvMutation = useExportExpensesCsvMutation();

  const handleExportCsv = () => {
    exportCsvMutation.mutate(
      toExpenseQuery(filters, filters.search),
      {
        onSuccess: (res) => toast.success(`CSV descargado: ${res.filename}`),
        onError: (err) => toast.error(err.message),
      },
    );
  };

  const openNewForm = () => {
    setEditingExpense(null);
    setRepeatedExpense(null);
    setSelectedTemplate(null);
    setShowTemplates(false);
    setShowCsvImport(false);
    setShowForm(true);
    setNewFormRequests((count) => count + 1);
  };

  // Other screens ask for a month, an expense or a new form in the URL, which is then cleaned
  useEffect(() => {
    if (searchParams.size === 0) return;
    const month = searchParams.get("month") ?? "";
    if (MONTH_REGEX.test(month)) {
      const viewMode = searchParams.get("view") === "cash" ? "cash" : "accrual";
      setFilters({ ...DEFAULT_EXPENSE_FILTERS, month, viewMode });
      setPage(1);
    }
    if (searchParams.has("new")) openNewForm();
    setLinkedExpenseId(searchParams.get("expense") ?? "");
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, setFilters]);

  const openEditForm = (expense: Expense) => {
    setSelectedTemplate(null);
    setRepeatedExpense(null);
    setEditingExpense(expense);
    setShowTemplates(false);
    setShowForm(true);
  };

  // The form drops a category or card that is not among its options yet, so it waits for them
  const isFormDataPending =
    categoriesQuery.isPending || tagsQuery.isPending || cardsQuery.isPending;
  const {
    data: linkedExpense,
    error: linkedExpenseError,
    isFetching: isLinkedExpenseFetching,
  } = linkedExpenseQuery;
  useEffect(() => {
    // While fetching, the data may be a copy from before the last edit
    if (!linkedExpenseId || isLinkedExpenseFetching) return;
    if (linkedExpenseError) {
      toast.error(linkedExpenseError.message);
    } else if (!linkedExpense || isFormDataPending) {
      return;
    } else if (linkedExpense.installment_plan_id) {
      // An installment cannot be edited: it is shown in the list
      setFilters((current) => ({ ...current, search: linkedExpense.concept }));
    } else {
      openEditForm(linkedExpense);
    }
    setLinkedExpenseId("");
  }, [
    linkedExpenseId,
    linkedExpense,
    linkedExpenseError,
    isLinkedExpenseFetching,
    isFormDataPending,
    setFilters,
  ]);

  const handleUseTemplate = (template: ExpenseTemplate) => {
    setEditingExpense(null);
    setRepeatedExpense(null);
    // The form cannot save a deleted category, card or tag
    setSelectedTemplate({
      ...template,
      category_id: categoriesQuery.data?.find((item) => item.id === template.category_id)?.id ?? null,
      card_id: cardsQuery.data?.find((item) => item.id === template.card_id)?.id ?? null,
      tag_ids: template.tag_ids.filter((id) => tagsQuery.data?.some((tag) => tag.id === id)),
    });
    setShowTemplates(false);
    setShowForm(true);
  };

  // It awaits the promise because the person may undo from another screen, without this one
  const handleRestore = async (expense: Expense) => {
    try {
      await restoreMutation.mutateAsync(expense.id);
      toast.success(`«${expense.concept}» recuperado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo recuperar el gasto.", {
        label: "Reintentar",
        onClick: () => void handleRestore(expense),
      });
    }
  };

  const handleDelete = async (expense: Expense) => {
    const accepted = await confirm({
      title: `¿Eliminar «${expense.concept}»?`,
      description: "Deja de sumar en tus totales. Vas a poder deshacerlo durante unos segundos.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    try {
      await deleteMutation.mutateAsync(expense.id);
      toast.success(`«${expense.concept}» eliminado.`, {
        label: "Deshacer",
        onClick: () => void handleRestore(expense),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar el gasto.");
    }
  };

  const handleRepeat = (expense: Expense) => {
    setEditingExpense(null);
    setSelectedTemplate(null);
    setRepeatedExpense({
      ...expense,
      card_id: cardsQuery.data?.some((card) => card.id === expense.card_id)
        ? expense.card_id
        : null,
      category: expense.category?.is_deleted ? null : expense.category,
      tags: expense.tags.filter((tag) => tagsQuery.data?.some((active) => active.id === tag.id)),
    });
    setShowTemplates(false);
    setShowForm(true);
  };

  // Needed to know whether the card and tags of the repeated expense still exist.
  const isRepeatDataPending = cardsQuery.isPending || tagsQuery.isPending;
  const actionError = deleteMutation.error?.message;
  const items = expensesQuery.data?.items ?? [];
  const total = expensesQuery.data?.total ?? 0;
  const totalPages = expensesQuery.data?.total_pages ?? 0;

  useEffect(() => {
    if (totalPages > 0 && page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Gastos</h1>
          <p className="text-sm text-muted-foreground">
            Registrá, filtrá, repetí o cargá gastos frecuentes con plantillas.
          </p>
        </div>
        <div className="grid w-full grid-cols-3 gap-2 max-sm:[&>button]:px-2 max-[22rem]:[&>button]:text-xs sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <Button
            variant="outline"
            disabled={exportCsvMutation.isPending}
            onClick={handleExportCsv}
          >
            <Download data-icon="inline-start" className="max-sm:hidden" />
            Exportar CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setShowCsvImport((prev) => !prev);
              setShowTemplates(false);
              setShowForm(false);
            }}
          >
            <Upload data-icon="inline-start" className="max-sm:hidden" />
            Importar CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setShowTemplates((prev) => !prev);
              setShowCsvImport(false);
              setShowForm(false);
            }}
          >
            <Bookmark data-icon="inline-start" className="max-sm:hidden" />
            Plantillas
          </Button>
          <Button
            className="col-span-3"
            onClick={openNewForm}
          >
            <Plus data-icon="inline-start" />
            Nuevo gasto
          </Button>
        </div>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{actionError}</span>
          </AlertDescription>
        </Alert>
      ) : null}

      {showCsvImport ? (
        <CsvImportPanel onClose={() => setShowCsvImport(false)} />
      ) : null}

      {showTemplates ? (
        <TemplatesPanel
          templates={templatesQuery.data ?? []}
          categories={categoriesQuery.data ?? []}
          cards={cardsQuery.data ?? []}
          isLoadingOptions={isFormDataPending}
          onUseTemplate={handleUseTemplate}
          onClose={() => setShowTemplates(false)}
        />
      ) : null}

      {showForm ? (
        <div ref={formContainerRef} className="scroll-mt-20">
          <ExpenseFormPanel
            categories={categoriesQuery.data ?? []}
            tags={tagsQuery.data ?? []}
            editingExpense={editingExpense}
            repeatedExpense={repeatedExpense}
            selectedTemplate={selectedTemplate}
            onClose={() => {
              setShowForm(false);
              setEditingExpense(null);
              setRepeatedExpense(null);
              setSelectedTemplate(null);
            }}
          />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Movimientos</CardTitle>
          <CardDescription>
            {total === 1 ? "1 gasto encontrado" : `${total} gastos encontrados`}{" "}
            {describePeriod(filters)}
          </CardDescription>
          {filters.viewMode === "cash" ? (
            <CardDescription>{VIEW_MODE_HINTS.cash}</CardDescription>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-36 flex-1 md:min-w-52">
              <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input
                aria-label="Buscar por concepto"
                placeholder="Buscar por concepto..."
                className="pl-9"
                value={filters.search}
                onChange={(e) => updateFilters({ search: e.target.value })}
              />
            </div>

            <Button
              type="button"
              variant="outline"
              aria-expanded={showFilters}
              aria-controls="expense-filters"
              onClick={() => setShowFilters((prev) => !prev)}
            >
              <SlidersHorizontal data-icon="inline-start" />
              {activeFilterCount > 0 ? `Filtros (${activeFilterCount})` : "Filtros"}
            </Button>

            <ExpenseFiltersPanel
              id="expense-filters"
              filters={filters}
              onChange={updateFilters}
              categories={categoriesQuery.data ?? []}
              tags={tagsQuery.data ?? []}
              cards={cardsQuery.data ?? []}
              expanded={showFilters}
            />

            {filters.search || activeFilterCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => updateFilters(DEFAULT_EXPENSE_FILTERS)}
              >
                Limpiar filtros
              </Button>
            ) : null}
          </div>

          {expensesQuery.isPending ? (
            <PageSectionSkeleton rows={5} label="Cargando gastos..." />
          ) : expensesQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{expensesQuery.error.message}</AlertDescription>
            </Alert>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
              <p className="text-sm text-muted-foreground">
                No hay gastos que coincidan con los filtros actuales.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {filters.period !== "all" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => updateFilters({ period: "all", month: "", dateFrom: "", dateTo: "" })}
                  >
                    <Search data-icon="inline-start" />
                    Buscar en todas las fechas
                  </Button>
                ) : null}
                <Button variant="outline" size="sm" onClick={openNewForm}>
                  <Plus data-icon="inline-start" />
                  Registrar un gasto
                </Button>
              </div>
            </div>
          ) : (
            <div className="@container flex flex-col gap-2">
              <div
                className={cn(
                  "hidden gap-3 border-b border-border px-3 pb-2 text-xs font-medium text-muted-foreground @min-[52rem]:grid",
                  WIDE_COLUMNS,
                )}
              >
                <span>Fecha</span>
                <span>Concepto</span>
                <span>Medio</span>
                <span className="text-right">Total</span>
                <span>Estado</span>
                <span className="text-right">Acciones</span>
              </div>
              <AnimatePresence initial={false}>
                {items.map((expense) => (
                  <DeleteCollapseItem key={expense.id}>
                    <SwipeActionRow
                      actions={[
                        {
                          label: "Repetir",
                          icon: <Copy className="size-4" />,
                          onClick: () => handleRepeat(expense),
                          disabled: isRepeatDataPending,
                        },
                        ...(expense.installment_plan_id
                          ? []
                          : [
                              {
                                label: "Editar",
                                icon: <Pencil className="size-4" />,
                                onClick: () => openEditForm(expense),
                              },
                              {
                                label: "Borrar",
                                icon: <Trash2 className="size-4" />,
                                variant: "destructive" as const,
                                onClick: () => void handleDelete(expense),
                                disabled: deleteMutation.isPending,
                              },
                            ]),
                      ]}
                    >
                      <div
                        className={cn(
                          "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 rounded-lg border border-border/70 bg-card px-3 py-3 text-sm @min-[52rem]:items-center",
                          WIDE_COLUMNS,
                        )}
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5 @min-[52rem]:col-start-2 @min-[52rem]:row-start-1 @min-[52rem]:self-end">
                          <span className="min-w-0 font-medium break-words">
                            {expense.concept}
                          </span>
                          {expense.entry_type === "refund" ? (
                            <Badge variant="success" className="px-2 py-0 text-xs">
                              {ENTRY_TYPE_LABELS.refund}
                            </Badge>
                          ) : null}
                        </div>

                        <div className="col-span-2 row-start-2 flex flex-wrap gap-1 @min-[52rem]:col-span-1 @min-[52rem]:col-start-2 @min-[52rem]:self-start">
                          {expense.category ? (
                            <Badge
                              className={cn(
                                "px-2 py-0 text-xs",
                                getColorBadgeClass(expense.category.color_token),
                              )}
                            >
                              <span
                                className={cn(
                                  "size-1.5 shrink-0 rounded-full",
                                  getColorDotClass(expense.category.color_token),
                                )}
                              />
                              {expense.category.name}
                              {expense.category.is_deleted ? " (eliminada)" : ""}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Sin categoría</span>
                          )}
                          {expense.tags.map((tag) => (
                            <Badge
                              key={tag.id}
                              className={cn(
                                "px-2 py-0 text-xs",
                                getColorBadgeClass(tag.color_token),
                              )}
                            >
                              {tag.name}
                            </Badge>
                          ))}
                        </div>

                        <div
                          className={cn(
                            "text-right font-mono font-medium whitespace-nowrap tabular-nums @min-[52rem]:col-start-4 @min-[52rem]:row-span-2 @min-[52rem]:row-start-1",
                            expense.entry_type === "refund" && "text-success",
                          )}
                        >
                          {expense.currency === "USD" ? (
                            <div className="flex flex-col items-end">
                              <span>
                                {expense.entry_type === "refund" ? "- " : ""}
                                {formatUsd(expense.amount)}
                              </span>
                              <span className="text-xs font-normal text-muted-foreground">
                                {expense.entry_type === "refund" ? "- " : ""}
                                {formatArs(expense.total_ars)}
                              </span>
                            </div>
                          ) : (
                            <>
                              {expense.entry_type === "refund" ? "- " : ""}
                              {formatArs(expense.total_ars)}
                            </>
                          )}
                        </div>

                        {/* Narrow: one wrapped line. Wide: each child becomes its own column. */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 self-center text-xs @max-[17rem]:col-span-2 text-muted-foreground @min-[52rem]:contents">
                          <span className="font-mono whitespace-nowrap tabular-nums @min-[52rem]:col-start-1 @min-[52rem]:row-span-2 @min-[52rem]:row-start-1">
                            {formatDateAr(expense.expense_date)}
                          </span>
                          <span className="whitespace-nowrap @min-[52rem]:col-start-5 @min-[52rem]:row-span-2 @min-[52rem]:row-start-1">
                            <Badge
                              variant="outline"
                              className="border-0 p-0 font-normal text-muted-foreground @min-[52rem]:border @min-[52rem]:px-2 @min-[52rem]:font-medium @min-[52rem]:text-foreground"
                            >
                              {EXPENSE_STATUS_LABELS[expense.status] ?? expense.status}
                            </Badge>
                          </span>
                          <span className="@min-[52rem]:col-start-3 @min-[52rem]:row-span-2 @min-[52rem]:row-start-1 @min-[52rem]:text-sm">
                            {PAYMENT_METHOD_LABELS[expense.payment_method] ??
                              expense.payment_method}
                          </span>
                        </div>

                        <div className="flex items-center justify-end self-center @max-[17rem]:col-span-2 @min-[52rem]:col-start-6 @min-[52rem]:row-span-2 @min-[52rem]:row-start-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Repetir ${expense.concept}`}
                            title="Repetir con fecha de hoy"
                            disabled={isRepeatDataPending}
                            onClick={() => handleRepeat(expense)}
                          >
                            <Copy />
                          </Button>
                          {/* Installments are managed from their plan, in Tarjetas. */}
                          {expense.installment_plan_id ? null : (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Editar ${expense.concept}`}
                                title="Editar"
                                onClick={() => openEditForm(expense)}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Eliminar ${expense.concept}`}
                                title="Eliminar"
                                disabled={deleteMutation.isPending}
                                onClick={() => void handleDelete(expense)}
                              >
                                <Trash2 />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </SwipeActionRow>
                  </DeleteCollapseItem>
                ))}
              </AnimatePresence>
            </div>
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-border pt-4 text-sm">
              <span className="text-muted-foreground">
                Página {page} de {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft data-icon="inline-start" />
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Siguiente
                  <ChevronRight data-icon="inline-end" />
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
      {confirmDialog}
    </div>
  );
}
