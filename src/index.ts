import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import {
  SpeedianceClient,
  type Env,
  type SpeedianceClientOptions,
} from "./speediance-client.js";
import { registerAllTools } from "./tools/index.js";
import { SERVER_VERSION, verifyOwnerPassword } from "./auth.js";
import { handleAuthorize, OWNER_USER_ID, type OwnerProps } from "./oauth.js";

export { SERVER_VERSION, verifyBearerToken, verifyOwnerPassword } from "./auth.js";

export function createServer(env: Env, options?: SpeedianceClientOptions): McpServer {
  const server = new McpServer({
    name: "speediance-mcp",
    version: SERVER_VERSION,
  });
  const client = new SpeedianceClient(env, options);
  registerAllTools(server, client);
  return server;
}

const AUTHORIZE_PATH = "/authorize";
const TOKEN_PATH = "/oauth/token";
const REGISTER_PATH = "/oauth/register";
const MCP_PATH = "/mcp";

/**
 * Builds the OAuth 2.1 provider for one public origin. The issuer and the
 * canonical MCP resource URL are derived from the request origin, so the
 * Worker works on any *.workers.dev subdomain or custom domain without
 * post-deploy configuration.
 */
function buildProvider(origin: string, options?: SpeedianceClientOptions): OAuthProvider<Env> {
  const mcpApiHandler = {
    fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      const handler = createMcpHandler(() => createServer(env, options), {
        route: MCP_PATH,
        legacy: "stateless",
      });
      return handler(request, env, ctx);
    },
  };

  return new OAuthProvider<Env>({
    apiRoute: MCP_PATH,
    apiHandler: mcpApiHandler,
    defaultHandler: {
      async fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname === AUTHORIZE_PATH) {
          return handleAuthorize(request as unknown as Request, env);
        }
        return Response.json({ error: "Not Found" }, { status: 404 });
      },
    },
    authorizeEndpoint: `${origin}${AUTHORIZE_PATH}`,
    tokenEndpoint: `${origin}${TOKEN_PATH}`,
    clientRegistrationEndpoint: `${origin}${REGISTER_PATH}`,
    resourceMetadata: {
      resource: `${origin}${MCP_PATH}`,
      authorization_servers: [origin],
      resource_name: "Speediance Gym Monster MCP",
    },
    // Gemini, Claude and other MCP clients use either Dynamic Client
    // Registration or Client ID Metadata Documents; support both.
    clientIdMetadataDocumentEnabled: true,
    accessTokenTTL: 3600,
    refreshTokenTTL: 60 * 60 * 24 * 30,
    // Backwards-compatible static bearer: clients that cannot do OAuth may
    // still send `Authorization: Bearer <MCP_AUTH_TOKEN>`.
    async resolveExternalToken({ token, env }) {
      const ok = await verifyOwnerPassword(token, env.MCP_AUTH_TOKEN);
      if (!ok) return null;
      const props: OwnerProps = { userId: OWNER_USER_ID, via: "static-bearer" };
      return { props, audience: `${origin}${MCP_PATH}` };
    },
  });
}

export function createWorkerHandler(options?: SpeedianceClientOptions): ExportedHandler<Env> {
  const providers = new Map<string, OAuthProvider<Env>>();
  return {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      const url = new URL(request.url);

      if (url.pathname === "/health" && request.method === "GET") {
        return Response.json({ status: "ok", version: SERVER_VERSION });
      }

      if (!env.OAUTH_KV) {
        return Response.json(
          {
            error: "Server misconfigured",
            message:
              "OAUTH_KV binding is missing. Create a KV namespace and bind it as OAUTH_KV (Settings → Bindings).",
          },
          { status: 500 },
        );
      }

      const origin = url.origin;
      let provider = providers.get(origin);
      if (!provider) {
        provider = buildProvider(origin, options);
        providers.set(origin, provider);
      }
      // RFC 9728 path-inserted discovery is `/.well-known/oauth-protected-resource/mcp`
      // (advertised in the 401 challenge). Some clients only probe the root path, so
      // serve the same single-resource document there as well.
      if (url.pathname === "/.well-known/oauth-protected-resource") {
        const aliased = new URL(request.url);
        aliased.pathname = `/.well-known/oauth-protected-resource${MCP_PATH}`;
        return provider.fetch(new Request(aliased, request), env, ctx);
      }
      return provider.fetch(request, env, ctx);
    },
  };
}


export default createWorkerHandler();
