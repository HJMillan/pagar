import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

const VARIANTS = {
  segmented: {
    list: "inline-flex rounded-lg border border-border bg-secondary/40 p-1",
    tab: "rounded-md px-3 py-1.5 text-xs max-md:min-h-9 sm:text-sm",
    active: "bg-card text-foreground shadow-sm dark:bg-accent",
    inactive: "text-muted-foreground hover:text-foreground",
  },
  pills: {
    list: "flex flex-wrap gap-2 border-b border-border pb-3",
    tab: "rounded-md px-3 py-1.5 text-sm max-md:min-h-10",
    active: "bg-secondary text-secondary-foreground",
    inactive: "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
  },
  block: {
    list: "grid grid-cols-2 gap-1 rounded-xl border border-border bg-background/70 p-1",
    tab: "rounded-lg px-3 py-2 text-xs sm:text-sm",
    active: "bg-secondary text-foreground shadow-sm",
    inactive: "text-muted-foreground hover:text-foreground",
  },
} as const;

interface TabListProps<T extends string> {
  items: readonly TabItem<T>[];
  value: T;
  onValueChange: (value: T) => void;
  ariaLabel: string;
  /** Id of the `TabPanel` these tabs control, when there is one. */
  panelId?: string;
  variant?: keyof typeof VARIANTS;
  className?: string;
  tabClassName?: string;
}

function getTabId(panelId: string, value: string): string {
  return `${panelId}-tab-${value}`;
}

/** Tab list following the WAI-ARIA pattern: one tab stop, arrows / Home / End to move. */
export function TabList<T extends string>({
  items,
  value,
  onValueChange,
  ariaLabel,
  panelId,
  variant = "segmented",
  className,
  tabClassName,
}: TabListProps<T>) {
  const styles = VARIANTS[variant];

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = items.length - 1;
    const targets: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const nextIndex = targets[event.key];
    const next = nextIndex === undefined ? undefined : items[nextIndex];
    if (nextIndex === undefined || !next) return;
    event.preventDefault();
    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]');
    tabs?.[nextIndex]?.focus();
    onValueChange(next.id);
  };

  return (
    <div role="tablist" aria-label={ariaLabel} className={cn(styles.list, className)}>
      {items.map((item, index) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={panelId ? getTabId(panelId, item.id) : undefined}
            aria-selected={active}
            aria-controls={panelId}
            tabIndex={active ? 0 : -1}
            onClick={() => onValueChange(item.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              "font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              styles.tab,
              active ? styles.active : styles.inactive,
              tabClassName,
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

interface TabPanelProps {
  id: string;
  value: string;
  className?: string;
  children: ReactNode;
}

export function TabPanel({ id, value, className, children }: TabPanelProps) {
  return (
    <div role="tabpanel" id={id} aria-labelledby={getTabId(id, value)} className={className}>
      {children}
    </div>
  );
}
