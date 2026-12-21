import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { SpeedianceClient } from "../speediance-client.js";
import { addDaysYmd, errJson, isValidYmd, okJson, todayYmd } from "./helpers.js";

const ymdSchema = z
  .string()
  .refine(isValidYmd, { message: "Date must be a valid calendar date in YYYY-MM-DD format." });

export function registerSessionTools(server: McpServer, client: SpeedianceClient): void {
  server.registerTool(
    "list_sessions",
    {
      title: "List Speediance Sessions",
      description:
        "List recent completed Speediance workout sessions as compact summaries (session ID, date, title, duration, calories, total volume, exercise count, and namespace kind). Defaults to the last 30 days in the configured SPEEDIANCE_TIMEZONE.",
      inputSchema: z.object({
        startDate: ymdSchema.optional().describe("Inclusive start date (YYYY-MM-DD). Defaults to 30 days before endDate."),
        endDate: ymdSchema.optional().describe("Inclusive end date (YYYY-MM-DD). Defaults to today in SPEEDIANCE_TIMEZONE."),
        limit: z.number().int().min(1).max(30).default(15).describe("Maximum number of sessions to return (max 30)."),
      }),
    },
    async ({ startDate, endDate, limit }) => {
      try {
        const resolvedEnd = endDate ?? todayYmd(client.timezone);
        const resolvedStart = startDate ?? addDaysYmd(resolvedEnd, -30);
        if (resolvedStart > resolvedEnd) {
          return errJson(
            new Error(`startDate (${resolvedStart}) cannot be after endDate (${resolvedEnd}).`),
          );
        }

        const sessions = await client.listSessions({
          startDate: resolvedStart,
          endDate: resolvedEnd,
          limit,
        });

        return okJson({
          startDate: resolvedStart,
          endDate: resolvedEnd,
          accountUnit: client.accountUnit,
          count: sessions.length,
          sessions,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "get_session_details",
    {
      title: "Get Speediance Session Details",
      description:
        "Fetch normalized per-exercise and per-set telemetry for one Speediance session. Dual-cable resistance is read from leftWeights/rightWeights (ignoring cable tension spikes), ragged per-rep arrays are aggregated into compact stats (avgWatts, peakWatts, avgSpeed, repCount), timed/Vita completionMethod semantics are preserved, and Vita exercises report level instead of zeroed weights.",
      inputSchema: z.object({
        sessionId: z
          .union([z.string().trim().min(1), z.number().int().positive()])
          .describe("Speediance training session ID (from list_sessions)."),
        namespace: z
          .enum(["auto", "program", "course", "free"])
          .default("auto")
          .describe("Session namespace override when a trainingId collides across namespaces. Defaults to 'auto'."),
      }),
    },
    async ({ sessionId, namespace }) => {
      try {
        const details = await client.getSessionDetails(String(sessionId), namespace);
        return okJson({
          accountUnit: client.accountUnit,
          ...details,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "get_training_stats",
    {
      title: "Get Aggregated Training Stats",
      description:
        "Fetch aggregated training statistics (duration, calories, total volume, and extra numeric metrics) across a date range without hitting list_sessions' 30-session cap. Defaults to the last 30 days in SPEEDIANCE_TIMEZONE.",
      inputSchema: z.object({
        startDate: ymdSchema.optional().describe("Inclusive start date (YYYY-MM-DD). Defaults to 30 days before endDate."),
        endDate: ymdSchema.optional().describe("Inclusive end date (YYYY-MM-DD). Defaults to today in SPEEDIANCE_TIMEZONE."),
      }),
    },
    async ({ startDate, endDate }) => {
      try {
        const resolvedEnd = endDate ?? todayYmd(client.timezone);
        const resolvedStart = startDate ?? addDaysYmd(resolvedEnd, -30);
        if (resolvedStart > resolvedEnd) {
          return errJson(
            new Error(`startDate (${resolvedStart}) cannot be after endDate (${resolvedEnd}).`),
          );
        }

        const stats = await client.getTrainingStats(resolvedStart, resolvedEnd);
        return okJson({
          accountUnit: client.accountUnit,
          ...stats,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );
}
