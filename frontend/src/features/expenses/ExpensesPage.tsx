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
  Trash2,
  Upload,
} from "lucide-react";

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
} from "@/config/tokens";
import { useCards } from "@/features/cards/useCards";
import { CsvImportPanel } from "@/features/expenses/CsvImportPanel";
import { useExportExpensesCsvMutation } from "@/features/reports/useReports";
import { ExpenseFormPanel } from "@/features/expenses/ExpenseFormPanel";
import { TemplatesPanel } from "@/features/expenses/TemplatesPanel";
import {
  type Expense,
  type ExpenseTemplate,
  type PaymentMethod,
  useCategories,
  useDeleteExpenseMutation,
  useExpenses,
  useExpenseTemplates,
  useRepeatExpenseMutation,
  useTags,
} from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import { formatArs, formatDateAr, formatUsd } from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ExpensesPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [tagId, setTagId] = useState("");
  const [currencyFilter, setCurrencyFilter] = useState<"ARS" | "USD" | "">("");
  const [entryTypeFilter, setEntryTypeFilter] = useState<"expense" | "refund" | "">("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [cardId, setCardId] = useState("");
  const [monthFilter, setMonthFilter] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<ExpenseTemplate | null>(null);
  const formContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (showForm && typeof formContainerRef.current?.scrollIntoView === "function") {
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      formContainerRef.current.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "nearest",
      });
    }
  }, [showForm, editingExpense]);

  const [year, month] = monthFilter
    ? monthFilter.split("-").map((v) => Number(v))
    : [undefined, undefined];

  const categoriesQuery = useCategories();
  const tagsQuery = useTags();
  const cardsQuery = useCards();
  const templatesQuery = useExpenseTemplates();
  const expensesQuery = useExpenses({
    page,
    pageSize: 10,
    search: debouncedSearch || undefined,
    categoryId: categoryId || undefined,
    tagId: tagId || undefined,
    currency: currencyFilter,
    entryType: entryTypeFilter,
    paymentMethod,
    cardId: cardId || undefined,
    year,
    month,
  });

  const hasActiveFilters = Boolean(
    search ||
      categoryId ||
      tagId ||
      currencyFilter ||
      entryTypeFilter ||
      paymentMethod ||
      cardId ||
      monthFilter,
  );

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setCategoryId("");
    setTagId("");
    setCurrencyFilter("");
    setEntryTypeFilter("");
    setPaymentMethod("");
    setCardId("");
    setMonthFilter("");
    setPage(1);
  };

  const deleteMutation = useDeleteExpenseMutation();
  const { confirm, confirmDialog } = useConfirm();
  const repeatMutation = useRepeatExpenseMutation();
  const exportCsvMutation = useExportExpensesCsvMutation();

  const handleExportCsv = () => {
    const dateFrom = year && month ? `${year}-${String(month).padStart(2, "0")}-01` : undefined;
    const dateTo =
      year && month
        ? `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`
        : undefined;
    exportCsvMutation.mutate(
      {
        dateFrom,
        dateTo,
        categoryId: categoryId || undefined,
        currency: currencyFilter,
        paymentMethod,
        cardId: cardId || undefined,
        search: search.trim() || undefined,
        viewMode: "accrual",
      },
      {
        onSuccess: (res) => toast.success(`CSV descargado: ${res.filename}`),
        onError: (err) => toast.error(err.message),
      },
    );
  };

  const openNewForm = () => {
    setEditingExpense(null);
    setSelectedTemplate(null);
    setShowTemplates(false);
    setShowForm(true);
  };

  const openEditForm = (expense: Expense) => {
    setSelectedTemplate(null);
    setEditingExpense(expense);
    setShowTemplates(false);
    setShowForm(true);
  };

  const handleUseTemplate = (template: ExpenseTemplate) => {
    setEditingExpense(null);
    setSelectedTemplate(template);
    setShowTemplates(false);
    setShowForm(true);
  };

  const handleDelete = async (expense: Expense) => {
    const accepted = await confirm({
      title: `¿Eliminar «${expense.concept}»?`,
      description: "Deja de sumar en tus totales y no vas a poder recuperarlo.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    deleteMutation.mutate(expense.id, {
      onSuccess: () => toast.success(`«${expense.concept}» eliminado.`),
      onError: (err) => toast.error(err.message),
    });
  };

  const handleRepeat = (expense: Expense) => {
    repeatMutation.mutate(expense.id, {
      onSuccess: () => toast.success(`«${expense.concept}» repetido con fecha de hoy.`),
      onError: (err) => toast.error(err.message),
    });
  };

  const actionError = deleteMutation.error?.message ?? repeatMutation.error?.message;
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
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={exportCsvMutation.isPending}
            onClick={handleExportCsv}
          >
            <Download data-icon="inline-start" />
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
            <Upload data-icon="inline-start" />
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
            <Bookmark data-icon="inline-start" />
            Plantillas
          </Button>
          <Button
            onClick={() => {
              setShowCsvImport(false);
              openNewForm();
            }}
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
          onUseTemplate={handleUseTemplate}
          onClose={() => setShowTemplates(false)}
        />
      ) : null}

      {showForm ? (
        <div ref={formContainerRef}>
          <ExpenseFormPanel
            categories={categoriesQuery.data ?? []}
            tags={tagsQuery.data ?? []}
            editingExpense={editingExpense}
            selectedTemplate={selectedTemplate}
            onClose={() => {
              setShowForm(false);
              setEditingExpense(null);
              setSelectedTemplate(null);
            }}
          />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Movimientos</CardTitle>
          <CardDescription>
            {total === 1 ? "1 gasto encontrado" : `${total} gastos encontrados`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-52 flex-1">
              <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input
                aria-label="Buscar por concepto"
                placeholder="Buscar por concepto..."
                className="pl-9"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <Input
              aria-label="Filtrar por mes"
              type="month"
              className="w-44"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setPage(1);
              }}
            />

            <select
              aria-label="Filtrar por categoría"
              className={SELECT_CLASS_NAME}
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas las categorías</option>
              {(categoriesQuery.data ?? []).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por etiqueta"
              className={SELECT_CLASS_NAME}
              value={tagId}
              onChange={(e) => {
                setTagId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas las etiquetas</option>
              {(tagsQuery.data ?? []).map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por moneda"
              className={SELECT_CLASS_NAME}
              value={currencyFilter}
              onChange={(e) => {
                setCurrencyFilter(e.target.value as "ARS" | "USD" | "");
                setPage(1);
              }}
            >
              <option value="">Todas las monedas</option>
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>

            <select
              aria-label="Filtrar por medio de pago"
              className={SELECT_CLASS_NAME}
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value as PaymentMethod | "");
                setPage(1);
              }}
            >
              <option value="">Todos los medios</option>
              <option value="debit">{PAYMENT_METHOD_LABELS.debit}</option>
              <option value="cash">{PAYMENT_METHOD_LABELS.cash}</option>
              <option value="transfer_wallet">{PAYMENT_METHOD_LABELS.transfer_wallet}</option>
              <option value="credit_card">{PAYMENT_METHOD_LABELS.credit_card}</option>
            </select>

            {(cardsQuery.data ?? []).length > 0 ? (
              <select
                aria-label="Filtrar por tarjeta"
                className={SELECT_CLASS_NAME}
                value={cardId}
                onChange={(e) => {
                  setCardId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Todas las tarjetas</option>
                {(cardsQuery.data ?? []).map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name}
                  </option>
                ))}
              </select>
            ) : null}

            <select
              aria-label="Filtrar por tipo de movimiento"
              className={SELECT_CLASS_NAME}
              value={entryTypeFilter}
              onChange={(e) => {
                setEntryTypeFilter(e.target.value as "expense" | "refund" | "");
                setPage(1);
              }}
            >
              <option value="">Gastos y reintegros</option>
              <option value="expense">Solo gastos</option>
              <option value="refund">Solo reintegros</option>
            </select>

            {hasActiveFilters ? (
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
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
              <Button variant="outline" size="sm" onClick={openNewForm}>
                <Plus data-icon="inline-start" />
                Registrar primer gasto
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="hidden grid-cols-[100px_1fr_140px_150px_130px_110px_120px] gap-3 border-b border-border px-3 pb-2 text-xs font-medium text-muted-foreground lg:grid">
                <span>Fecha</span>
                <span>Concepto</span>
                <span>Categoría</span>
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
                          disabled: repeatMutation.isPending,
                        },
                        {
                          label: "Editar",
                          icon: <Pencil className="size-4" />,
                          onClick: () => openEditForm(expense),
                        },
                        {
                          label: "Borrar",
                          icon: <Trash2 className="size-4" />,
                          variant: "destructive",
                          onClick: () => void handleDelete(expense),
                          disabled: deleteMutation.isPending,
                        },
                      ]}
                    >
                      <div className="grid items-center gap-3 rounded-lg border border-border/70 bg-card px-3 py-3 text-sm lg:grid-cols-[100px_1fr_140px_150px_130px_110px_120px]">
                        <span className="font-mono whitespace-nowrap text-xs text-muted-foreground tabular-nums lg:text-sm">
                          {formatDateAr(expense.expense_date)}
                        </span>

                        <div className="flex min-w-0 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-medium">{expense.concept}</span>
                            {expense.entry_type === "refund" ? (
                              <Badge variant="success" className="px-2 py-0 text-xs">
                                {ENTRY_TYPE_LABELS.refund}
                              </Badge>
                            ) : null}
                          </div>
                          {expense.tags.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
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
                          ) : null}
                        </div>

                        <div className="whitespace-nowrap">
                          {expense.category ? (
                            <Badge className={getColorBadgeClass(expense.category.color_token)}>
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  getColorDotClass(expense.category.color_token),
                                )}
                              />
                              {expense.category.name}
                              {expense.category.is_deleted ? " (eliminada)" : ""}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Sin categoría</span>
                          )}
                        </div>

                        <span className="truncate text-muted-foreground">
                          {PAYMENT_METHOD_LABELS[expense.payment_method] ?? expense.payment_method}
                        </span>

                        <div
                          className={cn(
                            "font-mono font-medium whitespace-nowrap tabular-nums lg:text-right",
                            expense.entry_type === "refund" && "text-success",
                          )}
                        >
                          {expense.currency === "USD" ? (
                            <div className="flex flex-col lg:items-end">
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

                        <div className="whitespace-nowrap">
                          <Badge variant="outline">
                            {EXPENSE_STATUS_LABELS[expense.status] ?? expense.status}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-1 lg:justify-end">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Repetir ${expense.concept}`}
                            title="Repetir gasto con fecha de hoy"
                            disabled={repeatMutation.isPending}
                            onClick={() => handleRepeat(expense)}
                          >
                            <Copy />
                          </Button>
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
