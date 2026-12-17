import { addWeeks, differenceInCalendarWeeks, startOfWeek } from "date-fns";

import type {
  ExerciseSeriesFacts,
  SeriesAlternative,
  SeriesAlternativeSetFact,
  SeriesSelection,
  SeriesSetFact,
} from "../repositories/exercise-series";
import type { SetKind } from "../repositories/session-detail";
import { plannedDropSetWeight, plannedSetWeight } from "./set-execution";

export interface ExerciseSeriesPoint {
  sessionId: string;
  dateMs: number | null;
  reps: number;
  /** Total load per rep, including any body load. */
  weightLbs: number;
  /** Weight of one implement, for displaying pairs. */
  pairWeightLbs?: number;
  volumeLbs: number;
  feedback: SeriesSetFact["feedback"] | null;
  current: boolean;
  completed: boolean;
  notStarted: boolean;
  partial: boolean;
  /** Exercise planned or performed in place of the selected exercise. */
  alternativeName?: string;
}
export interface ExerciseSeriesProjection {
  exerciseName: string;
  sessionName: string;
  series: {
    setType: SetKind;
    setNumber: number;
    selected: boolean;
    points: ExerciseSeriesPoint[];
  }[];
  partial: boolean;
  /** Main sets are performed as a superset, alternating with other exercises. */
  superset: boolean;
  alternatives: SeriesAlternative[];
}

function storedWeightOf(
  set: Pick<SeriesSetFact, "weightValue" | "weightUnit"> | undefined,
) {
  return set?.weightValue !== null &&
    set?.weightValue !== undefined &&
    set.weightUnit !== null
    ? { value: set.weightValue, unit: set.weightUnit }
    : null;
}

/** The weight a set moved from body weight, in pounds; 0 when none is recorded. */
function bodyLoadLbs(
  set: Pick<SeriesSetFact, "bodyLoadValue" | "bodyLoadUnit"> | undefined,
) {
  return set?.bodyLoadValue != null && set.bodyLoadUnit !== null
    ? weightInLbs({ value: set.bodyLoadValue, unit: set.bodyLoadUnit })
    : 0;
}

function weightInLbs(weight: { value: number; unit: "lbs" | "kg" } | null) {
  if (!weight) return 0;
  return weight.unit === "kg" ? weight.value * 2.2046226218 : weight.value;
}

function weightPlan(
  exercise: Pick<SeriesSelection, "maxValue" | "maxUnit">,
  sets: SeriesSetFact[],
  bodyLoadHistory: SeriesSetFact[],
) {
  const max =
    exercise.maxValue !== null && exercise.maxUnit !== null
      ? { value: exercise.maxValue, unit: exercise.maxUnit }
      : null;
  // A set still to be performed has no body load yet; expect the latest one.
  const latestBodyLoadLbs = bodyLoadLbs(
    bodyLoadHistory
      .filter((set) => set.bodyLoadValue !== null)
      .sort(
        (a, b) => (b.endMs ?? b.startMs ?? 0) - (a.endMs ?? a.startMs ?? 0),
      )[0],
  );
  return {
    sets,
    max,
    latestBodyLoadLbs,
    warmupSetCount: sets.filter((set) => set.kind === "Warmup").length,
  };
}

