import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES } from "@/config/routes";

interface LoginPlaceholderPageProps {
  mode: "login" | "register";
}

export function LoginPlaceholderPage({ mode }: LoginPlaceholderPageProps) {
  const isLogin = mode === "login";

  return (
    <div className="dark flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{isLogin ? "Iniciar sesión" : "Crear cuenta"}</CardTitle>
          <CardDescription>
            {isLogin
              ? "El módulo de autenticación con cookies HttpOnly y CSRF se implementa en la Etapa 2."
              : "El registro de cuentas está controlado por ALLOW_PUBLIC_REGISTRATION y se implementa en la Etapa 2."}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          La conexión entre React, FastAPI y PostgreSQL ya está verificada desde la pantalla de inicio.
        </CardContent>
        <CardFooter>
          <Link to={ROUTES.home}>
            <Button variant="outline">
              <ArrowLeft data-icon="inline-start" />
              Volver al inicio
            </Button>
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
