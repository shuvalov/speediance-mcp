import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { SpeedianceClient } from "../speediance-client.js";
import { errJson, isValidYmd, okJson } from "./helpers.js";

const difficultySchema = z.enum(["beginner", "intermediate", "advanced"]);

export function registerCatalogTools(server: McpServer, client: SpeedianceClient): void {
  server.registerTool(
    "browse_courses",
    {
      title: "Browse Official Speediance Courses",
      description:
        "Search the KV-cached catalog (24h TTL) of official Speediance single-session courses. Use get_course_details to inspect exercises and schedule_course to put a course on the calendar.",
      inputSchema: z.object({
        query: z.string().trim().optional().describe("Case-insensitive substring matching course title or category."),
        category: z.string().trim().optional().describe("Case-insensitive substring matching a course category."),
        difficulty: difficultySchema.optional().describe("Filter by difficulty level."),
        limit: z.number().int().min(1).max(100).default(25).describe("Maximum number of courses to return (default 25, max 100)."),
        forceRefresh: z.boolean().default(false).describe("Bypass the 24-hour KV cache and fetch fresh data from Speediance."),
      }),
    },
    async ({ query, category, difficulty, limit, forceRefresh }) => {
      try {
        const { courses, fromCache, truncated } = await client.getCoursesCatalog(forceRefresh);
        const qLower = query?.toLowerCase();
        const cLower = category?.toLowerCase();
        const dLower = difficulty?.toLowerCase();

        const matches = [];
        let totalMatches = 0;

        for (let i = 0; i < courses.length; i++) {
          const course = courses[i];
          if (!course) continue;

          if (qLower) {
            const hay = `${course.title} ${course.categories.join(" ")}`.toLowerCase();
            if (!hay.includes(qLower)) continue;
          }
          if (cLower) {
            const catHay = course.categories.join(" ").toLowerCase();
            if (!catHay.includes(cLower)) continue;
          }
          if (dLower && course.difficulty.toLowerCase() !== dLower) {
            continue;
          }

          totalMatches++;
          if (matches.length < limit) {
            matches.push(course);
          }
        }

        return okJson({
          deviceType: client.deviceType,
          fromCache,
          catalogSize: courses.length,
          truncated: truncated || undefined,
          totalMatches,
          returned: matches.length,
          courses: matches,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "get_course_details",
    {
      title: "Get Official Course Details",
      description:
        "Fetch estimated duration, calories, volume, and exercise breakdown for one official Speediance course.",
      inputSchema: z.object({
        courseId: z.number().int().positive().describe("Official course ID from browse_courses or get_program_details."),
      }),
    },
    async ({ courseId }) => {
      try {
        const detail = await client.getCourseDetail(courseId);
        if (!detail) {
          return errJson(
            new Error(`Course ${courseId} was not found. Call browse_courses to verify a valid courseId.`),
          );
        }
        return okJson({
          accountUnit: client.accountUnit,
          ...detail,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "schedule_course",
    {
      title: "Schedule Official Course",
      description:
        "Schedule (status=1) or unschedule (status=0) an official Speediance course on a target calendar date (YYYY-MM-DD).",
      inputSchema: z.object({
        courseId: z.number().int().positive().describe("Official course ID from browse_courses or get_program_details."),
        date: z
          .string()
          .refine(isValidYmd, { message: "Date must be a valid calendar date in YYYY-MM-DD format." })
          .describe("Target calendar date in YYYY-MM-DD format."),
        unschedule: z
          .boolean()
          .default(false)
          .describe("When true, removes the course reservation for that date (status=0) instead of adding it (status=1)."),
      }),
    },
    async ({ courseId, date, unschedule }) => {
      try {
        const status: 0 | 1 = unschedule ? 0 : 1;
        await client.scheduleCourse(courseId, date, status);
        return okJson({
          scheduled: !unschedule,
          courseId,
          date,
          deviceType: client.deviceType,
          timezone: client.timezone,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "browse_programs",
    {
      title: "Browse Official Speediance Programs",
      description:
        "Search the KV-cached catalog (24h TTL) of official Speediance multi-week programs. Note: official multi-week programs can only be scheduled in the Speediance mobile app, while individual courses inside a program can be scheduled with schedule_course.",
      inputSchema: z.object({
        query: z.string().trim().optional().describe("Case-insensitive substring matching program name or description."),
        difficulty: difficultySchema.optional().describe("Filter by difficulty level."),
        limit: z.number().int().min(1).max(100).default(25).describe("Maximum number of programs to return (default 25, max 100)."),
        forceRefresh: z.boolean().default(false).describe("Bypass the 24-hour KV cache and fetch fresh data from Speediance."),
      }),
    },
    async ({ query, difficulty, limit, forceRefresh }) => {
      try {
        const { programs, fromCache, truncated } = await client.getProgramsCatalog(forceRefresh);
        const qLower = query?.toLowerCase();
        const dLower = difficulty?.toLowerCase();

        const matches = [];
        let totalMatches = 0;

        for (let i = 0; i < programs.length; i++) {
          const program = programs[i];
          if (!program) continue;

          if (qLower) {
            const hay = `${program.name} ${program.description}`.toLowerCase();
            if (!hay.includes(qLower)) continue;
          }
          if (dLower && program.difficulty.toLowerCase() !== dLower) {
            continue;
          }

          totalMatches++;
          if (matches.length < limit) {
            matches.push(program);
          }
        }

        return okJson({
          deviceType: client.deviceType,
          fromCache,
          catalogSize: programs.length,
          truncated: truncated || undefined,
          totalMatches,
          returned: matches.length,
          programs: matches,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "get_program_details",
    {
      title: "Get Official Program Details",
      description:
        "Fetch the week-by-week and day-by-day course schedule for one official Speediance multi-week program.",
      inputSchema: z.object({
        programId: z.number().int().positive().describe("Official program ID from browse_programs."),
      }),
    },
    async ({ programId }) => {
      try {
        const detail = await client.getProgramDetail(programId);
        if (!detail) {
          return errJson(
            new Error(`Program ${programId} was not found. Call browse_programs to verify a valid programId.`),
          );
        }
        return okJson(detail);
      } catch (error) {
        return errJson(error);
      }
    },
  );
}
