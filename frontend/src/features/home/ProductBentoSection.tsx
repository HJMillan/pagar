import { useState } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  CreditCard,
  FileSpreadsheet,
  Lock,
  MapPin,
  Repeat,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

type ViewMode = "accrual" | "cash";

const LEGAL_MATRIX_ROWS = [
  {
    origin: "USD local",
    ownUsd: "Solo capital",
    arsCard: "Solo capital",
    badgeClass: "bg-category-6/15 text-category-6 border-transparent",
  },
  {
    origin: "Bienes y viajes",
    ownUsd: "Solo capital",
    arsCard: "RG 5617 (30%)",
    badgeClass: "bg-category-3/15 text-category-3 border-transparent",
  },
  {
    origin: "Servicio digital",
    ownUsd: "IVA + IIBB",
    arsCard: "30% + IVA + IIBB",
    badgeClass: "bg-category-1/15 text-category-1 border-transparent",
  },
  {
    origin: "Exento legal",
    ownUsd: "0% impuestos",
    arsCard: "0% impuestos",
    badgeClass: "bg-category-2/15 text-category-2 border-transparent",
  },
] as const;

const PROVINCE_SAMPLES = [
  { code: "AR-C", label: "CABA", rate: "2,00%" },
  { code: "AR-S", label: "Santa Fe", rate: "3,00%" },
  { code: "AR-R", label: "Río Negro", rate: "5,00%" },
  { code: "AR-H", label: "Chaco", rate: "5,50%" },
] as const;

const VIEW_MODE_DATA: Record<
  ViewMode,
  {
    label: string;
    description: string;
    bars: { month: string; heightClass: string; colorClass: string; note: string }[];
  }
> = {
  accrual: {
    label: "Devengado",
    description:
      "Imputa cada gasto y cada cuota en su mes de compra o período de resumen, aunque se pague después.",
    bars: [
      { month: "Oct", heightClass: "h-14", colorClass: "bg-category-1/70", note: "Cuota 3/6" },
      { month: "Nov", heightClass: "h-16", colorClass: "bg-category-1/80", note: "Cuota 4/6" },
      { month: "Dic", heightClass: "h-24", colorClass: "bg-category-1", note: "Cuota 5/6" },
      { month: "Ene", heightClass: "h-12", colorClass: "bg-secondary", note: "Proy." },
    ],
  },
  cash: {
    label: "Caja",
    description:
      "Muestra el impacto en el mes de vencimiento real del resumen, cuando el dinero sale de tu cuenta.",
    bars: [
      { month: "Oct", heightClass: "h-10", colorClass: "bg-secondary", note: "Pago sep." },
      { month: "Nov", heightClass: "h-18", colorClass: "bg-category-2/75", note: "Pago oct." },
      { month: "Dic", heightClass: "h-14", colorClass: "bg-category-2/85", note: "Pago nov." },
      { month: "Ene", heightClass: "h-24", colorClass: "bg-category-2", note: "Pago dic." },
    ],
  },
};

