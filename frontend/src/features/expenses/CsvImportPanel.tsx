import { useState } from "react";
import { AlertCircle, Download, Upload, X } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { ScrollableTable } from "@/components/ui/scrollable-table";
import { toast } from "@/components/ui/toast";
import { env } from "@/config/env";
import {
  CsvImportApiError,
  type CsvRowError,
  useImportCsvMutation,
} from "@/features/dashboard/useAnalytics";
import { formatArs } from "@/utils/format";

const MAX_CSV_FILE_BYTES = 2 * 1024 * 1024;

interface CsvImportPanelProps {
  onClose: () => void;
}

export function CsvImportPanel({ onClose }: CsvImportPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rowErrors, setRowErrors] = useState<CsvRowError[]>([]);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const importMutation = useImportCsvMutation();

  const templateUrl = `${env.apiUrl.replace(/\/$/, "")}/expenses/import/template`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setRowErrors([]);
    setGeneralError(null);
    if (selectedFile.size > MAX_CSV_FILE_BYTES) {
      const msg = "El archivo supera el tamaño máximo permitido (2 MB).";
      setGeneralError(msg);
      toast.error(msg);
      return;
    }
    try {
      const result = await importMutation.mutateAsync(selectedFile);
      toast.success(
        `Se importaron ${result.imported_count} gastos (${formatArs(result.total_ars)}).`,
      );
      onClose();
    } catch (err) {
      if (err instanceof CsvImportApiError) {
        setGeneralError(err.message);
        setRowErrors(err.rowErrors);
        toast.error(err.message);
      } else {
        const msg = err instanceof Error ? err.message : "Error al importar el CSV.";
        setGeneralError(msg);
        toast.error(msg);
      }
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>Importar gastos desde CSV</CardTitle>
          <CardDescription>
            Si una sola fila tiene un error, no se importa ningún gasto y te mostramos qué corregir.
          </CardDescription>
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label="Cerrar importación" onClick={onClose}>
          <X />
        </Button>
      </CardHeader>

      <form onSubmit={(e) => void handleSubmit(e)}>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-secondary/30 px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              Completá la plantilla o usá un archivo exportado desde Gastos. Fechas: 15/12/2026.
              Montos: 12500,50. Importar suma gastos nuevos: si ya están cargados, se repiten.
            </span>
            <a
              href={templateUrl}
              download="pagar-plantilla-gastos.csv"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Download data-icon="inline-start" />
              Descargar plantilla CSV
            </a>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="csv-file-input">Archivo CSV</Label>
            <Input
              id="csv-file-input"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setRowErrors([]);
                if (file && file.size > MAX_CSV_FILE_BYTES) {
                  e.target.value = "";
                  setSelectedFile(null);
                  setGeneralError("El archivo supera el tamaño máximo permitido (2 MB).");
                  return;
                }
                setSelectedFile(file);
                setGeneralError(null);
              }}
            />
          </div>

          {generalError ? (
            <Alert variant="destructive">
              <AlertDescription className="flex items-center gap-2">
                <AlertCircle className="size-4 shrink-0" />
                <span>{generalError}</span>
              </AlertDescription>
            </Alert>
          ) : null}

          {rowErrors.length > 0 ? (
            <ScrollableTable
              label="Errores del archivo"
              className="rounded-lg border border-destructive/40"
            >
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-destructive/10 text-left font-medium">
                    <th className="px-3 py-2">Fila</th>
                    <th className="px-3 py-2">Columna</th>
                    <th className="px-3 py-2">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {rowErrors.map((err, index) => (
                    <tr
                      key={`${err.row}-${err.column}-${index}`}
                      className="border-b border-border/60 last:border-none"
                    >
                      <td className="px-3 py-2 font-mono">{err.row}</td>
                      <td className="px-3 py-2 font-mono">{err.column}</td>
                      <td className="px-3 py-2">{err.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
          ) : null}
        </CardContent>

        <CardFooter className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!selectedFile || importMutation.isPending}>
            <Upload data-icon="inline-start" />
            {importMutation.isPending ? "Importando..." : "Importar archivo"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
