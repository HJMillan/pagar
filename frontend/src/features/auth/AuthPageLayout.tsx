import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ROUTES } from "@/config/routes";

interface AuthPageLayoutProps {
  title: string;
  description?: string;
  children: ReactNode;
}

/** Frame of the recovery and verification pages, the same as the sign-in one. */
export function AuthPageLayout({ title, description, children }: AuthPageLayoutProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-12 text-foreground">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex items-center justify-between">
          <Link to={ROUTES.home} className="text-lg font-semibold tracking-tight">
            pag<span className="text-muted-foreground">.ar</span>
          </Link>
          <Link to={ROUTES.login} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <ArrowLeft data-icon="inline-start" />
            Iniciar sesión
          </Link>
        </div>
        <Card>
          <CardHeader>
            <CardTitle as="h1">{title}</CardTitle>
            {description ? <CardDescription>{description}</CardDescription> : null}
          </CardHeader>
          {children}
        </Card>
      </div>
    </main>
  );
}
