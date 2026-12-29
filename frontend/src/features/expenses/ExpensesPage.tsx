import { useState } from "react";
import {
  AlertCircle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";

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
import { Input } from "@/components/ui/input";
import {
  EXPENSE_STATUS_LABELS,
  getColorBadgeClass,
  getColorDotClass,
  PAYMENT_METHOD_LABELS,
} from "@/config/tokens";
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
  const [categoryId, setCategoryId] = useState("");
  const [tagId, setTagId] = useState("");
  const [currencyFilter, setCurrencyFilter] = useState<"ARS" | "USD" | "">("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [monthFilter, setMonthFilter] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<ExpenseTemplate | null>(null);

  const [year, month] = monthFilter
    ? monthFilter.split("-").map((v) => Number(v))
    : [undefined, undefined];

  const categoriesQuery = useCategories();
  const tagsQuery = useTags();
  const templatesQuery = useExpenseTemplates();
  const expensesQuery = useExpenses({
    page,
    pageSize: 10,
    search: search.trim() || undefined,
    categoryId: categoryId || undefined,
    tagId: tagId || undefined,
    currency: currencyFilter,
    paymentMethod,
    year,
    month,
  });

  const deleteMutation = useDeleteExpenseMutation();
  const repeatMutation = useRepeatExpenseMutation();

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

  const actionError = deleteMutation.error?.message ?? repeatMutation.error?.message;
  const items = expensesQuery.data?.items ?? [];
  const total = expensesQuery.data?.total ?? 0;
  const totalPages = expensesQuery.data?.total_pages ?? 0;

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
            onClick={() => {
              setShowTemplates((prev) => !prev);
              setShowForm(false);
            }}
          >
            <Bookmark data-icon="inline-start" />
            Plantillas
          </Button>
          <Button onClick={openNewForm}>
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

      {showTemplates ? (
        <TemplatesPanel
          templates={templatesQuery.data ?? []}
          categories={categoriesQuery.data ?? []}
          onUseTemplate={handleUseTemplate}
          onClose={() => setShowTemplates(false)}
        />
      ) : null}

      {showForm ? (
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
          </div>

          {expensesQuery.isPending ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Cargando gastos...</p>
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
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                    <th className="py-3 pr-4">Fecha</th>
                    <th className="py-3 pr-4">Concepto</th>
                    <th className="py-3 pr-4">Categoría</th>
                    <th className="py-3 pr-4">Medio</th>
                    <th className="py-3 pr-4 text-right">Total</th>
                    <th className="py-3 pr-4">Estado</th>
                    <th className="py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((expense) => (
                    <tr
                      key={expense.id}
                      className="border-b border-border/60 last:border-none"
                    >
                      <td className="py-3 pr-4 whitespace-nowrap text-muted-foreground">
                        {formatDateAr(expense.expense_date)}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-col gap-1">
                          <span className="font-medium">{expense.concept}</span>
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
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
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
                          <span className="text-muted-foreground">Sin categoría</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-muted-foreground">
                        {PAYMENT_METHOD_LABELS[expense.payment_method] ?? expense.payment_method}
                      </td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap font-medium">
                        {expense.currency === "USD" ? (
                          <div className="flex flex-col items-end">
                            <span>{formatUsd(expense.amount)}</span>
                            <span className="text-xs font-normal text-muted-foreground">
                              {formatArs(expense.total_ars)}
                            </span>
                          </div>
                        ) : (
                          formatArs(expense.total_ars)
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Badge variant="outline">
                          {EXPENSE_STATUS_LABELS[expense.status] ?? expense.status}
                        </Badge>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Repetir ${expense.concept}`}
                            title="Repetir gasto con fecha de hoy"
                            disabled={repeatMutation.isPending}
                            onClick={() => repeatMutation.mutate(expense.id)}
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
                            onClick={() => deleteMutation.mutate(expense.id)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
    </div>
  );
}
