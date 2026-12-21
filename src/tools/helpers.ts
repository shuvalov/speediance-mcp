import { SpeedianceApiError, type AccountUnit } from "../speediance-client.js";

export type McpToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

export function okJson(data: unknown): McpToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

export function errJson(error: unknown): McpToolResult {
  if (error instanceof SpeedianceApiError) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              error: error.message,
              code: error.code,
              status: error.status || undefined,
              isAuthError: error.isAuthError || undefined,
              isVersionGated: error.isVersionGated || undefined,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: message }, null, 2) }],
  };
}

export function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split("-").map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (year === undefined || month === undefined || day === undefined) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isValidYm(value: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function todayYmd(timezone?: string, now: Date = new Date()): string {
  const tz = timezone?.trim();
  if (!tz || tz.toUpperCase() === "GMT" || tz.toUpperCase() === "UTC") {
    return now.toISOString().slice(0, 10);
  }

  const offsetMatch = /^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(tz);
  if (offsetMatch) {
    const sign = offsetMatch[1] === "-" ? -1 : 1;
    const hours = Number(offsetMatch[2]);
    const minutes = Number(offsetMatch[3] ?? "0");
    if (hours <= 14 && minutes < 60) {
      const shiftedMs = now.getTime() + sign * (hours * 60 + minutes) * 60_000;
      return new Date(shiftedMs).toISOString().slice(0, 10);
    }
    return now.toISOString().slice(0, 10);
  }

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Invalid timezone falls back to UTC.
  }

  return now.toISOString().slice(0, 10);
}

export function currentYm(timezone?: string, now: Date = new Date()): string {
  return todayYmd(timezone, now).slice(0, 7);
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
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

/**
 * Converts a user-supplied weight in kilograms into the account's native Speediance
 * wire unit. Speediance stores custom template weights verbatim without conversion:
 * metric accounts (`unit = 0`, "kg") store kg directly; imperial accounts (`unit = 1`,
 * "lbs") store lbs (`kg * 2.2`).
 */
export function kgToWireWeight(weightKg: number, accountUnit: AccountUnit): number {
  const raw = accountUnit === "lbs" ? weightKg * 2.2 : weightKg;
  return Number(raw.toFixed(1));
}
