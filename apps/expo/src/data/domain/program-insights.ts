import { addDays, startOfDay } from "date-fns";

import type { ProgramInsightMetrics } from "@activity-log/ui/utils";
import {
  normalizeMuscleGroups,
  round5,
  weekAndDayNumbersFromStart,
} from "@activity-log/ui/utils";

import type {
  InsightDropBasis,
  ProgramInsightFacts,
} from "../repositories/program-insights";
import { plannedDropSetWeight } from "./set-execution";

/**
 * A muscle group's week. Drop sets count like main sets in the totals and
 * `pending`; `drop` and `dropPending` are the drop sets' share of each.
 */
type WeeklyMetrics = ProgramInsightMetrics & {
  pending: ProgramInsightMetrics;
  drop: ProgramInsightMetrics;
  dropPending: ProgramInsightMetrics;
  partial: boolean;
};
type MuscleMetrics = WeeklyMetrics & { muscleGroup: string };
type ExerciseMetrics = WeeklyMetrics & { muscles: string[] };
/** How many of the latest weeks decide the order of the muscle groups. */
const RANKING_WEEKS = 6;

export interface ProgramInsightProjection {
  programName: string;
  /** Most completed sets in recent weeks first; ties by reps, then hard sets. */
  muscleGroups: string[];
  weeks: {
    week: number;
    startMs: number;
    endMs: number;
    muscleGroups: MuscleMetrics[];
    exerciseTotals: ExerciseMetrics[];
  }[];
  partial: boolean;
}
const emptyMetrics = (): ProgramInsightMetrics => ({
  sets: 0,
  reps: 0,
  volumeLbs: 0,
  hardSets: 0,
  easySets: 0,
});

