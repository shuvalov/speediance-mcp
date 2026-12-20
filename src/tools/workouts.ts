import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type {
  AccountUnit,
  CustomWorkoutAction,
  CustomWorkoutDetail,
  CustomWorkoutSummary,
  CustomWorkoutWritePayload,
  ResolvedExerciseMeta,
  SpeedianceClient,
} from "../speediance-client.js";
import { errJson, isValidYmd, kgToWireWeight, okJson } from "./helpers.js";

export const workoutSetInputSchema = z
  .object({
    reps: z.number().int().min(1).max(100).optional().describe("Target repetitions for rep-based sets."),
    durationSeconds: z
      .number()
      .int()
      .min(5)
      .max(3600)
      .optional()
      .describe("Target duration in seconds for timed sets (sets selectCompletionMethod='0')."),
    weightKg: z
      .number()
      .min(0)
      .max(200)
      .default(0)
      .describe("Per-set resistance in kilograms (0-200). Automatically converted when SPEEDIANCE_ACCOUNT_UNIT='lbs'."),
    level: z
      .number()
      .int()
      .min(1)
      .max(20)
      .optional()
      .describe("Resistance level (1-20) used only for Vita exercises (dataStatType == 6)."),
    mode: z
      .number()
      .int()
      .min(1)
      .max(5)
      .default(1)
      .describe("Training mode: 1=Standard, 2=Eccentric, 3=Isokinetic, 4=Constant, 5=Spotter."),
    restSeconds: z
      .number()
      .int()
      .min(0)
      .max(600)
      .default(60)
      .describe("Rest duration between sets in seconds."),
  })
  .refine((s) => s.reps !== undefined || s.durationSeconds !== undefined, {
    message: "Each set must specify either reps or durationSeconds.",
  });

export const workoutExerciseInputSchema = z.object({
  exerciseId: z.number().int().positive().describe("Valid Speediance exerciseId (groupId) from search_exercises."),
  sets: z.array(workoutSetInputSchema).min(1).max(20).describe("Ordered list of sets for this exercise."),
});

export const exerciseUpdateInputSchema = z.object({
  exerciseId: z.number().int().positive().describe("Target exerciseId (groupId) within the existing workout."),
  exerciseIndex: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Optional 0-based exercise position used to disambiguate duplicate exerciseId entries."),
  sets: z.array(workoutSetInputSchema).min(1).max(20).describe("Replacement sets for this exercise."),
  clearPreset: z
    .boolean()
    .default(false)
    .describe("Must be true to overwrite an RM-preset exercise (templatePresetId != -1) with custom weights."),
});

export const createWorkoutInputSchema = z.object({
  name: z.string().trim().min(1).max(80).describe("Custom workout template name."),
  exercises: z.array(workoutExerciseInputSchema).min(1).max(30).describe("Exercises in workout execution order."),
  dryRun: z
    .boolean()
    .default(false)
    .describe("When true, validate and return the exact normalized wire payload without writing to Speediance."),
});

export const updateWorkoutInputSchema = z
  .object({
    workoutId: z
      .union([z.string().trim().min(1), z.number().int().positive()])
      .describe("Existing custom workout template code or numeric ID (from list_workouts)."),
    name: z.string().trim().min(1).max(80).optional().describe("Optional new workout name."),
    exerciseUpdates: z
      .array(exerciseUpdateInputSchema)
      .min(1)
      .max(30)
      .optional()
      .describe("Targeted updates applied to specific existing exercises while preserving all untouched exercises and metadata."),
    exercises: z
      .array(workoutExerciseInputSchema)
      .min(1)
      .max(30)
      .optional()
      .describe("Optional full exercise list replacement (cannot be combined with exerciseUpdates)."),
    dryRun: z
      .boolean()
      .default(false)
      .describe("When true, validate and preview the merged payload without writing to Speediance."),
  })
  .refine((v) => v.name !== undefined || v.exerciseUpdates !== undefined || v.exercises !== undefined, {
    message: "Provide at least one field to update: name, exerciseUpdates, or exercises.",
  })
  .refine((v) => !(v.exerciseUpdates !== undefined && v.exercises !== undefined), {
    message: "Specify either exerciseUpdates or exercises, not both.",
  });

