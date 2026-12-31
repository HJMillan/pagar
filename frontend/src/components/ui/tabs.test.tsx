import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { TabList, TabPanel } from "@/components/ui/tabs";

const ITEMS = [
  { id: "a", label: "Uno" },
  { id: "b", label: "Dos" },
  { id: "c", label: "Tres" },
] as const;

function Example() {
  const [value, setValue] = useState<"a" | "b" | "c">("a");
  return (
    <>
      <TabList
        ariaLabel="Prueba"
        items={ITEMS}
        value={value}
        onValueChange={setValue}
        panelId="demo"
      />
      <TabPanel id="demo" value={value}>
        Panel {value}
      </TabPanel>
    </>
  );
}

describe("TabList", () => {
  it("moves with arrows, Home and End using a single tab stop", async () => {
    const user = userEvent.setup();
    render(<Example />);

    await user.tab();
    expect(screen.getByRole("tab", { name: "Uno" })).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Dos" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Dos" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Uno" })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel", { name: "Dos" })).toHaveTextContent("Panel b");

    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Tres" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Uno" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}{Home}");
    expect(screen.getByRole("tab", { name: "Uno" })).toHaveFocus();
  });
});
