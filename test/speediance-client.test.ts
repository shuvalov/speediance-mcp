import { describe, expect, it, vi } from "vitest";
import { SpeedianceApiError, SpeedianceClient } from "../src/speediance-client.js";

function createMockKV(): KVNamespace & { store: Map<string, string>; lastTtls: Map<string, number | undefined> } {
  const store = new Map<string, string>();
  const lastTtls = new Map<string, number | undefined>();

  const kv = {
    store,
    lastTtls,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }) {
      store.set(key, value);
      lastTtls.set(key, options?.expirationTtl);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };

  return kv as unknown as KVNamespace & {
    store: Map<string, string>;
    lastTtls: Map<string, number | undefined>;
  };
}

function jsonResponse(body: string | object, status = 200): Response {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return new Response(raw, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("SpeedianceClient", () => {
  it("performs two-step login, sends frozen headers, preserves 64-bit appUserId, and caches token in KV", async () => {
    const kv = createMockKV();
    const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];
    let loginCount = 0;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, headers, body: init?.body ? String(init.body) : undefined });

      if (url.endsWith("/app/v2/login/verifyIdentity")) {
        return jsonResponse({ code: 0, data: { isExist: true, hasPwd: true } });
      }
      if (url.endsWith("/app/v2/login/byPass")) {
        loginCount++;
        // Raw JSON with >2^53 appUserId to verify precision-preserving regex extraction.
        return jsonResponse(
          `{"code":0,"data":{"token":"tok-${loginCount}","appUserId":9007199254740993123}}`,
        );
      }
      if (url.includes("/app/v4/customTrainingTemplate/appPage")) {
        return jsonResponse({ code: 0, data: [{ id: 1, code: "abc", name: "Push" }] });
      }
      return jsonResponse({ code: 0, data: [] });
    });

    const client1 = new SpeedianceClient(
      {
        SPEEDIANCE_EMAIL: "athlete@example.com",
        SPEEDIANCE_PASSWORD: "secret",
        SPEEDIANCE_VERSION_CODE: "40400",
        SPEEDIANCE_REGION: "EU",
        SPEEDIANCE_TIMEZONE: "GMT+01:00",
        SPEEDIANCE_KV: kv,
      },
      { fetchFn: mockFetch, nowFn: () => 1766200000000 },
    );

    const workouts1 = await client1.listCustomWorkouts();
    expect(workouts1).toHaveLength(1);
    expect(loginCount).toBe(1);
    expect(kv.store.size).toBe(1);
    const kvKey = Array.from(kv.store.keys())[0]!;
    expect(kv.lastTtls.get(kvKey)).toBe(82800);

    const dataCall = calls.find((c) => c.url.includes("customTrainingTemplate/appPage"))!;
    expect(dataCall.url.startsWith("https://euapi.speediance.com/api")).toBe(true);
    expect(dataCall.headers.Versioncode).toBe("40400");
    expect(dataCall.headers["User-Agent"]).toBe("Dart/3.9 (dart:io)");
    expect(dataCall.headers.App_type).toBe("SOFTWARE");
    expect(dataCall.headers.Timezone).toBe("GMT+01:00");
    expect(dataCall.headers.Utc_offset).toBe("+0100");
    expect(dataCall.headers.Token).toBe("tok-1");
    expect(dataCall.headers.App_user_id).toBe("9007199254740993123");

    // Second client instance sharing KV must reuse cached token without logging in again.
    const client2 = new SpeedianceClient(
      {
        SPEEDIANCE_EMAIL: "athlete@example.com",
        SPEEDIANCE_PASSWORD: "secret",
        SPEEDIANCE_VERSION_CODE: "40400",
        SPEEDIANCE_REGION: "EU",
        SPEEDIANCE_KV: kv,
      },
      { fetchFn: mockFetch, nowFn: () => 1766200005000 },
    );
    await client2.listCustomWorkouts();
    expect(loginCount).toBe(1);
  });

  it("works gracefully when SPEEDIANCE_KV is unbound", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/app/v2/login/verifyIdentity")) {
        return jsonResponse({ code: 0, data: { isExist: true, hasPwd: true } });
      }
      if (url.endsWith("/app/v2/login/byPass")) {
        return jsonResponse({ code: 0, data: { token: "mem-tok", appUserId: 42 } });
      }
      return jsonResponse({ code: 0, data: [] });
    });

    const client = new SpeedianceClient(
      { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
      { fetchFn: mockFetch },
    );
    await client.listCustomWorkouts();
    await client.listCustomWorkouts();

    const loginCalls = mockFetch.mock.calls.filter(([u]) => String(u).includes("/byPass"));
    expect(loginCalls).toHaveLength(1);
  });

  it("invalidates token and retries exactly once on code 91 and HTTP 401", async () => {
    for (const mode of ["code91", "http401"] as const) {
      const kv = createMockKV();
      let loginCalls = 0;
      let dataCalls = 0;

      const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/app/v2/login/verifyIdentity")) {
          return jsonResponse({ code: 0, data: { isExist: true, hasPwd: true } });
        }
        if (url.endsWith("/app/v2/login/byPass")) {
          loginCalls++;
          return jsonResponse({ code: 0, data: { token: `fresh-${loginCalls}`, appUserId: 7 } });
        }
        dataCalls++;
        if (dataCalls === 1) {
          return mode === "code91"
            ? jsonResponse({ code: 91, message: "Token expired" })
            : jsonResponse({ message: "Unauthorized" }, 401);
        }
        return jsonResponse({ code: 0, data: [{ id: 10, code: "t10", name: "Legs" }] });
      });

      const client = new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p", SPEEDIANCE_KV: kv },
        { fetchFn: mockFetch },
      );

      // First request logs in and succeeds after one automatic re-login retry.
      const res = await client.listCustomWorkouts();
      expect(res).toHaveLength(1);
      expect(loginCalls).toBe(2);
      expect(dataCalls).toBe(2);
    }
  });

  it("does not loop infinitely if retry also returns 401", async () => {
    let loginCalls = 0;
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/app/v2/login/verifyIdentity")) {
        return jsonResponse({ code: 0, data: { isExist: true, hasPwd: true } });
      }
      if (url.endsWith("/app/v2/login/byPass")) {
        loginCalls++;
        return jsonResponse({ code: 0, data: { token: `tok-${loginCalls}`, appUserId: 7 } });
      }
      return jsonResponse({ message: "Unauthorized" }, 401);
    });

    const client = new SpeedianceClient(
      { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
      { fetchFn: mockFetch },
    );

    await expect(client.listCustomWorkouts()).rejects.toThrow(/after re-login retry/);
    expect(loginCalls).toBe(2);
  });

  it("surfaces explicit SPEEDIANCE_VERSION_CODE guidance on error code 98", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/app/v2/login/verifyIdentity")) {
        return jsonResponse({ code: 0, data: { isExist: true, hasPwd: true } });
      }
      if (url.endsWith("/app/v2/login/byPass")) {
        return jsonResponse({ code: 0, data: { token: "tok", appUserId: 7 } });
      }
      return jsonResponse({
        code: 98,
        message: "Please upgrade the APP version in System Setting",
      });
    });

    const client = new SpeedianceClient(
      {
        SPEEDIANCE_EMAIL: "a@b.com",
        SPEEDIANCE_PASSWORD: "p",
        SPEEDIANCE_VERSION_CODE: "40304",
      },
      { fetchFn: mockFetch },
    );

    let caught: unknown;
    try {
      await client.listCustomWorkouts();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SpeedianceApiError);
    const apiErr = caught as SpeedianceApiError;
    expect(apiErr.code).toBe(98);
    expect(apiErr.isVersionGated).toBe(true);
    expect(apiErr.message).toContain("SPEEDIANCE_VERSION_CODE");
    expect(apiErr.message).toContain("40304");
  });

  it("explains SSO password requirement when hasPwd is false and missing account when isExist is false", async () => {
    const mockNoPwd = vi.fn(async () =>
      jsonResponse({ code: 0, data: { isExist: true, hasPwd: false } }),
    );
    const clientNoPwd = new SpeedianceClient(
      { SPEEDIANCE_EMAIL: "sso@example.com", SPEEDIANCE_PASSWORD: "p" },
      { fetchFn: mockNoPwd },
    );
    await expect(clientNoPwd.login()).rejects.toThrow(/Google\/Apple SSO/i);

    const mockNoExist = vi.fn(async () =>
      jsonResponse({ code: 0, data: { isExist: false, hasPwd: false } }),
    );
    const clientNoExist = new SpeedianceClient(
      { SPEEDIANCE_EMAIL: "missing@example.com", SPEEDIANCE_PASSWORD: "p" },
      { fetchFn: mockNoExist },
    );
    await expect(clientNoExist.login()).rejects.toThrow(/does not exist/i);
  });
});
