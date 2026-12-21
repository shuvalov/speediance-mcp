import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";
import { SpeedianceClient } from "../src/speediance-client.js";
import { registerCalendarTools } from "../src/tools/calendar.js";
import { registerCatalogTools } from "../src/tools/catalog.js";
import { registerExerciseTools } from "../src/tools/exercises.js";
import { currentYm, isValidYm, todayYmd } from "../src/tools/helpers.js";
import { registerSessionTools } from "../src/tools/sessions.js";
import {
  buildMergedUpdateWorkoutPayload,
  normalizeWorkoutDetail,
  registerWorkoutTools,
} from "../src/tools/workouts.js";
import type { CustomWorkoutDetail, ResolvedExerciseMeta } from "../src/speediance-client.js";

type ToolHandler = (args: unknown) => Promise<{
  content: Array<{ text: string }>;
  isError?: boolean;
}>;

function getTools(server: McpServer): Record<string, { handler: ToolHandler }> {
  return (server as unknown as { _registeredTools: Record<string, { handler: ToolHandler }> })
    ._registeredTools;
}

function createMockKV(): KVNamespace & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as KVNamespace & { store: Map<string, string> };
}

function makeAuthMockFetch(
  handler: (url: string, init?: RequestInit) => Response | null,
) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/app/v2/login/verifyIdentity")) {
      return new Response(JSON.stringify({ code: 0, data: { isExist: true, hasPwd: true } }));
    }
    if (url.endsWith("/app/v2/login/byPass")) {
      return new Response(JSON.stringify({ code: 0, data: { token: "tok", appUserId: 1 } }));
    }
    const res = handler(url, init);
    if (res) return res;
    return new Response(JSON.stringify({ code: 0, data: [] }));
  });
}

describe("timezone-aware date helpers", () => {
  it("computes todayYmd and currentYm across GMT offsets, IANA zones, and invalid fallback", () => {
    const utcLateNight = new Date("2026-12-31T23:30:00Z");
    expect(todayYmd("GMT+00:00", utcLateNight)).toBe("2026-12-31");
    expect(todayYmd("GMT+02:00", utcLateNight)).toBe("2027-01-01");
    expect(currentYm("GMT+02:00", utcLateNight)).toBe("2027-01");
    expect(todayYmd("Europe/Berlin", utcLateNight)).toBe("2027-01-01");

    const utcEarlyMorning = new Date("2026-01-01T02:00:00Z");
    expect(todayYmd("GMT-05:00", utcEarlyMorning)).toBe("2025-12-31");
    expect(currentYm("GMT-05:00", utcEarlyMorning)).toBe("2025-12");

    expect(todayYmd("Invalid/Zone", utcLateNight)).toBe("2026-12-31");
    expect(isValidYm("2026-01")).toBe(true);
    expect(isValidYm("2026-12")).toBe(true);
    expect(isValidYm("2026-00")).toBe(false);
    expect(isValidYm("2026-13")).toBe(false);
    expect(isValidYm("2026-1")).toBe(false);
  });
});