/** Compute presentation-independent aggregates after releasing the SQL snapshot. */
export function buildProgramInsightProjection(
  facts: ProgramInsightFacts,
  nowMs: number,
): ProgramInsightProjection {
  const now = new Date(nowMs);
  if (!Number.isFinite(now.getTime()))
    throw new Error("A valid insights clock is required.");
  const first = facts.sessions
    .filter((s) => s.status !== "Planned" && s.startMs !== null)
    .reduce<
      number | null
    >((min, s) => (s.startMs !== null && (min === null || s.startMs < min) ? s.startMs : min), null);
  if (first === null && !facts.sessions.some((s) => s.status === "Planned"))
    return {
      programName: facts.programName,
      muscleGroups: [],
      weeks: [],
      partial: false,
    };
  const start = startOfDay(new Date(first ?? nowMs));
  const sessions = new Map(facts.sessions.map((s) => [s.id, s]));
  let lastWeek = Math.max(weekAndDayNumbersFromStart(start, now).week, 1);
  for (const session of facts.sessions) {
    const date = session.status === "Planned" ? nowMs : session.startMs;
    if (date !== null)
      lastWeek = Math.max(
        lastWeek,
        weekAndDayNumbersFromStart(start, new Date(date)).week,
      );
  }
  // The week depends only on the session, so compute it once per session
  // rather than once per set.
  const weekBySession = new Map<string, number | null>();
  for (const session of facts.sessions) {
    const date = session.status === "Planned" ? nowMs : session.startMs;
    weekBySession.set(
      session.id,
      date === null
        ? null
        : weekAndDayNumbersFromStart(start, new Date(date)).week,
    );
  }
  const muscles = new Map<string, string[]>();
  for (const { exerciseId, name } of facts.muscles) {
    const labels = muscles.get(exerciseId) ?? [];
    labels.push(name);
    muscles.set(exerciseId, labels);
  }
  const labelsByExercise = new Map<string, { key: string; label: string }[]>();
  for (const [id, labels] of muscles)
    labelsByExercise.set(
      id,
      normalizeMuscleGroups(labels).map((label) => ({
        key: label.toLocaleLowerCase(),
        label,
      })),
    );
  const names = new Map<string, string>();
  const weekly = new Map<number, Map<string, MuscleMetrics>>();
  // Keep one total per exercise as well: adding muscle totals would count
  // compound exercises once for every selected muscle they train.
  const exercises = new Map<number, Map<string, ExerciseMetrics>>();
  const newTotals = (): WeeklyMetrics => ({
    ...emptyMetrics(),
    pending: emptyMetrics(),
    drop: emptyMetrics(),
    dropPending: emptyMetrics(),
    partial: false,
  });
  const metricsFor = (
    week: number,
    exerciseId: string,
    labels: { key: string; label: string }[],
  ) => {
    const groups = weekly.get(week) ?? new Map<string, MuscleMetrics>();
    weekly.set(week, groups);
    const targets = labels.map(({ key, label }) => {
      const name = names.get(key) ?? label;
      names.set(key, name);
      const metrics = groups.get(key) ?? { ...newTotals(), muscleGroup: name };
      groups.set(key, metrics);
      return metrics;
    });
    const byExercise =
      exercises.get(week) ?? new Map<string, ExerciseMetrics>();
    exercises.set(week, byExercise);
    const total = byExercise.get(exerciseId) ?? {
      ...newTotals(),
      muscles: targets.map((target) => target.muscleGroup),
    };
    byExercise.set(exerciseId, total);
    return [...targets, total];
  };
  const weightInLbs = (value: number | null, unit: "lbs" | "kg" | null) =>
    value === null || unit === null
      ? null
      : unit === "kg"
        ? value * 2.2046226218
        : value;
  /**
   * What one rep of a set counts toward volume: its weight, once per side of
   * a pair, on top of what it moves from body weight, which is moved once
   * whatever the equipment adds. A negative weight is assistance, as on an
   * assisted pull-up: it takes from the body load, never to below zero.
   */
  const countedSetLbs = (
    weightLbs: number | null,
    loadKind: ProgramInsightFacts["sets"][number]["loadKind"],
    bodyLbs: number,
  ) =>
    Math.max(
      0,
      (weightLbs !== null && loadKind !== null
        ? weightLbs * (loadKind === "WEIGHT_PAIR" ? 2 : 1)
        : 0) + bodyLbs,
    );
  // A set still to be performed is expected to move what the latest did.
  const bodyLoadLbs = new Map(
    facts.bodyLoads.map(({ exerciseId, lbs }) => [exerciseId, lbs ?? 0]),
  );
  let partial = false;
  // Completed sets arrive pre-grouped by session, exercise and weight. A group
  // contributes exactly what its sets would one at a time.
  for (const group of facts.completed) {
    if (!sessions.has(group.sessionId))
      throw new Error("An insight fact has no owning session.");
    const week = weekBySession.get(group.sessionId);
    if (week == null || week < 1) continue;
    if (group.exerciseId === null || group.exerciseName === null) {
      partial = true;
      continue;
    }
    const labels = labelsByExercise.get(group.exerciseId) ?? [];
    if (!labels.length) continue;
    const weightLbs = weightInLbs(group.weightValue, group.weightUnit);
    // No weight means no added load (e.g. bodyweight): zero volume, not unknown.
    const incomplete = group.loadKind === null;
    partial ||= incomplete;
    for (const metrics of metricsFor(week, group.exerciseId, labels)) {
      metrics.partial ||= incomplete;
      for (const target of group.kind === "Drop"
        ? [metrics, metrics.drop]
        : [metrics]) {
        target.sets += group.sets;
        target.reps += group.reps;
        target.volumeLbs +=
          group.reps *
          countedSetLbs(weightLbs, group.loadKind, group.bodyLoadLbs ?? 0);
        target.hardSets += group.hardSets;
        target.easySets += group.easySets;
      }
    }
  }
  // The sets each planned drop set's weight follows from, by activity.
  const dropBasis = new Map<string, InsightDropBasis[]>();
  for (const row of facts.dropBasis) {
    const key = `${row.sessionId}\u001f${row.activityId}`;
    const rows = dropBasis.get(key) ?? [];
    rows.push(row);
    dropBasis.set(key, rows);
  }
  // Pending sets and sets with unknown reps, one row each.
  for (const set of facts.sets) {
    const session = sessions.get(set.sessionId);
    if (!session) throw new Error("An insight fact has no owning session.");
    const week = weekBySession.get(set.sessionId);
    if (week == null || week < 1) continue;
    const completed = set.status === "Done" && (set.actualReps ?? 0) > 0;
    const unknownCompleted = set.status === "Done" && set.actualReps === null;
    const pending =
      (session.status === "Planned" || session.status === "Ready") &&
      (set.status === "Planned" || set.status === "Ready");
    if (!completed && !pending && !unknownCompleted) continue;
    if (set.exerciseId === null || set.exerciseName === null) {
      partial = true;
      continue;
    }
    const labels = labelsByExercise.get(set.exerciseId) ?? [];
    if (!labels.length) continue;
    const setPartial =
      unknownCompleted ||
      set.loadKind === null ||
      (pending && set.plannedReps === null);
    const reps = pending
      ? set.plannedReps === null
        ? null
        : Math.max(set.plannedReps, 0)
      : set.actualReps;
    let weightValue = set.weightValue;
    let weightUnit = set.weightUnit;
    if (pending && weightValue === null && set.kind === "Drop") {
      // A planned drop set is lighter than the sets before it.
      const basis =
        dropBasis.get(`${set.sessionId}\u001f${set.activityId}`) ?? [];
      const planned = plannedDropSetWeight(
        {
          loadType: set.loadType,
          loadValue: set.loadValue,
          warmupSetCount: basis.filter((row) => row.kind === "Warmup").length,
          dropPercent: set.dropPercent,
          assisted: set.assisted === 1,
        },
        basis.map((row) => ({
          kind: row.kind,
          weight:
            row.weightValue !== null && row.weightUnit !== null
              ? { value: row.weightValue, unit: row.weightUnit }
              : null,
        })),
        set.position,
        set.maxValue !== null && set.maxUnit !== null
          ? { value: set.maxValue, unit: set.maxUnit }
          : null,
      );
      weightValue = planned?.value ?? null;
      weightUnit = planned?.unit ?? null;
    } else if (
      pending &&
      weightValue === null &&
      set.loadType === "PERCENT" &&
      set.assisted !== 1 &&
      set.loadValue &&
      set.maxValue
    ) {
      weightValue = round5(set.maxValue * set.loadValue);
      weightUnit = set.maxUnit;
    }
    // Only a percent load without a 1RM is unknown; otherwise no weight means
    // no added load (e.g. bodyweight) and counts as zero volume.
    const missingWeight =
      set.loadType === "PERCENT" &&
      set.assisted !== 1 &&
      (weightValue === null || weightUnit === null);
    const incomplete = setPartial || missingWeight;
    partial ||= incomplete;
    const weightLbs = weightInLbs(weightValue, weightUnit);
    for (const metrics of metricsFor(week, set.exerciseId, labels)) {
      metrics.partial ||= incomplete;
      const targets = [pending ? metrics.pending : metrics];
      if (set.kind === "Drop")
        targets.push(pending ? metrics.dropPending : metrics.drop);
      for (const target of targets) {
        if (!unknownCompleted) target.sets++;
        if (reps !== null && !unknownCompleted) target.reps += reps;
        if (reps !== null && !unknownCompleted)
          target.volumeLbs +=
            reps *
            countedSetLbs(
              weightLbs,
              set.loadKind,
              pending ? (bodyLoadLbs.get(set.exerciseId) ?? 0) : 0,
            );
        if (completed) {
          target.hardSets += Number(set.feedback === "Hard");
          target.easySets += Number(set.feedback === "Easy");
        }
      }
    }
  }
  // Rank muscle groups by work completed in the most recent weeks.
  const recent = new Map<string, ProgramInsightMetrics>();
  for (
    let week = Math.max(lastWeek - RANKING_WEEKS + 1, 1);
    week <= lastWeek;
    week++
  )
    for (const [key, metrics] of weekly.get(week) ?? []) {
      const total = recent.get(key) ?? emptyMetrics();
      total.sets += metrics.sets;
      total.reps += metrics.reps;
      total.hardSets += metrics.hardSets;
      recent.set(key, total);
    }
  const rank = (key: string) => recent.get(key) ?? emptyMetrics();
  return {
    programName: facts.programName,
    partial,
    muscleGroups: [...names]
      .sort(
        ([a, aName], [b, bName]) =>
          rank(b).sets - rank(a).sets ||
          rank(b).reps - rank(a).reps ||
          rank(b).hardSets - rank(a).hardSets ||
          aName.localeCompare(bName),
      )
      .map(([, name]) => name),
    weeks: Array.from({ length: lastWeek }, (_, index) => ({
      week: index + 1,
      startMs: addDays(start, index * 7).getTime(),
      endMs: addDays(start, index * 7 + 6).getTime(),
      exerciseTotals: [...(exercises.get(index + 1)?.values() ?? [])],
      muscleGroups: [...(weekly.get(index + 1)?.values() ?? [])].sort((a, b) =>
        a.muscleGroup.localeCompare(b.muscleGroup),
      ),
    })),
  };
}
