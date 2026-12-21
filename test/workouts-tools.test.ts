import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";
import {
  SpeedianceClient,
  type CustomWorkoutDetail,
  type ResolvedExerciseMeta,
} from "../src/speediance-client.js";
import {
  buildCreateWorkoutPayload,
  buildMergedUpdateWorkoutPayload,
  createWorkoutInputSchema,
  registerWorkoutTools,
} from "../src/tools/workouts.js";

function makeMetaMap(): Map<number, ResolvedExerciseMeta> {
  return new Map([
    [
      304,
      {
        exerciseId: 304,
        actionLibraryId: 3040,
        name: "Bench Press",
        isUnilateral: false,
        isBarbell: true,
        dataStatType: 1,
        completionMethod: 1,
      },
    ],
    [
      465,
      {
        exerciseId: 465,
        actionLibraryId: 4650,
        name: "Single-Arm Curl",
        isUnilateral: true,
        isBarbell: false,
        dataStatType: 1,
        completionMethod: 1,
      },
    ],
    [
      700,
      {
        exerciseId: 700,
        actionLibraryId: 7000,
        name: "Vita Twist",
        isUnilateral: false,
        isBarbell: false,
        dataStatType: 6,
        completionMethod: 5,
      },
    ],
  ]);
}

function makeExistingDetail(): CustomWorkoutDetail {
  return {
    id: 1345252,
    code: "aabbccddeeff0011",
    name: "I-BK-v8",
    totalCapacity: 2744,
    deviceType: 1,
    bgColor: 3,
    actionLibraryList: [
      {
        sort: 1,
        groupId: 522,
        actionLibraryId: 386,
        templatePresetId: 5, // RM Strength preset — must be preserved untouched!
        setsAndReps: "6,6",
        breakTime: "90,90",
        breakTime2: "90,90",
        sportMode: "1,1",
        leftRight: "0,0",
        selectCompletionMethod: "1,1",
        completionMethod: "1,1",
        countType: "1,1",
        weights: "3.5,3.5",
        counterweight2: "7,7",
        counterweight: "7,7",
        level: "0,0",
        capacity: 980,
      },
      {
        sort: 2,
        groupId: 304,
        actionLibraryId: 3040,
        templatePresetId: -1,
        setsAndReps: "12,12",
        breakTime: "60,60",
        breakTime2: "60,60",
        sportMode: "1,1",
        leftRight: "0,0",
        selectCompletionMethod: "1,1",
        completionMethod: "1,1",
        countType: "1,1",
        weights: "40.0,40.0",
        counterweight2: "",
        level: "0,0",
        capacity: 960,
      },
    ],
  };
}

