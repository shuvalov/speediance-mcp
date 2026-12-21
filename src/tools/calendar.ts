import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { SpeedianceClient } from "../speediance-client.js";
import { currentYm, errJson, isValidYm, okJson, todayYmd } from "./helpers.js";

export type CalendarEntryType = "scheduled_workout" | "official_program" | "completed_session";

export function registerCalendarTools(server: McpServer, client: SpeedianceClient): void {
  server.registerTool(
    "get_calendar",
    {
      title: "Get Monthly Training Calendar",
      description:
        "Fetch scheduled custom workouts, official programs, and completed sessions for a month (YYYY-MM). Defaults to the current month in SPEEDIANCE_TIMEZONE.",
      inputSchema: z.object({
        month: z
          .string()
          .refine(isValidYm, { message: "Month must be in YYYY-MM format (01-12)." })
          .optional()
          .describe("Target month in YYYY-MM format. Defaults to current month in SPEEDIANCE_TIMEZONE."),
        includeCompleted: z
          .boolean()
          .default(true)
          .describe("When false, omits past completed_session entries and returns only scheduled workouts and official programs."),
      }),
    },
    async ({ month, includeCompleted }) => {
      try {
        const targetMonth = month ?? currentYm(client.timezone);
        const today = todayYmd(client.timezone);
        const rawDays = await client.getCalendarMonth(targetMonth);

        const days: Array<{
          date: string;
          entries: Array<{
            entryType: CalendarEntryType;
            entryId: number | string | null;
            code: string;
            courseId: number | null;
            title: string;
            isReservation: boolean;
            programName: string | null;
          }>;
        }> = [];

        for (const day of rawDays) {
          const classified: (typeof days)[number]["entries"] = [];
          for (const entry of day.entries) {
            let entryType: CalendarEntryType;
            if (!entry.isReservation && day.date < today) {
              entryType = "completed_session";
            } else if (!entry.isReservation && day.date >= today) {
              entryType = "official_program";
            } else {
              entryType = "scheduled_workout";
            }

            if (!includeCompleted && entryType === "completed_session") {
              continue;
            }
            classified.push({ entryType, ...entry });
          }

          if (classified.length > 0) {
            days.push({ date: day.date, entries: classified });
          }
        }

        return okJson({
          month: targetMonth,
          today,
          deviceType: client.deviceType,
          daysWithEntries: days.length,
          days,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );
}
