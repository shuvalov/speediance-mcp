import {
  AuthorizationError,
  CimdFetchError,
  type ConsentDescription,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { SERVER_VERSION, verifyOwnerPassword } from "./auth.js";
import type { Env } from "./speediance-client.js";

/** Single personal owner of this server; used as the OAuth grant subject. */
export const OWNER_USER_ID = "owner";

export interface OwnerProps {
  userId: string;
  via: "oauth" | "static-bearer";
}

const HTML_HEADERS = { "Content-Type": "text/html; charset=utf-8" } as const;

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0f1115;color:#e8e8ea;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
main{background:#181b22;border:1px solid #2a2f3a;border-radius:14px;padding:28px;max-width:440px;width:calc(100% - 32px)}
h1{font-size:1.25rem;margin:0 0 12px}p{line-height:1.5;color:#b9bcc6}strong{color:#fff}
label{display:block;margin:16px 0 6px;font-size:.9rem}
input[type=password]{width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #3a4150;background:#0f1115;color:#fff}
.row{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:10px;border-radius:8px;border:0;font-weight:600;cursor:pointer}
.ok{background:#4f7cff;color:#fff}.no{background:#2a2f3a;color:#e8e8ea}.warn{color:#ffb454}.err{color:#ff6b6b}
code{font-size:.85em}
</style></head><body><main>${body}</main></body></html>`;
}

export function consentPage(details: ConsentDescription, handle: string): string {
  const name = escapeHtml(details.clientName);
  const origin = details.clientDomain
    ? `Published by <strong>${escapeHtml(details.clientDomain)}</strong>.`
    : "This app registered itself; its name is not verified.";
  const loopback = details.redirectIsLoopback
    ? '<p class="warn">This sends access to an app on your computer. Continue only if you just started connecting from it.</p>'
    : "";
  return page(
    `Authorize ${details.clientName}`,
    `<h1>Allow ${name} to access your Speediance MCP server?</h1>
<p>${origin} Access will be sent to <strong>${escapeHtml(details.redirectHost)}</strong>.</p>
${loopback}
<form method="post">
  <input type="hidden" name="handle" value="${escapeHtml(handle)}">
  <label for="password">Owner password (<code>MCP_AUTH_TOKEN</code> secret)</label>
  <input id="password" type="password" name="password" autocomplete="current-password" required>
  <div class="row">
    <button class="ok" name="decision" value="approve">Allow</button>
    <button class="no" name="decision" value="deny" formnovalidate>Deny</button>
  </div>
</form>
<p style="font-size:.8rem;margin-top:18px">speediance-mcp v${escapeHtml(SERVER_VERSION)}</p>`,
  );
}

function errorPage(status: number, message: string): Response {
  return new Response(page("Authorization error", `<h1>Authorization error</h1><p class="err">${escapeHtml(message)}</p>`), {
    status,
    headers: HTML_HEADERS,
  });
}

function helpersFrom(env: Env): OAuthHelpers {
  const helpers = env.OAUTH_PROVIDER;
  if (!helpers) {
    throw new Error("OAuth provider helpers are unavailable (env.OAUTH_PROVIDER not injected).");
  }
  return helpers;
}

/**
 * `/authorize` endpoint: a single combined sign-in + consent page for the
 * one personal owner. The owner proves identity with the `MCP_AUTH_TOKEN`
 * secret (constant-time compared); approval then issues an OAuth code.
 */
export async function handleAuthorize(request: Request, env: Env): Promise<Response> {
  if (!env.OAUTH_KV) {
    return errorPage(500, "OAUTH_KV binding is missing. Bind a KV namespace as OAUTH_KV in Settings → Bindings.");
  }
  if (!env.MCP_AUTH_TOKEN || env.MCP_AUTH_TOKEN.trim().length === 0) {
    return errorPage(500, "MCP_AUTH_TOKEN secret is not configured on this Worker.");
  }

  const oauth = helpersFrom(env);
  try {
    if (request.method === "GET") {
      const authRequest = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      consent.headers.set("Content-Type", HTML_HEADERS["Content-Type"]);
      consent.headers.set("Cache-Control", "no-store");
      return new Response(consentPage(details, consent.handle), { headers: consent.headers });
    }

    if (request.method === "POST") {
      const form = await request.formData();
      const handle = String(form.get("handle") ?? "");

      if (form.get("decision") !== "approve") {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }

      const password = form.get("password");
      const ok = await verifyOwnerPassword(typeof password === "string" ? password : null, env.MCP_AUTH_TOKEN);
      if (!ok) {
        // Handle is not consumed, so the user can go back and retry.
        return errorPage(401, "Wrong owner password. Go back and try again.");
      }

      const approved = await oauth.approveConsent(request, handle);
      const props: OwnerProps = { userId: OWNER_USER_ID, via: "oauth" };
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: OWNER_USER_ID,
        metadata: { label: "speediance-mcp owner" },
        scope: approved.request.scope,
        props,
      });
      approved.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }

    return errorPage(405, "Method not allowed.");
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) {
      return Response.redirect(error.redirectTo, 302);
    }
    if (error instanceof AuthorizationError) {
      return errorPage(400, error.description);
    }
    if (error instanceof CimdFetchError) {
      return errorPage(400, "This app could not be verified (client metadata document unavailable).");
    }
    throw error;
  }
}
