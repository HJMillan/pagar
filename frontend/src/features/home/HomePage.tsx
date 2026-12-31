import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Database,
  FileSpreadsheet,
  Globe,
  History,
  Lock,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Target,
  Users,
  XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";

import { DepthCarousel, type DepthCarouselItem } from "@/components/motion/DepthCarousel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { useAuthConfig, useCurrentUser } from "@/features/auth/useAuth";
import { HOME_FAQ_ITEMS } from "@/features/home/faqData";
import { HeroShowcase } from "@/features/home/HeroShowcase";
import { ProductBentoSection } from "@/features/home/ProductBentoSection";
import { useHomeAnimations } from "@/features/home/useHomeAnimations";
import { cn } from "@/lib/utils";
import { apiClient } from "@/services/api/client";
import { applyThemeWithWipe, type ThemePreference } from "@/utils/theme";

const TRUST_ITEMS = [
  "Decimal exacto (ROUND_HALF_UP)",
  "24 provincias configurables",
  "BNA histórico desacoplado",
  "Datos 100% aislados",
] as const;

const V15_HIGHLIGHTS = [
  {
    icon: Target,
    title: "Presupuestos y Balance",
    description:
      "Límites mensuales generales y por categoría, ingresos ARS/USD sin impuestos y balance real.",
    iconClass: "text-category-2",
  },
  {
    icon: CalendarClock,
    title: "Vencimientos y recurrentes",
    description:
      "Agenda unificada de tarjetas, suscripciones, gastos recurrentes y alertas dentro de la app.",
    iconClass: "text-category-3",
  },
  {
    icon: FileSpreadsheet,
    title: "CSV, Excel y PDF",
    description:
      "Exportación filtrada en tres formatos, top categorías, interanual y detección de desvíos.",
    iconClass: "text-category-1",
  },
  {
    icon: Smartphone,
    title: "Reintegros y PWA",
    description:
      "Reintegros vinculados sin montos negativos, confirmación USD por gasto e instalación móvil.",
    iconClass: "text-category-5",
  },
] as const;

const SECURITY_CARDS = [
  {
    icon: Users,
    title: "Aislamiento multiusuario",
    description:
      "Cada consulta filtra por tu user_id autenticado en PostgreSQL. Ninguna cuenta accede a datos ajenos.",
    iconClass: "text-category-1",
  },
  {
    icon: Lock,
    title: "HttpOnly + Argon2 + CSRF",
    description:
      "Sesiones en cookies seguras con rotación de refresh tokens, contraseñas Argon2 y bloqueo tras 5 intentos fallidos.",
    iconClass: "text-category-2",
  },
  {
    icon: Smartphone,
    title: "API abierta y portable",
    description:
      "Contrato REST en /api/v1 tipado con OpenAPI, listo para PWA o app móvil y dockerizable sin lock-in.",
    iconClass: "text-category-5",
  },
  {
    icon: History,
    title: "Snapshot inmutable",
    description:
      "Cada gasto congela su cotización y sus cargos en expense_charges. El pasado contable no se altera.",
    iconClass: "text-category-3",
  },
] as const;