describe("get_workout_details and normalizeWorkoutDetail", () => {
  it("normalizes custom weights, RM presets, timed sets, Vita levels, and unilateral sides", () => {
    const detail: CustomWorkoutDetail = {
      id: 901,
      code: "wk-code-901",
      name: "Mixed Template",
      deviceType: 1,
      bgColor: 2,
      totalCapacity: 1500,
      actionLibraryList: [
        {
          sort: 2,
          groupId: 700,
          actionLibraryId: 7000,
          title: "Vita Twist",
          dataStatType: 6,
          templatePresetId: -1,
          setsAndReps: "30",
          selectCompletionMethod: "0",
          completionMethod: "1",
          countType: "1",
          weights: "0",
          level: "12",
          sportMode: "1",
          breakTime2: "45",
          leftRight: "0",
          capacity: 0,
        },
        {
          sort: 1,
          groupId: 304,
          actionLibraryId: 3040,
          title: "Bench Press",
          templatePresetId: 1,
          setsAndReps: "10,12",
          selectCompletionMethod: "1,1",
          completionMethod: "1,1",
          countType: "1,1",
          weights: "3.5,3.5",
          counterweight2: "11,13",
          sportMode: "1,5",
          breakTime2: "60,90",
          leftRight: "1,2",
          capacity: 585,
        },
      ],
    };

    const normalized = normalizeWorkoutDetail(detail, "kg");
    expect(normalized.exerciseCount).toBe(2);
    expect(normalized.exercises[0]?.name).toBe("Bench Press");
    expect(normalized.exercises[0]?.preset).toBe("gain_muscle");
    expect(normalized.exercises[0]?.sets).toEqual([
      {
        setNumber: 1,
        side: "left",
        setMode: "reps",
        reps: 10,
        durationSeconds: null,
        weight: null,
        rm: 11,
        level: null,
        mode: 1,
        modeName: "Standard",
        restSeconds: 60,
      },
      {
        setNumber: 2,
        side: "right",
        setMode: "reps",
        reps: 12,
        durationSeconds: null,
        weight: null,
        rm: 13,
        level: null,
        mode: 5,
        modeName: "Spotter",
        restSeconds: 90,
      },
    ]);

    expect(normalized.exercises[1]?.name).toBe("Vita Twist");
    expect(normalized.exercises[1]?.sets[0]).toMatchObject({
      setMode: "duration",
      reps: null,
      durationSeconds: 30,
      weight: null,
      level: 12,
    });
  });

  it("exposes get_workout_details tool resolving numeric ID via listCustomWorkouts", async () => {
    const mockFetch = makeAuthMockFetch((url) => {
      if (url.includes("/app/v4/customTrainingTemplate/appPage")) {
        return new Response(
          JSON.stringify({ code: 0, data: [{ id: 901, code: "wk-code-901", name: "Push" }] }),
        );
      }
      if (url.includes("/app/v3/customTrainingTemplate/detailByCode?code=wk-code-901")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              id: 901,
              code: "wk-code-901",
              name: "Push",
              actionLibraryList: [
                {
                  groupId: 304,
                  actionLibraryId: 3040,
                  title: "Bench Press",
                  templatePresetId: -1,
                  setsAndReps: "8",
                  weights: "40.0",
                  sportMode: "1",
                  breakTime2: "60",
                  leftRight: "0",
                  capacity: 320,
                },
              ],
            },
          }),
        );
      }
      return null;
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    registerWorkoutTools(
      server,
      new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
        { fetchFn: mockFetch },
      ),
    );

    const res = await getTools(server).get_workout_details!.handler({ workoutId: 901 });
    expect(res.isError).toBeUndefined();
    const parsed = JSON.parse(res.content[0]!.text) as {
      name: string;
      exercises: Array<{ sets: Array<{ weight: number }> }>;
    };
    expect(parsed.name).toBe("Push");
    expect(parsed.exercises[0]?.sets[0]?.weight).toBe(40);
  });
});