describe("create_workout Zod validation and payload building", () => {
  it("rejects invalid workout names, weights, modes, and sets missing reps/durationSeconds", () => {
    expect(createWorkoutInputSchema.safeParse({ name: "", exercises: [] }).success).toBe(false);
    expect(
      createWorkoutInputSchema.safeParse({
        name: "Bad Set",
        exercises: [{ exerciseId: 304, sets: [{ weightKg: 20, mode: 1, restSeconds: 60 }] }],
      }).success,
    ).toBe(false);
    expect(
      createWorkoutInputSchema.safeParse({
        name: "Overweight",
        exercises: [{ exerciseId: 304, sets: [{ reps: 10, weightKg: 250, mode: 1, restSeconds: 60 }] }],
      }).success,
    ).toBe(false);
    expect(
      createWorkoutInputSchema.safeParse({
        name: "Bad Mode",
        exercises: [{ exerciseId: 304, sets: [{ reps: 10, weightKg: 20, mode: 9, restSeconds: 60 }] }],
      }).success,
    ).toBe(false);
  });

  it("builds metric (kg) and imperial (lbs) payloads with unilateral alternation, timed sets, and Vita levels", () => {
    const meta = makeMetaMap();
    const parsed = createWorkoutInputSchema.parse({
      name: "Example - Push",
      dryRun: true,
      exercises: [
        {
          exerciseId: 304,
          sets: [
            { reps: 15, weightKg: 18, mode: 1, restSeconds: 75 },
            { durationSeconds: 60, weightKg: 20, mode: 2, restSeconds: 90 },
          ],
        },
        {
          exerciseId: 465,
          sets: [
            { reps: 12, weightKg: 7, mode: 1, restSeconds: 60 },
            { reps: 12, weightKg: 7, mode: 1, restSeconds: 60 },
          ],
        },
        {
          exerciseId: 700,
          sets: [{ durationSeconds: 20, level: 12, mode: 1, restSeconds: 45 }],
        },
      ],
    });

    const metricPayload = buildCreateWorkoutPayload(parsed, meta, {
      deviceType: 1,
      accountUnit: "kg",
    });
    expect(metricPayload.actionLibraryList[0]?.weights).toBe("18.0,20.0");
    expect(metricPayload.actionLibraryList[0]?.selectCompletionMethod).toBe("1,0");
    expect(metricPayload.actionLibraryList[0]?.setsAndReps).toBe("15,60");
    expect(metricPayload.actionLibraryList[0]?.capacity).toBe(15 * 18 + (60 / 3) * 20);
    expect(metricPayload.actionLibraryList[1]?.leftRight).toBe("1,2");
    expect(metricPayload.actionLibraryList[2]?.weights).toBe("0");
    expect(metricPayload.actionLibraryList[2]?.level).toBe("12");

    const imperialPayload = buildCreateWorkoutPayload(parsed, meta, {
      deviceType: 1,
      accountUnit: "lbs",
    });
    expect(imperialPayload.actionLibraryList[0]?.weights).toBe("39.6,44.0");
    expect(imperialPayload.actionLibraryList[1]?.weights).toBe("15.4,15.4");
  });

  it("executes create_workout tool with dryRun=true without calling POST", async () => {
    const saveCalls: unknown[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/app/v2/login/verifyIdentity")) {
        return new Response(JSON.stringify({ code: 0, data: { isExist: true, hasPwd: true } }));
      }
      if (url.endsWith("/app/v2/login/byPass")) {
        return new Response(JSON.stringify({ code: 0, data: { token: "tok", appUserId: 1 } }));
      }
      if (url.includes("/app/actionLibraryGroup/list?")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: [{ id: 304, actionLibraryList: [{ id: 3040 }] }],
          }),
        );
      }
      if (url.includes("/app/actionLibraryGroup/304?isDisplay=1")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: { id: 304, title: "Bench Press", isLeftRight: 0, isBarbell: 1, dataStatType: 1 },
          }),
        );
      }
      if (init?.method === "POST" && url.includes("/app/v2/customTrainingTemplate")) {
        saveCalls.push(init.body);
        return new Response(JSON.stringify({ code: 0, data: "created-code" }));
      }
      return new Response(JSON.stringify({ code: 0, data: [] }));
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    const client = new SpeedianceClient(
      { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p", SPEEDIANCE_ACCOUNT_UNIT: "kg" },
      { fetchFn: mockFetch },
    );
    registerWorkoutTools(server, client);

    // Invoke registered tool handler via internal tool registry helper.
    const tools = (server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown) => Promise<{ content: Array<{ text: string }>; isError?: boolean }> }>;
    })._registeredTools;
    const res = await tools.create_workout!.handler({
      name: "Dry Run Push",
      dryRun: true,
      exercises: [{ exerciseId: 304, sets: [{ reps: 10, weightKg: 25, mode: 1, restSeconds: 60 }] }],
    });

    expect(res.isError).toBeUndefined();
    const parsed = JSON.parse(res.content[0]!.text) as { dryRun: boolean; payload: { actionLibraryList: Array<{ weights: string }> } };
    expect(parsed.dryRun).toBe(true);
    expect(parsed.payload.actionLibraryList[0]?.weights).toBe("25.0");
    expect(saveCalls).toHaveLength(0);
  });
});

