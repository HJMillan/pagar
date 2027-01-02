import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Moon, Sun } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { useAuthConfig, useCurrentUser } from "@/features/auth/useAuth";
import { ExampleTickets } from "@/features/home/ExampleTickets";
import { HOME_FAQ_ITEMS } from "@/features/home/faqData";
import { HomeTicket } from "@/features/home/HomeTicket";
import { TicketHeading } from "@/features/home/TicketParts";
import { useHomeAnimations } from "@/features/home/useHomeAnimations";
import { LegalLinks } from "@/features/legal/LegalLinks";
import { cn } from "@/lib/utils";
import { apiClient } from "@/services/api/client";
import { applyHomeTheme, applyThemeWithWipe, isHomeDark, type ThemePreference } from "@/utils/theme";

const SECTIONS = [
  { href: "#calculo-usd", label: "Cálculo USD" },
  { href: "#cuotas", label: "Cuotas" },
  { href: "#devengado-caja", label: "Devengado y Caja" },
  { href: "#seguridad", label: "Seguridad" },
  { href: "#faq", label: "Preguntas" },
] as const;

const SECURITY_ITEMS = [
  {
    title: "Cada cuenta por separado",
    description: "Solo vos ves tus gastos. Ninguna otra cuenta puede acceder a tus datos.",
  },
  {
    title: "Contraseñas y sesiones protegidas",
    description:
      "Tu contraseña se guarda cifrada de forma irreversible y el acceso se bloquea 15 minutos tras 5 intentos fallidos.",
  },
  {
    title: "Tus datos te los llevás",
    description: "Exportá tus gastos a CSV, Excel o PDF cuando quieras.",
  },
  {
    title: "El pasado no cambia",
    description:
      "Cada gasto guarda la cotización y los impuestos de su día, aunque después cambien las reglas.",
  },
] as const;

/** Large pill used by every call to action on the Home. */
const CTA_CLASS = "h-13 rounded-full px-7 text-base font-semibold";

interface HealthLineProps {
  label: string;
  query: { isPending: boolean; isSuccess: boolean };
  connectedLabel: string;
}

function HealthLine({ label, query, connectedLabel }: HealthLineProps) {
  let status: ReactNode = <Badge variant="destructive">Sin conexión</Badge>;
  if (query.isPending) {
    status = <Badge variant="outline">Verificando...</Badge>;
  } else if (query.isSuccess) {
    status = <Badge variant="success">{connectedLabel}</Badge>;
  }
  return (
    <div className="flex items-center justify-between gap-4">
      <span>{label}</span>
      {status}
    </div>
  );
}

