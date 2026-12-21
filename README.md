# Speediance Gym Monster 2 MCP Server

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/shuvalov/speediance-mcp)

Personal [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server for **Speediance Gym Monster 2** (and Gym Monster 1), running natively on the **Cloudflare Workers Free Tier** with stateless Streamable HTTP (`createMcpHandler` from `agents/mcp/server`, MCP SDK v2) and Workers KV caching.

---

## Architecture & Free-Tier Guardrails

- **Runtime:** Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), native ESM, zero Node-only code in `src/` (uses Web Standard `fetch` and `crypto.subtle`).
- **Transport:** Stateless Streamable HTTP via `createMcpHandler(createServer, { route: "/mcp", legacy: "stateless" })`. No Durable Objects or deprecated `McpAgent` class.
- **Auth:** `/mcp` is protected by standard **MCP OAuth 2.1** (required by Gemini; also works with Claude, ChatGPT, VS Code, Cursor) via [`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider) running in the same Worker: RFC 9728 protected resource metadata, `401` + `WWW-Authenticate: Bearer resource_metadata=…`, RFC 8414 authorization server metadata, Dynamic Client Registration (`/oauth/register`), Client ID Metadata Documents, PKCE (`S256`) authorization code flow (`/authorize`), and token/refresh/revocation (`/oauth/token`). Issuer and resource URLs are derived from the request origin, so no post-deploy configuration is needed (works on `*.workers.dev` and custom domains). A static `Authorization: Bearer <MCP_AUTH_TOKEN>` header is still accepted for non-OAuth clients (constant-time SHA-256 comparison). Unauthenticated `GET /health` returns `{ "status": "ok", "version": "1.1.0" }`.
- **CPU Budget (≤ 10 ms/request):** Single-pass telemetry aggregation in `src/normalizers.ts`; raw multi-kilobyte per-rep arrays are never returned to the MCP client.
- **Subrequest Budget (≤ 50/invocation):** No N+1 session fan-out in `list_sessions`, KV caching for auth tokens (23h TTL), exercise catalog (24h TTL), and normalized session details (7d TTL), and explicit caps on catalog enrichment (`<= 38` subrequests) and uncached exercise resolution (`<= 15` exercises).
- **Compatibility Flags:** `nodejs_compat` (because `agents/mcp/server` internally imports `AsyncLocalStorage` from `node:async_hooks`) and `global_fetch_strictly_public` (required by the OAuth provider to safely fetch Client ID Metadata Documents — blocks SSRF to private addresses).

---

## Option 1: One-Click Deploy to Cloudflare Wizard (Recommended)

Click the button above (or open https://deploy.workers.cloudflare.com/?url=https://github.com/shuvalov/speediance-mcp) to deploy everything from a single Cloudflare setup page with zero CLI usage:

1. **Clone into your GitHub account:** The wizard creates a fresh repository in your GitHub account — you can set it to **Private** right in the wizard. *(If deploying under `shuvalov`, where `speediance-mcp` already exists as the template repo, choose a distinct target repo name such as `speediance-mcp-live`.)*
2. **Auto-provision `SPEEDIANCE_KV` and `OAUTH_KV`:** Both namespaces are declared without hardcoded IDs in `wrangler.jsonc`, so Cloudflare/Wrangler auto-provisions them on first deploy and inherits the existing bindings on subsequent deploys (no placeholder IDs to replace and no duplicate-namespace errors).
3. **Enter encrypted Secrets:** Prompted directly from `.dev.vars.example` with inline descriptions from `package.json`:
   - `SPEEDIANCE_EMAIL` — your Speediance account email
   - `SPEEDIANCE_PASSWORD` — your standalone Speediance password *(Google/Apple SSO users: set a password first in the Speediance mobile app under **Profile → Settings**)*
   - `MCP_AUTH_TOKEN` — owner password you type on the OAuth consent page (also accepted as a static Bearer token) *(generate with `openssl rand -hex 32`)*
4. **Customize Variables (optional):** Adjust `SPEEDIANCE_REGION` (`Global` or `EU`), `SPEEDIANCE_TIMEZONE` (e.g. `Europe/Berlin` or `GMT+01:00`), `SPEEDIANCE_ACCOUNT_UNIT` (`kg` or `lbs`), and `SPEEDIANCE_VERSION_CODE` (`40400`).
5. **Deploy & Verify:** Cloudflare builds and deploys the Worker via Workers Builds. Then jump to [Verify & Connect an MCP Client](#verify--connect-an-mcp-client) below.

---

## Option 2: Direct Manual Import in Cloudflare Dashboard

If you prefer importing this repository directly without the wizard cloning a new repo:

### 1. Import This GitHub Repository
1. Open the [Cloudflare Dashboard](https://dash.cloudflare.com).
2. Go to **Workers & Pages → Create application → Import a repository** and select `speediance-mcp`.
3. Keep the default build/deploy configuration (`npm run build` / `wrangler deploy`).

### 2. KV Namespaces (`SPEEDIANCE_KV` & `OAUTH_KV`)
`wrangler.jsonc` declares `SPEEDIANCE_KV` and `OAUTH_KV` without hardcoded IDs, so Wrangler v4 **auto-provisions** any missing namespace on first deploy and **inherits** your existing bindings on subsequent deploys.

- If you already created or bound `SPEEDIANCE_KV` or `OAUTH_KV` under **Workers & Pages → `speediance-mcp` → Settings → Bindings**, those existing bindings are preserved automatically.
- If you want to pick specific namespaces manually instead of letting Wrangler create them, create them under **Storage & Databases → Workers KV** and bind them in **Settings → Bindings → Add → KV Namespace**.

### 3. Add Encrypted Secrets
Go to **Workers & Pages → `speediance-mcp` → Settings → Variables and Secrets** and add these **Secrets** (encrypted):

| Secret | Value |
| --- | --- |
| `SPEEDIANCE_EMAIL` | Your Speediance account email |
| `SPEEDIANCE_PASSWORD` | Your standalone Speediance password *(Google/Apple SSO users: set a password first in the Speediance mobile app under **Profile → Settings**)* |
| `MCP_AUTH_TOKEN` | Owner password for the OAuth consent page (also a static Bearer token) — generate with `openssl rand -hex 32` |

---

## Verify & Connect an MCP Client
1. Verify health (no auth required):
   ```bash
   curl https://<your-worker>.workers.dev/health
   # {"status":"ok","version":"1.1.0"}
   ```
2. Verify OAuth discovery (must return `401` with a `WWW-Authenticate: Bearer resource_metadata="…"` header, and JSON metadata):
   ```bash
   curl -i -X POST https://<your-worker>.workers.dev/mcp
   curl https://<your-worker>.workers.dev/.well-known/oauth-authorization-server
   ```
3. **Gemini / Claude / ChatGPT / VS Code / Cursor (OAuth):** add a remote MCP server with just the URL `https://<your-worker>.workers.dev/mcp` (no header). The client discovers the OAuth endpoints, registers itself, and opens a browser tab on `/authorize`. Enter your `MCP_AUTH_TOKEN` as the owner password and click **Allow**. Access tokens last 1 hour and refresh automatically for 30 days.
4. **Clients without OAuth support:** send `Authorization: Bearer <MCP_AUTH_TOKEN>` to the same URL.

> [!NOTE]
> The consent page is single-user: only someone who knows `MCP_AUTH_TOKEN` can authorize a client. Rotating that secret blocks new authorizations and static-Bearer access; to revoke already-issued OAuth grants as well, clear the `OAUTH_KV` namespace in the dashboard.

---

## Runtime Variables (`wrangler.jsonc` / Dashboard Variables)

| Variable | Default | Notes |
| --- | --- | --- |
| `SPEEDIANCE_VERSION_CODE` | `"40400"` | Sent as `Versioncode` header. `40400` corresponds to app v4.4.0 (required for Vita exercises). |
| `SPEEDIANCE_REGION` | `"Global"` | `"Global"` (`https://api2.speediance.com/api`) or `"EU"` (`https://euapi.speediance.com/api`). |
| `SPEEDIANCE_DEVICE_TYPE` | `"1"` | `1` = Gym Monster (shared by GM1 & GM2 upstream), `2` = Gym Pal, `3` = Velonix. |
| `SPEEDIANCE_ACCOUNT_UNIT` | `"kg"` | Account native weight unit: `"kg"` (metric, `unit=0`) or `"lbs"` (imperial, `unit=1`). |
| `SPEEDIANCE_TIMEZONE` | `"GMT+00:00"` | Sent in `Timezone` header (`GMT±hh:mm` or IANA name like `Europe/Berlin`). Determines "today" for scheduling. |

### Handling Speediance Error Code `98` (Stale `SPEEDIANCE_VERSION_CODE`)
If Speediance returns error code `98` (`"Please upgrade the APP version in System Setting"`) — or if newly released exercises disappear silently from `search_exercises` — bump `SPEEDIANCE_VERSION_CODE` in **Cloudflare Dashboard → `speediance-mcp` → Settings → Variables and Secrets** (for example, to `"40500"` or the latest Android/iOS build number) and re-run `search_exercises` with `forceRefresh: true`.

---

## Available MCP Tools

1. **`list_sessions`** (`startDate?`, `endDate?`, `limit` max 30) — Compact session summaries (ID, date, title, duration, calories, total volume, exercise count, namespace kind).
2. **`get_session_details`** (`sessionId`, `namespace?`) — Normalized per-exercise and per-set telemetry (auto-probes `program` → `course` → `free` namespaces).
3. **`search_exercises`** (`query?`, `muscleGroup?`, `equipment?`, `limit?`, `forceRefresh?`) — Searches the 24h KV-cached exercise catalog, returning `exerciseId`, muscles, supported modes, cable/unilateral metadata, and equipment.
4. **`list_workouts`** (`limit?`) — Lists saved custom workout templates.
5. **`create_workout`** (`name`, `exercises`, `dryRun?`) — Strictly Zod-validated workout authoring with `dryRun: true` preview before writing.
6. **`update_workout`** (`workoutId`, `name?`, `exerciseUpdates?`, `exercises?`, `dryRun?`) — Guarded fetch-merge-write that preserves untouched exercises, metadata, and RM presets (`templatePresetId != -1` requires explicit `clearPreset: true`).
7. **`schedule_workout`** (`workoutId`, `date`, `unschedule?`) — Schedules (`status: 1`) or unschedules (`status: 0`) a workout template on `YYYY-MM-DD`.

---

## Verified Upstream Speediance API Notes

All endpoints, headers, and data quirks were verified against [`stozo04/speediance-cli`](https://github.com/stozo04/speediance-cli) and [`ANPC86/SmartGymWorkoutManager`](https://github.com/ANPC86/SmartGymWorkoutManager):

- **Gym Monster 2 Flag:** Neither upstream repository defines a separate `deviceType` for Gym Monster 2. Both GM1 and GM2 use `deviceType = 1` (`2` = Gym Pal, `3` = Velonix).
- **Login Token Expiry:** Neither upstream login response (`POST /app/v2/login/byPass`) includes an explicit `expiresIn` field. Tokens are cached in `SPEEDIANCE_KV` with a 23-hour TTL and automatically invalidated + re-authenticated once on HTTP `401` or Speediance `code: 91`.
- **Account Weight Units:** Custom workout `weights` are stored verbatim in the account's native unit (`unit=0` kg, `unit=1` lbs), whereas library `recommendedWeight` is always kg. Set `SPEEDIANCE_ACCOUNT_UNIT` to match your Speediance app setting so `weightKg` inputs are never mis-scaled.
- **Dual-Cable Tension Spikes:** On dual-cable exercises, top-level `trainingInfoDetail.weights` reflects total cable tension (which spikes during acceleration). `src/normalizers.ts` reads `leftWeights` and `rightWeights` exclusively when present, falling back to `weights` only for single-cable/sparse captures.
- **Ragged Telemetry Arrays:** Per-rep arrays (`leftWatts`, `rightWatts`, `leftRopeSpeeds`, `leftAmplitudes`, etc.) can have different lengths within the same set. Channels are aggregated independently without zipping by index.
- **Timed & Vita Sets:** `completionMethod` `0`/`2` = duration in seconds, `1` = rep-based, `5` = timed window where `finishedCount` is reps achieved inside `targetCount` seconds. Vita exercises (`dataStatType == 6`) store resistance in `level` while `weights` is `0`.
- **`Timezone` Header Sensitivity:** Speediance parses `GMT±hh:mm` and IANA names (e.g. `Europe/Berlin`), but silently ignores `UTC±hh:mm` and falls back to `GMT`, which can cause same-day `POST /app/templateReservation` calls to fail with `code: 10`.
- **Unverified / Upstream Gaps:**
  - `TODO:` Confirm whether Gym Monster 2 introduces any distinct `deviceType` value or additional exercise metadata fields on live GM2 hardware (currently documented as `deviceType = 1` across upstream clients).
  - `TODO:` Confirm exact upstream session token TTL (not returned in `byPass` response; currently cached for 23 hours with automatic single re-login on `401` / `code: 91`).
  - `TODO:` Confirm whether timed custom workout creation requires `completionMethod: "2"` vs `selectCompletionMethod: "0"` + `completionMethod: "1"` on GM2 firmware (`speediance-cli` golden payloads use `selectCompletionMethod: "0"`, `completionMethod: "1"`, while `SmartGymWorkoutManager` uses `completionMethod: "2"`, `selectCompletionMethod: "1"`; this server matches `speediance-cli`'s verified golden format).

---

## Local Development & Verification

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in local credentials (never commit)

npm run typecheck                # tsc --noEmit
npm test                         # vitest run
npx wrangler deploy --dry-run    # verify Worker bundle
npm run dev                      # local dev server
```
