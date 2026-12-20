import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import {
  SpeedianceClient,
  type Env,
  type SpeedianceClientOptions,
} from "./speediance-client.js";
import { registerAllTools } from "./tools/index.js";

export const SERVER_VERSION = "1.0.0";

const textEncoder = new TextEncoder();

type SubtleWithTimingSafeEqual = SubtleCrypto & {
  timingSafeEqual?: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
};

/**
 * Constant-time Bearer token check using fixed-length SHA-256 digests so
 * candidate length never leaks via early exit or byte-by-byte timing.
 */
export async function verifyBearerToken(
  authHeader: string | null,
  expectedToken: string | undefined,
): Promise<boolean> {
  if (!expectedToken || expectedToken.trim().length === 0) return false;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;

  const candidate = authHeader.slice("Bearer ".length);
  if (candidate.length === 0) return false;

  const [candidateDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", textEncoder.encode(expectedToken)),
  ]);

  const subtle = crypto.subtle as SubtleWithTimingSafeEqual;
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(candidateDigest, expectedDigest);
  }

  const a = new Uint8Array(candidateDigest);
  const b = new Uint8Array(expectedDigest);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function createServer(env: Env, options?: SpeedianceClientOptions): McpServer {
  const server = new McpServer({
    name: "speediance-mcp",
    version: SERVER_VERSION,
  });
  const client = new SpeedianceClient(env, options);
  registerAllTools(server, client);
  return server;
}

export function createWorkerHandler(options?: SpeedianceClientOptions): ExportedHandler<Env> {
  return {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      const url = new URL(request.url);

      if (url.pathname === "/health" && request.method === "GET") {
        return Response.json({ status: "ok", version: SERVER_VERSION });
      }

      if (url.pathname === "/mcp") {
        const handler = createMcpHandler(() => createServer(env, options), {
          route: "/mcp",
          legacy: "stateless",
        });

        // Allow CORS preflight requests to reach the MCP handler without credentials.
        if (request.method === "OPTIONS") {
          return handler(request, env, ctx);
        }

        const authorized = await verifyBearerToken(
          request.headers.get("Authorization"),
          env.MCP_AUTH_TOKEN,
        );
        if (!authorized) {
          return Response.json(
            { error: "Unauthorized" },
            {
              status: 401,
              headers: { "WWW-Authenticate": "Bearer" },
            },
          );
        }

        return handler(request, env, ctx);
      }

      return Response.json({ error: "Not Found" }, { status: 404 });
    },
  };
}

export default createWorkerHandler();
