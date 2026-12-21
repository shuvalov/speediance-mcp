import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  RESISTANCE_TRAINING_MODES,
  type AccountUnit,
  type CustomWorkoutAction,
  type CustomWorkoutDetail,
  type CustomWorkoutSummary,
  type CustomWorkoutWritePayload,
  type ResolvedExerciseMeta,
  type SpeedianceClient,
  type SupportedPreset,
} from "../speediance-client.js";
import { errJson, isValidYmd, kgToWireWeight, okJson } from "./helpers.js";

export const WORKOUT_PRESETS = {
  gain_muscle: { id: 1, label: "Gain Muscle (RM)", minRm: 9, maxRm: 13, defaultRm: 13 },
  stamina: { id: 3, label: "Stamina (RM)", minRm: 15, maxRm: 20, defaultRm: 17 },
  strength: { id: 5, label: "Strength (RM)", minRm: 4, maxRm: 9, defaultRm: 7 },
} as const;

export const workoutPresetSchema = z.enum(["custom", "gain_muscle", "stamina", "strength"]);
export type WorkoutPreset = z.infer<typeof workoutPresetSchema>;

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
    rm: z
      .number()
      .int()
      .min(1)
      .max(30)
      .optional()
      .describe("Target RM (repetition maximum) for RM-preset exercises (gain_muscle: 9-13, stamina: 15-20, strength: 4-9). Omit for fixed-weight custom exercises."),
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
  preset: workoutPresetSchema
    .default("custom")
    .describe("Load mode: 'custom' for fixed weightKg, or an adaptive RM goal preset ('gain_muscle', 'stamina', 'strength') where Gym Monster scales load to your assessed 1RM."),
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
  preset: workoutPresetSchema
    .optional()
    .describe("Optional load mode to apply ('custom', 'gain_muscle', 'stamina', or 'strength')."),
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