export const scheduleWorkoutInputSchema = z.object({
  workoutId: z
    .union([z.string().trim().min(1), z.number().int().positive()])
    .describe("Custom workout template code or numeric ID (from list_workouts)."),
  date: z
    .string()
    .refine(isValidYmd, { message: "Date must be a valid calendar date in YYYY-MM-DD format." })
    .describe("Target calendar date in YYYY-MM-DD format."),
  unschedule: z
    .boolean()
    .default(false)
    .describe("When true, removes the reservation for that date (status=0) instead of adding it (status=1)."),
});

export type WorkoutSetInput = z.infer<typeof workoutSetInputSchema>;
export type WorkoutExerciseInput = z.infer<typeof workoutExerciseInputSchema>;
export type ExerciseUpdateInput = z.infer<typeof exerciseUpdateInputSchema>;

function encodeActionSets(
  sets: WorkoutSetInput[],
  meta: {
    groupId: number;
    actionLibraryId: number;
    isUnilateral: boolean;
    dataStatType: number | null;
  },
  accountUnit: AccountUnit,
  templatePresetId = -1,
  counterweight2 = "",
  existingCounterweight?: string,
): CustomWorkoutAction {
  const isVita = meta.dataStatType === 6;
  const reps: string[] = [];
  const breaks: string[] = [];
  const modes: string[] = [];
  const lr: string[] = [];
  const levels: string[] = [];
  const selectCompletion: string[] = [];
  const completionMethod: string[] = [];
  const countType: string[] = [];
  const weights: string[] = [];
  let setCapacity = 0;

  for (let i = 0; i < sets.length; i++) {
    const s = sets[i]!;
    const isTimed = s.durationSeconds !== undefined;
    const targetCount = isTimed ? s.durationSeconds! : s.reps!;

    reps.push(String(targetCount));
    breaks.push(String(s.restSeconds));
    modes.push(String(s.mode));
    lr.push(meta.isUnilateral ? (i % 2 === 0 ? "1" : "2") : "0");
    selectCompletion.push(isTimed ? "0" : "1");
    completionMethod.push("1");
    countType.push("1");

    if (isVita) {
      levels.push(String(s.level ?? 1));
      weights.push("0");
    } else {
      levels.push("0");
      const wireWeight = kgToWireWeight(s.weightKg, accountUnit);
      weights.push(wireWeight.toFixed(1));
      setCapacity += isTimed ? (s.durationSeconds! / 3) * wireWeight : s.reps! * wireWeight;
    }
  }

  const action: CustomWorkoutAction = {
    groupId: meta.groupId,
    actionLibraryId: meta.actionLibraryId,
    templatePresetId,
    setsAndReps: reps.join(","),
    breakTime: breaks.join(","),
    breakTime2: breaks.join(","),
    sportMode: modes.join(","),
    leftRight: lr.join(","),
    selectCompletionMethod: selectCompletion.join(","),
    completionMethod: completionMethod.join(","),
    countType: countType.join(","),
    weights: weights.join(","),
    counterweight2,
    level: levels.join(","),
    capacity: setCapacity,
  };

  if (existingCounterweight !== undefined) {
    action.counterweight = existingCounterweight;
  }

  return action;
}

