import { describe, expect, it } from "vitest";
import {
  aggregateSeries,
  normalizeSessionDetails,
  normalizeSetTelemetry,
} from "../src/normalizers.js";

describe("aggregateSeries", () => {
  it("computes single-pass stats while ignoring non-numeric entries", () => {
    expect(aggregateSeries([10, null, 20, "30", NaN, 40])).toEqual({
      count: 4,
      avg: 25,
      peak: 40,
      first: 10,
      last: 40,
    });
  });

  it("returns empty stats for missing or empty arrays", () => {
    expect(aggregateSeries(undefined)).toEqual({
      count: 0,
      avg: null,
      peak: null,
      first: null,
      last: null,
    });
    expect(aggregateSeries([])).toEqual({
      count: 0,
      avg: null,
      peak: null,
      first: null,
      last: null,
    });
  });
});

describe("normalizeSetTelemetry", () => {
  it("uses leftWeights/rightWeights on dual-cable exercises and ignores spiked top-level weights", () => {
    const result = normalizeSetTelemetry(
      {
        finishedCount: 14,
        targetCount: 14,
        capacity: 330,
        time: 22,
        leftRight: 0,
        breakTime: 60,
        trainingInfoDetail: {
          // Real Speediance tension spikes (48.5, 47.0) not present in either handle array.
          weights: [7.5, 48.5, 47.0, 47.5, 48.5, 30.5],
          leftWeights: [10, 12, 12],
          rightWeights: [10, 11, 12, 13],
          leftWatts: [40, 50, 60],
          rightWatts: [30, 70],
          leftRopeSpeeds: [0.6, 0.8],
          rightRopeSpeeds: [0.7, 0.9, 1.0],
          leftAmplitudes: [0.5, 0.7],
        },
      },
      { completionMethod: 1, dataStatType: 1, isLeftRight: 0 },
      0,
    );

    expect(result.loadType).toBe("dual_cable");
    expect(result.leftAvgWeight).toBe(11.33);
    expect(result.rightAvgWeight).toBe(11.5);
    expect(result.perHandleAvgWeight).toBe(11.42);
    expect(result.peakPerHandleWeight).toBe(13);
    expect(result.startWeight).toBe(10);
    expect(result.endWeight).toBe(12.5);
    // Must not contain spiked tension values
    expect(result.peakPerHandleWeight).toBeLessThan(20);
    // Ragged watts aggregated independently: left avg 50 + right avg 50 = 100
    expect(result.leftAvgWatts).toBe(50);
    expect(result.rightAvgWatts).toBe(50);
    expect(result.avgWatts).toBe(100);
    expect(result.peakWatts).toBe(70);
    // Ragged speed aggregated independently across all 5 samples: (0.6+0.8+0.7+0.9+1.0)/5 = 0.8
    expect(result.avgSpeed).toBe(0.8);
    expect(result.avgAmplitude).toBe(0.6);
    expect(result.repCount).toBe(14);
    expect("trainingInfoDetail" in result).toBe(false);
    expect("leftWeights" in result).toBe(false);
  });

  it("falls back to top-level weights for sparse single-cable captures", () => {
    const result = normalizeSetTelemetry(
      {
        finishedCount: 14,
        targetCount: 14,
        capacity: 224,
        leftRight: 0,
        trainingInfoDetail: {
          weights: [8, 8, 8, 8],
        },
      },
      { completionMethod: 1, dataStatType: 1, isLeftRight: 0 },
      1,
    );

    expect(result.loadType).toBe("single_cable");
    expect(result.leftAvgWeight).toBeNull();
    expect(result.rightAvgWeight).toBeNull();
    expect(result.perHandleAvgWeight).toBe(8);
    expect(result.peakPerHandleWeight).toBe(8);
    expect(result.repCount).toBe(14);
  });

  it("handles ragged per-rep arrays without zipping and derives repCount safely when finishedCount is missing", () => {
    const result = normalizeSetTelemetry(
      {
        time: 20,
        trainingInfoDetail: {
          leftWatts: new Array(12).fill(40),
          rightWatts: new Array(13).fill(50),
          leftAmplitudes: new Array(13).fill(0.65),
          rightAmplitudes: new Array(14).fill(0.75),
        },
      },
      { completionMethod: 1 },
      0,
    );

    expect(result.avgWatts).toBe(90);
    expect(result.peakWatts).toBe(50);
    expect(result.repCount).toBe(14);
    expect(result.skipped).toBe(false);
  });

  it("handles completionMethod 0, 2, and 5 plus skipped set detection", () => {
    const duration0 = normalizeSetTelemetry(
      { finishedCount: 0, targetCount: 30, time: 30 },
      { completionMethod: 0 },
      0,
    );
    expect(duration0.setMode).toBe("duration");
    expect(duration0.targetSeconds).toBe(30);
    expect(duration0.targetReps).toBeNull();
    expect(duration0.completedReps).toBeNull();
    expect(duration0.skipped).toBe(false);

    const duration2 = normalizeSetTelemetry(
      { finishedCount: 0, targetCount: 60, time: 0 },
      { completionMethod: 2 },
      0,
    );
    expect(duration2.setMode).toBe("duration");
    expect(duration2.targetSeconds).toBe(60);
    expect(duration2.skipped).toBe(true);

    // Timed window (completionMethod=5): 15 reps in 20s is NOT an incomplete set.
    const timedReps5 = normalizeSetTelemetry(
      { finishedCount: 15, targetCount: 20, time: 20 },
      { completionMethod: 5 },
      0,
    );
    expect(timedReps5.setMode).toBe("timed_reps");
    expect(timedReps5.targetSeconds).toBe(20);
    expect(timedReps5.completedReps).toBe(15);
    expect(timedReps5.targetReps).toBeNull();
    expect(timedReps5.repCount).toBe(15);
  });

  it("reads level instead of zeroed weights for Vita exercises (dataStatType == 6)", () => {
    const vita = normalizeSetTelemetry(
      {
        finishedCount: 20,
        targetCount: 20,
        level: 14,
        time: 30,
        trainingInfoDetail: {
          weights: [0, 0, 0, 0],
        },
      },
      { completionMethod: 5, dataStatType: 6 },
      0,
    );

    expect(vita.loadType).toBe("vita_level");
    expect(vita.level).toBe(14);
    expect(vita.perHandleAvgWeight).toBeNull();
    expect(vita.peakPerHandleWeight).toBeNull();
    expect(vita.setMode).toBe("timed_reps");
    expect(vita.completedReps).toBe(20);
  });
});

