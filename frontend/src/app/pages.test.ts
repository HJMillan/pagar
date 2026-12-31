import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPage, prefetchPrivatePages } from "@/app/pages";

const Page = () => null;

describe("loadPage", () => {
  afterEach(() => window.sessionStorage.clear());

  it("reloads once when a page file is missing after a deploy, then reports the error", async () => {
    const reload = vi.fn();
    const failing = () => Promise.reject(new Error("chunk missing"));

    void loadPage(failing, reload);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

    await expect(loadPage(failing, reload)).rejects.toThrow("chunk missing");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload while offline", async () => {
    const reload = vi.fn();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await expect(loadPage(() => Promise.reject(new Error("offline")), reload)).rejects.toThrow();
    expect(reload).not.toHaveBeenCalled();
    online.mockRestore();
  });

  it("clears the reload guard after a successful load", async () => {
    window.sessionStorage.setItem("pagar-chunk-reload", "1");
    await loadPage(() => Promise.resolve({ default: Page }));
    expect(window.sessionStorage.getItem("pagar-chunk-reload")).toBeNull();
  });

  it("opens pages and never reloads when the browser blocks storage", async () => {
    const reload = vi.fn();
    const storage = vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    await expect(loadPage(() => Promise.resolve({ default: Page }), reload)).resolves.toEqual({
      default: Page,
    });
    await expect(
      loadPage(() => Promise.reject(new Error("chunk missing")), reload),
    ).rejects.toThrow("chunk missing");
    expect(reload).not.toHaveBeenCalled();
    storage.mockRestore();
  });
});

describe("prefetchPrivatePages", () => {
  it("schedules the download with a timer where requestIdleCallback is missing", () => {
    vi.stubGlobal("requestIdleCallback", undefined);
    const schedule = vi.spyOn(window, "setTimeout").mockReturnValue(7 as never);
    const cancel = vi.spyOn(window, "clearTimeout");

    const stop = prefetchPrivatePages();
    expect(schedule).toHaveBeenCalledTimes(1);
    stop();
    expect(cancel).toHaveBeenCalledWith(7);

    schedule.mockRestore();
    cancel.mockRestore();
    vi.unstubAllGlobals();
  });
});