export const addExerciseInputSchema = workoutExerciseInputSchema.extend({
  insertAt: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Optional 0-based insertion index. Omit to append at the end."),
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
    addExercises: z
      .array(addExerciseInputSchema)
      .min(1)
      .max(20)
      .optional()
      .describe("Exercises to add (appended at end or inserted at insertAt)."),
    removeExerciseIndices: z
      .array(z.number().int().min(0))
      .min(1)
      .max(30)
      .optional()
      .describe("0-based indices of existing exercises to remove."),
    exercises: z
      .array(workoutExerciseInputSchema)
      .min(1)
      .max(30)
      .optional()
      .describe("Optional full exercise list replacement (cannot be combined with exerciseUpdates, addExercises, or removeExerciseIndices)."),
    dryRun: z
      .boolean()
      .default(false)
      .describe("When true, validate and preview the merged payload without writing to Speediance."),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.exerciseUpdates !== undefined ||
      v.addExercises !== undefined ||
      v.removeExerciseIndices !== undefined ||
      v.exercises !== undefined,
    {
      message:
        "Provide at least one field to update: name, exerciseUpdates, addExercises, removeExerciseIndices, or exercises.",
    },
  )
  .refine(
    (v) =>
      !(
        v.exercises !== undefined &&
        (v.exerciseUpdates !== undefined ||
          v.addExercises !== undefined ||
          v.removeExerciseIndices !== undefined)
      ),
    {
      message:
        "Specify either full replacement 'exercises' or targeted edits (exerciseUpdates, addExercises, removeExerciseIndices), not both.",
    },
  );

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

export const deleteWorkoutInputSchema = z.object({
  workoutId: z
    .union([z.string().trim().min(1), z.number().int().positive()])
    .describe("Existing custom workout template code or numeric ID (from list_workouts)."),
  confirmName: z
    .string()
    .optional()
    .describe("Exact workout name required to confirm deletion when dryRun is false."),
  dryRun: z
    .boolean()
    .default(false)
    .describe("When true, preview the workout that would be deleted without calling DELETE."),
});

export type WorkoutSetInput = z.infer<typeof workoutSetInputSchema>;
export type WorkoutExerciseInput = z.infer<typeof workoutExerciseInputSchema>;
export type ExerciseUpdateInput = z.infer<typeof exerciseUpdateInputSchema>;
export type AddExerciseInput = z.infer<typeof addExerciseInputSchema>;

function encodeActionSets(
  sets: WorkoutSetInput[],
  meta: {
    groupId: number;
    actionLibraryId: number;
    isUnilateral: boolean;
    dataStatType: number | null;
    supportedPresets?: SupportedPreset[];
  },
  accountUnit: AccountUnit,
  preset: WorkoutPreset = "custom",
  templatePresetId = -1,
  counterweight2 = "",
  existingCounterweight?: string,
): CustomWorkoutAction {
  const isVita = meta.dataStatType === 6;
  const isRmPreset = preset !== "custom";
  const presetRule = isRmPreset ? WORKOUT_PRESETS[preset] : null;

  if (presetRule) {
    if (isVita) {
      throw new Error(
        `Exercise ID ${meta.groupId} is a Vita exercise (dataStatType=6) and uses level instead of RM presets.`,
      );
    }
    if (
      meta.supportedPresets &&
      meta.supportedPresets.length > 0 &&
      !meta.supportedPresets.some((p) => p.id === presetRule.id)
    ) {
      const supportedList = meta.supportedPresets
        .map((p) => `${p.key} (id=${p.id})`)
        .join(", ");
      throw new Error(
        `Exercise ID ${meta.groupId} does not support preset '${preset}' (id=${presetRule.id}). Supported presets: ${supportedList}.`,
      );
    }
  }

  const reps: string[] = [];
  const breaks: string[] = [];
  const modes: string[] = [];
  const lr: string[] = [];
  const levels: string[] = [];
  const selectCompletion: string[] = [];
  const completionMethod: string[] = [];
  const countType: string[] = [];
  const weights: string[] = [];
  const counterList: string[] = [];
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

    if (presetRule) {
      if (s.weightKg > 0) {
        throw new Error(
          "Do not set weightKg when using an RM preset; use rm instead.",
        );
      }
      const rmVal = s.rm ?? presetRule.defaultRm;
      if (rmVal < presetRule.minRm || rmVal > presetRule.maxRm) {
        throw new Error(
          `Target rm=${rmVal} is out of range for preset '${preset}' (${presetRule.label}). Valid range: ${presetRule.minRm}-${presetRule.maxRm} RM.`,
        );
      }
      levels.push("0");
      weights.push("3.5");
      counterList.push(String(rmVal));
      setCapacity += (isTimed ? s.durationSeconds! / 3 : s.reps!) * rmVal * 2.2;
    } else {
      if (s.rm !== undefined) {
        throw new Error(
          "rm can only be set when preset is 'gain_muscle', 'stamina', or 'strength'.",
        );
      }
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
  }

  if (presetRule) {
    const counterCsv = counterList.join(",");
    return {
      groupId: meta.groupId,
      actionLibraryId: meta.actionLibraryId,
      templatePresetId: presetRule.id,
      setsAndReps: reps.join(","),
      breakTime: breaks.join(","),
      breakTime2: breaks.join(","),
      sportMode: modes.join(","),
      leftRight: lr.join(","),
      selectCompletionMethod: selectCompletion.join(","),
      completionMethod: completionMethod.join(","),
      countType: countType.join(","),
      weights: weights.join(","),
      counterweight2: counterCsv,
      counterweight: counterCsv,
      level: levels.join(","),
      capacity: setCapacity,
    };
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

const MODE_NAME_BY_CODE = new Map<number, string>(
  RESISTANCE_TRAINING_MODES.map((m) => [m.code, m.name]),
);

const PRESET_KEY_BY_ID: Record<number, WorkoutPreset> = {
  [-1]: "custom",
  1: "gain_muscle",
  3: "stamina",
  5: "strength",
};

function splitCsv(value: unknown): string[] {
  const s = toStr(value);
  return s === "" ? [] : s.split(",");
}

export interface NormalizedWorkoutSet {
  setNumber: number;
  side: "left" | "right" | "bilateral";
  setMode: "reps" | "duration";
  reps: number | null;
  durationSeconds: number | null;
  weight: number | null;
  rm: number | null;
  level: number | null;
  mode: number;
  modeName: string;
  restSeconds: number;
}

export interface NormalizedWorkoutExercise {
  index: number;
  exerciseId: number;
  actionLibraryId: number;
  name: string;
  templatePresetId: number;
  preset: string;
  capacity: number;
  sets: NormalizedWorkoutSet[];
}

export interface NormalizedWorkoutDetail {
  workoutId: number | string;
  workoutCode: string;
  name: string;
  accountUnit: AccountUnit;
  deviceType: number | null;
  bgColor: number | null;
  totalCapacity: number | null;
  exerciseCount: number;
  exercises: NormalizedWorkoutExercise[];
}

/**
 * Normalizes a raw Speediance custom workout detail payload (CSV per-set fields)
 * into structured, LLM-friendly exercise and set objects.
 */
export function normalizeWorkoutDetail(
  detail: CustomWorkoutDetail,
  accountUnit: AccountUnit,
): NormalizedWorkoutDetail {
  const sortedRaw = sortExistingActions(detail);
  const exercises: NormalizedWorkoutExercise[] = [];

  for (let i = 0; i < sortedRaw.length; i++) {
    const raw = sortedRaw[i]!;
    const groupId = Math.trunc(toNumberOr(raw.groupId ?? raw.actionLibraryGroupId, 0));
    const actionLibraryId = Math.trunc(toNumberOr(raw.actionLibraryId, 0));
    const templatePresetId = Math.trunc(toNumberOr(raw.templatePresetId, -1));
    const presetKey = PRESET_KEY_BY_ID[templatePresetId] ?? `preset_${templatePresetId}`;
    const isRmPreset = templatePresetId !== -1;
    const isVita = toNumberOr(raw.dataStatType, 0) === 6;

    const repsArr = splitCsv(raw.setsAndReps);
    const weightsArr = splitCsv(raw.weights);
    const counterArr = splitCsv(raw.counterweight2 || raw.counterweight);
    const levelArr = splitCsv(raw.level);
    const modeArr = splitCsv(raw.sportMode);
    const restArr = splitCsv(raw.breakTime2 ?? raw.breakTime);
    const lrArr = splitCsv(raw.leftRight);
    const selectCompletionArr = splitCsv(raw.selectCompletionMethod);
    const completionArr = splitCsv(raw.completionMethod);
    const countTypeArr = splitCsv(raw.countType);

    const setCount = Math.max(
      repsArr.length,
      weightsArr.length,
      counterArr.length,
      modeArr.length,
      levelArr.length,
    );

    const sets: NormalizedWorkoutSet[] = [];
    for (let s = 0; s < setCount; s++) {
      const selComp = selectCompletionArr[s];
      const comp = completionArr[s];
      const ct = countTypeArr[s];
      const isTimed = selComp === "0" || comp === "2" || ct === "2";
      const targetVal = toNumberOr(repsArr[s], 0);

      const lrTok = lrArr[s];
      const side: NormalizedWorkoutSet["side"] =
        lrTok === "1" ? "left" : lrTok === "2" ? "right" : "bilateral";

      const modeCode = Math.trunc(toNumberOr(modeArr[s], 1));
      const modeName = MODE_NAME_BY_CODE.get(modeCode) ?? `Mode ${modeCode}`;
      const restSeconds = Math.trunc(toNumberOr(restArr[s], 60));

      let weight: number | null = null;
      let rm: number | null = null;
      let level: number | null = null;

      if (isRmPreset) {
        const rmVal = toNumberOr(counterArr[s], 0);
        rm = rmVal > 0 ? Math.trunc(rmVal) : null;
      } else if (isVita || (toNumberOr(levelArr[s], 0) > 0 && toNumberOr(weightsArr[s], 0) === 0)) {
        const lvVal = toNumberOr(levelArr[s], 0);
        level = lvVal > 0 ? Math.trunc(lvVal) : null;
      } else {
        weight = toNumberOr(weightsArr[s], 0);
      }

      sets.push({
        setNumber: s + 1,
        side,
        setMode: isTimed ? "duration" : "reps",
        reps: isTimed ? null : Math.trunc(targetVal),
        durationSeconds: isTimed ? Math.trunc(targetVal) : null,
        weight,
        rm,
        level,
        mode: modeCode,
        modeName,
        restSeconds,
      });
    }

    const name =
      (typeof raw.title === "string" && raw.title.trim()) ||
      (typeof raw.actionLibraryName === "string" && raw.actionLibraryName.trim()) ||
      (typeof raw.name === "string" && raw.name.trim()) ||
      `Exercise ${groupId}`;

    exercises.push({
      index: i,
      exerciseId: groupId,
      actionLibraryId,
      name,
      templatePresetId,
      preset: presetKey,
      capacity: toNumberOr(raw.capacity, 0),
      sets,
    });
  }

  return {
    workoutId: detail.id,
    workoutCode: detail.code ?? "",
    name: detail.name,
    accountUnit,
    deviceType: detail.deviceType !== undefined ? Math.trunc(toNumberOr(detail.deviceType, 1)) : null,
    bgColor: detail.bgColor !== undefined ? Math.trunc(toNumberOr(detail.bgColor, 0)) : null,
    totalCapacity: detail.totalCapacity !== undefined ? toNumberOr(detail.totalCapacity, 0) : null,
    exerciseCount: exercises.length,
    exercises,
  };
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
        ...(meta.supportedPresets ? { supportedPresets: meta.supportedPresets } : {}),
      },
      options.accountUnit,
      ex.preset,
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
    addExercises?: AddExerciseInput[];
    removeExerciseIndices?: number[];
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

  // 1. Validate removeExerciseIndices up front (duplicates & bounds).
  const removeSet = new Set<number>();
  for (const idx of input.removeExerciseIndices ?? []) {
    if (removeSet.has(idx)) {
      throw new Error(`Duplicate index ${idx} in removeExerciseIndices.`);
    }
    if (idx < 0 || idx >= actions.length) {
      throw new Error(
        `removeExerciseIndices value ${idx} is out of bounds for workout "${existing.name}" (${actions.length} exercises).`,
      );
    }
    removeSet.add(idx);
  }

  // 2. Apply exerciseUpdates on original indices (guarding overlap with removeExerciseIndices).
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

    if (removeSet.has(targetIndex)) {
      throw new Error(
        `Exercise at index ${targetIndex} cannot be both updated in exerciseUpdates and removed in removeExerciseIndices.`,
      );
    }

    const rawExisting = sortedRaw[targetIndex]!;
    const current = actions[targetIndex]!;

    const isSwitchingToRmPreset = patch.preset !== undefined && patch.preset !== "custom";
    const isSwitchingToCustom = patch.preset === "custom" || patch.clearPreset;

    if (current.templatePresetId !== -1 && !isSwitchingToRmPreset && !isSwitchingToCustom) {
      throw new Error(
        `Exercise ID ${patch.exerciseId} at index ${targetIndex} uses an RM preset (templatePresetId=${current.templatePresetId}). Pass preset ('gain_muscle', 'stamina', or 'strength') to update it as an RM preset, or clearPreset: true to replace it with custom weights.`,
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

    const targetPreset: WorkoutPreset = isSwitchingToRmPreset ? patch.preset! : "custom";
    const oldCapacity = current.capacity;
    const updatedAction = encodeActionSets(
      patch.sets,
      {
        groupId: current.groupId,
        actionLibraryId: current.actionLibraryId || resolvedMeta?.actionLibraryId || 0,
        isUnilateral,
        dataStatType,
        ...(resolvedMeta?.supportedPresets ? { supportedPresets: resolvedMeta.supportedPresets } : {}),
      },
      options.accountUnit,
      targetPreset,
      isSwitchingToCustom ? -1 : current.templatePresetId,
      isSwitchingToCustom ? "" : current.counterweight2,
      isSwitchingToCustom ? ("counterweight" in current ? "" : undefined) : current.counterweight,
    );

    actions[targetIndex] = updatedAction;
    totalCapacity += updatedAction.capacity - oldCapacity;
    const presetNote = isSwitchingToRmPreset
      ? ` (preset=${targetPreset})`
      : isSwitchingToCustom && current.templatePresetId !== -1
        ? " (preset cleared)"
        : "";
    changesSummary.push(
      `Updated exercise ${patch.exerciseId} (index ${targetIndex}): ${patch.sets.length} sets${presetNote}`,
    );
  }

  // 3. Remove indices in descending order so earlier indices stay valid.
  const sortedRemovals = Array.from(removeSet).sort((a, b) => b - a);
  for (const idx of sortedRemovals) {
    const removed = actions[idx]!;
    actions.splice(idx, 1);
    totalCapacity -= removed.capacity;
    changesSummary.push(`Removed exercise ${removed.groupId} (index ${idx})`);
  }

  // 4. Encode and insert/append addExercises.
  for (const ex of input.addExercises ?? []) {
    const meta = resolvedMap.get(ex.exerciseId);
    if (!meta) {
      throw new Error(
        `Missing resolved metadata for exerciseId ${ex.exerciseId}. Call search_exercises to verify a valid ID.`,
      );
    }

    const newAction = encodeActionSets(
      ex.sets,
      {
        groupId: meta.exerciseId,
        actionLibraryId: meta.actionLibraryId,
        isUnilateral: meta.isUnilateral,
        dataStatType: meta.dataStatType,
        ...(meta.supportedPresets ? { supportedPresets: meta.supportedPresets } : {}),
      },
      options.accountUnit,
      ex.preset,
    );

    const insertPos =
      ex.insertAt === undefined
        ? actions.length
        : Math.max(0, Math.min(ex.insertAt, actions.length));
    actions.splice(insertPos, 0, newAction);
    totalCapacity += newAction.capacity;
    changesSummary.push(
      `Added exercise ${meta.exerciseId} at index ${insertPos}: ${ex.sets.length} sets${ex.preset !== "custom" ? ` (preset=${ex.preset})` : ""}`,
    );
  }

  if (actions.length === 0) {
    throw new Error("A workout must contain at least one exercise.");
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
    "get_workout_details",
    {
      title: "Get Custom Workout Details",
      description:
        "Fetch normalized exercises, sets, weights or RM presets, modes, and rest times for one saved Speediance custom workout template.",
      inputSchema: z.object({
        workoutId: z
          .union([z.string().trim().min(1), z.number().int().positive()])
          .describe("Custom workout template code or numeric ID (from list_workouts)."),
      }),
    },
    async ({ workoutId }) => {
      try {
        const key = String(workoutId);
        const summaries = await client.listCustomWorkouts();
        const match = findSummaryByIdOrCode(summaries, key);
        const code = match?.code || key;
        const detail = await client.getCustomWorkoutDetail(code);
        if (!detail) {
          return errJson(
            new Error(`Workout template '${key}' was not found. Call list_workouts to check valid IDs/codes.`),
          );
        }
        return okJson(normalizeWorkoutDetail(detail, client.accountUnit));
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
        "Create a new custom workout template on Speediance with strictly validated exercises, sets, reps/durationSeconds, fixed weightKg (preset='custom') or adaptive RM goal preset ('gain_muscle': 9-13 RM, 'stamina': 15-20 RM, 'strength': 4-9 RM) with per-set rm target, training mode, and restSeconds. Supports dryRun=true to preview the exact normalized payload before writing.",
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
        "Safely update an existing Speediance custom workout template by fetching it first, preserving untouched exercises and preset/metadata fields, merging validated changes, and writing back. Supports targeted exerciseUpdates, addExercises (append or insertAt), removeExerciseIndices, renaming, adaptive RM goal presets ('gain_muscle', 'stamina', 'strength'), and guards RM-preset exercises against accidental overwrite with custom weights unless clearPreset=true or preset='custom'. Supports dryRun=true.",
      inputSchema: updateWorkoutInputSchema,
    },
    async ({ workoutId, name, exerciseUpdates, addExercises, removeExerciseIndices, exercises, dryRun }) => {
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
          : [
              ...(exerciseUpdates ?? []).map((u) => u.exerciseId),
              ...(addExercises ?? []).map((a) => a.exerciseId),
            ];
        const resolvedMap =
          idsToResolve.length > 0
            ? await client.resolveExercisesForWrite(idsToResolve)
            : new Map<number, ResolvedExerciseMeta>();

        const { payload, changesSummary } = buildMergedUpdateWorkoutPayload(
          existing,
          { name, exerciseUpdates, addExercises, removeExerciseIndices, exercises },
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

  server.registerTool(
    "delete_workout",
    {
      title: "Delete Custom Workout (Guarded)",
      description:
        "Delete a saved Speediance custom workout template. Requires confirmName to match the exact template name when dryRun=false. Supports dryRun=true to preview the target workout first.",
      inputSchema: deleteWorkoutInputSchema,
    },
    async ({ workoutId, confirmName, dryRun }) => {
      try {
        const key = String(workoutId);
        const summaries = await client.listCustomWorkouts();
        const match = findSummaryByIdOrCode(summaries, key);
        if (!match) {
          return errJson(
            new Error(`Workout template '${key}' was not found. Call list_workouts to check valid IDs/codes.`),
          );
        }

        if (dryRun) {
          return okJson({
            dryRun: true,
            workoutId: match.id,
            workoutCode: match.code,
            name: match.name,
            message: "Dry run only — no workout was deleted from Speediance.",
          });
        }

        if (confirmName !== match.name) {
          return errJson(
            new Error(
              `Deletion aborted: confirmName must exactly match '${match.name}'. Pass confirmName: "${match.name}" to confirm deletion (or use dryRun: true to preview).`,
            ),
          );
        }

        await client.deleteCustomWorkout(match.id);
        return okJson({
          deleted: true,
          workoutId: match.id,
          workoutCode: match.code,
          name: match.name,
        });
      } catch (error) {
        return errJson(error);
      }
    },
  );
}