describe("update_workout guarded fetch-merge-write", () => {
  it("preserves untouched exercises, RM presets, bgColor, and deviceType while merging changes", () => {
    const existing = makeExistingDetail();
    const { payload, changesSummary } = buildMergedUpdateWorkoutPayload(
      existing,
      {
        name: "I-BK-v9",
        exerciseUpdates: [
          {
            exerciseId: 304,
            sets: [
              { reps: 10, weightKg: 45, mode: 1, restSeconds: 75 },
              { reps: 10, weightKg: 45, mode: 1, restSeconds: 75 },
            ],
            clearPreset: false,
          },
        ],
      },
      makeMetaMap(),
      { deviceType: 1, accountUnit: "kg" },
    );

    expect(payload.id).toBe(1345252);
    expect(payload.name).toBe("I-BK-v9");
    expect(payload.bgColor).toBe(3);
    expect(payload.deviceType).toBe(1);
    expect(changesSummary).toHaveLength(2);

    // Untouched RM-preset exercise preserved verbatim
    const presetEx = payload.actionLibraryList[0]!;
    expect(presetEx.groupId).toBe(522);
    expect(presetEx.templatePresetId).toBe(5);
    expect(presetEx.counterweight2).toBe("7,7");
    expect(presetEx.counterweight).toBe("7,7");
    expect(presetEx.weights).toBe("3.5,3.5");
    expect(presetEx.capacity).toBe(980);

    // Updated exercise merged cleanly and totalCapacity shifted by delta (900 - 960 = -60)
    const updatedEx = payload.actionLibraryList[1]!;
    expect(updatedEx.groupId).toBe(304);
    expect(updatedEx.setsAndReps).toBe("10,10");
    expect(updatedEx.weights).toBe("45.0,45.0");
    expect(updatedEx.breakTime2).toBe("75,75");
    expect(updatedEx.capacity).toBe(900);
    expect(payload.totalCapacity).toBe(2744 + (900 - 960));
  });

  it("refuses to overwrite RM-preset exercise unless clearPreset=true", () => {
    const existing = makeExistingDetail();
    expect(() =>
      buildMergedUpdateWorkoutPayload(
        existing,
        {
          exerciseUpdates: [
            {
              exerciseId: 522,
              sets: [{ reps: 8, weightKg: 30, mode: 1, restSeconds: 90 }],
              clearPreset: false,
            },
          ],
        },
        makeMetaMap(),
        { deviceType: 1, accountUnit: "kg" },
      ),
    ).toThrow(/clearPreset: true/);

    const cleared = buildMergedUpdateWorkoutPayload(
      existing,
      {
        exerciseUpdates: [
          {
            exerciseId: 522,
            sets: [{ reps: 8, weightKg: 30, mode: 1, restSeconds: 90 }],
            clearPreset: true,
          },
        ],
      },
      makeMetaMap(),
      { deviceType: 1, accountUnit: "kg" },
    );
    expect(cleared.payload.actionLibraryList[0]?.templatePresetId).toBe(-1);
    expect(cleared.payload.actionLibraryList[0]?.counterweight2).toBe("");
  });

  it("resolves numeric workoutId to templateCode in schedule_workout", async () => {
    let scheduledBody: Record<string, unknown> | undefined;
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/app/v2/login/verifyIdentity")) {
        return new Response(JSON.stringify({ code: 0, data: { isExist: true, hasPwd: true } }));
      }
      if (url.endsWith("/app/v2/login/byPass")) {
        return new Response(JSON.stringify({ code: 0, data: { token: "tok", appUserId: 1 } }));
      }
      if (url.includes("/app/v4/customTrainingTemplate/appPage")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: [{ id: 1345252, code: "tpl-code-xyz", name: "Push" }],
          }),
        );
      }
      if (url.endsWith("/app/templateReservation")) {
        scheduledBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ code: 0, data: true }));
      }
      return new Response(JSON.stringify({ code: 0, data: [] }));
    });

    const server = new McpServer({ name: "test", version: "1.0.0" });
    const client = new SpeedianceClient(
      { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
      { fetchFn: mockFetch },
    );
    registerWorkoutTools(server, client);

    const tools = (server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown) => Promise<{ content: Array<{ text: string }>; isError?: boolean }> }>;
    })._registeredTools;

    const res = await tools.schedule_workout!.handler({
      workoutId: 1345252,
      date: "2026-12-25",
      unschedule: false,
    });
    expect(res.isError).toBeUndefined();
    expect(scheduledBody).toEqual({
      status: 1,
      deviceType: 1,
      thatDay: "2026-12-25",
      templateCode: "tpl-code-xyz",
    });
  });
});

