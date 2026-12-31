import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

const source = readFileSync(path.resolve("public/sw.js"), "utf8");
const ORIGIN = "https://pag.test";

interface FakeResponse {
  ok: boolean;
  type: string;
  headers: Headers;
  clone: () => FakeResponse;
}

function response(contentType: string, ok = true): FakeResponse {
  const self: FakeResponse = {
    ok,
    type: "basic",
    headers: new Headers({ "content-type": contentType }),
    clone: () => self,
  };
  return self;
}

/** Runs the real sw.js against fakes and returns what it answers for one asset. */
async function requestAsset(fetchMock: (...args: unknown[]) => Promise<FakeResponse>) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const put = vi.fn(() => Promise.resolve());
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener;
    },
  };
  const caches = {
    match: () => Promise.resolve(undefined),
    open: () => Promise.resolve({ put }),
  };
  new Function("self", "caches", "fetch", source)(scope, caches, fetchMock);

  const pending: Promise<unknown>[] = [];
  let answer: Promise<FakeResponse> | undefined;
  listeners["fetch"]?.({
    request: { method: "GET", mode: "cors", url: `${ORIGIN}/assets/ExpensesPage-abc.js` },
    respondWith: (value: Promise<FakeResponse>) => {
      answer = value;
    },
    waitUntil: (value: Promise<unknown>) => pending.push(value),
  });
  const result = await answer;
  await Promise.all(pending);
  return { result, put };
}

describe("service worker assets", () => {
  it("stores a real build file", async () => {
    const script = response("application/javascript");
    const { result, put } = await requestAsset(vi.fn(() => Promise.resolve(script)));
    expect(result).toBe(script);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("never stores the HTML shell in place of a missing build file", async () => {
    const { put } = await requestAsset(vi.fn(() => Promise.resolve(response("text/html"))));
    expect(put).not.toHaveBeenCalled();
  });

  it("recovers when only the HTTP cache holds the wrong answer", async () => {
    const script = response("application/javascript");
    const fetchMock = vi
      .fn<(...args: unknown[]) => Promise<FakeResponse>>()
      .mockResolvedValueOnce(response("text/html"))
      .mockResolvedValueOnce(script);
    const { result, put } = await requestAsset(fetchMock);
    expect(result).toBe(script);
    expect(fetchMock.mock.calls[1]?.[1]).toEqual({ cache: "reload" });
    expect(put).toHaveBeenCalledTimes(1);
  });
});
