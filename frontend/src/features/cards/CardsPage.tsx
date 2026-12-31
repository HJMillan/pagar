import { useState } from "react";

import { TabList, TabPanel } from "@/components/ui/tabs";
import { CardsTab } from "@/features/cards/CardsTab";
import { InstallmentsTab } from "@/features/cards/InstallmentsTab";
import { StatementsTab } from "@/features/cards/StatementsTab";

type CardsSectionTab = "cards" | "statements" | "installments";

const CARD_TABS = [
  { id: "cards", label: "Tarjetas" },
  { id: "statements", label: "Resúmenes" },
  { id: "installments", label: "Cuotas y compromisos" },
] as const;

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

      <TabList
        ariaLabel="Secciones de tarjetas"
        items={CARD_TABS}
        value={activeTab}
        onValueChange={setActiveTab}
        panelId="cards-panel"
        variant="pills"
      />

      <TabPanel id="cards-panel" value={activeTab}>
        {activeTab === "cards" ? (
          <CardsTab />
        ) : activeTab === "statements" ? (
          <StatementsTab />
        ) : (
          <InstallmentsTab />
        )}
      </TabPanel>
    </div>
  );
}