describe("RM goal presets (gain_muscle, stamina, strength)", () => {
  it("builds gain_muscle, stamina, and strength payloads with explicit and default rm", () => {
    const meta = makeMetaMap();
    const parsed = createWorkoutInputSchema.parse({
      name: "Adaptive Goals",
      exercises: [
        {
          exerciseId: 304,
          preset: "gain_muscle",
          sets: [
            { reps: 10, rm: 11, mode: 1, restSeconds: 60 },
            { reps: 12, mode: 5, restSeconds: 60 }, // default rm=13
          ],
        },
        {
          exerciseId: 304,
          preset: "strength",
          sets: [{ reps: 5, rm: 6, mode: 1, restSeconds: 90 }],
        },
        {
          exerciseId: 304,
          preset: "stamina",
          sets: [{ reps: 15, rm: 18, mode: 1, restSeconds: 45 }],
        },
      ],
    });

    const payload = buildCreateWorkoutPayload(parsed, meta, {
      deviceType: 1,
      accountUnit: "kg",
    });

    const gain = payload.actionLibraryList[0]!;
    expect(gain.templatePresetId).toBe(1);
    expect(gain.weights).toBe("3.5,3.5");
    expect(gain.counterweight2).toBe("11,13");
    expect(gain.counterweight).toBe("11,13");
    expect(gain.capacity).toBeCloseTo((10 * 11 + 12 * 13) * 2.2);

    const strength = payload.actionLibraryList[1]!;
    expect(strength.templatePresetId).toBe(5);
    expect(strength.weights).toBe("3.5");
    expect(strength.counterweight2).toBe("6");
    expect(strength.counterweight).toBe("6");
    expect(strength.capacity).toBeCloseTo(5 * 6 * 2.2);

    const stamina = payload.actionLibraryList[2]!;
    expect(stamina.templatePresetId).toBe(3);
    expect(stamina.weights).toBe("3.5");
    expect(stamina.counterweight2).toBe("18");
    expect(stamina.counterweight).toBe("18");
    expect(stamina.capacity).toBeCloseTo(15 * 18 * 2.2);
  });

  it("rejects out-of-range rm, rm on custom preset, weightKg with RM preset, Vita RM preset, and unsupported presets", () => {
    const meta = makeMetaMap();
    meta.set(800, {
      exerciseId: 800,
      actionLibraryId: 8000,
      name: "Limited Exercise",
      isUnilateral: false,
      isBarbell: false,
      dataStatType: 1,
      completionMethod: 1,
      supportedPresets: [{ id: 1, key: "gain_muscle", name: "Gain Muscle (RM)", rmRange: [9, 13] }],
    });

    const run = (input: unknown) =>
      buildCreateWorkoutPayload(createWorkoutInputSchema.parse(input), meta, {
        deviceType: 1,
        accountUnit: "kg",
      });

    // Out-of-range rm for gain_muscle (9-13)
    expect(() =>
      run({
        name: "Bad RM",
        exercises: [{ exerciseId: 304, preset: "gain_muscle", sets: [{ reps: 10, rm: 5 }] }],
      }),
    ).toThrow(/9-13 RM/);

    // rm provided with custom preset
    expect(() =>
      run({
        name: "RM on Custom",
        exercises: [{ exerciseId: 304, preset: "custom", sets: [{ reps: 10, weightKg: 20, rm: 10 }] }],
      }),
    ).toThrow(/rm can only be set/);

    // weightKg > 0 provided with RM preset
    expect(() =>
      run({
        name: "Weight on RM",
        exercises: [{ exerciseId: 304, preset: "strength", sets: [{ reps: 5, rm: 6, weightKg: 40 }] }],
      }),
    ).toThrow(/Do not set weightKg/);

    // RM preset on Vita exercise
    expect(() =>
      run({
        name: "Vita RM",
        exercises: [{ exerciseId: 700, preset: "gain_muscle", sets: [{ reps: 10, rm: 10 }] }],
      }),
    ).toThrow(/Vita exercise/);

    // Unsupported preset when supportedPresets is populated
    expect(() =>
      run({
        name: "Unsupported Preset",
        exercises: [{ exerciseId: 800, preset: "strength", sets: [{ reps: 5, rm: 6 }] }],
      }),
    ).toThrow(/does not support preset 'strength'/);
  });

  it("supports converting custom to RM preset and updating an existing RM preset in update_workout", () => {
    const existing = makeExistingDetail();

    // Convert custom exercise (304) to gain_muscle RM preset
    const converted = buildMergedUpdateWorkoutPayload(
      existing,
      {
        exerciseUpdates: [
          {
            exerciseId: 304,
            preset: "gain_muscle",
            sets: [
              { reps: 10, weightKg: 0, rm: 11, mode: 1, restSeconds: 60 },
              { reps: 10, weightKg: 0, rm: 12, mode: 1, restSeconds: 60 },
            ],
            clearPreset: false,
          },
        ],
      },
      makeMetaMap(),
      { deviceType: 1, accountUnit: "kg" },
    );
    const ex304 = converted.payload.actionLibraryList[1]!;
    expect(ex304.templatePresetId).toBe(1);
    expect(ex304.weights).toBe("3.5,3.5");
    expect(ex304.counterweight2).toBe("11,12");
    expect(ex304.counterweight).toBe("11,12");
    expect(converted.changesSummary[0]).toContain("preset=gain_muscle");

    // Update existing RM-preset exercise (522) directly to stamina RM preset without clearPreset
    const switched = buildMergedUpdateWorkoutPayload(
      existing,
      {
        exerciseUpdates: [
          {
            exerciseId: 522,
            preset: "stamina",
            sets: [{ reps: 15, weightKg: 0, rm: 16, mode: 1, restSeconds: 45 }],
            clearPreset: false,
          },
        ],
      },
      makeMetaMap(),
      { deviceType: 1, accountUnit: "kg" },
    );
    const ex522 = switched.payload.actionLibraryList[0]!;
    expect(ex522.templatePresetId).toBe(3);
    expect(ex522.weights).toBe("3.5");
    expect(ex522.counterweight2).toBe("16");
    expect(switched.changesSummary[0]).toContain("preset=stamina");

    // Guard remains active when neither preset nor clearPreset=true is passed
    expect(() =>
      buildMergedUpdateWorkoutPayload(
        existing,
        {
          exerciseUpdates: [
            {
              exerciseId: 522,
              sets: [{ reps: 8, weightKg: 30, mode: 1, restSeconds: 90 }],
              clearPreset: false,
            },
          ],
        },
        makeMetaMap(),
        { deviceType: 1, accountUnit: "kg" },
      ),
    ).toThrow(/clearPreset: true/);
  });

  it("exposes parsed supportedPresets in getExerciseCatalog without extra subrequests", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/app/v2/login/verifyIdentity")) {
        return new Response(JSON.stringify({ code: 0, data: { isExist: true, hasPwd: true } }));
      }
      if (url.endsWith("/app/v2/login/byPass")) {
        return new Response(JSON.stringify({ code: 0, data: { token: "tok", appUserId: 1 } }));
      }
      if (url.includes("/app/accessories/list")) {
        return new Response(JSON.stringify({ code: 0, data: [] }));
      }
      if (url.includes("/app/actionLibraryTab/list")) {
        return new Response(JSON.stringify({ code: 0, data: [{ id: 1, name: "Chest" }] }));
      }
      if (url.includes("/app/actionLibraryGroup/trainingPartGroup")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: [{ actionLibraryGroupList: [{ id: 304, title: "Bench Press" }] }],
          }),
        );
      }
      if (url.includes("/app/actionLibraryGroup/list?")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: [
              {
                id: 304,
                title: "Bench Press",
                actionLibraryList: [{ id: 3040 }],
                templatePresetList: [
                  { id: -1, name: "Custom" },
                  { id: 1, name: "Gain Muscle" },
                  { templatePresetId: 5 },
                  { id: 1, name: "Duplicate" },
                ],
              },
            ],
          }),
        );
      }
      return new Response(JSON.stringify({ code: 0, data: [] }));
    });

    const client = new SpeedianceClient(
      { SPEEDIANCE_EMAIL: "a@b.com", SPEEDIANCE_PASSWORD: "p" },
      { fetchFn: mockFetch },
    );
    const { exercises } = await client.getExerciseCatalog(true);
    expect(exercises[0]?.supportedPresets).toEqual([
      { id: 1, key: "gain_muscle", name: "Gain Muscle (RM)", rmRange: [9, 13] },
      { id: 5, key: "strength", name: "Strength (RM)", rmRange: [4, 9] },
    ]);
  });
});
