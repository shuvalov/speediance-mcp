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

export function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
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
