import { useState } from "react";

import { CardsTab } from "@/features/cards/CardsTab";
import { InstallmentsTab } from "@/features/cards/InstallmentsTab";
import { StatementsTab } from "@/features/cards/StatementsTab";
import { cn } from "@/lib/utils";

type CardsSectionTab = "cards" | "statements" | "installments";

export function CardsPage() {
  const [activeTab, setActiveTab] = useState<CardsSectionTab>("cards");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Tarjetas y cuotas</h1>
        <p className="text-sm text-muted-foreground">
          Administrá tus tarjetas, confirmá cotizaciones USD por resumen y seguí tus cuotas.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-3" role="tablist">
        {(
          [
            { id: "cards", label: "Tarjetas" },
            { id: "statements", label: "Resúmenes" },
            { id: "installments", label: "Cuotas y compromisos" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === tab.id
                ? "bg-secondary text-secondary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "cards" ? (
        <CardsTab />
      ) : activeTab === "statements" ? (
        <StatementsTab />
      ) : (
        <InstallmentsTab />
      )}
    </div>
  );
}
