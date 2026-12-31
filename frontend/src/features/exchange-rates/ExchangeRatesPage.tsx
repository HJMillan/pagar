import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { PageSectionSkeleton, Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { RATE_SOURCE_LABELS } from "@/config/tokens";
import { useCurrentUser } from "@/features/auth/useAuth";
import {
  type LatestExchangeRate,
  type QuoteKind,
  useCreateManualExchangeRateMutation,
  useExchangeRatesHistory,
  useLatestExchangeRate,
} from "@/features/exchange-rates/useExchangeRates";
import { formatDateAr, formatRateAr } from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const manualRateSchema = z.object({
  quote_kind: z.enum(["billete", "divisa"]),
  buy: z
    .string()
    .min(1, "Ingresá el valor compra.")
    .refine((val) => {
      const normalized = val.replace(",", ".");
      return /^\d+(\.\d{1,4})?$/.test(normalized) && Number(normalized) > 0;
    }, "Ingresá un valor positivo con hasta 4 decimales."),
  sell: z
    .string()
    .min(1, "Ingresá el valor venta.")
    .refine((val) => {
      const normalized = val.replace(",", ".");
      return /^\d+(\.\d{1,4})?$/.test(normalized) && Number(normalized) > 0;
    }, "Ingresá un valor positivo con hasta 4 decimales."),
  rate_date: z.string().min(10, "Elegí una fecha válida."),
});

type ManualRateFormValues = z.infer<typeof manualRateSchema>;

function getTodayIso(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

interface QuoteCardProps {
  title: string;
  description: string;
  data: LatestExchangeRate | null | undefined;
  isPending: boolean;
  isError: boolean;
  errorMessage?: string;
}

function QuoteCard({
  title,
  description,
  data,
  isPending,
  isError,
  errorMessage,
}: QuoteCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {data?.is_fallback_date ? (
          <Badge variant="outline">
            <CalendarClock className="mr-1 size-3.5" />
            Última hábil
          </Badge>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isPending ? (
          <div role="status" aria-busy="true" className="grid grid-cols-2 gap-4">
            <span className="sr-only">Cargando cotización...</span>
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-20 w-full rounded-lg" />
          </div>
        ) : isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage ?? "Error al cargar la cotización."}</AlertDescription>
          </Alert>
        ) : !data ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay cotización registrada para esta pizarra.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/30 p-3">
                <span className="text-xs text-muted-foreground">Compra</span>
                <NumberOdometer
                  value={formatRateAr(data.buy)}
                  className="text-xl font-semibold tracking-tight"
                />
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/30 p-3">
                <span className="text-xs text-muted-foreground">Venta</span>
                <NumberOdometer
                  value={formatRateAr(data.sell)}
                  className="text-xl font-semibold tracking-tight"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Fuente: {RATE_SOURCE_LABELS[data.source] ?? data.source}</span>
              <span>Fecha pizarra: {formatDateAr(data.rate_date)}</span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function ExchangeRatesPage() {
  const { data: user } = useCurrentUser();
  const isAdmin = user?.role === "admin";

  const [page, setPage] = useState(1);
  const [quoteKindFilter, setQuoteKindFilter] = useState<QuoteKind | "">("");

  const billeteQuery = useLatestExchangeRate("billete");
  const divisaQuery = useLatestExchangeRate("divisa");
  const historyQuery = useExchangeRatesHistory({
    page,
    pageSize: 10,
    quoteKind: quoteKindFilter,
  });
  const createManualMutation = useCreateManualExchangeRateMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ManualRateFormValues>({
    resolver: zodResolver(manualRateSchema),
    defaultValues: {
      quote_kind: "billete",
      buy: "",
      sell: "",
      rate_date: getTodayIso(),
    },
  });

  const onSubmitManual = async (values: ManualRateFormValues) => {
    try {
      await createManualMutation.mutateAsync({
        quote_kind: values.quote_kind,
        buy: values.buy.replace(",", "."),
        sell: values.sell.replace(",", "."),
        rate_date: values.rate_date,
      });
      reset({
        quote_kind: values.quote_kind,
        buy: "",
        sell: "",
        rate_date: values.rate_date,
      });
      toast.success("Cotización oficial guardada correctamente.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar la cotización.");
    }
  };

  const items = historyQuery.data?.items ?? [];
  const totalPages = historyQuery.data?.total_pages ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Cambio y cotizaciones BNA</h1>
        <p className="text-sm text-muted-foreground">
          Cotización base sin impuestos (RG 5617 se calcula aparte mediante reglas fiscales).
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <QuoteCard
          title="Dólar BNA Billete"
          description="Referencia minorista por defecto para gastos en USD."
          data={billeteQuery.data}
          isPending={billeteQuery.isPending}
          isError={billeteQuery.isError}
          errorMessage={billeteQuery.error?.message}
        />
        <QuoteCard
          title="Dólar BNA Divisa"
          description="Referencia mayorista / operaciones bancarias en divisa."
          data={divisaQuery.data}
          isPending={divisaQuery.isPending}
          isError={divisaQuery.isError}
          errorMessage={divisaQuery.error?.message}
        />
      </div>

      {isAdmin ? (
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle>Carga manual de cotización oficial</CardTitle>
            <CardDescription>
              Disponible solo para administradores. Se guarda con origen manual_admin y tiene
              prioridad sobre scrapers en la misma fecha.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleSubmit(onSubmitManual)} noValidate>
            <CardContent className="flex flex-col gap-4">
              {createManualMutation.isError ? (
                <Alert variant="destructive">
                  <AlertDescription className="flex items-center gap-2">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{createManualMutation.error.message}</span>
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="rate-quote-kind">Tipo</Label>
                  <select
                    id="rate-quote-kind"
                    className={SELECT_CLASS_NAME}
                    {...register("quote_kind")}
                  >
                    <option value="billete">Billete</option>
                    <option value="divisa">Divisa</option>
                  </select>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="rate-buy">Compra</Label>
                  <Input
                    id="rate-buy"
                    inputMode="decimal"
                    placeholder="980.0000"
                    aria-invalid={Boolean(errors.buy)}
                    {...register("buy")}
                  />
                  {errors.buy ? (
                    <p className="text-xs text-destructive">{errors.buy.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="rate-sell">Venta</Label>
                  <Input
                    id="rate-sell"
                    inputMode="decimal"
                    placeholder="1000.0000"
                    aria-invalid={Boolean(errors.sell)}
                    {...register("sell")}
                  />
                  {errors.sell ? (
                    <p className="text-xs text-destructive">{errors.sell.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="rate-date">Fecha</Label>
                  <Input
                    id="rate-date"
                    type="date"
                    aria-invalid={Boolean(errors.rate_date)}
                    {...register("rate_date")}
                  />
                  {errors.rate_date ? (
                    <p className="text-xs text-destructive">{errors.rate_date.message}</p>
                  ) : null}
                </div>
              </div>
            </CardContent>
            <CardFooter>
              <Button type="submit" disabled={createManualMutation.isPending}>
                <Plus data-icon="inline-start" />
                {createManualMutation.isPending ? "Guardando..." : "Guardar cotización"}
              </Button>
            </CardFooter>
          </form>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle>Historial de cotizaciones</CardTitle>
            <CardDescription>
              Registros almacenados por fecha hábil y fuente de origen.
            </CardDescription>
          </div>
          <select
            aria-label="Filtrar por tipo de cotización"
            className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={quoteKindFilter}
            onChange={(e) => {
              setQuoteKindFilter(e.target.value as QuoteKind | "");
              setPage(1);
            }}
          >
            <option value="">Todos los tipos</option>
            <option value="billete">Billete</option>
            <option value="divisa">Divisa</option>
          </select>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {historyQuery.isPending ? (
            <PageSectionSkeleton rows={4} label="Cargando historial..." />
          ) : historyQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{historyQuery.error.message}</AlertDescription>
            </Alert>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
              No hay cotizaciones registradas todavía.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                    <th className="py-3 pr-4">Fecha</th>
                    <th className="py-3 pr-4">Tipo</th>
                    <th className="py-3 pr-4 text-right">Compra</th>
                    <th className="py-3 pr-4 text-right">Venta</th>
                    <th className="py-3">Fuente</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} className="border-b border-border/60 last:border-none">
                      <td className="py-3 pr-4 whitespace-nowrap text-muted-foreground">
                        {formatDateAr(item.rate_date)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap capitalize">{item.quote_kind}</td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap font-medium">
                        {formatRateAr(item.buy)}
                      </td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap font-medium">
                        {formatRateAr(item.sell)}
                      </td>
                      <td className="py-3 whitespace-nowrap">
                        <Badge variant="outline">
                          {RATE_SOURCE_LABELS[item.source] ?? item.source}
                        </Badge>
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
