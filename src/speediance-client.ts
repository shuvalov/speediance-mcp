import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import {
  normalizeSessionDetails,
  type NormalizedSessionDetail,
  type SessionNamespaceKind,
} from "./normalizers.js";

export type AccountUnit = "kg" | "lbs";
export type SessionNamespaceMode = "auto" | "program" | "course" | "free";

export interface Env {
  SPEEDIANCE_EMAIL?: string;
  SPEEDIANCE_PASSWORD?: string;
  MCP_AUTH_TOKEN?: string;
  SPEEDIANCE_VERSION_CODE?: string;
  SPEEDIANCE_REGION?: string;
  SPEEDIANCE_DEVICE_TYPE?: string;
  SPEEDIANCE_ACCOUNT_UNIT?: string;
  SPEEDIANCE_TIMEZONE?: string;
  SPEEDIANCE_KV?: KVNamespace;
  /** OAuth 2.1 grants, clients and tokens (required by @cloudflare/workers-oauth-provider). */
  OAUTH_KV?: KVNamespace;
  /** Injected by OAuthProvider into the default handler (used by /authorize). */
  OAUTH_PROVIDER?: OAuthHelpers;
}

export interface SpeedianceClientOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}

interface SpeedianceEnvelope {
  code: number;
  message?: string;
  msg?: string;
  data: unknown;
}

interface CachedSession {
  token: string;
  userId: string;
  cachedAt: number;
}

export interface SessionSummary {
  sessionId: string;
  date: string | null;
  title: string;
  durationSeconds: number;
  calories: number;
  totalVolume: number;
  exerciseCount: number | null;
  type: string;
  kind: SessionNamespaceKind;
}

export interface SupportedPreset {
  id: number;
  key: "gain_muscle" | "stamina" | "strength" | string;
  name: string;
  rmRange?: [number, number];
}

export interface CatalogExercise {
  exerciseId: number;
  defaultVariantId: number | null;
  name: string;
  category: string;
  primaryMuscle: string;
  secondaryMuscles: string[];
  bodyRegion: string;
  equipment: string[];
  isUnilateral: boolean;
  isBarbell: boolean;
  cablePosition: string | number | null;
  dataStatType: number | null;
  completionMethod: number | null;
  recommendedWeightKg: number | null;
  supportedModes: Array<{ code: number; name: string }> | ["vita_level"];
  supportedPresets?: SupportedPreset[];
}

export interface ResolvedExerciseMeta {
  exerciseId: number;
  actionLibraryId: number;
  name: string;
  isUnilateral: boolean;
  isBarbell: boolean;
  dataStatType: number | null;
  completionMethod: number | null;
  supportedPresets?: SupportedPreset[];
}

export interface CustomWorkoutSummary {
  id: number | string;
  code: string;
  name: string;
  totalCapacity: number | null;
  durationMinute: number | null;
  exerciseCount: number | null;
  deviceType: number | null;
  bgColor: number | null;
}

export interface CustomWorkoutAction {
  groupId: number;
  actionLibraryId: number;
  templatePresetId: number;
  setsAndReps: string;
  breakTime: string;
  breakTime2: string;
  sportMode: string;
  leftRight: string;
  selectCompletionMethod: string;
  completionMethod: string;
  countType: string;
  weights: string;
  counterweight2: string;
  counterweight?: string;
  level: string;
  capacity: number;
  [key: string]: unknown;
}

export interface CustomWorkoutDetail {
  id: number | string;
  code?: string;
  name: string;
  totalCapacity?: number;
  deviceType?: number;
  bgColor?: number;
  actionLibraryList?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface CustomWorkoutWritePayload {
  id?: number;
  name: string;
  actionLibraryList: CustomWorkoutAction[];
  totalCapacity: number;
  deviceType: number;
  bgColor: number;
}

export interface CalendarPlanEntry {
  entryId: number | string | null;
  code: string;
  courseId: number | null;
  title: string;
  isReservation: boolean;
  programName: string | null;
}

export interface CalendarDay {
  date: string;
  entries: CalendarPlanEntry[];
}

export interface ExerciseHistoryRow {
  date: string;
  oneRepMax: number | null;
  maxWeight: number | null;
  totalCapacity: number | null;
}

export interface ExerciseHistoryPr {
  value: number;
  date: string;
}

export interface ExerciseHistoryResult {
  exerciseId: number;
  page: number;
  pageSize: number;
  personalRecords: {
    bestOneRepMax: ExerciseHistoryPr | null;
    bestMaxWeight: ExerciseHistoryPr | null;
    bestVolume: ExerciseHistoryPr | null;
  };
  entries: ExerciseHistoryRow[];
}

export interface TrainingStatsResult {
  startDate: string;
  endDate: string;
  trainingTimeSeconds: number | null;
  calories: number | null;
  totalVolume: number | null;
  extraStats: Record<string, number>;
}

export interface CatalogCourse {
  courseId: number;
  title: string;
  durationMinute: number | null;
  difficultyId: number | null;
  difficulty: string;
  categories: string[];
  deviceType: number | null;
  trainedUserCount: number | null;
  isNew: boolean;
  isHot: boolean;
}

export interface CourseExerciseSummary {
  exerciseId: number | null;
  actionLibraryId: number | null;
  name: string;
  primaryMuscle: string;
  completionMethod: number | null;
  setsAndReps: string;
  recommendedWeightKg: number | null;
  burningTimesSeconds: number | null;
}

export interface CourseDetail {
  courseId: number;
  title: string;
  durationMinute: number | null;
  estimatedCalorie: number | null;
  estimatedCapacity: number | null;
  exercises: CourseExerciseSummary[];
}

export interface CatalogProgram {
  programId: number;
  name: string;
  description: string;
  weekCount: number | null;
  weekTrainingFrequency: number | null;
  difficultyId: number | null;
  difficulty: string;
  deviceType: number | null;
  isHot: boolean;
}

export interface ProgramDetail {
  programId: number;
  name: string;
  description: string;
  weekCount: number | null;
  weekTrainingFrequency: number | null;
  difficulty: string;
  weeks: Array<{
    week: number;
    days: Array<{
      day: number;
      isRestDay: boolean;
      courses: Array<{
        courseId: number;
        title: string;
        durationMinute: number | null;
      }>;
    }>;
  }>;
}

export const DEFAULT_VERSION_CODE = "40400";
export const DEFAULT_DEVICE_TYPE = 1;
export const DEFAULT_TIMEZONE = "GMT+00:00";

// Upstream login response has no expiresIn; cache slightly under 24 hours.
const SESSION_TOKEN_TTL_SECONDS = 23 * 60 * 60; // 82800s
const CATALOG_TTL_SECONDS = 24 * 60 * 60; // 86400s
const SESSION_DETAIL_TTL_SECONDS = 7 * 24 * 60 * 60; // 604800s
const CATALOG_CHUNK_SIZE = 50;
const CATALOG_MAX_SUBREQUESTS = 38;
const COURSES_MAX_PAGES = 15;
const PROGRAMS_MAX_PAGES = 10;
const MAX_UNCACHED_EXERCISE_RESOLVES = 15;
const CODE_TOKEN_EXPIRED = 91;
const CODE_VERSION_GATED = 98;
const CODE_PARAM_ERROR = 10;
const CODE_ALREADY_EXISTS = 14;

const DIFFICULTY_NAMES: Record<number, string> = {
  1: "Beginner",
  2: "Intermediate",
  3: "Advanced",
};

const MOBILE_DEVICES_HEADER =
  '{"brand":"google","device":"emulator64","deviceType":"sdk_gphone64","os":"","os_version":"31","manufacturer":"Google"}';

const BASE_URLS: Record<string, string> = {
  Global: "https://api2.speediance.com/api",
  EU: "https://euapi.speediance.com/api",
};

const BODY_REGION_NAMES: Record<number, string> = {
  11: "Chest",
  12: "Shoulder",
  13: "Back",
  14: "Glutes",
  15: "Legs",
  16: "Arms",
  17: "Abs",
};

export const RESISTANCE_TRAINING_MODES: Array<{ code: number; name: string }> = [
  { code: 1, name: "Standard" },
  { code: 2, name: "Eccentric" },
  { code: 3, name: "Isokinetic" },
  { code: 4, name: "Constant" },
  { code: 5, name: "Spotter" },
];

const KNOWN_TEMPLATE_PRESETS: Record<number, Omit<SupportedPreset, "id">> = {
  1: { key: "gain_muscle", name: "Gain Muscle (RM)", rmRange: [9, 13] },
  3: { key: "stamina", name: "Stamina (RM)", rmRange: [15, 20] },
  5: { key: "strength", name: "Strength (RM)", rmRange: [4, 9] },
};

function parseTemplatePresetList(raw: unknown): SupportedPreset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const presets: SupportedPreset[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const rawId = toNumber(item.id ?? item.templatePresetId ?? item.presetId);
    if (rawId === null) continue;
    const id = Math.trunc(rawId);
    if (id === -1 || seen.has(id)) continue;
    seen.add(id);
    const known = KNOWN_TEMPLATE_PRESETS[id];
    if (known) {
      presets.push({ id, ...known });
    } else {
      const label =
        (typeof item.name === "string" && item.name.trim()) ||
        (typeof item.templatePresetName === "string" && item.templatePresetName.trim()) ||
        `Preset ${id}`;
      presets.push({ id, key: `preset_${id}`, name: label });
    }
  }
  return presets;
}

