import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Download, LogOut, Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { z } from "zod";

import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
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
import { useConfirm } from "@/components/ui/confirm-dialog";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { ROUTES } from "@/config/routes";
import { newPasswordSchema, PASSWORDS_DIFFER } from "@/features/auth/newPassword";
import {
  type Session,
  useChangePassword,
  useCloseSessions,
  useDeleteAccount,
  useExportAccountData,
  useSessions,
} from "@/features/auth/useAccount";
import { AUTH_QUERY_KEYS } from "@/features/auth/useAuth";
import { VerifyEmailNotice } from "@/features/auth/VerifyEmailNotice";
import { describeDevice } from "@/features/settings/describeDevice";
import { formatDateTimeAr } from "@/utils/format";

const passwordSchema = z
  .object({
    current: z.string().min(1, "Ingresá tu contraseña actual.").max(128),
    next: newPasswordSchema,
    repeated: z.string(),
  })
  .refine((values) => values.next === values.repeated, {
    path: ["repeated"],
    message: PASSWORDS_DIFFER,
  });

type PasswordFormValues = z.infer<typeof passwordSchema>;

const PASSWORD_FIELDS = [
  { name: "current", label: "Contraseña actual", autoComplete: "current-password" },
  { name: "next", label: "Contraseña nueva (mínimo 8 caracteres)", autoComplete: "new-password" },
  { name: "repeated", label: "Repetí la contraseña nueva", autoComplete: "new-password" },
] as const;

function PasswordCard() {
  const changePassword = useChangePassword();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current: "", next: "", repeated: "" },
  });

  const onSubmit = ({ current, next }: PasswordFormValues) =>
    changePassword.mutate(
      { current_password: current, new_password: next },
      {
        onSuccess: (message) => {
          reset();
          toast.success(message);
        },
      },
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cambiar contraseña</CardTitle>
        <CardDescription>Se cierran tus sesiones en los demás dispositivos.</CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <CardContent className="flex flex-col gap-4">
          {changePassword.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{changePassword.error.message}</AlertDescription>
            </Alert>
          ) : null}
          {PASSWORD_FIELDS.map(({ name, label, autoComplete }) => (
            <div key={name} className="flex flex-col gap-2">
              <Label htmlFor={`account-${name}`}>{label}</Label>
              <Input
                id={`account-${name}`}
                type="password"
                autoComplete={autoComplete}
                {...fieldErrorProps(`account-${name}`, errors[name])}
                {...register(name)}
              />
              <FieldError fieldId={`account-${name}`} message={errors[name]?.message} />
            </div>
          ))}
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={changePassword.isPending}>
            {changePassword.isPending ? "Guardando..." : "Cambiar contraseña"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const sessionsQuery = useSessions();
  const closeSessions = useCloseSessions();
  const sessions = sessionsQuery.data ?? [];

  const close = (session?: Session) =>
    closeSessions.mutate(session?.id, {
      onSuccess: () => toast.success(session ? "Sesión cerrada." : "Cerramos tus otras sesiones."),
      onError: (error) => toast.error(error.message),
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sesiones abiertas</CardTitle>
        <CardDescription>
          Si no reconocés una, cerrala y cambiá tu contraseña. El otro dispositivo puede seguir
          dentro hasta 15 minutos.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {sessionsQuery.isPending ? (
          <p className="text-sm text-muted-foreground">Cargando sesiones...</p>
        ) : sessionsQuery.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{sessionsQuery.error.message}</AlertDescription>
          </Alert>
        ) : (
          <AnimatePresence initial={false}>
            {sessions.map((session) => {
              const device = describeDevice(session.user_agent);
              const lastActive = formatDateTimeAr(session.last_active_at);
              return (
                <DeleteCollapseItem key={session.id}>
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-4 py-2.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-medium">{device}</span>
                      <span className="text-xs text-muted-foreground">
                        Última actividad: {lastActive}
                      </span>
                    </div>
                    {session.is_current ? (
                      <Badge variant="outline" className="shrink-0">
                        Esta sesión
                      </Badge>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Cerrar sesión de ${device}, ${lastActive}`}
                        onClick={() => close(session)}
                        disabled={closeSessions.isPending}
                      >
                        <LogOut />
                      </Button>
                    )}
                  </div>
                </DeleteCollapseItem>
              );
            })}
          </AnimatePresence>
        )}
      </CardContent>
      {sessions.some((session) => !session.is_current) ? (
        <CardFooter>
          <Button variant="outline" onClick={() => close()} disabled={closeSessions.isPending}>
            Cerrar las demás
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}

function DataCard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const exportData = useExportAccountData();
  const deleteAccount = useDeleteAccount();
  const { confirm, confirmDialog } = useConfirm();
  const [password, setPassword] = useState("");

  const handleExport = () =>
    exportData.mutate(undefined, {
      onSuccess: () => toast.success("Descargamos una copia de tus datos."),
      onError: (error) => toast.error(error.message),
    });

  const handleDelete = async () => {
    const accepted = await confirm({
      title: "¿Eliminar tu cuenta?",
      description:
        "Se borran para siempre tus gastos, tarjetas, ingresos y todo lo demás. No se puede deshacer.",
      confirmLabel: "Eliminar todo",
    });
    if (!accepted) return;
    deleteAccount.mutate(password, {
      onSuccess: (message) => {
        toast.success(message);
        navigate(ROUTES.home, { replace: true });
        queryClient.clear();
        queryClient.setQueryData(AUTH_QUERY_KEYS.me, null);
      },
    });
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Tus datos</CardTitle>
          <CardDescription>
            Descargá todo lo que cargaste en un archivo JSON. Para una planilla, usá «Exportar CSV»
            en Gastos.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button variant="outline" onClick={handleExport} disabled={exportData.isPending}>
            <Download data-icon="inline-start" />
            {exportData.isPending ? "Preparando..." : "Descargar mis datos"}
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Eliminar cuenta</CardTitle>
          <CardDescription>
            Borra tu cuenta y todos tus datos en el momento, sin vuelta atrás. Si querés conservar
            una copia, descargala antes.
          </CardDescription>
        </CardHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleDelete();
          }}
        >
          <CardContent className="flex flex-col gap-4">
            {deleteAccount.isError ? (
              <Alert variant="destructive">
                <AlertDescription>{deleteAccount.error.message}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-col gap-2">
              <Label htmlFor="account-delete-password">Tu contraseña, para confirmar</Label>
              <Input
                id="account-delete-password"
                type="password"
                autoComplete="current-password"
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
          </CardContent>
          <CardFooter>
            <Button
              type="submit"
              variant="destructive"
              disabled={!password || deleteAccount.isPending}
            >
              <Trash2 data-icon="inline-start" />
              {deleteAccount.isPending ? "Eliminando..." : "Eliminar mi cuenta"}
            </Button>
          </CardFooter>
        </form>
        {confirmDialog}
      </Card>
    </>
  );
}

export function AccountTab() {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <VerifyEmailNotice />
      <PasswordCard />
      <SessionsCard />
      <DataCard />
    </div>
  );
}
