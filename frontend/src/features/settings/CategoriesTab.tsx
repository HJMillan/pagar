import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Plus, Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";

import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import {
  COLOR_TOKEN_OPTIONS,
  getColorBadgeClass,
  getColorDotClass,
} from "@/config/tokens";
import { EXPENSE_QUERY_KEYS, useCategories } from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import { apiClient, extractApiErrorMessage } from "@/services/api/client";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function CategoriesTab() {
  const queryClient = useQueryClient();
  const categoriesQuery = useCategories();
  const [name, setName] = useState("");
  const [colorToken, setColorToken] = useState<string>("category-1");

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await apiClient.POST("/api/v1/categories", {
        body: { name: name.trim(), color_token: colorToken, icon: "tag" },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear la categoría."));
      }
      return data;
    },
    onSuccess: (created) => {
      setName("");
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.categories });
      toast.success(`Categoría «${created.name}» creada.`);
    },
    onError: (err) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/categories/{category_id}", {
        params: { path: { category_id: id } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar la categoría."));
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.categories });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
      toast.success("Categoría eliminada.");
    },
    onError: (err) => toast.error(err.message),
  });

  const errorMessage = createMutation.error?.message ?? deleteMutation.error?.message;

  const { confirm, confirmDialog } = useConfirm();

  const handleDelete = async (id: string, name: string) => {
    const accepted = await confirm({
      title: `¿Eliminar la categoría «${name}»?`,
      description: "Se oculta en los próximos gastos. Los que ya la usan la conservan.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    deleteMutation.mutate(id);
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Categorías</CardTitle>
        <CardDescription>
          Al eliminar una categoría se oculta para nuevos gastos, pero se conserva en el historial.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {errorMessage ? (
          <Alert variant="destructive">
            <AlertDescription className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{errorMessage}</span>
            </AlertDescription>
          </Alert>
        ) : null}

        <form
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = name.trim();
            if (!trimmed || trimmed.length > 80) {
              toast.error("El nombre de la categoría debe tener entre 1 y 80 caracteres.");
              return;
            }
            createMutation.mutate();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cat-name">Nombre</Label>
            <Input
              id="cat-name"
              placeholder="Ej. Mascotas"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cat-color">Color</Label>
            <select
              id="cat-color"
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
          <div className="flex items-end">
            <Button type="submit" disabled={createMutation.isPending}>
              <Plus data-icon="inline-start" />
              Agregar categoría
            </Button>
          </div>
        </form>

        <div className="flex flex-col gap-2">
          <AnimatePresence initial={false}>
            {(categoriesQuery.data ?? []).map((cat) => (
              <DeleteCollapseItem key={cat.id}>
                <div className="flex items-center justify-between rounded-lg border border-border px-4 py-2.5">
                  <Badge className={getColorBadgeClass(cat.color_token)}>
                    <span className={cn("size-2 rounded-full", getColorDotClass(cat.color_token))} />
                    {cat.name}
                  </Badge>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Eliminar categoría ${cat.name}`}
                    onClick={() => void handleDelete(cat.id, cat.name)}
                    disabled={deleteMutation.isPending}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </DeleteCollapseItem>
            ))}
          </AnimatePresence>
        </div>
      </CardContent>
      {confirmDialog}
    </Card>
  );
}
