import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ActionMenu } from "@/components/ui/action-menu";

describe("ActionMenu", () => {
  const onImport = vi.fn();
  const onExport = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    render(
      <>
        <ActionMenu
          label="Más acciones"
          items={[
            { label: "Importar", icon: null, onSelect: onImport },
            { label: "Exportar", icon: null, onSelect: onExport, disabled: true },
          ]}
        />
        <button type="button">Afuera</button>
      </>,
    );
  });

  const getTrigger = () => screen.getByRole("button", { name: "Más acciones" });

  it("works with the keyboard and gives the focus back", async () => {
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menu", { name: "Más acciones" })).toBeInTheDocument();
    expect(getTrigger()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menuitem", { name: "Importar" })).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Exportar" })).toHaveFocus();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onImport).toHaveBeenCalledOnce();
    expect(getTrigger()).toHaveFocus();

    await user.keyboard("{ArrowDown}{Escape}");
    expect(getTrigger()).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("closes when clicking outside and does not run a disabled action", async () => {
    const user = userEvent.setup();
    await user.click(getTrigger());
    await user.click(screen.getByRole("menuitem", { name: "Exportar" }));
    expect(onExport).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Afuera" }));
    expect(getTrigger()).toHaveAttribute("aria-expanded", "false");
  });
});