const CAROUSEL_SLIDES: DepthCarouselItem[] = [
  {
    id: "usd-preview",
    label: "Vista previa fiscal USD",
    content: (
      <Card className="home-card-sheen border-border/80 bg-card/95">
        <CardHeader className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="secondary" className="gap-1.5">
              <Globe className="size-3 text-category-1" />
              USD conforme a la ley
            </Badge>
            <span className="font-mono text-xs text-muted-foreground tabular-nums-ar">
              BNA $ 1.000,0000
            </span>
          </div>
          <CardTitle className="text-lg">Capital e impuestos siempre separados</CardTitle>
          <CardDescription>
            Activá o desactivá RG 5617, IVA Digital e IIBB antes de confirmar cada gasto.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-border/70 bg-background/60 p-3">
            <span className="text-xs text-muted-foreground">Capital</span>
            <p className="font-mono text-sm font-semibold tabular-nums-ar">USD 100,00</p>
          </div>
          <div className="rounded-lg border border-border/70 bg-background/60 p-3">
            <span className="text-xs text-muted-foreground">Impuestos</span>
            <p className="font-mono text-sm font-semibold tabular-nums-ar">$ 23.000,00</p>
          </div>
          <div className="rounded-lg border border-border bg-surface-elevated p-3">
            <span className="text-xs text-muted-foreground">Total equiv.</span>
            <p className="font-mono text-sm font-semibold tabular-nums-ar">$ 123.000,00</p>
          </div>
        </CardContent>
      </Card>
    ),
  },
  {
    id: "installments",
    label: "Tarjetas y cuotas 5/12",
    content: (
      <Card className="home-card-sheen border-border/80 bg-card/95">
        <CardHeader className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="secondary" className="gap-1.5">
              <CreditCard className="size-3 text-category-5" />
              Cuotas en curso
            </Badge>
            <span className="font-mono text-xs text-muted-foreground tabular-nums-ar">
              5 / 12
            </span>
          </div>
          <CardTitle className="text-lg">Resúmenes reales sin rehacer el pasado</CardTitle>
          <CardDescription>
            Cargá compras ya empezadas, confirmá la cotización USD del resumen y bloqueá pagos.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-secondary">
            <div className="h-full w-[42%] rounded-full bg-category-5" />
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Cierre 24/12/2026</span>
            <span className="font-mono text-foreground tabular-nums-ar">Vence 05/01/2027</span>
          </div>
        </CardContent>
      </Card>
    ),
  },
  {
    id: "bna-rates",
    label: "Pizarra BNA histórica",
    content: (
      <Card className="home-card-sheen border-border/80 bg-card/95">
        <CardHeader className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="secondary" className="gap-1.5">
              <ArrowLeftRight className="size-3 text-category-2" />
              ProveedorCotizacion
            </Badge>
            <span className="text-xs text-muted-foreground">Billete y Divisa</span>
          </div>
          <CardTitle className="text-lg">Sincronización desacoplada con respaldo</CardTitle>
          <CardDescription>
            Scraper BNA → DolarAPI → última hábil en feriados. Cero llamadas externas al cargar.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-border/70 bg-background/60 p-3">
            <span className="text-xs text-muted-foreground">Compra</span>
            <p className="font-mono text-sm font-semibold tabular-nums-ar">$ 980,0000</p>
          </div>
          <div className="rounded-lg border border-border/70 bg-background/60 p-3">
            <span className="text-xs text-muted-foreground">Venta</span>
            <p className="font-mono text-sm font-semibold tabular-nums-ar">$ 1.000,0000</p>
          </div>
        </CardContent>
      </Card>
    ),
  },
  {
    id: "accrual-cash",
    label: "Devengado vs. Caja",
    content: (
      <Card className="home-card-sheen border-border/80 bg-card/95">
        <CardHeader className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="secondary" className="gap-1.5">
              <BarChart3 className="size-3 text-category-3" />
              Dos lecturas reales
            </Badge>
            <span className="text-xs text-muted-foreground">Mismo listado</span>
          </div>
          <CardTitle className="text-lg">Sabé cuánto gastaste y cuándo se paga</CardTitle>
          <CardDescription>
            Alterná todo el tablero entre mes de consumo (devengado) y vencimiento de tarjeta.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-end gap-2 pt-2">
          <div className="h-10 flex-1 rounded-t-md bg-category-1/60" />
          <div className="h-14 flex-1 rounded-t-md bg-category-1/80" />
          <div className="h-12 flex-1 rounded-t-md bg-category-2/75" />
          <div className="h-18 flex-1 rounded-t-md bg-category-2" />
        </CardContent>
      </Card>
    ),
  },
];

