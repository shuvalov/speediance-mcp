# Speediance Gym Monster 2 MCP Server

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/shuvalov/speediance-mcp)

## What This Server Does

This server connects AI clients to your Speediance Gym Monster 2 or Gym Monster 1 account through the Model Context Protocol (MCP). It runs on the Cloudflare Workers Free Tier and uses Workers KV for cache and OAuth storage.

It exposes two endpoints:

- `POST /mcp` — MCP endpoint protected by OAuth 2.1 (required by Gemini) or a static Bearer token.
- `GET /health` — Status endpoint that does not require authentication. It returns `{"status":"ok","version":"1.1.0"}`.

### Tools

1. **`list_sessions`** (`startDate?`, `endDate?`, `limit?`) — Returns up to 30 session summaries with ID, date, title, duration, calories, total volume, and exercise count.
2. **`get_session_details`** (`sessionId`, `namespace?`) — Returns normalized per-exercise and per-set data for one session.
3. **`search_exercises`** (`query?`, `muscleGroup?`, `equipment?`, `limit?`, `forceRefresh?`) — Searches the exercise catalog and returns IDs, muscles, modes, RM presets, cable metadata, and equipment.
4. **`list_workouts`** (`limit?`) — Returns your custom workout templates.
5. **`create_workout`** (`name`, `exercises`, `dryRun?`) — Creates a custom workout template. Use `preset` (`gain_muscle`, `stamina`, or `strength`) and `rm` for adaptive load, or `weightKg` for fixed load. Set `dryRun` to `true` to preview the payload first.
6. **`update_workout`** (`workoutId`, `name?`, `exerciseUpdates?`, `exercises?`, `dryRun?`) — Updates a workout template and keeps unchanged fields. Pass `preset` and `rm` to set or change an adaptive RM preset.
7. **`schedule_workout`** (`workoutId`, `date`, `unschedule?`) — Schedules or removes a workout template for a `YYYY-MM-DD` date.

---

## How to Deploy

### Option 1: Deploy with the Cloudflare Wizard

1. Open the [Deploy to Cloudflare wizard](https://deploy.workers.cloudflare.com/?url=https://github.com/shuvalov/speediance-mcp).
2. Select a name and visibility (Public or Private) for your new GitHub repository.
3. If you deploy to the `shuvalov` account, select a different repository name such as `speediance-mcp-live`.
4. Enter these three encrypted secrets:
   - `SPEEDIANCE_EMAIL`: Your Speediance account email address.
   - `SPEEDIANCE_PASSWORD`: Your standalone Speediance password.
   - `MCP_AUTH_TOKEN`: Your password for OAuth login and static Bearer access. Generate it with `openssl rand -hex 32`.
5. If you use Google or Apple SSO, set a password in the Speediance app under **Profile → Settings**.
6. Change any optional variables if needed.
7. Select **Deploy**.

Cloudflare creates the `SPEEDIANCE_KV` and `OAUTH_KV` namespaces automatically. Cloudflare deploys the Worker with Workers Builds.

### Option 2: Import in the Cloudflare Dashboard

1. Open the [Cloudflare Dashboard](https://dash.cloudflare.com).
2. Go to **Workers & Pages → Create application → Import a repository**.
3. Select the `speediance-mcp` repository.
4. Keep the default build command (`npm run build`).
5. Keep the default deploy command (`wrangler deploy`).
6. Start the first deploy.
7. Open **Workers & Pages → `speediance-mcp` → Settings → Variables and Secrets**.
8. Add `SPEEDIANCE_EMAIL`, `SPEEDIANCE_PASSWORD`, and `MCP_AUTH_TOKEN` as encrypted secrets.
9. If you use Google or Apple SSO, set a password in the Speediance app under **Profile → Settings**.

`wrangler.jsonc` does not contain hardcoded KV namespace IDs. Wrangler creates `SPEEDIANCE_KV` and `OAUTH_KV` on the first deploy and keeps those bindings on later deploys. If you bind `SPEEDIANCE_KV` or `OAUTH_KV` manually under **Settings → Bindings**, Wrangler keeps your bindings.

---

## How to Connect an MCP Client

### 1. Verify the Deployment

Check the health endpoint (this endpoint does not require authentication):

```bash
curl https://<your-worker>.workers.dev/health
```

The response is `{"status":"ok","version":"1.1.0"}`.

Check OAuth discovery:

```bash
curl -i -X POST https://<your-worker>.workers.dev/mcp
curl https://<your-worker>.workers.dev/.well-known/oauth-authorization-server
```

The first command returns HTTP `401` with a `WWW-Authenticate` header that points to `resource_metadata`. The second command returns the OAuth 2.1 metadata document as JSON.

### 2. Connect an OAuth Client

Use this procedure for Gemini, Claude, ChatGPT, VS Code, or Cursor.

1. Add a remote MCP server with the URL `https://<your-worker>.workers.dev/mcp`.
2. Do not add an authorization header.
3. Start the connection in your client.
4. In the browser tab that opens, enter `MCP_AUTH_TOKEN` as the password.
5. Select **Allow**.

Access tokens are valid for 1 hour. Refresh tokens are valid for 30 days.

### 3. Connect a Client Without OAuth

1. Set the server URL to `https://<your-worker>.workers.dev/mcp`.
2. Send this HTTP header with each request: `Authorization: Bearer <MCP_AUTH_TOKEN>`.

### 4. Revoke Access

- To stop new OAuth logins and static Bearer access, change the `MCP_AUTH_TOKEN` secret.
- To revoke active OAuth grants, delete all keys in `OAUTH_KV` in the Cloudflare Dashboard.

---

## How to Configure Variables

Change these variables in `wrangler.jsonc` or in **Settings → Variables and Secrets**.

| Variable | Default | Description |
| --- | --- | --- |
| `SPEEDIANCE_VERSION_CODE` | `"40400"` | App version code sent in the `Versioncode` header. `40400` matches Speediance app v4.4.0. |
| `SPEEDIANCE_REGION` | `"Global"` | API region. Use `"Global"` (`https://api2.speediance.com/api`) or `"EU"` (`https://euapi.speediance.com/api`). |
| `SPEEDIANCE_DEVICE_TYPE` | `"1"` | Device type. Use `"1"` for Gym Monster 1 and 2, `"2"` for Gym Pal, or `"3"` for Velonix. |
| `SPEEDIANCE_ACCOUNT_UNIT` | `"kg"` | Weight unit. Match this value to your Speediance app (`"kg"` or `"lbs"`). |
| `SPEEDIANCE_TIMEZONE` | `"GMT+00:00"` | Timezone sent in the `Timezone` header (`GMT±hh:mm` or IANA name such as `Europe/Berlin`). Speediance uses this value to find the current date for `schedule_workout`. |

### Fix Speediance Error Code `98`

Error code `98` means `SPEEDIANCE_VERSION_CODE` is too old.

1. Open **Workers & Pages → `speediance-mcp` → Settings → Variables and Secrets**.
2. Increase `SPEEDIANCE_VERSION_CODE` to a newer app build number, such as `"40500"`.
3. Save the change.
4. Call `search_exercises` with `forceRefresh: true`.

---

## How to Run Locally

1. Run `npm install`.
2. Copy `.dev.vars.example` to `.dev.vars`.
3. Enter your local secrets in `.dev.vars`. Do not commit `.dev.vars`.
4. Run the checks or start the local server:

```bash
npm run typecheck             # Check TypeScript types
npm test                      # Run unit tests
npx wrangler deploy --dry-run # Verify the Worker bundle
npm run dev                   # Start the local server
```
