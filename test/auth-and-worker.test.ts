import { describe, expect, it } from "vitest";
import { createWorkerHandler, SERVER_VERSION, verifyBearerToken } from "../src/index.js";
import type { Env } from "../src/speediance-client.js";

const mockCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    MCP_AUTH_TOKEN: "test-secret-token-12345",
    SPEEDIANCE_EMAIL: "user@example.com",
    SPEEDIANCE_PASSWORD: "secret-password",
    SPEEDIANCE_VERSION_CODE: "40400",
    ...overrides,
  };
}

describe("verifyBearerToken", () => {
  it("accepts exact Bearer token match", async () => {
    await expect(verifyBearerToken("Bearer abc123", "abc123")).resolves.toBe(true);
  });

  it("rejects missing, malformed, wrong, or different-length tokens", async () => {
    await expect(verifyBearerToken(null, "abc123")).resolves.toBe(false);
    await expect(verifyBearerToken("Basic abc123", "abc123")).resolves.toBe(false);
    await expect(verifyBearerToken("Bearer ", "abc123")).resolves.toBe(false);
    await expect(verifyBearerToken("Bearer wrong1", "abc123")).resolves.toBe(false);
    await expect(verifyBearerToken("Bearer abc123456", "abc123")).resolves.toBe(false);
    await expect(verifyBearerToken("Bearer abc123", undefined)).resolves.toBe(false);
    await expect(verifyBearerToken("Bearer abc123", "   ")).resolves.toBe(false);
  });
});

async function callWorker(request: Request, env: Env): Promise<Response> {
  const worker = createWorkerHandler();
  if (!worker.fetch) {
    throw new Error("worker.fetch is not defined");
  }
  return worker.fetch(
    request as unknown as Request<unknown, IncomingRequestCfProperties<unknown>>,
    env,
    mockCtx,
  );
}

describe("Worker entrypoint", () => {
  it("serves unauthenticated GET /health with no secrets", async () => {
    const res = await callWorker(new Request("http://localhost:8787/health"), makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: "ok", version: SERVER_VERSION });
  });

  it("returns 404 for unknown routes", async () => {
    const res = await callWorker(new Request("http://localhost:8787/unknown"), makeEnv());
    expect(res.status).toBe(404);
  });

  it("rejects /mcp requests with missing or invalid Bearer token before calling MCP handler", async () => {
    const env = makeEnv();

    const noAuth = await callWorker(
      new Request("http://localhost:8787/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      env,
    );
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get("WWW-Authenticate")).toBe("Bearer");

    const wrongAuth = await callWorker(
      new Request("http://localhost:8787/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer totally-wrong-token",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      env,
    );
    expect(wrongAuth.status).toBe(401);

    const missingServerSecret = await callWorker(
      new Request("http://localhost:8787/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-secret-token-12345",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      makeEnv({ MCP_AUTH_TOKEN: "" }),
    );
    expect(missingServerSecret.status).toBe(401);
  });

  it("accepts valid Bearer token on /mcp and lists all 7 tools via stateless createMcpHandler", async () => {
    const env = makeEnv();

    const res = await callWorker(
      new Request("http://localhost:8787/mcp", {
        method: "POST",
        headers: {
          Host: "localhost:8787",
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${env.MCP_AUTH_TOKEN}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      }),
      env,
    );

    expect(res.status).toBe(200);
    const text = await res.text();
    const payloadText = text.startsWith("event:") || text.includes("data:")
      ? text
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trim())
          .join("\n")
      : text;

    const json = JSON.parse(payloadText) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const toolNames = (json.result?.tools ?? []).map((t) => t.name).sort();
    expect(toolNames).toEqual([
      "create_workout",
      "get_session_details",
      "list_sessions",
      "list_workouts",
      "schedule_workout",
      "search_exercises",
      "update_workout",
    ]);
  });
});
