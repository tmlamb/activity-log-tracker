import type { Weight } from "@activity-log/ui/utils";

import type { Db } from "../database/db";
import type { SavedExercise } from "./exercises";
import type {
  SessionActivityFields,
  SessionDetail,
  SessionSet,
} from "./session-detail";
import type { SetReference } from "./sets";
import {
  plannedDropSetWeight,
  plannedSetWeight,
} from "../domain/set-execution";
import { kindRankSql } from "./sets";

export interface SetExecutionContext {
  reference: SetReference;
  session: Omit<SessionDetail, "activities">;
  activity: Omit<
    SessionActivityFields,
    "exerciseName" | "exerciseDeleted" | "warmupSets" | "mainSets" | "dropSets"
  > & {
    warmupSetCount: number;
    mainSetCount: number;
  };
  exercise: Omit<SavedExercise, "notes" | "primaryMuscles"> | null;
  set: SessionSet;
  firstMainSet: SessionSet | null;
  targetWeight: Weight | null;
  mainTargetWeight: Weight | null;
  hasTemplateHistory: boolean;
  isStartable: boolean;
  canComplete: boolean;
}

interface ContextRow {
  sessionName: string;
  lineageId: string | null;
  sessionStatus: SessionDetail["status"];
  deload: number;
  sessionStartMs: number | null;
  sessionEndMs: number | null;
  lastActivityAtMs: number | null;
  revision: number;
  exerciseId: string | null;
  reps: number | null;
  loadType: SessionActivityFields["loadType"];
  loadValue: number | null;
  restMinutes: number | null;
  dropPercent: number | null;
  exerciseName: string | null;
  exerciseDeleted: number | null;
  exerciseRevision: number | null;
  firstPendingKey: string | null;
  loadKind: SavedExercise["loadKind"];
  barbellId: string | null;
  oneRepMaxValue: number | null;
  oneRepMaxUnit: "lbs" | "kg" | null;
  bodyweightPercent: number | null;
  assisted: number | null;
  warmupSetCount: number;
  mainSetCount: number;
  setIndex: number;
  hasTemplateHistory: number;
  kind: SessionSet["kind"];
  position: number;
  setStatus: SessionSet["status"];
  feedback: SessionSet["feedback"];
  actualReps: number | null;
  weightValue: number | null;
  weightUnit: SessionSet["weightUnit"];
  startMs: number | null;
  endMs: number | null;
}

