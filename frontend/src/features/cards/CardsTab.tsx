import { useState } from "react";
import { CreditCard as CreditCardIcon, Plus, Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";

import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
import { DepthCarousel } from "@/components/motion/DepthCarousel";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import {
  COLOR_TOKEN_OPTIONS,
  getColorBadgeClass,
  getColorDotClass,
} from "@/config/tokens";
import {
  type CreditCard,
  useCards,
  useCreateCardMutation,
  useDeleteCardMutation,
} from "@/features/cards/useCards";
import { cn } from "@/lib/utils";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function CardPreviewVisual({ card }: { card: CreditCard }) {
  return (
    <Card className="border-border/80 bg-surface-elevated">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-secondary">
            <CreditCardIcon className="size-5 text-foreground" />
          </div>
          <div className="flex flex-col">
            <CardTitle className="text-base">{card.name}</CardTitle>
            <CardDescription>Tarjeta de crédito</CardDescription>
          </div>
        </div>
        <Badge className={getColorBadgeClass(card.color_token)}>
          <span className={cn("size-2 rounded-full", getColorDotClass(card.color_token))} />
          Activa
        </Badge>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-lg border border-border/70 bg-background/50 p-3">
          <span className="text-muted-foreground">Día de cierre</span>
          <p className="font-mono text-base font-semibold">Día {card.closing_day}</p>
        </div>
        <div className="rounded-lg border border-border/70 bg-background/50 p-3">
          <span className="text-muted-foreground">Día de vencimiento</span>
          <p className="font-mono text-base font-semibold">Día {card.due_day}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function CardsTab() {
  const cardsQuery = useCards();
  const createMutation = useCreateCardMutation();
  const deleteMutation = useDeleteCardMutation();
  const { confirm, confirmDialog } = useConfirm();

  const [name, setName] = useState("");
  const [closingDay, setClosingDay] = useState("24");
  const [dueDay, setDueDay] = useState("5");
  const [colorToken, setColorToken] = useState("card-neutral");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const parsedClosing = Number(closingDay);
    const parsedDue = Number(dueDay);
    if (!trimmedName || trimmedName.length > 80) {
      toast.error("El nombre debe tener entre 1 y 80 caracteres.");
      return;
    }
    if (
      !Number.isInteger(parsedClosing) ||
      parsedClosing < 1 ||
      parsedClosing > 31 ||
      !Number.isInteger(parsedDue) ||
      parsedDue < 1 ||
      parsedDue > 31
    ) {
      toast.error("Los días de cierre y vencimiento deben ser enteros entre 1 y 31.");
      return;
    }
    try {
      const created = await createMutation.mutateAsync({
        name: trimmedName,
        closing_day: parsedClosing,
        due_day: parsedDue,
        color_token: colorToken,
      });
      setName("");
      toast.success(`Tarjeta «${created.name}» agregada.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo crear la tarjeta.");
    }
  };

  const handleDelete = async (card: CreditCard) => {
    const accepted = await confirm({
      title: `¿Eliminar la tarjeta «${card.name}»?`,
      description: "No vas a poder usarla en gastos nuevos. Los movimientos ya cargados se conservan.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    deleteMutation.mutate(card.id, {
      onSuccess: () => toast.success(`Tarjeta «${card.name}» eliminada.`),
      onError: (err) => toast.error(err.message),
    });
  };

  const cards = cardsQuery.data ?? [];

  return (
    <div className="flex flex-col gap-6">
      {cards.length >= 2 ? (
        <DepthCarousel
          ariaLabel="Mis tarjetas"
          items={cards.map((card) => ({
            id: card.id,
            label: card.name,
            content: <CardPreviewVisual card={card} />,
          }))}
        />
      ) : null}

      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Nueva tarjeta</CardTitle>
          <CardDescription>
            Definí el día de cierre y vencimiento habitual para asignar resúmenes automáticamente.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="card-name">Nombre</Label>
              <Input
                id="card-name"
                placeholder="Ej. Visa Galicia"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-closing-day">Día cierre</Label>
              <Input
                id="card-closing-day"
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-due-day">Día vencimiento</Label>
              <Input
                id="card-due-day"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="card-color">Color</Label>
              <select
                id="card-color"
                className={SELECT_CLASS_NAME}
                value={colorToken}
                onChange={(e) => setColorToken(e.target.value)}
              >
                {COLOR_TOKEN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end sm:col-span-2">
              <Button type="submit" disabled={createMutation.isPending}>
                <Plus data-icon="inline-start" />
                {createMutation.isPending ? "Guardando..." : "Agregar tarjeta"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Tarjetas registradas</CardTitle>
          <CardDescription>
            Al eliminar una tarjeta se oculta en nuevas compras pero conserva su historial.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {cardsQuery.isPending ? (
            <PageSectionSkeleton rows={3} label="Cargando tarjetas..." />
          ) : cards.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no registraste tarjetas.</p>
          ) : (
            <div className="flex flex-col gap-2">
              <AnimatePresence initial={false}>
                {cards.map((card) => (
                  <DeleteCollapseItem key={card.id}>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Badge className={getColorBadgeClass(card.color_token)}>
                          <span
                            className={cn("size-2 rounded-full", getColorDotClass(card.color_token))}
                          />
                          {card.name}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          Cierre día {card.closing_day} · Vence día {card.due_day}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Eliminar tarjeta ${card.name}`}
                        disabled={deleteMutation.isPending}
                        onClick={() => void handleDelete(card)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </DeleteCollapseItem>
                ))}
              </AnimatePresence>
            </div>
          )}
        </CardContent>
      </Card>
      {confirmDialog}
    </div>
  );
}
