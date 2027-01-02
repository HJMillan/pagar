import { type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, ChevronDown, LogIn, Search } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/config/routes";
import { useCurrentUser } from "@/features/auth/useAuth";
import { HELP_SECTIONS, type HelpBlock, type HelpTopic } from "@/features/help/helpContent";
import { HELP_IMAGES } from "@/features/help/helpImages";
import { searchHelp } from "@/features/help/searchHelp";

/** With this many results or fewer, they are shown already open. */
const MAX_OPEN_RESULTS = 3;

/** Turns `**text**` into bold: the names of what is on screen. */
function renderText(value: string): ReactNode[] {
  return value.split("**").map((part, index) =>
    index % 2 === 1 ? (
      <strong key={index} className="font-semibold text-foreground">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}

function Block({ block }: { block: HelpBlock }) {
  if (block.kind === "text") return <p>{renderText(block.text)}</p>;
  if (block.kind === "image") {
    const { light, dark, width, height } = HELP_IMAGES[block.image];
    const shared = { alt: block.alt, width, height, loading: "lazy" } as const;
    const frame = "h-auto w-full rounded-lg border border-border";
    return (
      <figure className="flex max-w-sm flex-col gap-2">
        <img src={light} {...shared} className={`${frame} dark:hidden`} />
        <img src={dark} {...shared} className={`${frame} hidden dark:block`} />
        <figcaption className="text-sm">{block.caption}</figcaption>
      </figure>
    );
  }
  const List = block.kind === "steps" ? "ol" : "ul";
  return (
    <List
      className={`flex flex-col gap-2 pl-5 ${block.kind === "steps" ? "list-decimal" : "list-disc"}`}
    >
      {block.items.map((item) => (
        <li key={item}>{renderText(item)}</li>
      ))}
    </List>
  );
}

function Topic({ topic, defaultOpen }: { topic: HelpTopic; defaultOpen: boolean }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  return (
    <details
      id={topic.id}
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
      className="group scroll-mt-4 border-t border-border last:border-b"
    >
      <summary className="-mx-2 flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-sm px-2 py-3 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <h3 className="font-medium">{topic.title}</h3>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex max-w-prose flex-col gap-3 pb-5 leading-relaxed text-muted-foreground">
        {topic.blocks.map((block, index) => (
          <Block key={index} block={block} />
        ))}
      </div>
    </details>
  );
}

export function HelpPage() {
  const { hash, key: navigationKey } = useLocation();
  const { data: user } = useCurrentUser();
  const [query, setQuery] = useState("");

  const isSearching = query.trim() !== "";
  const sections = isSearching ? searchHelp(HELP_SECTIONS, query) : HELP_SECTIONS;
  const resultCount = sections.reduce((count, section) => count + section.topics.length, 0);

  // Opens and shows the topic of the link, also when it is followed again
  useEffect(() => {
    const target = hash ? document.getElementById(hash.slice(1)) : null;
    if (!target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target.scrollIntoView();
    (target.querySelector<HTMLElement>("summary") ?? target).focus({ preventScroll: true });
  }, [hash, navigationKey]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-5 py-8 sm:py-12">
        <header className="flex items-center justify-between">
          <Link to={ROUTES.home} className="text-lg font-semibold tracking-tight">
            pag<span className="text-muted-foreground">.ar</span>
          </Link>
          <Link
            to={user ? ROUTES.dashboard : ROUTES.login}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            {user ? <ArrowLeft data-icon="inline-start" /> : <LogIn data-icon="inline-start" />}
            {user ? "Volver a la app" : "Iniciar sesión"}
          </Link>
        </header>

        <main className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <h1 className="text-3xl font-semibold tracking-tight">Ayuda</h1>
            <div className="relative max-w-xl">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label="Buscar en la ayuda"
                placeholder="Ej. cuotas, cotización, contraseña"
                className="h-11 pl-9"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <p role="status" className="text-sm text-muted-foreground empty:hidden">
              {isSearching && resultCount > 0
                ? `${resultCount} ${resultCount === 1 ? "resultado" : "resultados"}`
                : null}
              {isSearching && resultCount === 0
                ? `No hay nada sobre «${query.trim()}». Probá con una sola palabra o con otra parecida.`
                : null}
            </p>
          </div>

          <div className="grid items-start gap-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
            <nav aria-label="Temas" className="lg:sticky lg:top-8">
              <ul className="flex flex-wrap gap-x-5 lg:flex-col">
                {HELP_SECTIONS.map((section) => (
                  <li key={section.id}>
                    <Link
                      to={{ hash: section.id }}
                      onClick={() => setQuery("")}
                      className="inline-flex min-h-10 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground lg:no-underline lg:hover:underline"
                    >
                      {section.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="flex flex-col gap-10">
              {sections.map((section) => (
                <section key={section.id} aria-labelledby={section.id}>
                  <h2
                    id={section.id}
                    tabIndex={-1}
                    className="scroll-mt-4 text-xl font-semibold tracking-tight focus:outline-none"
                  >
                    {section.title}
                  </h2>
                  <p className="mt-1 mb-4 text-sm text-muted-foreground">{section.summary}</p>
                  {section.topics.map((topic) => (
                    <Topic
                      key={isSearching ? `${topic.id}-${query}` : topic.id}
                      topic={topic}
                      defaultOpen={isSearching && resultCount <= MAX_OPEN_RESULTS}
                    />
                  ))}
                </section>
              ))}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