describe("update_workout addExercises / removeExerciseIndices and delete_workout", () => {
  const existing: CustomWorkoutDetail = {
    id: 100,
    code: "tpl-100",
    name: "Full Body",
    totalCapacity: 1000,
    deviceType: 1,
    bgColor: 0,
    actionLibraryList: [
      {
        sort: 1,
        groupId: 10,
        actionLibraryId: 100,
        templatePresetId: -1,
        setsAndReps: "10",
        weights: "20.0",
        sportMode: "1",
        breakTime2: "60",
        leftRight: "0",
        capacity: 200,
      },
      {
        sort: 2,
        groupId: 20,
        actionLibraryId: 200,
        templatePresetId: -1,
        setsAndReps: "10",
        weights: "30.0",
        sportMode: "1",
        breakTime2: "60",
        leftRight: "0",
        capacity: 300,
      },
      {
        sort: 3,
        groupId: 30,
        actionLibraryId: 300,
        templatePresetId: -1,
        setsAndReps: "10",
        weights: "50.0",
        sportMode: "1",
        breakTime2: "60",
        leftRight: "0",
        capacity: 500,
      },
    ],
  };

  const resolvedMap = new Map<number, ResolvedExerciseMeta>([
    [
      40,
      {
        exerciseId: 40,
        actionLibraryId: 400,
        name: "Lat Pulldown",
        isUnilateral: false,
        isBarbell: false,
        dataStatType: 1,
        completionMethod: 1,
      },
    ],
    [
      50,
      {
        exerciseId: 50,
        actionLibraryId: 500,
        name: "Leg Press",
        isUnilateral: false,
        isBarbell: false,
        dataStatType: 1,
        completionMethod: 1,
      },
    ],
  ]);

  it("supports combined exerciseUpdates, removeExerciseIndices, and addExercises (insertAt & append)", () => {
    const { payload, changesSummary } = buildMergedUpdateWorkoutPayload(
      existing,
      {
        exerciseUpdates: [
          {
            exerciseId: 10,
            sets: [{ reps: 10, weightKg: 25, mode: 1, restSeconds: 60 }],
            clearPreset: false,
          },
        ],
        removeExerciseIndices: [1], // removes groupId=20 (capacity 300)
        addExercises: [
          {
            exerciseId: 40,
            preset: "custom",
            insertAt: 1,
            sets: [{ reps: 12, weightKg: 10, mode: 1, restSeconds: 60 }], // capacity 120
          },
          {
            exerciseId: 50,
            preset: "custom",
            sets: [{ reps: 10, weightKg: 40, mode: 1, restSeconds: 90 }], // capacity 400
          },
        ],
      },
      resolvedMap,
      { deviceType: 1, accountUnit: "kg" },
    );

    expect(payload.actionLibraryList.map((a) => a.groupId)).toEqual([10, 40, 30, 50]);
    // 1000 + (250 - 200) - 300 + 120 + 400 = 1270
    expect(payload.totalCapacity).toBe(1270);
    expect(changesSummary.length).toBe(4);
  });

  it("rejects duplicate, out-of-bounds, overlapping, and empty-result removals", () => {
    expect(() =>
      buildMergedUpdateWorkoutPayload(
        existing,
        { removeExerciseIndices: [0, 0] },
        resolvedMap,
        { deviceType: 1, accountUnit: "kg" },
      ),
    ).toThrow(/Duplicate index/);

    expect(() =>
      buildMergedUpdateWorkoutPayload(
        existing,
        { removeExerciseIndices: [9] },
        resolvedMap,
        { deviceType: 1, accountUnit: "kg" },
      ),
    ).toThrow(/out of bounds/);

    expect(() =>
      buildMergedUpdateWorkoutPayload(
        existing,
        {
          exerciseUpdates: [
            {
              exerciseId: 20,
              sets: [{ reps: 10, weightKg: 35, mode: 1, restSeconds: 60 }],
              clearPreset: false,
            },
          ],
          removeExerciseIndices: [1],
        },
        resolvedMap,
        { deviceType: 1, accountUnit: "kg" },
      ),
    ).toThrow(/both updated.*removed/);

    expect(() =>
      buildMergedUpdateWorkoutPayload(
        existing,
        { removeExerciseIndices: [0, 1, 2] },
        resolvedMap,
        { deviceType: 1, accountUnit: "kg" },
      ),
    ).toThrow(/at least one exercise/);
  });

  it("guards delete_workout with dryRun and exact confirmName check", async () => {
    const deleteCalls: string[] = [];
    const mockFetch = makeAuthMockFetch((url, init) => {
      if (url.includes("/app/v4/customTrainingTemplate/appPage")) {
        return new Response(
          JSON.stringify({ code: 0, data: [{ id: 100, code: "tpl-100", name: "Full Body" }] }),
        );
      }
      if (init?.method === "DELETE" && url.includes("/app/customTrainingTemplate?ids=100")) {
        deleteCalls.push(url);
        return new Response(JSON.stringify({ code: 0, data: true }));
      }
      return null;
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    registerWorkoutTools(
      server,
      new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
        { fetchFn: mockFetch },
      ),
    );
    const del = getTools(server).delete_workout!.handler;

    const preview = await del({ workoutId: 100, dryRun: true });
    expect(preview.isError).toBeUndefined();
    expect(JSON.parse(preview.content[0]!.text)).toMatchObject({ dryRun: true, name: "Full Body" });
    expect(deleteCalls).toHaveLength(0);

    const wrongConfirm = await del({ workoutId: 100, confirmName: "full body", dryRun: false });
    expect(wrongConfirm.isError).toBe(true);
    expect(deleteCalls).toHaveLength(0);

    const missingConfirm = await del({ workoutId: 100, dryRun: false });
    expect(missingConfirm.isError).toBe(true);
    expect(deleteCalls).toHaveLength(0);

    const deleted = await del({ workoutId: 100, confirmName: "Full Body", dryRun: false });
    expect(deleted.isError).toBeUndefined();
    expect(JSON.parse(deleted.content[0]!.text)).toMatchObject({ deleted: true, workoutId: 100 });
    expect(deleteCalls).toHaveLength(1);
  });
});

describe("calendar, exercise history, and training stats tools", () => {
  it("classifies calendar entries and filters completed sessions when includeCompleted=false", async () => {
    const today = todayYmd("GMT+00:00");
    const mockFetch = makeAuthMockFetch((url) => {
      if (url.includes("/app/v5/trainingCalendar/monthNew?date=2026-12")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: [
              {
                date: "2020-01-01",
                trainingPlanList: [{ id: 1, title: "Old Session", isReservation: false }],
              },
              {
                date: today,
                trainingPlanList: [{ id: 2, code: "c2", title: "Today Custom", isReservation: true }],
              },
              {
                date: "2099-01-01",
                trainingPlanList: [
                  { id: 3, courseId: 55, title: "Future Prog Day", isReservation: false, exclusivePlanName: "Strength 4W" },
                ],
              },
              { date: "2099-01-02", trainingPlanList: [] },
            ],
          }),
        );
      }
      return null;
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    registerCalendarTools(
      server,
      new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p", SPEEDIANCE_TIMEZONE: "GMT+00:00" },
        { fetchFn: mockFetch },
      ),
    );
    const getCal = getTools(server).get_calendar!.handler;

    const allRes = await getCal({ month: "2026-12", includeCompleted: true });
    const all = JSON.parse(allRes.content[0]!.text) as {
      daysWithEntries: number;
      days: Array<{ entries: Array<{ entryType: string }> }>;
    };
    expect(all.daysWithEntries).toBe(3);
    expect(all.days[0]?.entries[0]?.entryType).toBe("completed_session");
    expect(all.days[1]?.entries[0]?.entryType).toBe("scheduled_workout");
    expect(all.days[2]?.entries[0]?.entryType).toBe("official_program");

    const upcomingRes = await getCal({ month: "2026-12", includeCompleted: false });
    const upcoming = JSON.parse(upcomingRes.content[0]!.text) as { daysWithEntries: number };
    expect(upcoming.daysWithEntries).toBe(2);
  });

  it("parses all 3 upstream shapes of userActionStatPage and computes PRs", async () => {
    const shapes: unknown[] = [
      [{ dayStr: "2026-12-01", oneRepMax: 80, maxWeight: 60, totalCapacity: 1000 }],
      { records: [{ dayStr: "2026-12-02", oneRepMax: 90, maxWeight: 65, totalCapacity: 900 }] },
      { list: [{ dayStr: "2026-12-03", oneRepMax: 85, maxWeight: 70, totalCapacity: 1200 }] },
    ];
    let callIdx = 0;

    const mockFetch = makeAuthMockFetch((url) => {
      if (url.includes("/app/actionLibraryGroup/userActionStatPage")) {
        const data = shapes[callIdx++];
        return new Response(JSON.stringify({ code: 0, data }));
      }
      return null;
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    registerExerciseTools(
      server,
      new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
        { fetchFn: mockFetch },
      ),
    );
    const hist = getTools(server).get_exercise_history!.handler;

    const r1 = JSON.parse((await hist({ exerciseId: 304, page: 1, pageSize: 12 })).content[0]!.text);
    const r2 = JSON.parse((await hist({ exerciseId: 304, page: 1, pageSize: 12 })).content[0]!.text);
    const r3 = JSON.parse((await hist({ exerciseId: 304, page: 1, pageSize: 12 })).content[0]!.text);

    expect(r1.personalRecords.bestOneRepMax).toEqual({ value: 80, date: "2026-12-01" });
    expect(r2.personalRecords.bestOneRepMax).toEqual({ value: 90, date: "2026-12-02" });
    expect(r3.personalRecords.bestMaxWeight).toEqual({ value: 70, date: "2026-12-03" });
    expect(r3.personalRecords.bestVolume).toEqual({ value: 1200, date: "2026-12-03" });
  });

  it("fetches get_training_stats and validates startDate <= endDate", async () => {
    const mockFetch = makeAuthMockFetch((url) => {
      if (url.includes("/mobile/v2/report/userTrainingDataStat")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: { trainingTime: 3600, calorie: 450, totalCapacity: 12500, trainDays: 4 },
          }),
        );
      }
      return null;
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    registerSessionTools(
      server,
      new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
        { fetchFn: mockFetch },
      ),
    );
    const stats = getTools(server).get_training_stats!.handler;

    const bad = await stats({ startDate: "2026-12-20", endDate: "2026-12-10" });
    expect(bad.isError).toBe(true);

    const ok = await stats({ startDate: "2026-12-01", endDate: "2026-12-20" });
    expect(ok.isError).toBeUndefined();
    expect(JSON.parse(ok.content[0]!.text)).toMatchObject({
      trainingTimeSeconds: 3600,
      calories: 450,
      totalVolume: 12500,
      extraStats: { trainDays: 4 },
    });
  });
});

