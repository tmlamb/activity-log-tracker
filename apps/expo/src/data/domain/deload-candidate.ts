import type { Activity, Exercise, Session } from "@activity-log/ui/utils";
import { isDeloadCandidate } from "@activity-log/ui/utils";

import type { DeloadCandidateFacts } from "../repositories/deload-candidate";
import type { SessionDetail, SessionSet } from "../repositories/session-detail";
import { supersetRows } from "../repositories/session-detail";

/** Unknown required facts produce an explicit unknown candidate, never invented measurements. */
export function calculateDeloadCandidate(facts: DeloadCandidateFacts): {
  candidate: boolean | null;
  partial: boolean;
} {
  if (!facts.previous) return { candidate: false, partial: false };
  const byId = new Map(facts.exercises.map((item) => [item.id, item]));
  const incomplete = [facts.current, facts.previous].some((session) =>
    session.activities.flatMap(supersetRows).some((activity) => {
      if (
        !activity.exerciseId ||
        activity.reps === null ||
        activity.loadType === null ||
        activity.loadValue === null
      )
        return true;
      const exercise = byId.get(activity.exerciseId);
      if (exercise?.loadKind == null) return true;
      if (
        activity.loadType === "PERCENT" &&
        !exercise.assisted &&
        exercise.maxValue === null &&
        activity.mainSets.length
      )
        return true;
      // A set without a weight carries no added load. It counts what it
      // moved from body weight when that was recorded, and zero otherwise.
      return activity.mainSets.some(
        (set) => set.status === "Done" && set.actualReps === null,
      );
    }),
  );
  if (incomplete) return { candidate: null, partial: true };
  const bodyLoadKey = (sessionId: string, activityId: string, setId: string) =>
    `${sessionId}\u001f${activityId}\u001f${setId}`;
  const bodyLoads = new Map(
    facts.bodyLoads.map((load) => [
      bodyLoadKey(load.sessionId, load.activityId, load.setId),
      { value: load.value, unit: load.unit },
    ]),
  );
  // A set without a recorded body load, such as one that wasn't performed, is
  // planned to move what the exercise's latest recorded set did, so the two
  // sessions compare like for like.
  const latestBodyLoad = new Map<
    string,
    { value: number; unit: "lbs" | "kg" }
  >();
  for (const session of [facts.current, facts.previous])
    for (const activity of session.activities.flatMap(supersetRows))
      for (const set of activity.mainSets) {
        const load = bodyLoads.get(
          bodyLoadKey(session.id, activity.id, set.id),
        );
        if (
          load &&
          activity.exerciseId &&
          !latestBodyLoad.has(activity.exerciseId)
        )
          latestBodyLoad.set(activity.exerciseId, load);
      }
  const toSet = (
    set: SessionSet,
    sessionId: string,
    activityId: string,
    exerciseId: string,
  ) => ({
    workoutSetId: set.id,
    type: set.kind,
    status: set.status,
    feedback: set.feedback,
    actualReps: set.actualReps ?? undefined,
    weight:
      set.weightValue !== null && set.weightUnit !== null
        ? { value: set.weightValue, unit: set.weightUnit }
        : undefined,
    bodyLoad:
      bodyLoads.get(bodyLoadKey(sessionId, activityId, set.id)) ??
      latestBodyLoad.get(exerciseId),
    start: set.startMs === null ? undefined : new Date(set.startMs),
    end: set.endMs === null ? undefined : new Date(set.endMs),
  });
  const toSession = (session: SessionDetail): Session => ({
    sessionId: session.id,
    name: session.name,
    templateId: session.lineageId ?? undefined,
    deload: session.deload,
    status: session.status,
    start: session.startMs === null ? undefined : new Date(session.startMs),
    end: session.endMs === null ? undefined : new Date(session.endMs),
    // Superset members are compared like any other main activity.
    activities: session.activities
      .flatMap(supersetRows)
      .map((activity): Activity => {
        if (
          activity.exerciseId === null ||
          activity.reps === null ||
          activity.loadType === null ||
          activity.loadValue === null
        )
          throw new Error("Incomplete deload facts.");
        const exerciseId = activity.exerciseId;
        return {
          activityId: activity.id,
          exerciseId: activity.exerciseId,
          reps: activity.reps,
          rest: activity.restMinutes ?? 0,
          load: { type: activity.loadType, value: activity.loadValue },
          warmupSets: activity.warmupSets.map((set) => ({
            ...toSet(set, session.id, activity.id, exerciseId),
            type: "Warmup",
          })),
          mainSets: activity.mainSets.map((set) => ({
            ...toSet(set, session.id, activity.id, exerciseId),
            type: "Main",
          })),
        };
      }),
  });
  const exercises: Exercise[] = facts.exercises.map((exercise) => {
    if (exercise.loadKind === null) throw new Error("Incomplete deload facts.");
    return {
      exerciseId: exercise.id,
      name: exercise.name,
      loadKind: exercise.loadKind,
      assisted: exercise.assisted,
      oneRepMax:
        exercise.maxValue !== null && exercise.maxUnit !== null
          ? { value: exercise.maxValue, unit: exercise.maxUnit }
          : undefined,
    };
  });
  const previous = toSession(facts.previous);
  const current = toSession(facts.current);
  return {
    candidate: isDeloadCandidate([previous, current], current, exercises),
    partial: false,
  };
}
