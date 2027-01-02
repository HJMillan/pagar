import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { env } from "@/config/env";
import { ROUTES } from "@/config/routes";
import { LEGAL_OWNER } from "@/features/legal/legalOwner";

/** Change it together with any change to the text of these pages. */
const LAST_UPDATED = "02/01/2027";

interface LegalPageLayoutProps {
  title: string;
  summary: string;
  children: ReactNode;
}

export function LegalPageLayout({ title, summary, children }: LegalPageLayoutProps) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-5 py-8 sm:py-12">
        <header className="flex items-center justify-between">
          <Link to={ROUTES.home} className="text-lg font-semibold tracking-tight">
            pag<span className="text-muted-foreground">.ar</span>
          </Link>
          <Link to={ROUTES.home} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <ArrowLeft data-icon="inline-start" />
            Inicio
          </Link>
        </header>
        <main className="flex flex-col gap-8">
          {env.legalOwner ? null : (
            <Alert>
              <AlertTitle>Borrador</AlertTitle>
              <AlertDescription>
                Este texto todavía no está vigente: faltan los datos de quien responde por el
                servicio.
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col gap-3">
            <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
            <p className="text-muted-foreground">{summary}</p>
            <p className="text-sm text-muted-foreground">Última actualización: {LAST_UPDATED}</p>
          </div>
          <div className="flex flex-col gap-4 leading-relaxed wrap-anywhere [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-4 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-5">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

export function LegalContact() {
  return env.legalOwner ? (
    <a href={`mailto:${LEGAL_OWNER.email}`}>{LEGAL_OWNER.email}</a>
  ) : (
    <>{LEGAL_OWNER.email}</>
  );
}
