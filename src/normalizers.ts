export type SessionNamespaceKind = "program" | "course" | "free" | "";

export interface SeriesStats {
  count: number;
  avg: number | null;
  peak: number | null;
  first: number | null;
  last: number | null;
}

export interface RawTrainingInfoDetail {
  weights?: unknown;
  leftWeights?: unknown;
  rightWeights?: unknown;
  leftWatts?: unknown;
  rightWatts?: unknown;
  watts?: unknown;
  leftRopeSpeeds?: unknown;
  rightRopeSpeeds?: unknown;
  ropeSpeeds?: unknown;
  leftAmplitudes?: unknown;
  rightAmplitudes?: unknown;
  amplitudes?: unknown;
  level?: unknown;
  [key: string]: unknown;
}

export interface RawSessionSet {
  finishedCount?: unknown;
  targetCount?: unknown;
  capacity?: unknown;
  time?: unknown;
  leftRight?: unknown;
  breakTime?: unknown;
  level?: unknown;
  distance?: unknown;
  pace?: unknown;
  spm?: unknown;
  trainingInfoDetail?: RawTrainingInfoDetail | null;
  [key: string]: unknown;
}

export interface RawSessionExercise {
  actionLibraryName?: unknown;
  name?: unknown;
  actionLibraryGroupId?: unknown;
  groupId?: unknown;
  completionMethod?: unknown;
  dataStatType?: unknown;
  isLeftRight?: unknown;
  maxWeight?: unknown;
  maxWeightCount?: unknown;
  totalCapacity?: unknown;
  score?: unknown;
  completionScore?: unknown;
  forceControlScore?: unknown;
  bilateralBalanceScore?: unknown;
  amplitudeStableScore?: unknown;
  actionRating?: unknown;
  finishedReps?: unknown;
  [key: string]: unknown;
}

export interface ExerciseNormalizationContext {
  completionMethod?: number | null;
  dataStatType?: number | null;
  isLeftRight?: number | null;
}

export interface NormalizedSet {
  setNumber: number;
  side: "left" | "right" | "bilateral";
  setMode: "reps" | "duration" | "timed_reps";
  loadType: "dual_cable" | "single_cable" | "vita_level" | "none";
  targetReps: number | null;
  completedReps: number | null;
  targetSeconds: number | null;
  actualSeconds: number | null;
  skipped: boolean;
  restSeconds: number | null;
  capacity: number | null;
  level: number | null;
  leftAvgWeight: number | null;
  rightAvgWeight: number | null;
  perHandleAvgWeight: number | null;
  peakPerHandleWeight: number | null;
  startWeight: number | null;
  endWeight: number | null;
  avgWatts: number | null;
  peakWatts: number | null;
  leftAvgWatts: number | null;
  rightAvgWatts: number | null;
  avgSpeed: number | null;
  avgAmplitude: number | null;
  repCount: number;
  cardio?: {
    distance: number | null;
    pace: number | null;
    spm: number | null;
  };
}

export interface NormalizedExercise {
  exerciseId: number | null;
  name: string;
  completionMethod: number | null;
  dataStatType: number | null;
  isUnilateral: boolean;
  maxWeight: number | null;
  maxWeightCount: number | null;
  totalCapacity: number | null;
  scores: {
    overall: number | null;
    completion: number | null;
    forceControl: number | null;
    bilateralBalance: number | null;
    amplitudeStability: number | null;
    rating: number | null;
  };
  sets: NormalizedSet[];
}

export interface NormalizedSessionDetail {
  sessionId: string;
  kind: SessionNamespaceKind;
  summary: {
    title: string | null;
    completionRate: number | null;
    totalCapacity: number | null;
    totalEnergy: number | null;
    totalDistance: number | null;
    durationSeconds: number | null;
    exerciseCount: number;
  };
  exercises: NormalizedExercise[];
}

