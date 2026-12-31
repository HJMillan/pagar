import { DepthCarousel, type DepthCarouselItem } from "@/components/motion/DepthCarousel";
import { TICKET_CUT, TicketLine } from "@/features/home/TicketParts";
import { cn } from "@/lib/utils";

interface ExampleTicket {
  id: string;
  title: string;
  date: string;
  lines: { label: string; value: string }[];
  total: string;
  note: string;
}

/** Illustrative figures with the dollar at $ 1.000,00. */
const EXAMPLES: ExampleTicket[] = [
  {
    id: "travel",
    title: "Hotel en Montevideo",
    date: "10/12/2026",
    lines: [
      { label: "USD 100,00", value: "$ 100.000,00" },
      { label: "RG 5617 30%", value: "$ 30.000,00" },
    ],
    total: "$ 130.000,00",
    note: "Bienes y viajes con dólar tarjeta",
  },
  {
    id: "weekend",
    title: "Compra de un sábado",
    date: "19/12/2026",
    lines: [
      { label: "USD 40,00", value: "$ 40.000,00" },
      { label: "Dólar del", value: "18/12/2026" },
    ],
    total: "$ 40.000,00",
    note: "Usa la cotización del último día hábil",
  },
  {
    id: "ars",
    title: "Supermercado",
    date: "28/12/2026",
    lines: [
      { label: "En pesos", value: "$ 48.200,00" },
      { label: "Impuestos USD", value: "ninguno" },
    ],
    total: "$ 48.200,00",
    note: "En pesos no se convierte nada",
  },
];

const SLIDES: DepthCarouselItem[] = EXAMPLES.map((ticket) => ({
  id: ticket.id,
  label: ticket.title,
  content: (
    <div className="mx-auto max-w-sm">
      <div className="flex flex-col gap-4 bg-card px-7 py-7 font-ticket text-[0.95rem] text-card-foreground tabular-nums-ar">
        <div className="text-center">
          <p className="text-lg font-bold">{ticket.title}</p>
          <p className="text-muted-foreground">{ticket.date}</p>
        </div>
        <div className={cn(TICKET_CUT, "flex flex-col gap-2")}>
          {ticket.lines.map((line) => (
            <TicketLine key={line.label} label={line.label} value={line.value} />
          ))}
        </div>
        <div className="border-t-2 border-card-foreground pt-4 text-lg">
          <TicketLine label="Total" value={ticket.total} strong />
        </div>
        <p className="text-sm text-muted-foreground">{ticket.note}</p>
      </div>
      <div aria-hidden="true" className="ticket-tear" />
    </div>
  ),
}));

export function ExampleTickets() {
  return <DepthCarousel items={SLIDES} ariaLabel="Tickets de ejemplo" />;
}
