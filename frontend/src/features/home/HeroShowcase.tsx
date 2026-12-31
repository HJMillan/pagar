import { useState } from "react";
import { CalendarClock, Globe, ShieldCheck } from "lucide-react";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type SettlementMode = "own_usd" | "ars_card";

interface TaxLineItem {
  label: string;
  rate: string;
  amount: string;
  dotClass: string;
}

interface ScenarioPreset {
  id: SettlementMode;
  tabLabel: string;
  settlementSubtitle: string;
  capitalLabel: string;
  capitalValue: string;
  taxesValue: string;
  totalValue: string;
  lines: TaxLineItem[];
  segments: { label: string; widthClass: string; barClass: string }[];
}

const SCENARIOS: Record<SettlementMode, ScenarioPreset> = {
  own_usd: {
    id: "own_usd",
    tabLabel: "Dólares propios",
    settlementSubtitle: "Sin percepción RG 5617 (30%)",
    capitalLabel: "Capital real (USD)",
    capitalValue: "USD 100,00",
    taxesValue: "$ 23.000,00",
    totalValue: "$ 123.000,00",
    lines: [
      {
        label: "IVA Servicios Digitales",
        rate: "21,00%",
        amount: "$ 21.000,00",
        dotClass: "bg-category-1",
      },
      {
        label: "IIBB CABA (editable)",
        rate: "2,00%",
        amount: "$ 2.000,00",
        dotClass: "bg-category-3",
      },
    ],
    segments: [
      { label: "Base", widthClass: "w-[81%]", barClass: "bg-category-2" },
      { label: "IVA", widthClass: "w-[17%]", barClass: "bg-category-1" },
      { label: "IIBB", widthClass: "w-[2%]", barClass: "bg-category-3" },
    ],
  },
  ars_card: {
    id: "ars_card",
    tabLabel: "Dólar tarjeta",
    settlementSubtitle: "Liquidado en ARS con RG 5617",
    capitalLabel: "Capital base (ARS)",
    capitalValue: "$ 100.000,00",
    taxesValue: "$ 53.000,00",
    totalValue: "$ 153.000,00",
    lines: [
      {
        label: "Percepción Ganancias (RG 5617)",
        rate: "30,00%",
        amount: "$ 30.000,00",
        dotClass: "bg-category-4",
      },
      {
        label: "IVA Servicios Digitales",
        rate: "21,00%",
        amount: "$ 21.000,00",
        dotClass: "bg-category-1",
      },
      {
        label: "IIBB CABA (editable)",
        rate: "2,00%",
        amount: "$ 2.000,00",
        dotClass: "bg-category-3",
      },
    ],
    segments: [
      { label: "Base", widthClass: "w-[65%]", barClass: "bg-category-2" },
      { label: "RG 5617", widthClass: "w-[20%]", barClass: "bg-category-4" },
      { label: "IVA", widthClass: "w-[14%]", barClass: "bg-category-1" },
      { label: "IIBB", widthClass: "w-[1%]", barClass: "bg-category-3" },
    ],
  },
};

export function HeroShowcase() {
  const [mode, setMode] = useState<SettlementMode>("own_usd");
  const [hasSwitched, setHasSwitched] = useState(false);
  const scenario = SCENARIOS[mode];

  return (
    <div
      data-hero-showcase
      className="home-card-sheen relative w-full overflow-hidden rounded-2xl border border-border/80 bg-card/85 backdrop-blur-xl"
    >
      {/* Window chrome */}
      <div className="flex items-center justify-between border-b border-border/70 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="ml-2 text-xs font-medium text-muted-foreground">
            pag.ar · Vista previa fiscal
          </span>
        </div>
        <Badge variant="outline" className="gap-1.5 text-xs font-normal">
          <CalendarClock className="size-3" />
          BNA Billete Venta
        </Badge>
      </div>

      {/* Body */}
      <div className="flex flex-col gap-5 p-5 sm:p-6">
        {/* Consumption summary row */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary">
              <Globe className="size-5 text-category-1" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold">Steam · Servicio digital</span>
              <span className="text-xs text-muted-foreground">
                {scenario.settlementSubtitle}
              </span>
            </div>
          </div>
          <div className="flex flex-col items-end">
            <span className="font-mono text-base font-semibold tabular-nums-ar">
              USD 100,00
            </span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums-ar">
              Base $ 1.000,0000
            </span>
          </div>
        </div>

        {/* Settlement switch */}
        <div
          role="tablist"
          aria-label="Modo de liquidación del ejemplo"
          className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-background/70 p-1"
        >
          {(["own_usd", "ars_card"] as const).map((id) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setHasSwitched(true);
                  setMode(id);
                }}
                className={cn(
                  "rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:text-sm",
                  active
                    ? "bg-secondary text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {SCENARIOS[id].tabLabel}
              </button>
            );
          })}
        </div>

        {/* Tax lines breakdown */}
        <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-background/45 p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Impuestos sobre base sin 30%</span>
            <span className="font-mono tabular-nums-ar">BASE_AMOUNT</span>
          </div>
          <div className="flex flex-col gap-2">
            {scenario.lines.map((line) => (
              <div
                key={line.label}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="flex items-center gap-2 text-foreground/90">
                  <span className={cn("size-2 shrink-0 rounded-full", line.dotClass)} />
                  <span className="truncate">{line.label}</span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums-ar">
                    {line.rate}
                  </span>
                </span>
                <NumberOdometer
                  value={line.amount}
                  className="font-mono text-sm font-medium whitespace-nowrap"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Composition bar */}
        <div className="flex flex-col gap-2">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary">
            {scenario.segments.map((segment) => (
              <div
                key={segment.label}
                className={cn("h-full transition-all duration-300", segment.widthClass, segment.barClass)}
                title={segment.label}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {scenario.segments.map((segment) => (
              <span key={segment.label} className="inline-flex items-center gap-1.5">
                <span className={cn("size-2 rounded-full", segment.barClass)} />
                {segment.label}
              </span>
            ))}
          </div>
        </div>

        {/* Real cashflow summary */}
        <div className="grid grid-cols-3 gap-2 border-t border-border/70 pt-4">
          <div className="flex flex-col gap-0.5 rounded-lg bg-secondary/45 px-3 py-2.5">
            <span className="text-xs text-muted-foreground">{scenario.capitalLabel}</span>
            <NumberOdometer
              value={scenario.capitalValue}
              className="font-mono text-xs font-semibold sm:text-sm"
            />
          </div>
          <div className="flex flex-col gap-0.5 rounded-lg bg-secondary/45 px-3 py-2.5">
            <span className="text-xs text-muted-foreground">Impuestos ARS</span>
            <NumberOdometer
              value={scenario.taxesValue}
              className="font-mono text-xs font-semibold sm:text-sm"
            />
          </div>
          <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-surface-elevated px-3 py-2.5">
            <span className="text-xs text-muted-foreground">Total equiv.</span>
            <NumberOdometer
              value={scenario.totalValue}
              className="font-mono text-xs font-semibold text-foreground sm:text-sm"
            />
          </div>
        </div>

        {/* Backend invariant footnote */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-success" />
            Ejemplo ilustrativo · cálculo real 100% en backend con Decimal
          </span>
          <span className="inline-flex items-center gap-1.5 text-foreground/80">
            <CheckmarkDraw
              key={mode}
              size={14}
              delay={hasSwitched ? 0 : 0.65}
              className="text-success"
            />
            Sin doble cómputo
          </span>
        </div>
      </div>
    </div>
  );
}
