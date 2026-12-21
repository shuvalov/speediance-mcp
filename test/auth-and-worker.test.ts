import { beforeAll, describe, expect, it, vi } from "vitest";
import { createWorkerHandler, SERVER_VERSION, verifyBearerToken } from "../src/index.js";
import { escapeHtml } from "../src/oauth.js";
import type { Env } from "../src/speediance-client.js";

const ORIGIN = "https://speediance-mcp.example.workers.dev";
const OWNER_SECRET = "test-secret-token-12345";
const REDIRECT_URI = "https://client.example.com/callback";

const mockCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
  props: {},
} as unknown as ExecutionContext;

/** Minimal in-memory Workers KV implementation sufficient for the OAuth provider. */
class MemoryKV {
  store = new Map<string, { value: string; metadata?: unknown }>();

  async get(key: string, opts?: unknown): Promise<unknown> {
    const entry = this.store.get(key);
    if (!entry) return null;
    const type = typeof opts === "string" ? opts : (opts as { type?: string } | undefined)?.type;
    return type === "json" ? JSON.parse(entry.value) : entry.value;
  }

  async getWithMetadata(key: string, opts?: unknown): Promise<{ value: unknown; metadata: unknown }> {
    const value = await this.get(key, opts);
    return { value, metadata: this.store.get(key)?.metadata ?? null };
  }

  async put(key: string, value: string, opts?: { metadata?: unknown }): Promise<void> {
    this.store.set(key, { value: String(value), metadata: opts?.metadata });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(opts?: { prefix?: string }): Promise<unknown> {
    const prefix = opts?.prefix ?? "";
    const keys = [...this.store.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .map(([name, e]) => ({ name, metadata: e.metadata }));
    return { keys, list_complete: true, cacheStatus: null };
  }
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    MCP_AUTH_TOKEN: OWNER_SECRET,
    SPEEDIANCE_EMAIL: "user@example.com",
    SPEEDIANCE_PASSWORD: "secret-password",
    SPEEDIANCE_VERSION_CODE: "40400",
    OAUTH_KV: new MemoryKV() as unknown as KVNamespace,
    ...overrides,
  };
}

beforeAll(() => {
  // Mirrors wrangler.jsonc's compatibility flag so the provider enables CIMD as in production.
  vi.stubGlobal("Cloudflare", { compatibilityFlags: { global_fetch_strictly_public: true } });
});

const worker = createWorkerHandler();

async function callWorker(request: Request, env: Env): Promise<Response> {
  if (!worker.fetch) {
    throw new Error("worker.fetch is not defined");
  }
  return worker.fetch(
    request as unknown as Request<unknown, IncomingRequestCfProperties<unknown>>,
    env,
    mockCtx,
  );
}

function toolsListRequest(authorization?: string): Request {
  const headers: Record<string, string> = {
    // Node's Request does not synthesize Host; workerd always does.
    Host: new URL(ORIGIN).host,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (authorization) headers.Authorization = authorization;
  return new Request(`${ORIGIN}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
}

async function readToolNames(res: Response): Promise<string[]> {
  const text = await res.text();
  const payloadText = text.includes("data:")
    ? text
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("\n")
    : text;
  const json = JSON.parse(payloadText) as { result?: { tools?: Array<{ name: string }> } };
  return (json.result?.tools ?? []).map((t) => t.name).sort();
}

const ALL_TOOLS = [
  "browse_courses",
  "browse_programs",
  "create_workout",
  "delete_workout",
  "get_calendar",
  "get_course_details",
  "get_exercise_history",
  "get_program_details",
  "get_session_details",
  "get_training_stats",
  "get_workout_details",
  "list_sessions",
  "list_workouts",
  "schedule_course",
  "schedule_workout",
  "search_exercises",
  "update_workout",
];

function base64Url(bytes: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const challenge = base64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return { verifier, challenge };
}

function cookieHeader(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function registerClient(env: Env): Promise<string> {
  const res = await callWorker(
    new Request(`${ORIGIN}/oauth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Gemini <script>alert(1)</script>",
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }),
    }),
    env,
  );
  expect(res.status).toBe(201);
  const body = (await res.json()) as { client_id: string };
  return body.client_id;
}

async function startAuthorize(env: Env, clientId: string, challenge: string) {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz-state",
    resource: `${ORIGIN}/mcp`,
  });
  const res = await callWorker(new Request(`${ORIGIN}/authorize?${params.toString()}`), env);
  const html = await res.text();
  const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1] ?? "";
  return { res, html, handle, cookies: cookieHeader(res) };
}

function postConsent(handle: string, cookies: string, fields: Record<string, string>): Request {
  return new Request(`${ORIGIN}/authorize`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies, Origin: ORIGIN },
    body: new URLSearchParams({ handle, ...fields }).toString(),
  });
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

describe("escapeHtml", () => {
  it("escapes client-controlled strings", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).not.toMatch(/[<>"']/);
  });
});

