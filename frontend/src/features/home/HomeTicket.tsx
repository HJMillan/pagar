import { type ReactNode, useState } from "react";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { TabList } from "@/components/ui/tabs";
import { VIEW_MODE_TABS } from "@/config/tokens";
import { TICKET_CUT, TicketHeading, TicketLine, TicketRow } from "@/features/home/TicketParts";
import { cn } from "@/lib/utils";

type SettlementMode = "own_usd" | "ars_card";
type ViewMode = "accrual" | "cash";

const SETTLEMENT_TABS = [
  { id: "own_usd", label: "Dólares propios" },
  { id: "ars_card", label: "Dólar tarjeta" },
] as const;

/** Illustrative figures for USD 100,00 at $ 1.000,00 in CABA. */
const SETTLEMENTS: Record<
  SettlementMode,
  { name: string; perception: string; taxes: string; total: string }
> = {
  own_usd: {
    name: "dólares propios",
    perception: "no aplica",
    taxes: "$ 23.000,00",
    total: "$ 123.000,00",
  },
  ars_card: {
    name: "dólar tarjeta",
    perception: "$ 30.000,00",
    taxes: "$ 53.000,00",
    total: "$ 153.000,00",
  },
};

const ORIGINS: { name: string; taxes: Record<SettlementMode, string> }[] = [
  { name: "USD local", taxes: { own_usd: "ninguno", ars_card: "ninguno" } },
  { name: "Bienes y viajes", taxes: { own_usd: "ninguno", ars_card: "30%" } },
  { name: "Servicio digital", taxes: { own_usd: "IVA + IIBB", ars_card: "30% + IVA + IIBB" } },
  { name: "Juegos", taxes: { own_usd: "IVA + IIBB", ars_card: "IVA + IIBB" } },
  { name: "Exento legal", taxes: { own_usd: "ninguno", ars_card: "ninguno" } },
];

const PROVINCES = [
  { name: "CABA", rate: "2,00%" },
  { name: "Santa Fe", rate: "3,00%" },
  { name: "Río Negro", rate: "5,00%" },
  { name: "Chaco", rate: "5,50%" },
] as const;

const INSTALLMENTS = Array.from({ length: 12 }, (_, index) => index + 1);
const CURRENT_INSTALLMENT = 5;

const VIEW_MODES: Record<
  ViewMode,
  { description: string; months: { month: string; note: string; width: string }[] }
> = {
  accrual: {
    description:
      "Imputa cada gasto y cada cuota en su mes de compra o período de resumen, aunque se pague después.",
    months: [
      { month: "Oct", note: "Cuota 3/6", width: "w-7/12" },
      { month: "Nov", note: "Cuota 4/6", width: "w-8/12" },
      { month: "Dic", note: "Cuota 5/6", width: "w-full" },
      { month: "Ene", note: "Cuota 6/6", width: "w-6/12" },
    ],
  },
  cash: {
    description:
      "Muestra el impacto en el mes de vencimiento real del resumen, cuando el dinero sale de tu cuenta.",
    months: [
      { month: "Oct", note: "Pago sep.", width: "w-5/12" },
      { month: "Nov", note: "Pago oct.", width: "w-7/12" },
      { month: "Dic", note: "Pago nov.", width: "w-8/12" },
      { month: "Ene", note: "Pago dic.", width: "w-full" },
    ],
  },
};

const INCLUDED = [
  {
    title: "Presupuestos y balance",
    description: "Límites por mes y por categoría, con tus ingresos al lado.",
  },
  {
    title: "Vencimientos",
    description: "Tarjetas, suscripciones y recordatorios en una sola agenda.",
  },
  {
    title: "Plantillas y repetidos",
    description: "Lo de siempre se carga con un clic y la cotización de hoy.",
  },
  {
    title: "CSV, Excel y PDF",
    description: "Importás lo que ya tenías y exportás cuando quieras.",
  },
  {
    title: "Reintegros",
    description: "Quedan unidos al gasto que los originó.",
  },
] as const;