/** Read only the selected set/activity, scalar policy facts, and first main set. */
export function getSetExecutionContext(
  reader: Db,
  reference: SetReference,
): SetExecutionContext | null {
  const { programId, sessionId, activityId, setId } = reference;
  const row = reader.getFirstSync<ContextRow>(
    `SELECT s.name AS sessionName, s.lineage_id AS lineageId, s.status AS sessionStatus,
       s.deload, s.start_ms AS sessionStartMs, s.end_ms AS sessionEndMs,
       s.last_activity_at_ms AS lastActivityAtMs, s.revision,
       a.exercise_id AS exerciseId, a.reps, a.load_type AS loadType,
       a.load_value AS loadValue, a.rest_minutes AS restMinutes,
       a.drop_percent AS dropPercent, e.name AS exerciseName, e.deleted AS exerciseDeleted, e.revision AS exerciseRevision,
       e.load_kind AS loadKind, e.barbell_id AS barbellId,
       e.one_rep_max_value AS oneRepMaxValue, e.one_rep_max_unit AS oneRepMaxUnit,
       e.bodyweight_percent AS bodyweightPercent, e.assisted,
       -- In a superset the first pending set may belong to another exercise.
       (SELECT pending.activity_id || char(31) || pending.id FROM workout_sets pending
         JOIN activities member ON member.program_id = pending.program_id
           AND member.session_id = pending.session_id AND member.id = pending.activity_id
         WHERE pending.program_id = a.program_id AND pending.session_id = a.session_id
           AND COALESCE(member.superset_activity_id, member.id) = COALESCE(a.superset_activity_id, a.id)
           AND pending.status IN ('Planned', 'Ready')
         ORDER BY ${kindRankSql("pending.kind")}, pending.position, member.position
         LIMIT 1) AS firstPendingKey,
       w.kind, w.position, w.status AS setStatus, w.feedback, w.actual_reps AS actualReps,
       w.weight_value AS weightValue, w.weight_unit AS weightUnit,
       w.start_ms AS startMs, w.end_ms AS endMs,
       (SELECT COUNT(*) FROM workout_sets WHERE program_id = a.program_id
         AND session_id = a.session_id AND activity_id = a.id AND kind = 'Warmup') AS warmupSetCount,
       (SELECT COUNT(*) FROM workout_sets WHERE program_id = a.program_id
         AND session_id = a.session_id AND activity_id = a.id AND kind = 'Main') AS mainSetCount,
       (SELECT COUNT(*) FROM workout_sets WHERE program_id = a.program_id
         AND session_id = a.session_id AND activity_id = a.id AND kind = w.kind
         AND position < w.position) AS setIndex,
       EXISTS(SELECT 1 FROM sessions previous WHERE previous.program_id = s.program_id
         AND previous.lineage_id = s.lineage_id AND previous.position < s.position) AS hasTemplateHistory
     FROM workout_sets w
     JOIN activities a ON a.program_id = w.program_id AND a.session_id = w.session_id AND a.id = w.activity_id
     JOIN sessions s ON s.program_id = a.program_id AND s.id = a.session_id
     LEFT JOIN exercises e ON e.id = a.exercise_id
     WHERE w.program_id = ? AND w.session_id = ? AND w.activity_id = ? AND w.id = ?`,
    programId,
    sessionId,
    activityId,
    setId,
  );
  if (!row) return null;
  const firstMainSet = reader.getFirstSync<SessionSet>(
    `SELECT id, kind, position, status, feedback, actual_reps AS actualReps,
       weight_value AS weightValue, weight_unit AS weightUnit, start_ms AS startMs, end_ms AS endMs
     FROM workout_sets WHERE program_id = ? AND session_id = ? AND activity_id = ? AND kind = 'Main'
     ORDER BY position LIMIT 1`,
    programId,
    sessionId,
    activityId,
  );
  const exercise: SetExecutionContext["exercise"] =
    row.exerciseId !== null && row.exerciseName !== null
      ? {
          id: row.exerciseId,
          name: row.exerciseName,
          deleted: row.exerciseDeleted === 1,
          revision: row.exerciseRevision ?? 0,
          loadKind: row.loadKind,
          barbellId: row.barbellId,
          oneRepMax:
            row.oneRepMaxValue !== null && row.oneRepMaxUnit !== null
              ? { value: row.oneRepMaxValue, unit: row.oneRepMaxUnit }
              : null,
          bodyweightPercent: row.bodyweightPercent,
          assisted: row.assisted === 1,
        }
      : null;
  const activity: SetExecutionContext["activity"] = {
    id: activityId,
    exerciseId: row.exerciseId,
    reps: row.reps,
    loadType: row.loadType,
    loadValue: row.loadValue,
    restMinutes: row.restMinutes,
    dropPercent: row.dropPercent,
    warmupSetCount: row.warmupSetCount,
    mainSetCount: row.mainSetCount,
  };
  const set: SessionSet = {
    id: setId,
    kind: row.kind,
    position: row.position,
    status: row.setStatus,
    feedback: row.feedback,
    actualReps: row.actualReps,
    weightValue: row.weightValue,
    weightUnit: row.weightUnit,
    startMs: row.startMs,
    endMs: row.endMs,
  };
  const weight = (value: Pick<SessionSet, "weightValue" | "weightUnit">) =>
    value.weightValue !== null && value.weightUnit !== null
      ? { value: value.weightValue, unit: value.weightUnit }
      : null;
  // A drop set's weight follows from the row's sets before it.
  const rowSets =
    row.kind === "Drop"
      ? reader
          .getAllSync<Pick<SessionSet, "kind" | "weightValue" | "weightUnit">>(
            `SELECT kind, weight_value AS weightValue, weight_unit AS weightUnit
             FROM workout_sets WHERE program_id = ? AND session_id = ? AND activity_id = ?
             ORDER BY ${kindRankSql("kind")}, position`,
            programId,
            sessionId,
            activityId,
          )
          .map((item) => ({ kind: item.kind, weight: weight(item) }))
      : [];
  const assisted = exercise?.assisted ?? false;
  const planning = { ...activity, assisted };
  // An assisted set without a weight of its own starts from the assistance
  // last recorded for the exercise's sets of its kind in this program.
  const lastAssistance =
    assisted && set.kind !== "Drop" && row.exerciseId !== null
      ? reader.getFirstSync<{ value: number; unit: "lbs" | "kg" }>(
          `SELECT w.weight_value AS value, w.weight_unit AS unit
           FROM sessions s JOIN activities a ON a.program_id = s.program_id AND a.session_id = s.id
           JOIN workout_sets w ON w.program_id = a.program_id AND w.session_id = a.session_id
             AND w.activity_id = a.id
           WHERE s.program_id = ? AND a.exercise_id = ? AND w.kind = ?
             AND w.weight_value IS NOT NULL AND w.status = 'Done'
           ORDER BY COALESCE(w.end_ms, w.start_ms, s.start_ms, 0) DESC LIMIT 1`,
          programId,
          row.exerciseId,
          set.kind,
        )
      : null;
  const plannedWeight =
    set.kind === "Drop"
      ? plannedDropSetWeight(
          planning,
          rowSets,
          row.setIndex,
          exercise?.oneRepMax ?? null,
        )
      : plannedSetWeight(
          planning,
          { kind: set.kind, index: row.setIndex, weight: weight(set) },
          exercise?.oneRepMax ?? null,
        );
  return {
    reference: { ...reference },
    session: {
      id: sessionId,
      programId,
      name: row.sessionName,
      lineageId: row.lineageId,
      status: row.sessionStatus,
      deload: row.deload === 1,
      startMs: row.sessionStartMs,
      endMs: row.sessionEndMs,
      lastActivityAtMs: row.lastActivityAtMs,
      revision: row.revision,
    },
    activity,
    exercise,
    set,
    firstMainSet,
    targetWeight:
      plannedWeight ?? (lastAssistance ? { ...lastAssistance } : null),
    mainTargetWeight: firstMainSet
      ? plannedSetWeight(
          planning,
          { kind: "Main", index: 0, weight: weight(firstMainSet) },
          exercise?.oneRepMax ?? null,
        )
      : null,
    hasTemplateHistory: row.hasTemplateHistory === 1,
    isStartable:
      (row.sessionStatus === "Planned" || row.sessionStatus === "Ready") &&
      set.status === "Planned" &&
      row.firstPendingKey === `${activityId}\u001f${setId}`,
    canComplete:
      row.sessionStatus === "Ready" &&
      set.status === "Ready" &&
      (set.actualReps ?? 0) > 0,
  };
}