describe("official courses and programs tools", () => {
  it("paginates and caches browse_courses, filters results, gets details, and schedules courses", async () => {
    const kv = createMockKV();
    let coursePageCalls = 0;
    let scheduledBody: Record<string, unknown> | undefined;

    const mockFetch = makeAuthMockFetch((url, init) => {
      if (url.includes("/app/v2/course/page?pageNo=1")) {
        coursePageCalls++;
        const page1 = Array.from({ length: 200 }, (_, i) => ({
          id: i + 1,
          courseTitle: i === 0 ? "Upper Strength Blast" : `Course ${i + 1}`,
          durationMinute: 30,
          difficultyId: i === 0 ? 2 : 1,
          categoryList: [{ categoryName: i === 0 ? "Strength" : "Cardio" }],
          isNew: i === 0 ? 1 : 0,
        }));
        return new Response(JSON.stringify({ code: 0, data: page1 }));
      }
      if (url.includes("/app/v2/course/page?pageNo=2")) {
        coursePageCalls++;
        return new Response(
          JSON.stringify({
            code: 0,
            data: [
              { id: 200, courseTitle: "Duplicate" },
              {
                id: 201,
                courseTitle: "Core Burn",
                durationMinute: 15,
                difficultyId: 3,
                categoryList: [{ categoryName: "Abs" }],
              },
            ],
          }),
        );
      }
      if (url.includes("/app/v2/course/info/1?weightConfig=1")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              courseTitle: "Upper Strength Blast",
              durationMinute: 30,
              estimatedCalorie: 220,
              estimatedCapacity: 4000,
              actionLibraryList: [
                {
                  groupId: 304,
                  actionLibraryId: 3040,
                  title: "Bench Press",
                  mainMuscleGroupName: "Chest",
                  setsAndReps: "10,10",
                  recommendedWeight: 25,
                },
              ],
            },
          }),
        );
      }
      if (url.endsWith("/app/courseReservation")) {
        scheduledBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ code: 0, data: true }));
      }
      return null;
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    registerCatalogTools(
      server,
      new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p", SPEEDIANCE_KV: kv },
        { fetchFn: mockFetch },
      ),
    );
    const tools = getTools(server);

    const first = JSON.parse(
      (await tools.browse_courses!.handler({ limit: 25, forceRefresh: false })).content[0]!.text,
    );
    expect(first.catalogSize).toBe(201);
    expect(first.fromCache).toBe(false);
    expect(coursePageCalls).toBe(2);

    const cached = JSON.parse(
      (
        await tools.browse_courses!.handler({
          query: "upper",
          category: "strength",
          difficulty: "intermediate",
          limit: 25,
          forceRefresh: false,
        })
      ).content[0]!.text,
    );
    expect(cached.fromCache).toBe(true);
    expect(cached.totalMatches).toBe(1);
    expect(cached.courses[0]?.courseId).toBe(1);
    expect(coursePageCalls).toBe(2);

    const detail = JSON.parse(
      (await tools.get_course_details!.handler({ courseId: 1 })).content[0]!.text,
    );
    expect(detail.title).toBe("Upper Strength Blast");
    expect(detail.exercises[0]?.name).toBe("Bench Press");

    const sched = await tools.schedule_course!.handler({
      courseId: 1,
      date: "2026-12-25",
      unschedule: false,
    });
    expect(sched.isError).toBeUndefined();
    expect(scheduledBody).toEqual({
      status: 1,
      deviceType: 1,
      thatDay: "2026-12-25",
      courseId: 1,
    });
  });

  it("browses and fetches official multi-week programs", async () => {
    const mockFetch = makeAuthMockFetch((url) => {
      if (url.includes("/mobile/exclusivePlan/page")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: [
              {
                id: 77,
                name: "Hypertrophy 4 Weeks",
                description: "Build muscle",
                weekCount: 4,
                weekTrainingFrequency: 4,
                difficultyId: 2,
                isHot: 1,
              },
            ],
          }),
        );
      }
      if (url.endsWith("/app/exclusivePlan/77")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              id: 77,
              name: "Hypertrophy 4 Weeks",
              description: "Build muscle",
              weekCount: 4,
              weekTrainingFrequency: 4,
              difficultyId: 2,
              exclusivePlanWeekList: [
                {
                  week: 1,
                  exclusivePlanDayList: [
                    { day: 1, courseList: [{ id: 1, courseTitle: "Day 1 Push", durationMinute: 35 }] },
                    { day: 2, courseList: [] },
                  ],
                },
              ],
            },
          }),
        );
      }
      return null;
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    registerCatalogTools(
      server,
      new SpeedianceClient(
        { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
        { fetchFn: mockFetch },
      ),
    );
    const tools = getTools(server);

    const list = JSON.parse(
      (await tools.browse_programs!.handler({ difficulty: "intermediate", limit: 25, forceRefresh: false }))
        .content[0]!.text,
    );
    expect(list.totalMatches).toBe(1);
    expect(list.programs[0]?.programId).toBe(77);

    const detail = JSON.parse(
      (await tools.get_program_details!.handler({ programId: 77 })).content[0]!.text,
    );
    expect(detail.weeks[0]?.days[0]?.courses[0]?.courseId).toBe(1);
    expect(detail.weeks[0]?.days[1]?.isRestDay).toBe(true);
  });
});
