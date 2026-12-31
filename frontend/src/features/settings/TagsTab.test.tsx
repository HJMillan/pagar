import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { TagsTab } from "@/features/settings/TagsTab";
import { server } from "@/test/server";

function renderTagsTab() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <Toaster />
      <TagsTab />
    </QueryClientProvider>,
  );
}

describe("TagsTab", () => {
  beforeEach(() => {
    document.cookie = "csrf_token=test-csrf-token; path=/";
  });

  it("lists, creates, and deletes tags sending X-CSRF-Token", async () => {
    let tags = [
      {
        id: "tag-1",
        name: "Viaje",
        color_token: "category-2",
        created_at: "2026-12-29T00:00:00Z",
      },
    ];
    let createCsrf: string | null = null;
    let deleteCsrf: string | null = null;

    server.use(
      http.get("*/api/v1/tags", () => HttpResponse.json(tags)),
      http.post("*/api/v1/tags", async ({ request }) => {
        createCsrf = request.headers.get("X-CSRF-Token");
        const body = (await request.json()) as { name: string; color_token: string };
        const created = {
          id: "tag-2",
          name: body.name,
          color_token: body.color_token,
          created_at: "2026-12-30T00:00:00Z",
        };
        tags = [...tags, created];
        return HttpResponse.json(created, { status: 201 });
      }),
      http.delete("*/api/v1/tags/:tagId", ({ params, request }) => {
        deleteCsrf = request.headers.get("X-CSRF-Token");
        tags = tags.filter((t) => t.id !== params.tagId);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const user = userEvent.setup();
    renderTagsTab();

    expect(await screen.findByText("Viaje")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Nombre"), "Trabajo");
    await user.selectOptions(screen.getByLabelText("Color"), "category-1");
    await user.click(screen.getByRole("button", { name: /agregar etiqueta/i }));

    expect(await screen.findByText("Trabajo")).toBeInTheDocument();
    expect(createCsrf).toBe("test-csrf-token");

    await user.click(screen.getByRole("button", { name: "Eliminar etiqueta Viaje" }));
    await user.click(screen.getByRole("button", { name: "Eliminar" }));

    await waitFor(() => {
      expect(screen.queryByText("Viaje")).not.toBeInTheDocument();
    });
    expect(deleteCsrf).toBe("test-csrf-token");
  });
});