export function ProductBentoSection() {
  const [viewMode, setViewMode] = useState<ViewMode>("accrual");
  const currentView = VIEW_MODE_DATA[viewMode];

  return (
    <section
      id="funcionalidades"
      aria-label="Funcionalidades principales"
      className="flex flex-col gap-10"
    >
      <div data-scroll-reveal className="flex max-w-2xl flex-col gap-3">
        <Badge variant="outline" className="w-fit">
          Hecho para la realidad argentina
        </Badge>
        <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
          Todo lo que una planilla rompe cuando aparece el dólar.
        </h2>
        <p className="text-sm text-muted-foreground md:text-base">
          Cada módulo resuelve un problema concreto: impuestos diferenciados por origen legal,
          cotizaciones históricas del BNA, cuotas ya empezadas y flujo real de caja.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Matrix card (7 cols) */}
        <Card
          id="calculo-usd"
          data-scroll-reveal
          className="home-card-sheen scroll-mt-24 border-border/80 bg-card/85 lg:col-span-7"
        >
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary">
                  <ArrowLeftRight className="size-4 text-category-1" />
                </span>
                <CardTitle>Matriz legal USD &amp; BNA histórico</CardTitle>
              </div>
              <CardDescription>
                Cotización base sin impuestos, billete o divisa. En feriados o fines de semana usa
                automáticamente la última pizarra hábil.
              </CardDescription>
            </div>
            <Badge variant="outline" className="gap-1.5 text-xs">
              <CalendarClock className="size-3" />
              Última hábil
            </Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <div className="grid grid-cols-3 border-b border-border/70 pb-2 text-xs font-medium text-muted-foreground">
              <span>Origen legal</span>
              <span>Dólares propios</span>
              <span className="text-right">Dólar tarjeta</span>
            </div>
            {LEGAL_MATRIX_ROWS.map((row) => (
              <div
                key={row.origin}
                className="grid grid-cols-3 items-center gap-2 rounded-lg border border-border/50 bg-background/40 px-3 py-2.5 text-xs sm:text-sm"
              >
                <span className="font-medium">{row.origin}</span>
                <span className="text-muted-foreground">{row.ownUsd}</span>
                <span className="flex justify-end">
                  <Badge className={cn("font-normal", row.badgeClass)}>{row.arsCard}</Badge>
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Cards & Installments (5 cols) */}
        <Card
          id="cuotas"
          data-scroll-reveal
          className="home-card-sheen scroll-mt-24 border-border/80 bg-card/85 lg:col-span-5"
        >
          <CardHeader className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary">
                <CreditCard className="size-4 text-category-5" />
              </span>
              <CardTitle>Tarjetas y cuotas en curso</CardTitle>
            </div>
            <CardDescription>
              Cargá compras nuevas o ya empezadas (como 5/12) con cierre real, ajuste de centavos
              en la última cuota y confirmación USD por resumen.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-background/55 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold">Notebook · Plan activo</span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums-ar">
                    Cierre 24/12/2026 · Vence 05/01/2027
                  </span>
                </div>
                <Badge variant="secondary" className="font-mono tabular-nums-ar">
                  5 / 12
                </Badge>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div className="h-full w-[42%] rounded-full bg-category-1" />
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Cuotas 1 a 4 previas omitidas</span>
                <span className="font-mono text-foreground tabular-nums-ar">
                  $ 100.000,00 / mes
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-xs">
                Confirmar resumen USD
              </Badge>
              <Badge variant="outline" className="text-xs">
                Bloqueo al pagar
              </Badge>
              <Badge variant="outline" className="text-xs">
                Anular pendientes
              </Badge>
            </div>
          </CardContent>
        </Card>

        {/* Accrual vs Cash interactive card (5 cols) */}
        <Card
          id="devengado-caja"
          data-scroll-reveal
          className="home-card-sheen scroll-mt-24 border-border/80 bg-card/85 lg:col-span-5"
        >
          <CardHeader className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary">
                <BarChart3 className="size-4 text-category-2" />
              </span>
              <CardTitle>Devengado vs. Caja</CardTitle>
            </div>
            <div
              role="tablist"
              aria-label="Comparar vista devengado o caja"
              className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-background/70 p-1"
            >
              {(["accrual", "cash"] as const).map((id) => {
                const active = viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setViewMode(id)}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "bg-secondary text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {VIEW_MODE_DATA[id].label}
                  </button>
                );
              })}
            </div>
            <CardDescription>{currentView.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid h-36 grid-cols-4 items-end gap-3 rounded-xl border border-border/60 bg-background/45 px-4 pb-3 pt-4">
              {currentView.bars.map((bar) => (
                <div key={bar.month} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <span className="text-xs text-muted-foreground">{bar.note}</span>
                  <div
                    className={cn(
                      "w-full rounded-t-md transition-all duration-300",
                      bar.heightClass,
                      bar.colorClass,
                    )}
                  />
                  <span className="font-mono text-xs font-medium">{bar.month}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Provinces + Immutable Snapshot (4 cols) */}
        <Card
          data-scroll-reveal
          className="home-card-sheen border-border/80 bg-card/85 lg:col-span-4"
        >
          <CardHeader className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary">
                <MapPin className="size-4 text-category-3" />
              </span>
              <CardTitle>24 provincias configurables</CardTitle>
            </div>
            <CardDescription>
              Cada usuario edita sus propias alícuotas. Cambiar una regla nunca modifica gastos ya
              guardados.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              {PROVINCE_SAMPLES.map((province) => (
                <div
                  key={province.code}
                  className="flex items-center justify-between rounded-lg border border-border/60 bg-background/45 px-3 py-2 text-xs"
                >
                  <span className="font-medium">{province.label}</span>
                  <span className="font-mono text-muted-foreground tabular-nums-ar">
                    {province.rate}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Lock className="size-3.5 shrink-0 text-success" />
              <span>Snapshot histórico inmutable en cada registro.</span>
            </div>
          </CardContent>
        </Card>

        {/* Quick entry + CSV (3 cols) */}
        <Card
          data-scroll-reveal
          className="home-card-sheen border-border/80 bg-card/85 lg:col-span-3"
        >
          <CardHeader className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary">
                <FileSpreadsheet className="size-4 text-category-7" />
              </span>
              <CardTitle>Carga veloz</CardTitle>
            </div>
            <CardDescription>
              Plantillas reutilizables, repetición en un clic e importación CSV todo-o-nada.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 text-xs">
            <div className="flex items-center gap-2.5 rounded-lg border border-border/60 bg-background/45 px-3 py-2.5">
              <Repeat className="size-4 shrink-0 text-category-6" />
              <span>Repetir gasto con fecha y BNA de hoy</span>
            </div>
            <div className="flex items-center gap-2.5 rounded-lg border border-border/60 bg-background/45 px-3 py-2.5">
              <FileSpreadsheet className="size-4 shrink-0 text-category-7" />
              <span>Validación CSV por fila con rollback total</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