function toNumberOr(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toStr(value: unknown, fallback = ""): string {
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function splitCsvLength(value: unknown): number {
  const s = toStr(value);
  return s === "" ? 0 : s.split(",").length;
}

function preserveExistingAction(raw: Record<string, unknown>): CustomWorkoutAction {
  const nSets = Math.max(1, splitCsvLength(raw.setsAndReps));
  const breaks = toStr(raw.breakTime2 ?? raw.breakTime);
  const counter2 = toStr(raw.counterweight2);
  const action: CustomWorkoutAction = {
    groupId: Math.trunc(toNumberOr(raw.groupId ?? raw.actionLibraryGroupId, 0)),
    actionLibraryId: Math.trunc(toNumberOr(raw.actionLibraryId, 0)),
    templatePresetId: Math.trunc(toNumberOr(raw.templatePresetId, -1)),
    setsAndReps: toStr(raw.setsAndReps),
    breakTime: toStr(raw.breakTime, breaks),
    breakTime2: toStr(raw.breakTime2, breaks),
    sportMode: toStr(raw.sportMode),
    leftRight: toStr(raw.leftRight),
    selectCompletionMethod:
      toStr(raw.selectCompletionMethod) || Array(nSets).fill("1").join(","),
    completionMethod:
      toStr(raw.completionMethod) || Array(nSets).fill("1").join(","),
    countType: toStr(raw.countType) || Array(nSets).fill("1").join(","),
    weights: toStr(raw.weights),
    counterweight2: counter2,
    level: toStr(raw.level) || Array(nSets).fill("0").join(","),
    capacity: toNumberOr(raw.capacity, 0),
  };

  if ("counterweight" in raw) {
    action.counterweight = toStr(raw.counterweight, counter2);
  }

  return action;
}

function sortExistingActions(detail: CustomWorkoutDetail): Array<Record<string, unknown>> {
  const rawList = Array.isArray(detail.actionLibraryList) ? detail.actionLibraryList : [];
  return [...rawList].sort((a, b) => toNumberOr(a.sort, 0) - toNumberOr(b.sort, 0));
}

function findSummaryByIdOrCode(
  workouts: CustomWorkoutSummary[],
  workoutId: string,
): CustomWorkoutSummary | undefined {
  return workouts.find((w) => w.code === workoutId || String(w.id) === workoutId);
}

/**
 * Pure builder for POST /app/v2/customTrainingTemplate creation payloads.
 * Exported for direct unit testing.
 */
export function buildCreateWorkoutPayload(
  input: { name: string; exercises: WorkoutExerciseInput[] },
  resolvedMap: Map<number, ResolvedExerciseMeta>,
  options: { deviceType: number; accountUnit: AccountUnit },
): CustomWorkoutWritePayload {
  const actions: CustomWorkoutAction[] = [];
  let totalCapacity = 0;

  for (const ex of input.exercises) {
    const meta = resolvedMap.get(ex.exerciseId);
    if (!meta) {
      throw new Error(
        `Missing resolved metadata for exerciseId ${ex.exerciseId}. Call search_exercises to verify a valid ID.`,
      );
    }

    const action = encodeActionSets(
      ex.sets,
      {
        groupId: meta.exerciseId,
        actionLibraryId: meta.actionLibraryId,
        isUnilateral: meta.isUnilateral,
        dataStatType: meta.dataStatType,
      },
      options.accountUnit,
    );
    totalCapacity += action.capacity;
    actions.push(action);
  }

  return {
    name: input.name,
    actionLibraryList: actions,
    totalCapacity,
    deviceType: options.deviceType,
    bgColor: 0,
  };
}

/**
 * Pure fetch-merge builder for guarded custom workout updates.
 * Preserves untouched metadata, RM presets, and untouched actions verbatim.
 */
export function buildMergedUpdateWorkoutPayload(
  existing: CustomWorkoutDetail,
  input: {
    name?: string;
    exerciseUpdates?: ExerciseUpdateInput[];
    exercises?: WorkoutExerciseInput[];
  },
  resolvedMap: Map<number, ResolvedExerciseMeta>,
  options: { deviceType: number; accountUnit: AccountUnit },
): { payload: CustomWorkoutWritePayload; changesSummary: string[] } {
  const numericId = toNumberOr(existing.id, 0);
  if (numericId <= 0) {
    throw new Error("Existing workout detail is missing a valid numeric template id.");
  }

  const targetName = input.name ?? existing.name;
  const deviceType = Math.trunc(toNumberOr(existing.deviceType, options.deviceType));
  const bgColor = Math.trunc(toNumberOr(existing.bgColor, 0));
  const changesSummary: string[] = [];

  if (input.name !== undefined && input.name !== existing.name) {
    changesSummary.push(`Renamed workout from "${existing.name}" to "${input.name}"`);
  }

  if (input.exercises !== undefined) {
    const replaced = buildCreateWorkoutPayload(
      { name: targetName, exercises: input.exercises },
      resolvedMap,
      { deviceType, accountUnit: options.accountUnit },
    );
    changesSummary.push(`Replaced exercise list (${input.exercises.length} exercises)`);
    return {
      payload: {
        id: Math.trunc(numericId),
        name: targetName,
        actionLibraryList: replaced.actionLibraryList,
        totalCapacity: replaced.totalCapacity,
        deviceType,
        bgColor,
      },
      changesSummary,
    };
  }

  const sortedRaw = sortExistingActions(existing);
  const actions = sortedRaw.map(preserveExistingAction);
  let totalCapacity = toNumberOr(
    existing.totalCapacity,
    actions.reduce((sum, a) => sum + a.capacity, 0),
  );

  for (const patch of input.exerciseUpdates ?? []) {
    let targetIndex = -1;

    if (patch.exerciseIndex !== undefined) {
      const candidate = actions[patch.exerciseIndex];
      if (!candidate) {
        throw new Error(
          `exerciseIndex ${patch.exerciseIndex} is out of bounds for workout "${existing.name}" (${actions.length} exercises).`,
        );
      }
      if (candidate.groupId !== patch.exerciseId) {
        throw new Error(
          `exerciseIndex ${patch.exerciseIndex} holds exerciseId ${candidate.groupId}, expected ${patch.exerciseId}.`,
        );
      }
      targetIndex = patch.exerciseIndex;
    } else {
      const matchingIndices: number[] = [];
      for (let i = 0; i < actions.length; i++) {
        if (actions[i]?.groupId === patch.exerciseId) {
          matchingIndices.push(i);
        }
      }
      if (matchingIndices.length === 0) {
        throw new Error(
          `Exercise ID ${patch.exerciseId} was not found in workout "${existing.name}".`,
        );
      }
      if (matchingIndices.length > 1) {
        throw new Error(
          `Exercise ID ${patch.exerciseId} appears ${matchingIndices.length} times in workout "${existing.name}". Provide exerciseIndex (0-based) to disambiguate.`,
        );
      }
      targetIndex = matchingIndices[0]!;
    }

    const rawExisting = sortedRaw[targetIndex]!;
    const current = actions[targetIndex]!;

    if (current.templatePresetId !== -1 && !patch.clearPreset) {
      throw new Error(
        `Exercise ID ${patch.exerciseId} at index ${targetIndex} uses an RM preset (templatePresetId=${current.templatePresetId}). Pass clearPreset: true to intentionally replace it with custom weights.`,
      );
    }

    const resolvedMeta = resolvedMap.get(patch.exerciseId);
    const isUnilateral =
      resolvedMeta?.isUnilateral ??
      (toNumberOr(rawExisting.isLeftRight, 0) === 1 ||
        current.leftRight.split(",").some((tok) => tok === "1" || tok === "2"));
    const dataStatType =
      resolvedMeta?.dataStatType ??
      (rawExisting.dataStatType !== undefined ? toNumberOr(rawExisting.dataStatType, 0) : null);

    const oldCapacity = current.capacity;
    const updatedAction = encodeActionSets(
      patch.sets,
      {
        groupId: current.groupId,
        actionLibraryId: current.actionLibraryId || resolvedMeta?.actionLibraryId || 0,
        isUnilateral,
        dataStatType,
      },
      options.accountUnit,
      patch.clearPreset ? -1 : current.templatePresetId,
      patch.clearPreset ? "" : current.counterweight2,
      patch.clearPreset ? ("counterweight" in current ? "" : undefined) : current.counterweight,
    );

    actions[targetIndex] = updatedAction;
    totalCapacity += updatedAction.capacity - oldCapacity;
    changesSummary.push(
      `Updated exercise ${patch.exerciseId} (index ${targetIndex}): ${patch.sets.length} sets${patch.clearPreset ? " (preset cleared)" : ""}`,
    );
  }

  return {
    payload: {
      id: Math.trunc(numericId),
      name: targetName,
      actionLibraryList: actions,
      totalCapacity,
      deviceType,
      bgColor,
    },
    changesSummary,
  };
}

export function registerWorkoutTools(server: McpServer, client: SpeedianceClient): void {
  server.registerTool(
    "list_workouts",
    {
      title: "List Saved Custom Workouts",
      description:
        "List the user's saved Speediance custom workout templates with template ID, code, name, volume, duration, and exercise count.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(50).describe("Maximum number of templates to return."),
      }),
    },
    async ({ limit }) => {
      try {
        const all = await client.listCustomWorkouts();
        const workouts = all.slice(0, limit);
        return okJson({
          deviceType: client.deviceType,
          accountUnit: client.accountUnit,
          totalWorkouts: all.length,
          returned: workouts.length,
          workouts,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "create_workout",
    {
      title: "Create Custom Workout",
      description:
        "Create a new custom workout template on Speediance with strictly validated exercises, sets, reps/durationSeconds, weightKg, training mode, and restSeconds. Supports dryRun=true to preview the exact normalized payload before writing.",
      inputSchema: createWorkoutInputSchema,
    },
    async ({ name, exercises, dryRun }) => {
      try {
        const exerciseIds = exercises.map((e) => e.exerciseId);
        const resolvedMap = await client.resolveExercisesForWrite(exerciseIds);
        const payload = buildCreateWorkoutPayload(
          { name, exercises },
          resolvedMap,
          { deviceType: client.deviceType, accountUnit: client.accountUnit },
        );

        if (dryRun) {
          return okJson({
            dryRun: true,
            accountUnit: client.accountUnit,
            deviceType: client.deviceType,
            message: "Dry run only — no workout was created on Speediance.",
            payload,
          });
        }

        const result = await client.saveCustomWorkoutPayload(payload);
        return okJson({
          dryRun: false,
          accountUnit: client.accountUnit,
          deviceType: client.deviceType,
          templateCode: result,
          payload,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "update_workout",
    {
      title: "Update Custom Workout (Guarded Fetch-Merge-Write)",
      description:
        "Safely update an existing Speediance custom workout template by fetching it first, preserving untouched exercises and preset/metadata fields, merging validated changes, and writing back. Guards RM-preset exercises against accidental overwrite unless clearPreset=true. Supports dryRun=true.",
      inputSchema: updateWorkoutInputSchema,
    },
    async ({ workoutId, name, exerciseUpdates, exercises, dryRun }) => {
      try {
        const key = String(workoutId);
        const summaries = await client.listCustomWorkouts();
        const match = findSummaryByIdOrCode(summaries, key);
        const code = match?.code || key;

        const existing = await client.getCustomWorkoutDetail(code);
        if (!existing) {
          return errJson(
            new Error(`Workout template '${key}' was not found. Call list_workouts to check valid IDs/codes.`),
          );
        }

        if (name !== undefined) {
          const collision = summaries.find(
            (w) => w.name === name && String(w.id) !== String(existing.id),
          );
          if (collision) {
            return errJson(
              new Error(`Another saved workout (id=${collision.id}) already uses the name '${name}'.`),
            );
          }
        }

        const idsToResolve = exercises
          ? exercises.map((e) => e.exerciseId)
          : (exerciseUpdates ?? []).map((u) => u.exerciseId);
        const resolvedMap =
          idsToResolve.length > 0
            ? await client.resolveExercisesForWrite(idsToResolve)
            : new Map<number, ResolvedExerciseMeta>();

        const { payload, changesSummary } = buildMergedUpdateWorkoutPayload(
          existing,
          { name, exerciseUpdates, exercises },
          resolvedMap,
          { deviceType: client.deviceType, accountUnit: client.accountUnit },
        );

        if (dryRun) {
          return okJson({
            dryRun: true,
            workoutId: existing.id,
            workoutCode: existing.code ?? code,
            accountUnit: client.accountUnit,
            changesSummary,
            message: "Dry run only — no changes were written to Speediance.",
            payload,
          });
        }

        const result = await client.saveCustomWorkoutPayload(payload);
        return okJson({
          dryRun: false,
          workoutId: existing.id,
          workoutCode: existing.code ?? code,
          accountUnit: client.accountUnit,
          changesSummary,
          result,
          payload,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );

  server.registerTool(
    "schedule_workout",
    {
      title: "Schedule Custom Workout",
      description:
        "Schedule (or unschedule) a saved Speediance custom workout template on a target calendar date (YYYY-MM-DD).",
      inputSchema: scheduleWorkoutInputSchema,
    },
    async ({ workoutId, date, unschedule }) => {
      try {
        const key = String(workoutId);
        let templateCode = key;
        if (/^\d+$/.test(key)) {
          const workouts = await client.listCustomWorkouts();
          const match = workouts.find((w) => String(w.id) === key);
          if (match?.code) {
            templateCode = match.code;
          }
        }

        const status: 0 | 1 = unschedule ? 0 : 1;
        await client.scheduleWorkout(templateCode, date, status);

        return okJson({
          scheduled: !unschedule,
          templateCode,
          date,
          deviceType: client.deviceType,
          timezone: client.timezone,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );
}