const TICKET_TAB = "rounded-none py-2.5 sm:text-[0.95rem]";
const TICKET_TABS =
  "gap-2 rounded-none border-0 bg-transparent p-0 font-display [&>[aria-selected=false]]:bg-secondary [&>[aria-selected=true]]:bg-mark [&>[aria-selected=true]]:text-mark-foreground [&>[aria-selected=true]]:shadow-none";

interface HomeTicketProps {
  actions: ReactNode;
  /** The first stretch finished printing, so its total can roll up. */
  totalReady: boolean;
}

export function HomeTicket({ actions, totalReady }: HomeTicketProps) {
  const [settlement, setSettlement] = useState<SettlementMode>("own_usd");
  const [viewMode, setViewMode] = useState<ViewMode>("accrual");
  const paid = SETTLEMENTS[settlement];
  const view = VIEW_MODES[viewMode];

  return (
    <div id="funcionalidades">
      <TicketRow
        first
        paper={
          <>
            <div className="text-center">
              <p className="text-xl font-bold">Suscripción digital</p>
              <p className="mt-1 text-muted-foreground">31/12/2026, CABA. Ejemplo</p>
            </div>
            <div className={cn(TICKET_CUT, "flex flex-col gap-2.5")}>
              <p className="font-bold">¿Cómo la pagaste?</p>
              <TabList
                variant="block"
                ariaLabel="Cómo pagaste la compra del ejemplo"
                items={SETTLEMENT_TABS}
                value={settlement}
                onValueChange={setSettlement}
                className={TICKET_TABS}
                tabClassName={TICKET_TAB}
              />
            </div>
            <div className={cn(TICKET_CUT, "flex flex-col gap-2.5")}>
              <TicketLine label="Consumo" value="USD 100,00" />
              <TicketLine label="Dólar BNA venta" value="$ 1.000,00" />
            </div>
            <div className={cn(TICKET_CUT, "flex flex-col gap-2.5")}>
              <TicketLine label="Capital en pesos" value="$ 100.000,00" />
              <TicketLine label="IVA 21%" value="$ 21.000,00" />
              <TicketLine label="IIBB CABA 2%" value="$ 2.000,00" />
              <TicketLine
                label="RG 5617 30%"
                value={paid.perception}
                struck={settlement === "own_usd"}
              />
              <TicketLine label="Impuestos" value={paid.taxes} strong rolling />
            </div>
            <div
              data-ticket-total
              className="flex flex-col gap-1 border-t-2 border-card-foreground pt-5"
            >
              <span className="font-bold">Total</span>
              <NumberOdometer
                value={paid.total}
                waiting={!totalReady}
                className="self-end text-[clamp(2rem,9vw,2.75rem)] leading-tight font-bold"
              />
              <span className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                <CheckmarkDraw key={settlement} size={16} className="text-success" />
                Cada impuesto, una sola vez
              </span>
            </div>
          </>
        }
      >
        <h1
          data-hero-reveal
          className="font-display text-[clamp(2.75rem,6.2vw,5rem)] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance"
        >
          Tus gastos en pesos y dólares, claros al centavo
        </h1>
        <p data-hero-reveal className="max-w-[29rem] text-lg text-muted-foreground lg:text-xl">
          Anotás el gasto y pag.ar te arma el ticket: la cotización del Banco Nación de ese día y
          cada impuesto en su renglón.
        </p>
        <div data-hero-reveal className="flex flex-wrap items-center gap-3 pt-2">
          {actions}
        </div>
      </TicketRow>

      <TicketRow
        id="calculo-usd"
        paper={
          <>
            <p className="font-bold">Impuestos con {paid.name}</p>
            <div className="flex flex-col gap-3">
              {ORIGINS.map((origin) => (
                <TicketLine key={origin.name} label={origin.name} value={origin.taxes[settlement]} />
              ))}
            </div>
            <div className={cn(TICKET_CUT, "flex flex-col gap-3")}>
              <p className="font-bold">IIBB por provincia</p>
              {PROVINCES.map((province) => (
                <TicketLine key={province.name} label={province.name} value={province.rate} />
              ))}
              <p className="text-muted-foreground">y 20 más, todas editables</p>
            </div>
          </>
        }
      >
        <TicketHeading>Cada compra lleva sus impuestos, no los de otra</TicketHeading>
        <p className="max-w-[29rem] text-muted-foreground">
          Elegís qué compraste y cómo lo pagaste. pag.ar pone los renglones que tocan, y vos podés
          sacar o corregir cualquiera.
        </p>
        <p className="max-w-[29rem] text-muted-foreground">
          Si mañana cambia una alícuota, lo que ya guardaste conserva la suya.
        </p>
      </TicketRow>

      <TicketRow
        id="cuotas"
        paper={
          <>
            <div>
              <TicketLine label="Notebook" value="12 x $ 100.000,00" strong />
              <p className="mt-1 text-muted-foreground">Vence 05/01/2027</p>
            </div>
            <div
              role="img"
              aria-label="Cuatro cuotas anteriores, la quinta es la de este mes y faltan siete"
              className="grid grid-cols-6 gap-2"
            >
              {INSTALLMENTS.map((installment) => (
                <span
                  key={installment}
                  className={cn(
                    "flex h-12 items-center justify-center border-2 border-perforation font-bold",
                    installment < CURRENT_INSTALLMENT && "text-muted-foreground line-through",
                    installment === CURRENT_INSTALLMENT && "border-mark bg-mark text-mark-foreground",
                  )}
                >
                  {installment}
                </span>
              ))}
            </div>
            <TicketLine label="Este mes" value="5 de 12" />
          </>
        }
      >
        <TicketHeading>¿Ya vas por la cuota&nbsp;5? Empezá desde ahí</TicketHeading>
        <p className="max-w-[29rem] text-muted-foreground">
          Cargás la compra como está hoy. Las cuotas que faltan aparecen solas en cada mes, con el
          vencimiento de tu tarjeta.
        </p>
      </TicketRow>

      <TicketRow
        id="devengado-caja"
        paper={
          <>
            <TabList
              variant="block"
              ariaLabel="Comparar vista devengado o caja"
              items={VIEW_MODE_TABS}
              value={viewMode}
              onValueChange={setViewMode}
              className={TICKET_TABS}
              tabClassName={TICKET_TAB}
            />
            <div className="flex flex-col gap-3">
              {view.months.map((item) => (
                <div
                  key={item.month}
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)_5.5rem] items-center gap-3"
                >
                  <span>{item.month}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-5 bg-primary transition-[width] duration-300 motion-reduce:transition-none",
                      item.width,
                    )}
                  />
                  <span className="text-right text-sm text-muted-foreground">{item.note}</span>
                </div>
              ))}
            </div>
          </>
        }
      >
        <TicketHeading>Cuánto gastaste no es lo mismo que cuándo lo pagás</TicketHeading>
        <p className="max-w-[29rem] text-muted-foreground">{view.description}</p>
      </TicketRow>

      <TicketRow
        last
        paper={
          <ul className="flex flex-col gap-4">
            {INCLUDED.map((item) => (
              <li key={item.title}>
                <p className="font-bold">{item.title}</p>
                <p className="text-muted-foreground">{item.description}</p>
              </li>
            ))}
          </ul>
        }
      >
        <TicketHeading>Y en el mismo ticket viene todo esto</TicketHeading>
        <p className="max-w-[29rem] text-muted-foreground">
          Todo trabaja sobre los mismos gastos, así que los cargás una sola vez.
        </p>
      </TicketRow>
    </div>
  );
}