describe("normalizeSessionDetails", () => {
  it("normalizes full session info + exercises without exposing raw per-rep arrays", () => {
    const normalized = normalizeSessionDetails(
      "940759",
      "program",
      {
        title: "Upper Body",
        completionRate: 100,
        totalCapacity: 554,
        totalEnergy: 120,
        trainingTime: 1800,
      },
      [
        {
          actionLibraryName: "Standing Dual-Handle Hammer Curl",
          actionLibraryGroupId: 465,
          completionMethod: 1,
          isLeftRight: 1,
          maxWeight: 15,
          maxWeightCount: 5,
          totalCapacity: 554,
          score: 16,
          actionRating: 3,
          finishedReps: [
            {
              finishedCount: 14,
              targetCount: 14,
              capacity: 330,
              time: 14,
              leftRight: 1,
              trainingInfoDetail: {
                leftWeights: [15, 15, 10],
                rightWeights: [15, 15, 10],
                weights: [49, 48, 12],
                leftWatts: [40, 50],
                rightWatts: [35, 45],
              },
            },
          ],
        },
      ],
    );

    expect(normalized.sessionId).toBe("940759");
    expect(normalized.kind).toBe("program");
    expect(normalized.summary).toEqual({
      title: "Upper Body",
      completionRate: 100,
      totalCapacity: 554,
      totalEnergy: 120,
      totalDistance: null,
      durationSeconds: 1800,
      exerciseCount: 1,
    });
    expect(normalized.exercises[0]?.isUnilateral).toBe(true);
    expect(normalized.exercises[0]?.sets[0]?.side).toBe("left");
    expect(normalized.exercises[0]?.sets[0]?.peakPerHandleWeight).toBe(15);
    expect(JSON.stringify(normalized)).not.toContain("49");
  });
});