const EMPTY_SERIES: SeriesStats = {
  count: 0,
  avg: null,
  peak: null,
  first: null,
  last: null,
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function toNonEmptyString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

/**
 * Single-pass statistical aggregation over a numeric array.
 * Filters non-finite/non-numeric values without allocating intermediate arrays.
 */
export function aggregateSeries(values: unknown): SeriesStats {
  if (!Array.isArray(values) || values.length === 0) {
    return EMPTY_SERIES;
  }

  let count = 0;
  let sum = 0;
  let peak = -Infinity;
  let first: number | null = null;
  let last: number | null = null;

  for (let i = 0; i < values.length; i++) {
    const n = toFiniteNumber(values[i]);
    if (n === null) continue;
    if (first === null) first = n;
    last = n;
    sum += n;
    if (n > peak) peak = n;
    count++;
  }

  if (count === 0) {
    return EMPTY_SERIES;
  }

  return {
    count,
    avg: round2(sum / count),
    peak: round2(peak),
    first: first === null ? null : round2(first),
    last: last === null ? null : round2(last),
  };
}

/**
 * Averages two independent channel arrays without zipping them by index.
 * Falls back to the single populated channel or a top-level fallback array.
 */
function aggregateUnzippedMean(
  left: unknown,
  right: unknown,
  fallback: unknown,
): { avg: number | null; maxCount: number } {
  let sum = 0;
  let totalCount = 0;
  let leftCount = 0;
  let rightCount = 0;

  if (Array.isArray(left)) {
    for (let i = 0; i < left.length; i++) {
      const n = toFiniteNumber(left[i]);
      if (n !== null) {
        sum += n;
        totalCount++;
        leftCount++;
      }
    }
  }

  if (Array.isArray(right)) {
    for (let i = 0; i < right.length; i++) {
      const n = toFiniteNumber(right[i]);
      if (n !== null) {
        sum += n;
        totalCount++;
        rightCount++;
      }
    }
  }

  if (totalCount > 0) {
    return { avg: round2(sum / totalCount), maxCount: Math.max(leftCount, rightCount) };
  }

  const fbStats = aggregateSeries(fallback);
  return { avg: fbStats.avg, maxCount: fbStats.count };
}

function resolveVitaLevel(rawSet: RawSessionSet, detail: RawTrainingInfoDetail | null): number | null {
  const direct = toFiniteNumber(rawSet.level);
  if (direct !== null) return round2(direct);

  if (detail && "level" in detail) {
    const detailLevel = toFiniteNumber(detail.level);
    if (detailLevel !== null) return round2(detailLevel);
    const series = aggregateSeries(detail.level);
    if (series.count > 0) return series.avg;
  }

  return null;
}

function resolveSide(
  rawSet: RawSessionSet,
  isUnilateral: boolean,
  setIndex: number,
): "left" | "right" | "bilateral" {
  const lr = toFiniteNumber(rawSet.leftRight);
  if (lr === 1) return "left";
  if (lr === 2) return "right";
  if (isUnilateral) {
    return setIndex % 2 === 0 ? "left" : "right";
  }
  return "bilateral";
}

/**
 * Normalizes a single Speediance set entry (`finishedReps[i]`) into compact stats:
 * - Reads `leftWeights`/`rightWeights` on dual-cable sets instead of spiked top-level `weights`.
 * - Aggregates ragged per-rep arrays independently without index-zipping.
 * - Interprets `completionMethod` (0/2 duration, 1 reps, 5 timed window with reps).
 * - Reads `level` instead of zeroed `weights` for Vita exercises (`dataStatType === 6`).
 */
export function normalizeSetTelemetry(
  rawSet: RawSessionSet,
  exerciseContext: ExerciseNormalizationContext,
  setIndex: number,
): NormalizedSet {
  const detail = toRecord(rawSet.trainingInfoDetail) as RawTrainingInfoDetail | null;
  const cm = exerciseContext.completionMethod ?? 1;
  const isVita = exerciseContext.dataStatType === 6;
  const isUnilateral = exerciseContext.isLeftRight === 1;

  const targetCount = toFiniteNumber(rawSet.targetCount);
  const finishedCount = toFiniteNumber(rawSet.finishedCount);
  const actualSeconds = toFiniteNumber(rawSet.time);
  const capacity = toFiniteNumber(rawSet.capacity);
  const restSeconds = toFiniteNumber(rawSet.breakTime);

  let setMode: "reps" | "duration" | "timed_reps";
  let targetReps: number | null = null;
  let completedReps: number | null = null;
  let targetSeconds: number | null = null;

  if (cm === 0 || cm === 2) {
    setMode = "duration";
    targetSeconds = targetCount;
  } else if (cm === 5) {
    // Timed/Vita window: finishedCount is reps achieved inside targetCount seconds.
    setMode = "timed_reps";
    targetSeconds = targetCount;
    completedReps = finishedCount;
  } else {
    setMode = "reps";
    targetReps = targetCount;
    completedReps = finishedCount;
  }

  const skipped = actualSeconds === 0 && (finishedCount ?? 0) === 0;

  let loadType: NormalizedSet["loadType"] = "none";
  let level: number | null = null;
  let leftAvgWeight: number | null = null;
  let rightAvgWeight: number | null = null;
  let perHandleAvgWeight: number | null = null;
  let peakPerHandleWeight: number | null = null;
  let startWeight: number | null = null;
  let endWeight: number | null = null;

  const leftWeightStats = aggregateSeries(detail?.leftWeights);
  const rightWeightStats = aggregateSeries(detail?.rightWeights);
  const fallbackWeightStats = aggregateSeries(detail?.weights);

  if (isVita) {
    loadType = "vita_level";
    level = resolveVitaLevel(rawSet, detail);
  } else if (leftWeightStats.count > 0 || rightWeightStats.count > 0) {
    // Dual-cable resistance: ALWAYS trust side arrays and ignore top-level cable tension spikes.
    const hasLeft = leftWeightStats.count > 0;
    const hasRight = rightWeightStats.count > 0;
    loadType = hasLeft && hasRight ? "dual_cable" : "single_cable";
    leftAvgWeight = leftWeightStats.avg;
    rightAvgWeight = rightWeightStats.avg;

    if (hasLeft && hasRight) {
      perHandleAvgWeight = round2(((leftWeightStats.avg ?? 0) + (rightWeightStats.avg ?? 0)) / 2);
      peakPerHandleWeight = round2(Math.max(leftWeightStats.peak ?? 0, rightWeightStats.peak ?? 0));
      startWeight = round2(((leftWeightStats.first ?? 0) + (rightWeightStats.first ?? 0)) / 2);
      endWeight = round2(((leftWeightStats.last ?? 0) + (rightWeightStats.last ?? 0)) / 2);
    } else {
      const single = hasLeft ? leftWeightStats : rightWeightStats;
      perHandleAvgWeight = single.avg;
      peakPerHandleWeight = single.peak;
      startWeight = single.first;
      endWeight = single.last;
    }
  } else if (fallbackWeightStats.count > 0) {
    loadType = "single_cable";
    perHandleAvgWeight = fallbackWeightStats.avg;
    peakPerHandleWeight = fallbackWeightStats.peak;
    startWeight = fallbackWeightStats.first;
    endWeight = fallbackWeightStats.last;
  }

  // Independent per-channel power aggregation (never zip ragged arrays by index).
  const leftWattsStats = aggregateSeries(detail?.leftWatts);
  const rightWattsStats = aggregateSeries(detail?.rightWatts);
  const fallbackWattsStats = aggregateSeries(detail?.watts);

  let avgWatts: number | null = null;
  let peakWatts: number | null = null;
  let leftAvgWatts: number | null = null;
  let rightAvgWatts: number | null = null;

  if (leftWattsStats.count > 0 && rightWattsStats.count > 0) {
    leftAvgWatts = leftWattsStats.avg;
    rightAvgWatts = rightWattsStats.avg;
    avgWatts = round2((leftWattsStats.avg ?? 0) + (rightWattsStats.avg ?? 0));
    peakWatts = round2(Math.max(leftWattsStats.peak ?? 0, rightWattsStats.peak ?? 0));
  } else if (leftWattsStats.count > 0) {
    leftAvgWatts = leftWattsStats.avg;
    avgWatts = leftWattsStats.avg;
    peakWatts = leftWattsStats.peak;
  } else if (rightWattsStats.count > 0) {
    rightAvgWatts = rightWattsStats.avg;
    avgWatts = rightWattsStats.avg;
    peakWatts = rightWattsStats.peak;
  } else if (fallbackWattsStats.count > 0) {
    avgWatts = fallbackWattsStats.avg;
    peakWatts = fallbackWattsStats.peak;
  }

  const speedAgg = aggregateUnzippedMean(
    detail?.leftRopeSpeeds,
    detail?.rightRopeSpeeds,
    detail?.ropeSpeeds,
  );
  const ampAgg = aggregateUnzippedMean(
    detail?.leftAmplitudes,
    detail?.rightAmplitudes,
    detail?.amplitudes,
  );

  const maxSampleCount = Math.max(
    leftWeightStats.count,
    rightWeightStats.count,
    fallbackWeightStats.count,
    leftWattsStats.count,
    rightWattsStats.count,
    fallbackWattsStats.count,
    ampAgg.maxCount,
    speedAgg.maxCount,
    0,
  );
  const repCount = completedReps !== null && completedReps > 0 ? completedReps : maxSampleCount;

  const normalized: NormalizedSet = {
    setNumber: setIndex + 1,
    side: resolveSide(rawSet, isUnilateral, setIndex),
    setMode,
    loadType,
    targetReps,
    completedReps,
    targetSeconds,
    actualSeconds,
    skipped,
    restSeconds,
    capacity: capacity === null ? null : round2(capacity),
    level,
    leftAvgWeight,
    rightAvgWeight,
    perHandleAvgWeight,
    peakPerHandleWeight,
    startWeight,
    endWeight,
    avgWatts,
    peakWatts,
    leftAvgWatts,
    rightAvgWatts,
    avgSpeed: speedAgg.avg,
    avgAmplitude: ampAgg.avg,
    repCount,
  };

  const distance = toFiniteNumber(rawSet.distance);
  const pace = toFiniteNumber(rawSet.pace);
  const spm = toFiniteNumber(rawSet.spm);
  if (distance !== null || pace !== null || spm !== null) {
    normalized.cardio = { distance, pace, spm };
  }

  return normalized;
}

function extractExerciseList(rawDetail: unknown): RawSessionExercise[] {
  if (Array.isArray(rawDetail)) {
    return rawDetail.filter((item): item is RawSessionExercise => toRecord(item) !== null);
  }
  const obj = toRecord(rawDetail);
  if (!obj) return [];

  for (const key of ["actionLibraryList", "exercises", "list", "detail"]) {
    const candidate = obj[key];
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is RawSessionExercise => toRecord(item) !== null);
    }
  }
  return [];
}

