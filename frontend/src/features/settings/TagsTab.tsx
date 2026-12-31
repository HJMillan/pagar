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
import { EXPENSE_QUERY_KEYS, useTags } from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import { apiClient, extractApiErrorMessage } from "@/services/api/client";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function TagsTab() {
  const queryClient = useQueryClient();
  const tagsQuery = useTags();
  const [name, setName] = useState("");
  const [colorToken, setColorToken] = useState<string>("category-5");

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await apiClient.POST("/api/v1/tags", {
        body: { name: name.trim(), color_token: colorToken },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear la etiqueta."));
      }
      return data;
    },
    onSuccess: (created) => {
      setName("");
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.tags });
      toast.success(`Etiqueta «${created.name}» creada.`);
    },
    onError: (err) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/tags/{tag_id}", {
        params: { path: { tag_id: id } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar la etiqueta."));
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.tags });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
      toast.success("Etiqueta eliminada.");
    },
    onError: (err) => toast.error(err.message),
  });

  const errorMessage = createMutation.error?.message ?? deleteMutation.error?.message;

  const { confirm, confirmDialog } = useConfirm();

  const handleDelete = async (id: string, name: string) => {
    const accepted = await confirm({
      title: `¿Eliminar la etiqueta «${name}»?`,
      description: "Se oculta en los próximos gastos. Los que ya la usan la conservan.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    deleteMutation.mutate(id);
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Etiquetas</CardTitle>
        <CardDescription>
          Organizá tus gastos con etiquetas libres (por ejemplo «Viaje», «Trabajo» o «Fijo»).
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
            if (!trimmed || trimmed.length > 40) {
              toast.error("El nombre de la etiqueta debe tener entre 1 y 40 caracteres.");
              return;
            }
            createMutation.mutate();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tag-name">Nombre</Label>
            <Input
              id="tag-name"
              placeholder="Ej. Mensual"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tag-color">Color</Label>
            <select
              id="tag-color"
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
              Agregar etiqueta
            </Button>
          </div>
        </form>

        {(tagsQuery.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no creaste etiquetas.</p>
        ) : (
          <div className="flex flex-col gap-2">
            <AnimatePresence initial={false}>
              {(tagsQuery.data ?? []).map((tag) => (
                <DeleteCollapseItem key={tag.id}>
                  <div className="flex items-center justify-between rounded-lg border border-border px-4 py-2.5">
                    <Badge className={getColorBadgeClass(tag.color_token)}>
                      <span className={cn("size-2 rounded-full", getColorDotClass(tag.color_token))} />
                      {tag.name}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Eliminar etiqueta ${tag.name}`}
                      onClick={() => void handleDelete(tag.id, tag.name)}
                      disabled={deleteMutation.isPending}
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
      {confirmDialog}
    </Card>
  );
}