export function HomePage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(HOME_FAQ_ITEMS[0]?.id ?? null);
  const [totalReady, setTotalReady] = useState(false);
  useHomeAnimations(pageRef, openFaqId, setTotalReady);
  const [isDark, setIsDark] = useState(isHomeDark);
  useLayoutEffect(applyHomeTheme, []);

  const handleToggleTheme = (event: React.MouseEvent<HTMLButtonElement>) => {
    const nextTheme: ThemePreference = isDark ? "light" : "dark";
    applyThemeWithWipe(nextTheme, event.currentTarget);
    setIsDark(nextTheme === "dark");
  };

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/health");
      if (error || !data) {
        throw new Error("No se pudo conectar con la API.");
      }
      return data;
    },
  });

  const dbHealthQuery = useQuery({
    queryKey: ["health", "database"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/health/database");
      if (error || !data) {
        throw new Error("No se pudo conectar con PostgreSQL.");
      }
      return data;
    },
  });

  const authConfigQuery = useAuthConfig();
  const currentUserQuery = useCurrentUser();

  const publicRegistrationEnabled = authConfigQuery.data?.public_registration_enabled === true;
  const isAuthenticated = Boolean(currentUserQuery.data);

  const actions = isAuthenticated ? (
    <Link to={ROUTES.dashboard} className={cn(buttonVariants(), CTA_CLASS)}>
      Ir al Dashboard
    </Link>
  ) : (
    <>
      <Link to={ROUTES.login} className={cn(buttonVariants(), CTA_CLASS)}>
        Iniciar sesión
      </Link>
      {publicRegistrationEnabled ? (
        <Link
          to={ROUTES.register}
          className={cn(buttonVariants({ variant: "outline" }), CTA_CLASS, "border-2")}
        >
          Crear cuenta
        </Link>
      ) : null}
    </>
  );

  return (
    <div
      ref={pageRef}
      className="home-theme relative min-h-screen overflow-x-clip bg-background font-display text-foreground"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Saltar al contenido
      </a>

      <header className="sticky top-0 z-40 bg-background">
        <div className="mx-auto flex h-18 max-w-[75rem] items-center justify-between gap-4 px-5 sm:px-10">
          <Link
            to={ROUTES.home}
            className="text-[1.75rem] leading-none font-extrabold tracking-[-0.03em]"
          >
            pag.ar
          </Link>

          <nav aria-label="Secciones" className="hidden items-center gap-6 font-medium lg:flex">
            {SECTIONS.map((section) => (
              <a
                key={section.href}
                href={section.href}
                className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
              >
                {section.label}
              </a>
            ))}
            <Link
              to={ROUTES.help}
              className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
            >
              Ayuda
            </Link>
          </nav>

          <nav aria-label="Acceso" className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
              title={isDark ? "Tema claro" : "Tema oscuro"}
              onClick={handleToggleTheme}
            >
              {isDark ? <Sun /> : <Moon />}
            </Button>
            <Link
              to={isAuthenticated ? ROUTES.dashboard : ROUTES.login}
              className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
            >
              {isAuthenticated ? "Ir al Dashboard" : "Iniciar sesión"}
            </Link>
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-[75rem] px-5 pt-6 pb-24 focus:outline-none sm:px-10 lg:pt-0"
      >
        <HomeTicket actions={actions} totalReady={totalReady} />

        <section
          aria-labelledby="examples-heading"
          className="flex flex-col gap-8 pt-12 lg:pt-28"
        >
          <TicketHeading id="examples-heading">Cada gasto arma su propio ticket</TicketHeading>
          <ExampleTickets />
        </section>

        <section
          id="seguridad"
          aria-labelledby="security-heading"
          className="grid scroll-mt-20 items-start gap-10 pt-24 lg:grid-cols-[minmax(0,1fr)_27.5rem] lg:gap-x-18 lg:pt-28"
        >
          <div className="flex flex-col gap-10">
            <TicketHeading id="security-heading">Tus números son tuyos</TicketHeading>
            <dl className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
              {SECURITY_ITEMS.map((item) => (
                <div key={item.title}>
                  <dt className="text-lg leading-snug font-bold">{item.title}</dt>
                  <dd className="mt-1.5 text-muted-foreground">{item.description}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <div className="flex flex-col gap-4 bg-card px-5 py-7 font-ticket text-[0.95rem] text-card-foreground sm:px-9">
              <div>
                <h3 className="font-bold">Estado del sistema</h3>
                <p className="text-muted-foreground">Comprobado al abrir esta página</p>
              </div>
              <div className="flex flex-col gap-3 border-t-2 border-dashed border-perforation pt-5">
                <HealthLine
                  label="Servicio"
                  query={healthQuery}
                  connectedLabel={`Conectada (${healthQuery.data?.version ?? ""})`}
                />
                <HealthLine label="Base de datos" query={dbHealthQuery} connectedLabel="Conectada" />
              </div>
            </div>
            <div aria-hidden="true" className="ticket-tear" />
          </div>
        </section>

        {/* FAQ (matches FAQPage JSON-LD 1:1 for SEO & GEO) */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="grid scroll-mt-20 items-start gap-8 pt-24 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-x-18 lg:pt-28"
        >
          <TicketHeading id="faq-heading">Antes de empezar</TicketHeading>
          <div className="border-b-2 border-dashed border-perforation">
            {HOME_FAQ_ITEMS.map((item) => {
              const isOpen = openFaqId === item.id;
              const panelId = `${item.id}-panel`;
              const buttonId = `${item.id}-button`;
              return (
                <div key={item.id} className="border-t-2 border-dashed border-perforation">
                  <h3 className="m-0">
                    <button
                      id={buttonId}
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                      className="flex w-full items-center justify-between gap-4 py-5 text-left text-lg leading-snug font-bold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-5 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                          isOpen && "rotate-180",
                        )}
                      />
                    </button>
                  </h3>
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    hidden={!isOpen}
                    className="max-w-[42rem] pb-6 leading-relaxed text-muted-foreground"
                  >
                    {item.answer}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="closing-heading"
          className="flex flex-wrap items-center justify-between gap-8 pt-24 lg:pt-32"
        >
          <h2
            id="closing-heading"
            className="max-w-[46rem] flex-[1_1_28rem] font-display text-[clamp(2.4rem,5.2vw,4.25rem)] leading-none font-extrabold tracking-[-0.04em] text-balance"
          >
            Guardá el primer ticket hoy
          </h2>
          <div className="flex flex-wrap items-center gap-3">{actions}</div>
        </section>
      </main>

      <footer className="mx-auto max-w-[75rem] px-5 sm:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-dashed border-perforation py-8 text-muted-foreground">
          <span>pag.ar, finanzas personales en pesos y dólares</span>
          <Link to={ROUTES.help} className="py-1 underline underline-offset-4">
            Ayuda
          </Link>
          <LegalLinks />
          <span>Hecho en Argentina</span>
        </div>
      </footer>
    </div>
  );
}