/**
 * Normalizes a resolved Speediance session (`info` + `detail`) into a compact,
 * LLM-friendly payload with zero raw multi-kilobyte per-rep arrays.
 */
export function normalizeSessionDetails(
  sessionId: string | number,
  kind: SessionNamespaceKind,
  rawInfo: unknown,
  rawDetail: unknown,
): NormalizedSessionDetail {
  const info = toRecord(rawInfo);
  const rawExercises = extractExerciseList(rawDetail);
  const exercises: NormalizedExercise[] = [];

  for (let i = 0; i < rawExercises.length; i++) {
    const ex = rawExercises[i];
    if (!ex) continue;

    const completionMethod = toFiniteNumber(ex.completionMethod);
    const dataStatType = toFiniteNumber(ex.dataStatType);
    const isLeftRight = toFiniteNumber(ex.isLeftRight);
    const rawSets = Array.isArray(ex.finishedReps) ? ex.finishedReps : [];
    const sets: NormalizedSet[] = [];

    for (let s = 0; s < rawSets.length; s++) {
      const rawSet = toRecord(rawSets[s]);
      if (!rawSet) continue;
      sets.push(
        normalizeSetTelemetry(
          rawSet as RawSessionSet,
          { completionMethod, dataStatType, isLeftRight },
          s,
        ),
      );
    }

    const rawId = toFiniteNumber(ex.actionLibraryGroupId) ?? toFiniteNumber(ex.groupId);
    exercises.push({
      exerciseId: rawId,
      name:
        toNonEmptyString(ex.actionLibraryName) ??
        toNonEmptyString(ex.name) ??
        `Exercise ${i + 1}`,
      completionMethod,
      dataStatType,
      isUnilateral: isLeftRight === 1,
      maxWeight: toFiniteNumber(ex.maxWeight),
      maxWeightCount: toFiniteNumber(ex.maxWeightCount),
      totalCapacity: toFiniteNumber(ex.totalCapacity),
      scores: {
        overall: toFiniteNumber(ex.score),
        completion: toFiniteNumber(ex.completionScore),
        forceControl: toFiniteNumber(ex.forceControlScore),
        bilateralBalance: toFiniteNumber(ex.bilateralBalanceScore),
        amplitudeStability: toFiniteNumber(ex.amplitudeStableScore),
        rating: toFiniteNumber(ex.actionRating),
      },
      sets,
    });
  }

  return {
    sessionId: String(sessionId),
    kind,
    summary: {
      title: toNonEmptyString(info?.title) ?? toNonEmptyString(info?.name),
      completionRate: toFiniteNumber(info?.completionRate),
      totalCapacity: toFiniteNumber(info?.totalCapacity),
      totalEnergy: toFiniteNumber(info?.totalEnergy) ?? toFiniteNumber(info?.calorie),
      totalDistance: toFiniteNumber(info?.totalDistance),
      durationSeconds: toFiniteNumber(info?.trainingTime),
      exerciseCount: exercises.length,
    },
    exercises,
  };
}