describe("Worker entrypoint", () => {
  it("serves unauthenticated GET /health with no secrets", async () => {
    const res = await callWorker(new Request(`${ORIGIN}/health`), makeEnv());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", version: SERVER_VERSION });
  });

  it("returns 404 for unknown routes", async () => {
    const res = await callWorker(new Request(`${ORIGIN}/unknown`), makeEnv());
    expect(res.status).toBe(404);
  });

  it("returns an actionable 500 when OAUTH_KV is not bound", async () => {
    const res = await callWorker(toolsListRequest(), makeEnv({ OAUTH_KV: undefined }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).toContain("OAUTH_KV");
  });
});

describe("OAuth 2.1 discovery (MCP authorization spec)", () => {
  it("rejects unauthenticated /mcp with a 401 pointing at protected resource metadata", async () => {
    const res = await callWorker(toolsListRequest(), makeEnv());
    expect(res.status).toBe(401);
    const challenge = res.headers.get("WWW-Authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`);
  });

  it("rejects wrong bearer tokens and an unset owner secret", async () => {
    const wrong = await callWorker(toolsListRequest("Bearer totally-wrong-token"), makeEnv());
    expect(wrong.status).toBe(401);
    const unset = await callWorker(toolsListRequest(`Bearer ${OWNER_SECRET}`), makeEnv({ MCP_AUTH_TOKEN: "" }));
    expect(unset.status).toBe(401);
  });

  it("serves protected resource metadata derived from the request origin", async () => {
    const res = await callWorker(new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`), makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resource: string; authorization_servers: string[] };
    expect(body.resource).toBe(`${ORIGIN}/mcp`);
    expect(body.authorization_servers).toEqual([ORIGIN]);
  });

  it("also serves protected resource metadata at the root well-known path", async () => {
    const res = await callWorker(new Request(`${ORIGIN}/.well-known/oauth-protected-resource`), makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resource: string };
    expect(body.resource).toBe(`${ORIGIN}/mcp`);
  });

  it("serves RFC 8414 authorization server metadata with PKCE, DCR and CIMD", async () => {
    const res = await callWorker(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`), makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.issuer).toBe(ORIGIN);
    expect(body.authorization_endpoint).toBe(`${ORIGIN}/authorize`);
    expect(body.token_endpoint).toBe(`${ORIGIN}/oauth/token`);
    expect(body.registration_endpoint).toBe(`${ORIGIN}/oauth/register`);
    expect(body.code_challenge_methods_supported).toContain("S256");
    expect(body.client_id_metadata_document_supported).toBe(true);
  });
});

describe("OAuth 2.1 authorization code flow", () => {
  it("renders an escaped consent page and rejects a wrong owner password without consuming the handle", async () => {
    const env = makeEnv();
    const clientId = await registerClient(env);
    const { challenge } = await pkcePair();
    const { res, html, handle, cookies } = await startAuthorize(env, clientId, challenge);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&#60;script&#62;");
    expect(handle.length).toBeGreaterThan(0);

    const wrong = await callWorker(postConsent(handle, cookies, { decision: "approve", password: "nope" }), env);
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("Location")).toBeNull();

    // Same handle still works after the failed attempt.
    const ok = await callWorker(postConsent(handle, cookies, { decision: "approve", password: OWNER_SECRET }), env);
    expect(ok.status).toBe(302);
  });

  it("redirects with access_denied when the owner clicks Deny", async () => {
    const env = makeEnv();
    const clientId = await registerClient(env);
    const { challenge } = await pkcePair();
    const { handle, cookies } = await startAuthorize(env, clientId, challenge);
    const res = await callWorker(postConsent(handle, cookies, { decision: "deny" }), env);
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get("Location") ?? "");
    expect(location.searchParams.get("error")).toBe("access_denied");
    expect(location.searchParams.get("state")).toBe("xyz-state");
  });

  it("issues tokens via PKCE and the access token unlocks all 7 MCP tools", async () => {
    const env = makeEnv();
    const clientId = await registerClient(env);
    const { verifier, challenge } = await pkcePair();
    const { handle, cookies } = await startAuthorize(env, clientId, challenge);

    const approved = await callWorker(
      postConsent(handle, cookies, { decision: "approve", password: OWNER_SECRET }),
      env,
    );
    expect(approved.status).toBe(302);
    const location = new URL(approved.headers.get("Location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(REDIRECT_URI);
    expect(location.searchParams.get("state")).toBe("xyz-state");
    const code = location.searchParams.get("code") ?? "";
    expect(code.length).toBeGreaterThan(0);

    const tokenRes = await callWorker(
      new Request(`${ORIGIN}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          client_id: clientId,
          code_verifier: verifier,
          resource: `${ORIGIN}/mcp`,
        }).toString(),
      }),
      env,
    );
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as { access_token: string; refresh_token?: string; token_type: string };
    expect(tokens.token_type.toLowerCase()).toBe("bearer");
    expect(tokens.refresh_token).toBeTruthy();

    const mcpRes = await callWorker(toolsListRequest(`Bearer ${tokens.access_token}`), env);
    expect(mcpRes.status).toBe(200);
    expect(await readToolNames(mcpRes)).toEqual(ALL_TOOLS);
  });

  it("rejects a token exchange with the wrong PKCE verifier", async () => {
    const env = makeEnv();
    const clientId = await registerClient(env);
    const { challenge } = await pkcePair();
    const { handle, cookies } = await startAuthorize(env, clientId, challenge);
    const approved = await callWorker(
      postConsent(handle, cookies, { decision: "approve", password: OWNER_SECRET }),
      env,
    );
    const code = new URL(approved.headers.get("Location") ?? "").searchParams.get("code") ?? "";
    const tokenRes = await callWorker(
      new Request(`${ORIGIN}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          client_id: clientId,
          code_verifier: "x".repeat(50),
        }).toString(),
      }),
      env,
    );
    expect(tokenRes.status).toBe(400);
  });
});

describe("Static bearer fallback", () => {
  it("still accepts Authorization: Bearer <MCP_AUTH_TOKEN> for non-OAuth clients", async () => {
    const res = await callWorker(toolsListRequest(`Bearer ${OWNER_SECRET}`), makeEnv());
    expect(res.status).toBe(200);
    expect(await readToolNames(res)).toEqual(ALL_TOOLS);
  });
});
