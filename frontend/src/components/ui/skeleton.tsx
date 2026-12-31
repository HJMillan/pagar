import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-md bg-muted/70 motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

interface KpiGridSkeletonProps {
  count?: number;
  label?: string;
  className?: string;
}

function KpiGridSkeleton({
  count = 4,
  label = "Cargando indicadores...",
  className,
}: KpiGridSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-4", className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5"
        >
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

interface PageSectionSkeletonProps {
  rows?: number;
  label?: string;
  className?: string;
}

function PageSectionSkeleton({
  rows = 4,
  label = "Cargando contenido...",
  className,
}: PageSectionSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cn("flex flex-col gap-3", className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card/60 px-4 py-3.5"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/5 max-w-56" />
            <Skeleton className="h-3 w-3/5 max-w-72" />
          </div>
          <Skeleton className="h-5 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export { KpiGridSkeleton, PageSectionSkeleton, Skeleton };