export class SpeedianceApiError extends Error {
  readonly code: number;
  readonly status: number;
  readonly isAuthError: boolean;
  readonly isVersionGated: boolean;

  constructor(
    message: string,
    options: {
      code?: number;
      status?: number;
      isAuthError?: boolean;
      isVersionGated?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "SpeedianceApiError";
    this.code = options.code ?? -1;
    this.status = options.status ?? 0;
    this.isAuthError = options.isAuthError ?? false;
    this.isVersionGated = options.isVersionGated ?? false;
  }
}

function envelopeMessage(env: SpeedianceEnvelope): string {
  const msg = (env.message || env.msg || "").trim();
  return msg.length > 0 ? msg : "Unknown Speediance API error";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toInt(value: unknown, fallback: number): number {
  const n = toNumber(value);
  return n === null ? fallback : Math.trunc(n);
}

function toTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0) return false;
  if (typeof value === "string") {
    const s = value.trim();
    return s !== "" && s !== "0" && s !== "0.0" && s !== "false" && s !== "null";
  }
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function hasPayloadData(data: unknown): boolean {
  if (data === null || data === undefined) return false;
  if (Array.isArray(data)) return data.length > 0;
  if (typeof data === "object") return Object.keys(data).length > 0;
  if (typeof data === "string") {
    const trimmed = data.trim();
    return trimmed !== "" && trimmed !== "null" && trimmed !== "[]" && trimmed !== "{}";
  }
  return true;
}

function kindForSessionType(sessionType: number): SessionNamespaceKind {
  if (sessionType === 5) return "program";
  if (sessionType === 2 || sessionType === 6) return "course";
  if (sessionType >= 1) return "free";
  return "";
}

function formatUtcOffsetFromTimezone(timezone: string): string {
  const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(timezone);
  if (match) {
    return `${match[1]}${match[2]}${match[3]}`;
  }
  return "+0000";
}

function addCalendarDays(ymd: string, deltaDays: number): string {
  const parts = ymd.split("-").map(Number);
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function timestampToYmd(rawTs: unknown): string | null {
  const ts = toNumber(rawTs);
  if (ts === null || ts <= 0) return null;
  // Speediance occasionally mixes seconds and milliseconds (> 1e12).
  const ms = ts > 1_000_000_000_000 ? ts : ts * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += (view[i] ?? 0).toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Isolated HTTP client for the unofficial Speediance cloud API.
 * Handles frozen headers, KV-backed token caching, single 401/code-91 re-login retry,
 * error code 98 version-bump guidance, and graceful fallback when KV is unbound.
 */
export class SpeedianceClient {
  readonly baseUrl: string;
  readonly region: string;
  readonly versionCode: string;
  readonly deviceType: number;
  readonly accountUnit: AccountUnit;
  readonly timezone: string;

  private readonly email: string;
  private readonly password: string;
  private readonly kv: KVNamespace | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly memoryCache = new Map<string, { value: string; expiresAt: number }>();
  private sessionCacheKeyPromise: Promise<string> | null = null;
  private activeSession: CachedSession | null = null;

  constructor(env: Env, options: SpeedianceClientOptions = {}) {
    const rawRegion = env.SPEEDIANCE_REGION?.trim() || "Global";
    this.region = rawRegion === "EU" ? "EU" : "Global";
    this.baseUrl = BASE_URLS[this.region] ?? BASE_URLS.Global!;
    this.versionCode = env.SPEEDIANCE_VERSION_CODE?.trim() || DEFAULT_VERSION_CODE;
    this.deviceType = Math.max(1, toInt(env.SPEEDIANCE_DEVICE_TYPE, DEFAULT_DEVICE_TYPE));
    this.accountUnit = env.SPEEDIANCE_ACCOUNT_UNIT?.trim().toLowerCase() === "lbs" ? "lbs" : "kg";
    this.timezone = env.SPEEDIANCE_TIMEZONE?.trim() || DEFAULT_TIMEZONE;
    this.email = env.SPEEDIANCE_EMAIL?.trim() ?? "";
    this.password = env.SPEEDIANCE_PASSWORD ?? "";
    this.kv = env.SPEEDIANCE_KV;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  private getSessionCacheKey(): Promise<string> {
    if (!this.sessionCacheKeyPromise) {
      this.sessionCacheKeyPromise = sha256Hex(`${this.region}:${this.email}`).then(
        (hex) => `speediance:session:${hex.slice(0, 16)}`,
      );
    }
    return this.sessionCacheKeyPromise;
  }

  private async kvGetJson<T>(key: string): Promise<T | null> {
    if (this.kv) {
      try {
        const raw = await this.kv.get(key, "text");
        if (raw) return JSON.parse(raw) as T;
        return null;
      } catch {
        // Fall through to in-memory cache so transient KV errors do not crash local/dev runs.
      }
    }

    const mem = this.memoryCache.get(key);
    if (!mem) return null;
    if (this.nowFn() >= mem.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }
    try {
      return JSON.parse(mem.value) as T;
    } catch {
      this.memoryCache.delete(key);
      return null;
    }
  }

  private async kvPutJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const serialized = JSON.stringify(value);
    this.memoryCache.set(key, {
      value: serialized,
      expiresAt: this.nowFn() + ttlSeconds * 1000,
    });

    if (this.kv) {
      try {
        await this.kv.put(key, serialized, { expirationTtl: ttlSeconds });
      } catch {
        // Ignore KV write failures gracefully so requests continue via memory cache.
      }
    }
  }

  private async kvDelete(key: string): Promise<void> {
    this.memoryCache.delete(key);
    if (this.kv) {
      try {
        await this.kv.delete(key);
      } catch {
        // Ignore KV delete errors gracefully.
      }
    }
  }

  private buildHeaders(session: CachedSession | null): Record<string, string> {
    const headers: Record<string, string> = {
      "User-Agent": "Dart/3.9 (dart:io)",
      "Content-Type": "application/json",
      Timestamp: String(this.nowFn()),
      Utc_offset: formatUtcOffsetFromTimezone(this.timezone),
      Timezone: this.timezone,
      Versioncode: this.versionCode,
      "Accept-Language": "en",
      App_type: "SOFTWARE",
      Mobiledevices: MOBILE_DEVICES_HEADER,
    };

    if (session?.token) {
      headers.Token = session.token;
    }
    if (session?.userId) {
      headers.App_user_id = session.userId;
    }

    return headers;
  }

  private checkVersionGated(env: SpeedianceEnvelope, status: number): void {
    if (env.code === CODE_VERSION_GATED) {
      const msg = envelopeMessage(env);
      throw new SpeedianceApiError(
        `Speediance rejected Versioncode '${this.versionCode}' (code 98: ${msg}). Update SPEEDIANCE_VERSION_CODE in Cloudflare Dashboard → Worker → Settings → Variables and Secrets to match the latest Speediance mobile app version (e.g., '40500').`,
        { code: CODE_VERSION_GATED, status, isVersionGated: true },
      );
    }
  }

  private async rawRequest(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body: unknown | undefined,
    session: CachedSession | null,
  ): Promise<{ status: number; rawText: string; envelope: SpeedianceEnvelope }> {
    const url = `${this.baseUrl}${path}`;
    const init: RequestInit = {
      method,
      headers: this.buildHeaders(session),
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    const response = await this.fetchFn(url, init);
    const rawText = await response.text();

    if (response.status === 401) {
      return {
        status: 401,
        rawText,
        envelope: { code: CODE_TOKEN_EXPIRED, message: "HTTP 401 Unauthorized", data: null },
      };
    }

    if (!response.ok) {
      throw new SpeedianceApiError(
        `Speediance API ${method} ${path} failed with HTTP ${response.status}`,
        { status: response.status },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new SpeedianceApiError(
        `Speediance API ${method} ${path} returned non-JSON response`,
        { status: response.status },
      );
    }

    if (!isRecord(parsed) || typeof parsed.code !== "number") {
      throw new SpeedianceApiError(
        `Speediance API ${method} ${path} returned unexpected envelope shape`,
        { status: response.status },
      );
    }

    const envelope: SpeedianceEnvelope = {
      code: parsed.code,
      message: typeof parsed.message === "string" ? parsed.message : undefined,
      msg: typeof parsed.msg === "string" ? parsed.msg : undefined,
      data: parsed.data,
    };

    return { status: response.status, rawText, envelope };
  }

  private async getCachedSession(): Promise<CachedSession | null> {
    if (this.activeSession) return this.activeSession;
    const key = await this.getSessionCacheKey();
    const cached = await this.kvGetJson<CachedSession>(key);
    if (cached && typeof cached.token === "string" && cached.token.length > 0) {
      this.activeSession = cached;
      return cached;
    }
    return null;
  }

  private async clearCachedSession(): Promise<void> {
    this.activeSession = null;
    const key = await this.getSessionCacheKey();
    await this.kvDelete(key);
  }

  /**
   * Performs Speediance's two-step login:
   * 1. POST /app/v2/login/verifyIdentity
   * 2. POST /app/v2/login/byPass
   * Preserves 64-bit `appUserId` as an exact digit string from raw JSON text.
   */
  async login(): Promise<CachedSession> {
    if (!this.email || !this.password) {
      throw new SpeedianceApiError(
        "Missing SPEEDIANCE_EMAIL or SPEEDIANCE_PASSWORD. Set both as Secrets in Cloudflare Dashboard (or .dev.vars locally).",
        { isAuthError: true },
      );
    }

    const verifyRes = await this.rawRequest(
      "POST",
      "/app/v2/login/verifyIdentity",
      { type: 2, userIdentity: this.email },
      null,
    );
    this.checkVersionGated(verifyRes.envelope, verifyRes.status);
    if (verifyRes.envelope.code !== 0) {
      throw new SpeedianceApiError(
        `Speediance verifyIdentity failed (code ${verifyRes.envelope.code}): ${envelopeMessage(verifyRes.envelope)}`,
        { code: verifyRes.envelope.code, status: verifyRes.status, isAuthError: true },
      );
    }

    const verifyData = isRecord(verifyRes.envelope.data) ? verifyRes.envelope.data : {};
    if (verifyData.isExist === false) {
      throw new SpeedianceApiError(
        "Speediance account does not exist. Register in the official Speediance mobile app first.",
        { isAuthError: true },
      );
    }
    if (verifyData.hasPwd === false) {
      throw new SpeedianceApiError(
        "Speediance account has no standalone password set (e.g. Google/Apple SSO). Set a password in the Speediance mobile app (Profile → Settings) first.",
        { isAuthError: true },
      );
    }

    const loginRes = await this.rawRequest(
      "POST",
      "/app/v2/login/byPass",
      { userIdentity: this.email, password: this.password, type: 2 },
      null,
    );
    this.checkVersionGated(loginRes.envelope, loginRes.status);
    if (loginRes.envelope.code !== 0) {
      throw new SpeedianceApiError(
        `Speediance login failed (code ${loginRes.envelope.code}): ${envelopeMessage(loginRes.envelope)}`,
        { code: loginRes.envelope.code, status: loginRes.status, isAuthError: true },
      );
    }

    const loginData = isRecord(loginRes.envelope.data) ? loginRes.envelope.data : {};
    const token = typeof loginData.token === "string" ? loginData.token : "";
    // Extract appUserId directly from raw JSON text so 64-bit IDs never lose precision.
    const rawUserIdMatch = /"appUserId"\s*:\s*"?(\d+)"?/.exec(loginRes.rawText);
    const userId =
      rawUserIdMatch?.[1] ??
      (typeof loginData.appUserId === "string"
        ? loginData.appUserId
        : typeof loginData.appUserId === "number"
          ? String(loginData.appUserId)
          : "");

    if (!token || !userId) {
      throw new SpeedianceApiError(
        "Speediance login response was missing token or appUserId.",
        { isAuthError: true },
      );
    }

    const session: CachedSession = {
      token,
      userId,
      cachedAt: this.nowFn(),
    };
    this.activeSession = session;
    const key = await this.getSessionCacheKey();
    await this.kvPutJson(key, session, SESSION_TOKEN_TTL_SECONDS);
    return session;
  }

  /**
   * Executes an authenticated request with lazy login and exactly one automatic
   * cache invalidation + re-login retry on HTTP 401 or upstream code 91.
   */
  async request(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<SpeedianceEnvelope> {
    let session = await this.getCachedSession();
    if (!session) {
      session = await this.login();
    }

    let res = await this.rawRequest(method, path, body, session);
    if (res.status === 401 || res.envelope.code === CODE_TOKEN_EXPIRED) {
      await this.clearCachedSession();
      session = await this.login();
      res = await this.rawRequest(method, path, body, session);
    }

    this.checkVersionGated(res.envelope, res.status);

    if (res.status === 401 || res.envelope.code === CODE_TOKEN_EXPIRED) {
      throw new SpeedianceApiError(
        `Speediance authentication failed after re-login retry (HTTP ${res.status}, code ${res.envelope.code}).`,
        { code: res.envelope.code, status: res.status, isAuthError: true },
      );
    }

    return res.envelope;
  }

  /**
   * Lists completed training sessions in [startDate, endDate] inclusive.
   * Queries endDate + 1 day upstream because Speediance treats endDate as exclusive.
   */
  async listSessions(params: {
    startDate: string;
    endDate: string;
    limit: number;
  }): Promise<SessionSummary[]> {
    const queryEnd = addCalendarDays(params.endDate, 1);
    const env = await this.request(
      "GET",
      `/mobile/v2/report/userTrainingDataRecord?startDate=${encodeURIComponent(params.startDate)}&endDate=${encodeURIComponent(queryEnd)}`,
    );

    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch Speediance sessions (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }

    const rows = Array.isArray(env.data) ? env.data : [];
    const summaries: Array<{ sortTs: number; summary: SessionSummary }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!isRecord(r)) continue;

      const startTs = toNumber(r.startTimestamp) ?? 0;
      const endTs = toNumber(r.endTimestamp) ?? 0;
      const primaryTs = startTs > 0 ? startTs : endTs;
      const date = timestampToYmd(primaryTs);

      if (date !== null && (date < params.startDate || date > params.endDate)) {
        continue;
      }

      const rawId = toNumber(r.trainingId);
      const id = rawId && rawId > 0 ? rawId : (toNumber(r.id) ?? 0);
      if (id <= 0) continue;

      const title =
        typeof r.title === "string" && r.title.trim().length > 0 ? r.title.trim() : "Workout";
      const type =
        typeof r.courseTypeStr === "string" && r.courseTypeStr.trim().length > 0
          ? r.courseTypeStr.trim()
          : typeof r.courseCategoryName === "string"
            ? r.courseCategoryName.trim()
            : "";
      const sessionType = toInt(r.type, 0);
      const exerciseCount =
        toNumber(r.actionNum) ?? toNumber(r.finishedActionNum) ?? null;

      summaries.push({
        sortTs: primaryTs > 1_000_000_000_000 ? primaryTs : primaryTs * 1000,
        summary: {
          sessionId: String(Math.trunc(id)),
          date,
          title,
          durationSeconds: toInt(r.trainingTime, 0),
          calories: toInt(r.calorie, 0),
          totalVolume: toNumber(r.totalCapacity) ?? 0,
          exerciseCount: exerciseCount === null ? null : Math.trunc(exerciseCount),
          type,
          kind: kindForSessionType(sessionType),
        },
      });
    }

    summaries.sort((a, b) => b.sortTs - a.sortTs);
    return summaries.slice(0, Math.min(Math.max(params.limit, 1), 30)).map((item) => item.summary);
  }

  /**
   * Fetches and normalizes a single session's detail across Speediance's three
   * namespaces (program, course, free). Results are cached in KV for 7 days.
   */
  async getSessionDetails(
    sessionId: string,
    namespace: SessionNamespaceMode = "auto",
  ): Promise<NormalizedSessionDetail> {
    const cacheKey = `speediance:session-detail:v1:${namespace}:${sessionId}`;
    const cached = await this.kvGetJson<NormalizedSessionDetail>(cacheKey);
    if (cached) return cached;

    const encodedId = encodeURIComponent(sessionId);
    const probeOrder: Array<{
      kind: Exclude<SessionNamespaceKind, "">;
      infoPath: string;
      detailPath: string;
    }> =
      namespace === "program"
        ? [
            {
              kind: "program",
              infoPath: `/app/trainingInfo/cttTrainingInfo/${encodedId}`,
              detailPath: `/app/trainingInfo/cttTrainingInfoDetail/${encodedId}`,
            },
          ]
        : namespace === "course"
          ? [
              {
                kind: "course",
                infoPath: `/app/trainingInfo/courseTrainingInfo/${encodedId}`,
                detailPath: `/app/trainingInfo/courseTrainingInfoDetail/${encodedId}`,
              },
            ]
          : namespace === "free"
            ? [
                {
                  kind: "free",
                  infoPath: `/app/trainingInfo/freeTraining/${encodedId}`,
                  detailPath: `/app/trainingInfo/freeTrainingDetail/${encodedId}`,
                },
              ]
            : [
                {
                  kind: "program",
                  infoPath: `/app/trainingInfo/cttTrainingInfo/${encodedId}`,
                  detailPath: `/app/trainingInfo/cttTrainingInfoDetail/${encodedId}`,
                },
                {
                  kind: "course",
                  infoPath: `/app/trainingInfo/courseTrainingInfo/${encodedId}`,
                  detailPath: `/app/trainingInfo/courseTrainingInfoDetail/${encodedId}`,
                },
                {
                  kind: "free",
                  infoPath: `/app/trainingInfo/freeTraining/${encodedId}`,
                  detailPath: `/app/trainingInfo/freeTrainingDetail/${encodedId}`,
                },
              ];

    let matchedKind: SessionNamespaceKind = "";
    let matchedInfo: unknown = null;
    let matchedDetail: unknown = null;

    for (const probe of probeOrder) {
      const infoEnv = await this.request("GET", probe.infoPath);
      const detailEnv = await this.request("GET", probe.detailPath);
      const infoData = infoEnv.code === 0 ? infoEnv.data : null;
      const detailData = detailEnv.code === 0 ? detailEnv.data : null;
      if (hasPayloadData(infoData) || hasPayloadData(detailData)) {
        matchedKind = probe.kind;
        matchedInfo = infoData;
        matchedDetail = detailData;
        break;
      }
    }

    const normalized = normalizeSessionDetails(sessionId, matchedKind, matchedInfo, matchedDetail);
    if (matchedKind !== "") {
      await this.kvPutJson(cacheKey, normalized, SESSION_DETAIL_TTL_SECONDS);
    }
    return normalized;
  }

  private catalogCacheKey(): string {
    return `speediance:catalog:v1:dev-${this.deviceType}:ver-${this.versionCode}`;
  }

  /**
   * Returns the compact KV-cached exercise catalog (24-hour TTL).
   * Enforces a hard subrequest ceiling well below Cloudflare Workers' 50-subrequest limit.
   */
  async getExerciseCatalog(
    forceRefresh = false,
  ): Promise<{ exercises: CatalogExercise[]; fromCache: boolean; truncated: boolean }> {
    const cacheKey = this.catalogCacheKey();
    if (!forceRefresh) {
      const cached = await this.kvGetJson<CatalogExercise[]>(cacheKey);
      if (cached && cached.length > 0) {
        return { exercises: cached, fromCache: true, truncated: false };
      }
    }

    let subrequests = 0;
    let truncated = false;

    const accessoryMap = new Map<string, string>();
    const accessoriesEnv = await this.request("GET", "/app/accessories/list");
    subrequests++;
    if (accessoriesEnv.code === 0 && Array.isArray(accessoriesEnv.data)) {
      for (const acc of accessoriesEnv.data) {
        if (!isRecord(acc)) continue;
        const aid = acc.id;
        const name = typeof acc.name === "string" ? acc.name.trim() : "";
        if (aid !== undefined && aid !== null && name) {
          accessoryMap.set(String(aid), name);
        }
      }
    }

    const tabsEnv = await this.request(
      "GET",
      `/app/actionLibraryTab/list?deviceType=${this.deviceType}`,
    );
    subrequests++;
    if (tabsEnv.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch exercise library tabs (code ${tabsEnv.code}): ${envelopeMessage(tabsEnv)}`,
        { code: tabsEnv.code },
      );
    }

    const tabs = Array.isArray(tabsEnv.data) ? tabsEnv.data : [];
    const byId = new Map<number, CatalogExercise>();
    const orderedIds: number[] = [];

    for (const tab of tabs) {
      if (!isRecord(tab) || toTruthy(tab.isCustom)) continue;
      if (subrequests >= CATALOG_MAX_SUBREQUESTS) {
        truncated = true;
        break;
      }

      const tabId = tab.id;
      if (tabId === undefined || tabId === null) continue;
      const tabName = typeof tab.name === "string" ? tab.name.trim() : "";

      const groupsEnv = await this.request(
        "GET",
        `/app/actionLibraryGroup/trainingPartGroup?tabId=${encodeURIComponent(String(tabId))}&deviceTypeList=${this.deviceType}`,
      );
      subrequests++;
      if (groupsEnv.code !== 0 || !Array.isArray(groupsEnv.data)) continue;

      for (const group of groupsEnv.data) {
        if (!isRecord(group) || !Array.isArray(group.actionLibraryGroupList)) continue;
        for (const action of group.actionLibraryGroupList) {
          if (!isRecord(action)) continue;
          const eid = toNumber(action.id);
          if (eid === null || eid <= 0) continue;
          const intId = Math.trunc(eid);
          if (byId.has(intId)) continue;

          orderedIds.push(intId);
          byId.set(intId, {
            exerciseId: intId,
            defaultVariantId: null,
            name: typeof action.title === "string" ? action.title.trim() : `Exercise ${intId}`,
            category: tabName,
            primaryMuscle: "",
            secondaryMuscles: [],
            bodyRegion: "General",
            equipment: ["Standard"],
            isUnilateral: false,
            isBarbell: false,
            cablePosition: null,
            dataStatType: null,
            completionMethod: null,
            recommendedWeightKg: null,
            supportedModes: RESISTANCE_TRAINING_MODES,
          });
        }
      }
    }

    // Batch enrich metadata in chunks of 50 IDs within the free-tier subrequest guardrail.
    for (let i = 0; i < orderedIds.length; i += CATALOG_CHUNK_SIZE) {
      if (subrequests >= CATALOG_MAX_SUBREQUESTS) {
        truncated = true;
        break;
      }
      const chunk = orderedIds.slice(i, i + CATALOG_CHUNK_SIZE);
      const query = chunk.map((id) => `ids=${id}`).join("&");
      const detEnv = await this.request("GET", `/app/actionLibraryGroup/list?${query}`);
      subrequests++;
      if (detEnv.code !== 0 || !Array.isArray(detEnv.data)) continue;

      for (const row of detEnv.data) {
        if (!isRecord(row)) continue;
        const rawId = toNumber(row.id);
        if (rawId === null) continue;
        const existing = byId.get(Math.trunc(rawId));
        if (!existing) continue;

        const variants = Array.isArray(row.actionLibraryList) ? row.actionLibraryList : [];
        const firstVariant = variants[0];
        if (isRecord(firstVariant)) {
          const vid = toNumber(firstVariant.id);
          if (vid !== null) existing.defaultVariantId = Math.trunc(vid);
        }

        if (typeof row.mainMuscleGroupName === "string" && row.mainMuscleGroupName.trim()) {
          existing.primaryMuscle = row.mainMuscleGroupName.trim();
        }

        if (Array.isArray(row.auxiliaryMuscleGroupList)) {
          const aux: string[] = [];
          for (const a of row.auxiliaryMuscleGroupList) {
            if (isRecord(a) && typeof a.muscleGroupName === "string" && a.muscleGroupName.trim()) {
              aux.push(a.muscleGroupName.trim());
            }
          }
          existing.secondaryMuscles = aux;
        }

        const regionId = toNumber(row.trainingPartId2);
        if (regionId !== null && BODY_REGION_NAMES[Math.trunc(regionId)]) {
          existing.bodyRegion = BODY_REGION_NAMES[Math.trunc(regionId)]!;
        }

        if (typeof row.accessories === "string" && row.accessories.trim()) {
          const accNames: string[] = [];
          const parts = row.accessories.split(",");
          for (const part of parts) {
            const key = part.trim();
            if (!key) continue;
            accNames.push(accessoryMap.get(key) ?? `Accessory ${key}`);
          }
          if (accNames.length > 0) existing.equipment = accNames;
        }

        const dataStatType = toNumber(row.dataStatType);
        existing.dataStatType = dataStatType;
        existing.completionMethod = toNumber(row.completionMethod);
        existing.isUnilateral = toNumber(row.isLeftRight) === 1;
        existing.isBarbell = toNumber(row.isBarbell) === 1;
        existing.recommendedWeightKg = toNumber(row.recommendedWeight);
        existing.cablePosition =
          typeof row.outPosition === "string" || typeof row.outPosition === "number"
            ? row.outPosition
            : null;
        existing.supportedModes = dataStatType === 6 ? ["vita_level"] : RESISTANCE_TRAINING_MODES;
        const supportedPresets = parseTemplatePresetList(row.templatePresetList);
        if (supportedPresets.length > 0) {
          existing.supportedPresets = supportedPresets;
        }
      }
    }

    const exercises: CatalogExercise[] = [];
    for (const id of orderedIds) {
      const entry = byId.get(id);
      if (entry) exercises.push(entry);
    }

    if (exercises.length > 0) {
      await this.kvPutJson(cacheKey, exercises, CATALOG_TTL_SECONDS);
    }

    return { exercises, fromCache: false, truncated };
  }

  /**
   * Resolves variant ID (`actionLibraryId`), unilateral flag, and Vita `dataStatType`
   * for workout authoring. Uses the KV-cached catalog first and falls back to live
   * lookups capped at MAX_UNCACHED_EXERCISE_RESOLVES to stay well under 50 subrequests.
   */
  async resolveExercisesForWrite(
    exerciseIds: number[],
  ): Promise<Map<number, ResolvedExerciseMeta>> {
    const uniqueIds = Array.from(new Set(exerciseIds));
    const resolved = new Map<number, ResolvedExerciseMeta>();

    const cachedCatalog = await this.kvGetJson<CatalogExercise[]>(this.catalogCacheKey());
    const catalogById = new Map<number, CatalogExercise>();
    if (cachedCatalog) {
      for (const item of cachedCatalog) {
        catalogById.set(item.exerciseId, item);
      }
    }

    const missingIds: number[] = [];
    for (const id of uniqueIds) {
      const hit = catalogById.get(id);
      if (hit && hit.defaultVariantId !== null) {
        resolved.set(id, {
          exerciseId: hit.exerciseId,
          actionLibraryId: hit.defaultVariantId,
          name: hit.name,
          isUnilateral: hit.isUnilateral,
          isBarbell: hit.isBarbell,
          dataStatType: hit.dataStatType,
          completionMethod: hit.completionMethod,
          ...(hit.supportedPresets ? { supportedPresets: hit.supportedPresets } : {}),
        });
      } else {
        missingIds.push(id);
      }
    }

    if (missingIds.length === 0) {
      return resolved;
    }

    if (missingIds.length > MAX_UNCACHED_EXERCISE_RESOLVES) {
      throw new SpeedianceApiError(
        `Too many uncached exercises (${missingIds.length}). Run search_exercises first to warm the KV cache, or limit to ${MAX_UNCACHED_EXERCISE_RESOLVES} uncached exercises per request.`,
      );
    }

    const query = missingIds.map((id) => `ids=${id}`).join("&");
    const batchEnv = await this.request("GET", `/app/actionLibraryGroup/list?${query}`);
    if (batchEnv.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to resolve exercise metadata (code ${batchEnv.code}): ${envelopeMessage(batchEnv)}`,
        { code: batchEnv.code },
      );
    }

    const batchById = new Map<number, Record<string, unknown>>();
    if (Array.isArray(batchEnv.data)) {
      for (const row of batchEnv.data) {
        if (!isRecord(row)) continue;
        const rid = toNumber(row.id);
        if (rid !== null) batchById.set(Math.trunc(rid), row);
      }
    }

    for (const id of missingIds) {
      const batchRow = batchById.get(id);
      const variants = batchRow && Array.isArray(batchRow.actionLibraryList)
        ? batchRow.actionLibraryList
        : [];
      const firstVariant = variants[0];
      const actionLibraryId = isRecord(firstVariant) ? toNumber(firstVariant.id) : null;

      if (actionLibraryId === null) {
        throw new SpeedianceApiError(
          `Could not resolve exerciseId ${id}. Call search_exercises to verify a valid Speediance exercise ID.`,
        );
      }

      // Fetch display detail to confirm authoritative isLeftRight / dataStatType flags.
      const detailEnv = await this.request(
        "GET",
        `/app/actionLibraryGroup/${id}?isDisplay=1`,
      );
      const detailRow = detailEnv.code === 0 && isRecord(detailEnv.data) ? detailEnv.data : null;

      const isLeftRight = toNumber(detailRow?.isLeftRight) ?? toNumber(batchRow?.isLeftRight);
      const isBarbell = toNumber(detailRow?.isBarbell) ?? toNumber(batchRow?.isBarbell);
      const dataStatType = toNumber(detailRow?.dataStatType) ?? toNumber(batchRow?.dataStatType);
      const completionMethod =
        toNumber(detailRow?.completionMethod) ?? toNumber(batchRow?.completionMethod);
      const name =
        (typeof detailRow?.title === "string" && detailRow.title.trim()) ||
        (typeof batchRow?.title === "string" && batchRow.title.trim()) ||
        `Exercise ${id}`;

      const supportedPresets = parseTemplatePresetList(
        detailRow?.templatePresetList ?? batchRow?.templatePresetList,
      );

      resolved.set(id, {
        exerciseId: id,
        actionLibraryId: Math.trunc(actionLibraryId),
        name,
        isUnilateral: isLeftRight === 1,
        isBarbell: isBarbell === 1,
        dataStatType,
        completionMethod,
        ...(supportedPresets.length > 0 ? { supportedPresets } : {}),
      });
    }

    return resolved;
  }

  /**
   * Lists the user's saved custom workout templates.
   */
  async listCustomWorkouts(): Promise<CustomWorkoutSummary[]> {
    const env = await this.request(
      "GET",
      `/app/v4/customTrainingTemplate/appPage?pageNo=1&pageSize=-1&deviceTypes=${this.deviceType}`,
    );
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to list custom workouts (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }

    const rows = Array.isArray(env.data) ? env.data : [];
    const out: CustomWorkoutSummary[] = [];

    for (const row of rows) {
      if (!isRecord(row)) continue;
      const rawId = row.id;
      const code = typeof row.code === "string" ? row.code : "";
      if ((rawId === undefined || rawId === null) && !code) continue;

      out.push({
        id: typeof rawId === "number" || typeof rawId === "string" ? rawId : code,
        code,
        name: typeof row.name === "string" ? row.name : "Untitled Workout",
        totalCapacity: toNumber(row.totalCapacity),
        durationMinute: toNumber(row.durationMinute),
        exerciseCount: toNumber(row.actionNum),
        deviceType: toNumber(row.deviceType),
        bgColor: toNumber(row.bgColor),
      });
    }

    return out;
  }

  /**
   * Fetches full detail for a saved custom workout template by code.
   */
  async getCustomWorkoutDetail(code: string): Promise<CustomWorkoutDetail | null> {
    const env = await this.request(
      "GET",
      `/app/v3/customTrainingTemplate/detailByCode?code=${encodeURIComponent(code)}`,
    );
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch workout template '${code}' (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }
    if (!isRecord(env.data)) return null;
    return env.data as CustomWorkoutDetail;
  }

  /**
   * Creates or updates a custom workout template on POST /app/v2/customTrainingTemplate.
   */
  async saveCustomWorkoutPayload(payload: CustomWorkoutWritePayload): Promise<unknown> {
    const env = await this.request("POST", "/app/v2/customTrainingTemplate", payload);
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to save workout template (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }
    return env.data;
  }

  /**
   * Schedules (status=1) or unschedules (status=0) a custom workout template on a target date.
   */
  async scheduleWorkout(
    templateCode: string,
    date: string,
    status: 0 | 1 = 1,
  ): Promise<boolean> {
    const env = await this.request("POST", "/app/templateReservation", {
      status,
      deviceType: this.deviceType,
      thatDay: date,
      templateCode,
    });

    if (env.code === CODE_PARAM_ERROR) {
      throw new SpeedianceApiError(
        `Speediance rejected schedule request for '${date}' (code 10: ${envelopeMessage(env)}). Verify the date is today or later in timezone '${this.timezone}'.`,
        { code: CODE_PARAM_ERROR },
      );
    }
    if (env.code === CODE_ALREADY_EXISTS) {
      throw new SpeedianceApiError(
        `Workout template '${templateCode}' is already scheduled on '${date}' (code 14: ${envelopeMessage(env)}).`,
        { code: CODE_ALREADY_EXISTS },
      );
    }
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to ${status === 1 ? "schedule" : "unschedule"} workout '${templateCode}' on '${date}' (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }

    if (env.data !== true) {
      throw new SpeedianceApiError(
        `Unexpected schedule response for '${templateCode}' on '${date}': expected data=true, received ${JSON.stringify(env.data)}`,
      );
    }

    return true;
  }

  /**
   * Deletes a saved custom workout template by numeric ID.
   */
  async deleteCustomWorkout(templateId: number | string): Promise<boolean> {
    const env = await this.request(
      "DELETE",
      `/app/customTrainingTemplate?ids=${encodeURIComponent(String(templateId))}`,
    );
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to delete workout template '${templateId}' (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }
    return true;
  }

  /**
   * Fetches the monthly training calendar (YYYY-MM).
   */
  async getCalendarMonth(month: string): Promise<CalendarDay[]> {
    const env = await this.request(
      "GET",
      `/app/v5/trainingCalendar/monthNew?date=${encodeURIComponent(month)}&selectedDeviceType=${this.deviceType}`,
    );
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch calendar for '${month}' (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }

    const rawDays = Array.isArray(env.data) ? env.data : [];
    const days: CalendarDay[] = [];

    for (const rawDay of rawDays) {
      if (!isRecord(rawDay) || typeof rawDay.date !== "string") continue;
      const rawPlans = Array.isArray(rawDay.trainingPlanList) ? rawDay.trainingPlanList : [];
      const entries: CalendarPlanEntry[] = [];

      for (const p of rawPlans) {
        if (!isRecord(p)) continue;
        const entryId =
          typeof p.id === "number" || typeof p.id === "string" ? p.id : null;
        const code =
          typeof p.code === "string" && p.code.trim()
            ? p.code.trim()
            : typeof p.templateCode === "string"
              ? p.templateCode.trim()
              : "";
        const courseId = toNumber(p.courseId);
        const title =
          typeof p.title === "string" && p.title.trim() ? p.title.trim() : "Workout";
        const programName =
          typeof p.exclusivePlanName === "string" && p.exclusivePlanName.trim()
            ? p.exclusivePlanName.trim()
            : null;

        entries.push({
          entryId,
          code,
          courseId: courseId === null ? null : Math.trunc(courseId),
          title,
          isReservation: p.isReservation !== false,
          programName,
        });
      }

      days.push({ date: rawDay.date, entries });
    }

    return days;
  }

  /**
   * Fetches per-exercise progression history and calculates PRs across the returned page.
   */
  async getExerciseHistory(
    exerciseId: number,
    page = 1,
    pageSize = 12,
  ): Promise<ExerciseHistoryResult> {
    const env = await this.request(
      "GET",
      `/app/actionLibraryGroup/userActionStatPage?id=${exerciseId}&pageNo=${page}&pageSize=${pageSize}`,
    );
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch history for exercise ${exerciseId} (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }

    let rawRows: unknown[] = [];
    if (Array.isArray(env.data)) {
      rawRows = env.data;
    } else if (isRecord(env.data)) {
      if (Array.isArray(env.data.records)) {
        rawRows = env.data.records;
      } else if (Array.isArray(env.data.list)) {
        rawRows = env.data.list;
      }
    }

    const entries: ExerciseHistoryRow[] = [];
    let bestOneRepMax: ExerciseHistoryPr | null = null;
    let bestMaxWeight: ExerciseHistoryPr | null = null;
    let bestVolume: ExerciseHistoryPr | null = null;

    for (const row of rawRows) {
      if (!isRecord(row)) continue;
      const date = typeof row.dayStr === "string" ? row.dayStr.trim() : "";
      const oneRepMax = toNumber(row.oneRepMax);
      const maxWeight = toNumber(row.maxWeight);
      const totalCapacity = toNumber(row.totalCapacity);

      entries.push({ date, oneRepMax, maxWeight, totalCapacity });

      if (oneRepMax !== null && (!bestOneRepMax || oneRepMax > bestOneRepMax.value)) {
        bestOneRepMax = { value: oneRepMax, date };
      }
      if (maxWeight !== null && (!bestMaxWeight || maxWeight > bestMaxWeight.value)) {
        bestMaxWeight = { value: maxWeight, date };
      }
      if (totalCapacity !== null && (!bestVolume || totalCapacity > bestVolume.value)) {
        bestVolume = { value: totalCapacity, date };
      }
    }

    return {
      exerciseId,
      page,
      pageSize,
      personalRecords: {
        bestOneRepMax,
        bestMaxWeight,
        bestVolume,
      },
      entries,
    };
  }

  /**
   * Fetches aggregated training statistics across a date range.
   */
  async getTrainingStats(startDate: string, endDate: string): Promise<TrainingStatsResult> {
    const env = await this.request(
      "GET",
      `/mobile/v2/report/userTrainingDataStat?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
    );
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch training stats (${startDate} to ${endDate}, code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }

    const data = isRecord(env.data) ? env.data : {};
    const extraStats: Record<string, number> = {};
    for (const [k, v] of Object.entries(data)) {
      if (k === "trainingTime" || k === "calorie" || k === "totalCapacity") continue;
      if (typeof v === "number" && Number.isFinite(v)) {
        extraStats[k] = v;
      }
    }

    return {
      startDate,
      endDate,
      trainingTimeSeconds: toNumber(data.trainingTime),
      calories: toNumber(data.calorie),
      totalVolume: toNumber(data.totalCapacity),
      extraStats,
    };
  }

  private coursesCacheKey(): string {
    return `speediance:courses:v1:${this.region}:${this.deviceType}:${this.versionCode}`;
  }

  /**
   * Fetches and caches the official Speediance courses catalog (24h KV TTL).
   */
  async getCoursesCatalog(
    forceRefresh = false,
  ): Promise<{ courses: CatalogCourse[]; fromCache: boolean; truncated: boolean }> {
    const cacheKey = this.coursesCacheKey();
    if (!forceRefresh) {
      const cached = await this.kvGetJson<CatalogCourse[]>(cacheKey);
      if (cached && cached.length > 0) {
        return { courses: cached, fromCache: true, truncated: false };
      }
    }

    const seen = new Set<number>();
    const courses: CatalogCourse[] = [];
    let truncated = false;

    for (let page = 1; page <= COURSES_MAX_PAGES; page++) {
      const env = await this.request(
        "GET",
        `/app/v2/course/page?pageNo=${page}&pageSize=200`,
      );
      if (env.code !== 0) {
        throw new SpeedianceApiError(
          `Failed to fetch official courses (page ${page}, code ${env.code}): ${envelopeMessage(env)}`,
          { code: env.code },
        );
      }

      const batch = Array.isArray(env.data) ? env.data : [];
      for (const row of batch) {
        if (!isRecord(row)) continue;
        const rawId = toNumber(row.id);
        if (rawId === null || rawId <= 0) continue;
        const courseId = Math.trunc(rawId);
        if (seen.has(courseId)) continue;
        seen.add(courseId);

        const diffNum = toNumber(row.difficultyId);
        const difficultyId = diffNum === null ? null : Math.trunc(diffNum);
        const categories: string[] = [];
        if (Array.isArray(row.categoryList)) {
          for (const cat of row.categoryList) {
            if (isRecord(cat) && typeof cat.categoryName === "string" && cat.categoryName.trim()) {
              categories.push(cat.categoryName.trim());
            }
          }
        }

        const dt = toNumber(row.deviceType);
        const trained = toNumber(row.trainedUserCount);
        courses.push({
          courseId,
          title:
            typeof row.courseTitle === "string" && row.courseTitle.trim()
              ? row.courseTitle.trim()
              : typeof row.title === "string" && row.title.trim()
                ? row.title.trim()
                : `Course ${courseId}`,
          durationMinute: toNumber(row.durationMinute),
          difficultyId,
          difficulty:
            difficultyId !== null ? (DIFFICULTY_NAMES[difficultyId] ?? `Level ${difficultyId}`) : "Unknown",
          categories,
          deviceType: dt === null ? null : Math.trunc(dt),
          trainedUserCount: trained === null ? null : Math.trunc(trained),
          isNew: toTruthy(row.isNew),
          isHot: toTruthy(row.isHot),
        });
      }

      if (batch.length < 200) {
        break;
      }
      if (page === COURSES_MAX_PAGES) {
        truncated = true;
      }
    }

    if (courses.length > 0) {
      await this.kvPutJson(cacheKey, courses, CATALOG_TTL_SECONDS);
    }

    return { courses, fromCache: false, truncated };
  }

  /**
   * Fetches detail and exercise breakdown for one official Speediance course.
   */
  async getCourseDetail(courseId: number): Promise<CourseDetail | null> {
    const env = await this.request("GET", `/app/v2/course/info/${courseId}?weightConfig=1`);
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch course ${courseId} (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }
    if (!isRecord(env.data)) return null;

    const d = env.data;
    const rawList = Array.isArray(d.actionLibraryList) ? d.actionLibraryList : [];
    const exercises: CourseExerciseSummary[] = [];

    for (const ex of rawList) {
      if (!isRecord(ex)) continue;
      const groupId = toNumber(ex.groupId ?? ex.actionLibraryGroupId);
      const actionLibraryId = toNumber(ex.actionLibraryId ?? ex.id);
      const cm = toNumber(ex.completionMethod);
      const burning = toNumber(ex.burningTimes);
      exercises.push({
        exerciseId: groupId === null ? null : Math.trunc(groupId),
        actionLibraryId: actionLibraryId === null ? null : Math.trunc(actionLibraryId),
        name:
          typeof ex.title === "string" && ex.title.trim()
            ? ex.title.trim()
            : typeof ex.name === "string" && ex.name.trim()
              ? ex.name.trim()
              : "Exercise",
        primaryMuscle:
          typeof ex.mainMuscleGroupName === "string" ? ex.mainMuscleGroupName.trim() : "",
        completionMethod: cm === null ? null : Math.trunc(cm),
        setsAndReps: ex.setsAndReps !== undefined && ex.setsAndReps !== null ? String(ex.setsAndReps) : "",
        recommendedWeightKg: toNumber(ex.recommendedWeight),
        burningTimesSeconds: burning === null ? null : Math.trunc(burning),
      });
    }

    return {
      courseId,
      title:
        typeof d.courseTitle === "string" && d.courseTitle.trim()
          ? d.courseTitle.trim()
          : typeof d.title === "string" && d.title.trim()
            ? d.title.trim()
            : `Course ${courseId}`,
      durationMinute: toNumber(d.durationMinute),
      estimatedCalorie: toNumber(d.estimatedCalorie),
      estimatedCapacity: toNumber(d.estimatedCapacity),
      exercises,
    };
  }

  /**
   * Schedules (status=1) or unschedules (status=0) an official Speediance course on a target date.
   */
  async scheduleCourse(
    courseId: number,
    date: string,
    status: 0 | 1 = 1,
  ): Promise<boolean> {
    const env = await this.request("POST", "/app/courseReservation", {
      status,
      deviceType: this.deviceType,
      thatDay: date,
      courseId,
    });

    if (env.code === CODE_PARAM_ERROR) {
      throw new SpeedianceApiError(
        `Speediance rejected course schedule request for '${date}' (code 10: ${envelopeMessage(env)}). Verify the date is today or later in timezone '${this.timezone}'.`,
        { code: CODE_PARAM_ERROR },
      );
    }
    if (env.code === CODE_ALREADY_EXISTS) {
      throw new SpeedianceApiError(
        `Course ${courseId} is already scheduled on '${date}' (code 14: ${envelopeMessage(env)}).`,
        { code: CODE_ALREADY_EXISTS },
      );
    }
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to ${status === 1 ? "schedule" : "unschedule"} course ${courseId} on '${date}' (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }

    if (env.data !== true) {
      throw new SpeedianceApiError(
        `Unexpected course schedule response for course ${courseId} on '${date}': expected data=true, received ${JSON.stringify(env.data)}`,
      );
    }

    return true;
  }

  private programsCacheKey(): string {
    return `speediance:programs:v1:${this.region}:${this.deviceType}:${this.versionCode}`;
  }

  /**
   * Fetches and caches the official Speediance multi-week programs catalog (24h KV TTL).
   */
  async getProgramsCatalog(
    forceRefresh = false,
  ): Promise<{ programs: CatalogProgram[]; fromCache: boolean; truncated: boolean }> {
    const cacheKey = this.programsCacheKey();
    if (!forceRefresh) {
      const cached = await this.kvGetJson<CatalogProgram[]>(cacheKey);
      if (cached && cached.length > 0) {
        return { programs: cached, fromCache: true, truncated: false };
      }
    }

    const seen = new Set<number>();
    const programs: CatalogProgram[] = [];
    let truncated = false;

    for (let page = 1; page <= PROGRAMS_MAX_PAGES; page++) {
      const env = await this.request(
        "GET",
        `/mobile/exclusivePlan/page?pageNo=${page}&pageSize=200`,
      );
      if (env.code !== 0) {
        throw new SpeedianceApiError(
          `Failed to fetch official programs (page ${page}, code ${env.code}): ${envelopeMessage(env)}`,
          { code: env.code },
        );
      }

      const batch = Array.isArray(env.data) ? env.data : [];
      for (const row of batch) {
        if (!isRecord(row)) continue;
        const rawId = toNumber(row.id);
        if (rawId === null || rawId <= 0) continue;
        const programId = Math.trunc(rawId);
        if (seen.has(programId)) continue;
        seen.add(programId);

        const diffNum = toNumber(row.difficultyId);
        const difficultyId = diffNum === null ? null : Math.trunc(diffNum);
        const dt = toNumber(row.deviceType);
        programs.push({
          programId,
          name:
            typeof row.name === "string" && row.name.trim()
              ? row.name.trim()
              : `Program ${programId}`,
          description: typeof row.description === "string" ? row.description.trim() : "",
          weekCount: toNumber(row.weekCount),
          weekTrainingFrequency: toNumber(row.weekTrainingFrequency),
          difficultyId,
          difficulty:
            difficultyId !== null ? (DIFFICULTY_NAMES[difficultyId] ?? `Level ${difficultyId}`) : "Unknown",
          deviceType: dt === null ? null : Math.trunc(dt),
          isHot: toTruthy(row.isHot),
        });
      }

      if (batch.length < 200) {
        break;
      }
      if (page === PROGRAMS_MAX_PAGES) {
        truncated = true;
      }
    }

    if (programs.length > 0) {
      await this.kvPutJson(cacheKey, programs, CATALOG_TTL_SECONDS);
    }

    return { programs, fromCache: false, truncated };
  }

  /**
   * Fetches full week-by-week and day-by-day structure for one official Speediance program.
   */
  async getProgramDetail(programId: number): Promise<ProgramDetail | null> {
    const env = await this.request("GET", `/app/exclusivePlan/${programId}`);
    if (env.code !== 0) {
      throw new SpeedianceApiError(
        `Failed to fetch program ${programId} (code ${env.code}): ${envelopeMessage(env)}`,
        { code: env.code },
      );
    }
    if (!isRecord(env.data)) return null;

    const d = env.data;
    const diffNum = toNumber(d.difficultyId);
    const difficultyId = diffNum === null ? null : Math.trunc(diffNum);
    const rawWeeks = Array.isArray(d.exclusivePlanWeekList) ? d.exclusivePlanWeekList : [];

    const weeks: ProgramDetail["weeks"] = [];
    for (const w of rawWeeks) {
      if (!isRecord(w)) continue;
      const weekNum = toInt(w.week, weeks.length + 1);
      const rawDays = Array.isArray(w.exclusivePlanDayList) ? w.exclusivePlanDayList : [];
      const days: ProgramDetail["weeks"][number]["days"] = [];

      for (const day of rawDays) {
        if (!isRecord(day)) continue;
        const dayNum = toInt(day.day, days.length + 1);
        const rawCourses = Array.isArray(day.courseList) ? day.courseList : [];
        const courses: ProgramDetail["weeks"][number]["days"][number]["courses"] = [];

        for (const c of rawCourses) {
          if (!isRecord(c)) continue;
          const cid = toNumber(c.id);
          if (cid === null) continue;
          courses.push({
            courseId: Math.trunc(cid),
            title:
              typeof c.courseTitle === "string" && c.courseTitle.trim()
                ? c.courseTitle.trim()
                : typeof c.title === "string" && c.title.trim()
                  ? c.title.trim()
                  : `Course ${Math.trunc(cid)}`,
            durationMinute: toNumber(c.durationMinute),
          });
        }

        days.push({
          day: dayNum,
          isRestDay: courses.length === 0,
          courses,
        });
      }

      weeks.push({ week: weekNum, days });
    }

    return {
      programId,
      name:
        typeof d.name === "string" && d.name.trim() ? d.name.trim() : `Program ${programId}`,
      description: typeof d.description === "string" ? d.description.trim() : "",
      weekCount: toNumber(d.weekCount) ?? weeks.length,
      weekTrainingFrequency: toNumber(d.weekTrainingFrequency),
      difficulty:
        difficultyId !== null ? (DIFFICULTY_NAMES[difficultyId] ?? `Level ${difficultyId}`) : "Unknown",
      weeks,
    };
  }
}