export function HomePage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(HOME_FAQ_ITEMS[0]?.id ?? null);
  useHomeAnimations(pageRef, openFaqId);
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : true,
  );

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

  return (
    <div ref={pageRef} className="relative min-h-screen overflow-x-clip bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg"
      >
        Saltar al contenido
      </a>

      {/* Ambient backdrop (CSS tokens only) */}
      <div
        aria-hidden="true"
        className="home-hero-grid pointer-events-none absolute inset-x-0 top-0 h-[760px]"
      />
      <div
        aria-hidden="true"
        data-parallax-orb
        className="home-hero-glow pointer-events-none absolute inset-x-0 top-0 h-[920px]"
      />

      {/* Sticky glass header */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-surface-glass/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <Link to={ROUTES.home} className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            <img
              src="/favicon.svg"
              alt=""
              width={28}
              height={28}
              className="size-7 rounded-lg"
            />
            <span>
              pag<span className="text-muted-foreground">.ar</span>
            </span>
          </Link>

          <nav
            aria-label="Secciones"
            className="hidden items-center gap-6 text-sm text-muted-foreground md:flex"
          >
            <a href="#calculo-usd" className="transition-colors hover:text-foreground">
              Cálculo USD
            </a>
            <a href="#cuotas" className="transition-colors hover:text-foreground">
              Cuotas
            </a>
            <a href="#devengado-caja" className="transition-colors hover:text-foreground">
              Devengado vs. Caja
            </a>
            <a href="#seguridad" className="transition-colors hover:text-foreground">
              Seguridad
            </a>
            <a href="#faq" className="transition-colors hover:text-foreground">
              Preguntas
            </a>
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
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
            {isAuthenticated ? (
              <Link to={ROUTES.dashboard}>
                <Button size="sm">
                  Ir al Dashboard
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </Link>
            ) : (
              <>
                {publicRegistrationEnabled ? (
                  <Link to={ROUTES.register}>
                    <Button variant="ghost" size="sm">
                      Crear cuenta
                    </Button>
                  </Link>
                ) : null}
                <Link to={ROUTES.login}>
                  <Button size="sm">
                    Iniciar sesión
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="relative mx-auto flex max-w-6xl flex-col gap-24 px-6 pb-20 pt-14 focus:outline-none md:gap-28 md:pt-20"
      >
        {/* Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="flex flex-col items-start gap-6 lg:col-span-6">
            <div data-hero-reveal>
              <Badge variant="secondary" className="gap-2 px-3 py-1">
                <span className="size-1.5 rounded-full bg-success" />
                Finanzas personales · ARS &amp; USD conforme a la ley
              </Badge>
            </div>

            <h1
              data-hero-reveal
              className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl"
            >
              Tus gastos en pesos y dólares, claros al centavo.
            </h1>

            <p
              data-hero-reveal
              className="max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg"
            >
              Registrá consumos en ARS y USD con cotización histórica del Banco Nación, impuestos
              configurables por provincia y análisis mes a mes entre devengado y caja.
            </p>

            <div data-hero-reveal className="flex flex-wrap items-center gap-3">
              {isAuthenticated ? (
                <Link to={ROUTES.dashboard}>
                  <Button size="lg">
                    Ir al Dashboard
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </Link>
              ) : (
                <>
                  <Link to={ROUTES.login}>
                    <Button size="lg">
                      Iniciar sesión
                      <ArrowRight data-icon="inline-end" />
                    </Button>
                  </Link>
                  {publicRegistrationEnabled ? (
                    <Link to={ROUTES.register}>
                      <Button variant="outline" size="lg">
                        Crear cuenta
                      </Button>
                    </Link>
                  ) : (
                    <a href="#funcionalidades">
                      <Button variant="outline" size="lg">
                        Ver cómo funciona
                      </Button>
                    </a>
                  )}
                </>
              )}
            </div>

            <div
              data-hero-reveal
              className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs text-muted-foreground"
            >
              {TRUST_ITEMS.map((item) => (
                <span key={item} className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-success" />
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6">
            <HeroShowcase />
          </div>
        </section>

        {/* Product Bento */}
        <ProductBentoSection />

        {/* v1.5 Highlights */}
        <section aria-label="Novedades incluidas" className="flex flex-col gap-8">
          <div data-scroll-reveal className="flex max-w-2xl flex-col gap-3">
            <Badge variant="outline" className="w-fit">
              Incluido en v1.5
            </Badge>
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
              Control completo más allá del registro diario.
            </h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {V15_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <Card
                  key={item.title}
                  data-scroll-reveal
                  className="home-card-sheen border-border/80 bg-card/80"
                >
                  <CardHeader className="flex flex-col gap-2">
                    <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-secondary">
                      <Icon className={cn("size-4", item.iconClass)} />
                    </div>
                    <CardTitle className="text-base">{item.title}</CardTitle>
                    <CardDescription>{item.description}</CardDescription>
                  </CardHeader>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Depth Carousel showcase */}
        <section
          aria-label="Recorrido visual del producto"
          className="flex flex-col gap-8"
        >
          <div data-scroll-reveal className="mx-auto flex max-w-2xl flex-col items-center gap-3 text-center">
            <Badge variant="outline">Recorrido visual</Badge>
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
              Enfocá lo importante en cada pantalla.
            </h2>
            <p className="text-sm text-muted-foreground md:text-base">
              Explorá los cuatro pilares de pag.ar diseñados con la misma claridad en claro y oscuro.
            </p>
          </div>
          <div data-scroll-reveal>
            <DepthCarousel
              items={CAROUSEL_SLIDES}
              ariaLabel="Módulos principales de pag.ar"
            />
          </div>
        </section>

        {/* Security & Architecture + live health status */}
        <section id="seguridad" aria-label="Seguridad y estado del sistema" className="scroll-mt-24 flex flex-col gap-10">
          <div data-scroll-reveal className="flex max-w-2xl flex-col gap-3">
            <Badge variant="outline" className="w-fit">
              Seguridad &amp; arquitectura
            </Badge>
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
              Rigor financiero desde la base de datos hasta la interfaz.
            </h2>
            <p className="text-sm text-muted-foreground md:text-base">
              Diseñado para correr con cero vendor lock-in: cada cuenta vive aislada en PostgreSQL
              y toda lógica monetaria reside en el backend.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SECURITY_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <Card
                  key={card.title}
                  data-scroll-reveal
                  className="home-card-sheen border-border/80 bg-card/80"
                >
                  <CardHeader className="flex flex-col gap-2">
                    <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-secondary">
                      <Icon className={`size-4 ${card.iconClass}`} />
                    </div>
                    <CardTitle className="text-base">{card.title}</CardTitle>
                    <CardDescription>{card.description}</CardDescription>
                  </CardHeader>
                </Card>
              );
            })}
          </div>

          <Card data-scroll-reveal className="border-border/80 bg-card/70">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-4">
              <div className="flex flex-col gap-0.5">
                <CardTitle className="text-base">Estado del sistema</CardTitle>
                <CardDescription>
                  Verificación en vivo de FastAPI y PostgreSQL desde el cliente OpenAPI generado.
                </CardDescription>
              </div>
              <Badge variant="outline" className="text-xs">
                /api/v1
              </Badge>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary/40 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Globe className="size-4 text-muted-foreground" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">API Backend</span>
                    <span className="font-mono text-xs text-muted-foreground">/api/v1/health</span>
                  </div>
                </div>
                {healthQuery.isPending ? (
                  <Badge variant="outline">Verificando...</Badge>
                ) : healthQuery.isSuccess ? (
                  <Badge variant="success">
                    <CheckCircle2 className="size-3.5" />
                    Conectada ({healthQuery.data.version})
                  </Badge>
                ) : (
                  <Badge variant="destructive">
                    <XCircle className="size-3.5" />
                    Sin conexión
                  </Badge>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary/40 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Database className="size-4 text-muted-foreground" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">PostgreSQL</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      /api/v1/health/database
                    </span>
                  </div>
                </div>
                {dbHealthQuery.isPending ? (
                  <Badge variant="outline">Verificando...</Badge>
                ) : dbHealthQuery.isSuccess ? (
                  <Badge variant="success">
                    <CheckCircle2 className="size-3.5" />
                    Conectada
                  </Badge>
                ) : (
                  <Badge variant="destructive">
                    <XCircle className="size-3.5" />
                    Sin conexión
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>
        </section>

        {/* FAQ (matches FAQPage JSON-LD 1:1 for SEO & GEO) */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="scroll-mt-24 flex flex-col gap-8"
        >
          <div data-scroll-reveal className="mx-auto flex max-w-2xl flex-col items-center gap-3 text-center">
            <Badge variant="outline">Preguntas frecuentes</Badge>
            <h2 id="faq-heading" className="text-3xl font-semibold tracking-tight md:text-4xl">
              Todo claro antes de empezar.
            </h2>
            <p className="text-sm text-muted-foreground md:text-base">
              Respuestas concretas sobre impuestos USD, cotizaciones del Banco Nación, cuotas y privacidad.
            </p>
          </div>

          <div
            data-scroll-reveal
            className="mx-auto flex w-full max-w-3xl flex-col gap-3"
          >
            {HOME_FAQ_ITEMS.map((item) => {
              const isOpen = openFaqId === item.id;
              const panelId = `${item.id}-panel`;
              const buttonId = `${item.id}-button`;
              return (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-xl border border-border/80 bg-card/80 transition-colors hover:border-ring/60"
                >
                  <h3 className="m-0">
                    <button
                      id={buttonId}
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-foreground transition-colors hover:bg-accent/40 sm:text-base"
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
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
                    className="border-t border-border/60 px-5 py-4 text-sm leading-relaxed text-muted-foreground"
                  >
                    {item.answer}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Closing CTA */}
        <section
          data-scroll-reveal
          className="home-cta-glow relative overflow-hidden rounded-2xl border border-border/80 bg-card/85 px-6 py-14 text-center md:px-12 md:py-16"
        >
          <div className="mx-auto flex max-w-2xl flex-col items-center gap-5">
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
              Dejá atrás las fórmulas rotas y los totales estimados a ojo.
            </h2>
            <p className="text-sm text-muted-foreground md:text-base">
              Empezá a registrar tus gastos en pesos y dólares con el respaldo real de cada
              cotización e impuesto aplicado.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {isAuthenticated ? (
                <Link to={ROUTES.dashboard}>
                  <Button size="lg">
                    Ir al Dashboard
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </Link>
              ) : (
                <>
                  <Link to={ROUTES.login}>
                    <Button size="lg">
                      Iniciar sesión
                      <ArrowRight data-icon="inline-end" />
                    </Button>
                  </Link>
                  {publicRegistrationEnabled ? (
                    <Link to={ROUTES.register}>
                      <Button variant="outline" size="lg">
                        Crear cuenta
                      </Button>
                    </Link>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60 bg-background/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-8 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-foreground">pag.ar</span>
            <span>·</span>
            <span>Finanzas personales en ARS y USD</span>
          </div>
          <span>Argentina · UTC-3 · Decimal &amp; ROUND_HALF_UP</span>
        </div>
      </footer>
    </div>
  );
}