/** Construct series from compact facts, after the read transaction releases. */
export function buildExerciseSeriesProjection(
  facts: ExerciseSeriesFacts,
  nowMs: number,
): ExerciseSeriesProjection {
  if (!Number.isFinite(new Date(nowMs).getTime()))
    throw new Error("A valid insights clock is required.");
  // Each session's sets by kind; a set matches the same-numbered set of its
  // kind in other sessions.
  const bySession = new Map<string, Record<SetKind, SeriesSetFact[]>>();
  for (const set of facts.sets) {
    const group = bySession.get(set.sessionId) ?? {
      Warmup: [],
      Main: [],
      Drop: [],
    };
    group[set.kind].push(set);
    bySession.set(set.sessionId, group);
  }
  // A completed substitute takes precedence over the current plan.
  const standIns = new Map<string, SeriesAlternativeSetFact>();
  const standInKey = (sessionId: string, kind: SetKind, position: number) =>
    `${sessionId}\u001f${kind}\u001f${position}`;
  for (const set of facts.alternativeSets) {
    const key = standInKey(set.sessionId, set.kind, set.position);
    if (set.status === "Done" && (set.actualReps ?? 0) > 0) {
      if (standIns.get(key)?.status !== "Done") standIns.set(key, set);
    } else if (
      (set.status === "Planned" || set.status === "Ready") &&
      !standIns.has(key)
    ) {
      standIns.set(key, set);
    }
  }
  const currentSets = bySession.get(facts.reference.sessionId);
  if (!currentSets) throw new Error("The selected workout set is missing.");
  const selectedSets = [
    ...currentSets.Warmup,
    ...currentSets.Main,
    ...currentSets.Drop,
  ];
  if (!selectedSets.some(({ id }) => id === facts.reference.setId))
    throw new Error("The selected workout set is missing.");
  // Only the active exercise supplies pending sets. Use its own max, warmups
  // and preceding weights even when viewing a swapped-out exercise.
  const substitute = facts.alternativeSets.find(
    (set) => set.status === "Planned" || set.status === "Ready",
  );
  const ownPlan = weightPlan(
    facts.selection,
    selectedSets,
    facts.selection.bodyweight ? facts.sets : [],
  );
  const substituteSets = facts.alternativeSets.filter(
    (set) =>
      set.sessionId === facts.reference.sessionId &&
      set.activityId === substitute?.activityId,
  );
  const substitutePlan =
    substitute && weightPlan(substitute, substituteSets, substituteSets);
  let partial = false;
  const series = selectedSets.map((selected) => {
    const setType = selected.kind;
    const currentGroup = currentSets[setType];
    const index = currentGroup.findIndex(({ id }) => id === selected.id);
    const points = facts.sessions.map<ExerciseSeriesPoint>((session) => {
      const current = session.id === facts.reference.sessionId;
      const sessionSets = bySession.get(session.id);
      const own = sessionSets?.[setType][index];
      const open =
        current && (session.status === "Planned" || session.status === "Ready");
      const ownPending =
        open &&
        !facts.selection.alternative &&
        (own?.status === "Planned" ||
          own?.status === "Ready" ||
          (own?.actualReps ?? 0) > 0);
      const standIn =
        (own?.status === "Done" && (own.actualReps ?? 0) > 0) || ownPending
          ? undefined
          : standIns.get(standInKey(session.id, setType, index));
      const set = standIn ?? own;
      const actual = set?.actualReps ?? 0;
      const completed = set?.status === "Done";
      const performing = open && (!facts.selection.alternative || !!standIn);
      const notStarted =
        performing &&
        (set?.status === "Planned" || set?.status === "Ready") &&
        actual <= 0;
      const reps = !set
        ? 0
        : notStarted
          ? Math.max(set.plannedReps ?? 0, 0)
          : (performing || completed) && actual > 0
            ? actual
            : 0;
      const plan = standIn ? (completed ? undefined : substitutePlan) : ownPlan;
      const assisted = standIn?.assisted ?? facts.selection.assisted;
      const activity = set &&
        plan && {
          loadType: set.loadType,
          loadValue: set.loadValue,
          warmupSetCount: plan.warmupSetCount,
          dropPercent: set.dropPercent,
          assisted,
        };
      const weight =
        storedWeightOf(set) ??
        (current && (notStarted || reps > 0) && set && plan && activity
          ? set.kind === "Drop"
            ? plannedDropSetWeight(
                activity,
                plan.sets.map((item) => ({
                  kind: item.kind,
                  weight: storedWeightOf(item),
                })),
                index,
                plan.max,
              )
            : plannedSetWeight(
                activity,
                { kind: set.kind, index, weight: null },
                plan.max,
              )
          : null);
      const pointPartial =
        !!set &&
        ((set.status === "Done" && set.actualReps === null) ||
          (notStarted && set.plannedReps === null) ||
          // No weight means no added load (e.g. bodyweight) unless a percent
          // load can't be resolved without a 1RM.
          (reps > 0 &&
            weight === null &&
            set.loadType === "PERCENT" &&
            !assisted));
      partial ||= pointPartial;
      const externalLbs = weightInLbs(weight);
      const pair = set?.loadKind === "WEIGHT_PAIR";
      const bodyLbs =
        set?.bodyLoadValue != null
          ? bodyLoadLbs(set)
          : current && !completed && (notStarted || reps > 0)
            ? (plan?.latestBodyLoadLbs ?? 0)
            : 0;
      // Only external weights come in pairs. Assistance reduces the total.
      const weightLbs = Math.max(0, externalLbs * (pair ? 2 : 1) + bodyLbs);
      return {
        sessionId: session.id,
        dateMs:
          set?.startMs ??
          set?.endMs ??
          session.startMs ??
          session.endMs ??
          (current ? nowMs : null),
        reps,
        weightLbs,
        ...(pair && externalLbs > 0 && { pairWeightLbs: externalLbs }),
        volumeLbs: reps * weightLbs,
        feedback: reps > 0 ? (set?.feedback ?? null) : null,
        current,
        completed,
        notStarted,
        partial: pointPartial,
        ...(standIn && {
          alternativeName: standIn.alternativeName ?? "Unavailable exercise",
        }),
      };
    });
    const withGaps = points.flatMap((point, pointIndex) => {
      const previous = points[pointIndex - 1];
      if (previous?.dateMs == null || point.dateMs === null) return [point];
      const gap = differenceInCalendarWeeks(
        new Date(point.dateMs),
        new Date(previous.dateMs),
      );
      const previousWeek = startOfWeek(new Date(previous.dateMs));
      const missing = Array.from(
        { length: Math.max(gap - 1, 0) },
        (_, weekIndex): ExerciseSeriesPoint => ({
          sessionId: `missing-week-${previous.sessionId}-${point.sessionId}-${weekIndex}`,
          dateMs: addWeeks(previousWeek, weekIndex + 1).getTime(),
          reps: 0,
          weightLbs: 0,
          volumeLbs: 0,
          feedback: null,
          current: false,
          completed: false,
          notStarted: false,
          partial: false,
        }),
      );
      return [...missing, point];
    });
    return {
      setType,
      setNumber: index + 1,
      selected: selected.id === facts.reference.setId,
      points: withGaps,
    };
  });
  return {
    exerciseName: facts.selection.exerciseName,
    sessionName: facts.selection.sessionName,
    series,
    partial,
    superset: facts.selection.superset,
    alternatives: facts.alternatives,
  };
}
