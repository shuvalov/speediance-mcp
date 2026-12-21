import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { SpeedianceClient } from "../speediance-client.js";
import { errJson, okJson } from "./helpers.js";

export function registerExerciseTools(server: McpServer, client: SpeedianceClient): void {
  server.registerTool(
    "search_exercises",
    {
      title: "Search Speediance Exercises",
      description:
        "Search the KV-cached Speediance exercise catalog (24h TTL) to find valid exerciseId values, primary/secondary muscles, supported training modes, supported RM goal presets (gain_muscle, stamina, strength), unilateral/barbell flags, cable position, and required accessories needed for authoring workouts.",
      inputSchema: z.object({
        query: z.string().trim().optional().describe("Case-insensitive substring matching exercise name, category, or muscle."),
        muscleGroup: z.string().trim().optional().describe("Filter by primary muscle, secondary muscle, or body region (e.g. 'Chest', 'Lats', 'Quads')."),
        equipment: z.string().trim().optional().describe("Filter by required accessory/equipment name (e.g. 'Barbell', 'Handles', 'Bench')."),
        limit: z.number().int().min(1).max(100).default(25).describe("Maximum number of matching exercises to return (default 25, max 100)."),
        forceRefresh: z.boolean().default(false).describe("Bypass the 24-hour KV catalog cache and fetch fresh data from Speediance."),
      }),
    },
    async ({ query, muscleGroup, equipment, limit, forceRefresh }) => {
      try {
        const { exercises, fromCache, truncated } = await client.getExerciseCatalog(forceRefresh);

        const qLower = query?.toLowerCase();
        const mLower = muscleGroup?.toLowerCase();
        const eLower = equipment?.toLowerCase();

        const matches = [];
        let totalMatches = 0;

        for (let i = 0; i < exercises.length; i++) {
          const ex = exercises[i];
          if (!ex) continue;

          if (qLower) {
            const hay = `${ex.name} ${ex.category} ${ex.primaryMuscle} ${ex.bodyRegion} ${ex.secondaryMuscles.join(" ")}`.toLowerCase();
            if (!hay.includes(qLower)) continue;
          }

          if (mLower) {
            const muscleHay = `${ex.primaryMuscle} ${ex.bodyRegion} ${ex.secondaryMuscles.join(" ")}`.toLowerCase();
            if (!muscleHay.includes(mLower)) continue;
          }

          if (eLower) {
            const equipHay = ex.equipment.join(" ").toLowerCase();
            if (!equipHay.includes(eLower)) continue;
          }

          totalMatches++;
          if (matches.length < limit) {
            matches.push(ex);
          }
        }

        return okJson({
          deviceType: client.deviceType,
          versionCode: client.versionCode,
          fromCache,
          catalogSize: exercises.length,
          truncated: truncated || undefined,
          totalMatches,
          returned: matches.length,
          exercises: matches,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "get_exercise_history",
    {
      title: "Get Exercise Progression History",
      description:
        "Fetch per-exercise historical progression (date, estimated 1RM, max weight, total volume) and personal records across the returned page.",
      inputSchema: z.object({
        exerciseId: z.number().int().positive().describe("Speediance exerciseId (groupId) from search_exercises."),
        page: z.number().int().min(1).max(50).default(1).describe("1-based page number (default 1, max 50)."),
        pageSize: z.number().int().min(1).max(50).default(12).describe("Entries per page (default 12, max 50)."),
      }),
    },
    async ({ exerciseId, page, pageSize }) => {
      try {
        const history = await client.getExerciseHistory(exerciseId, page, pageSize);
        return okJson({
          accountUnit: client.accountUnit,
          ...history,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );
}
