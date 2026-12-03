import { normalizeSingleLineText } from "@activity-log/ui/utils";

import type { Db } from "../database/db";
import type { SessionActivityFields, SessionSet } from "./session-detail";
import { SET_KINDS, setField, supersetRows } from "./session-detail";

export type DraftSet = Omit<SessionSet, "kind" | "position">;
/** One editable exercise row: a main activity's fields or an alternative. */
export type DraftAlternative = Omit<
  SessionActivityFields,
  "exerciseName" | "exerciseDeleted" | "warmupSets" | "mainSets" | "dropSets"
> & {
  warmupSets: DraftSet[];
  mainSets: DraftSet[];
  dropSets: DraftSet[];
};
/** A main exercise row with its alternatives: a superset member, or a leader. */
export type DraftSupersetMember = DraftAlternative & {
  alternatives: DraftAlternative[];
};
/** A planned activity: its main row, alternatives and superset members. */
export type DraftActivity = DraftSupersetMember & {
  supersets: DraftSupersetMember[];
};

export interface SessionDraft {
  name: string;
  deload: boolean;
  startMs: number | null;
  endMs: number | null;
  activities: DraftActivity[];
}

export interface TemplateSource {
  sessionId: string;
  baseRevision: number;
  /** A freshly generated lineage ID used only when the source has none. */
  newLineageId: string;
}

interface CurrentSession {
  revision: number;
  status: "Planned" | "Ready" | "Done" | "Incomplete";
  endMs: number | null;
  lineageId: string | null;
}

function validateDraft(draft: SessionDraft) {
  const activityIds = new Set<string>();
  const rows = draft.activities.flatMap((activity) => {
    if (!Array.isArray(activity.supersets))
      throw new Error("An activity is missing its supersets.");
    for (const member of activity.supersets)
      if ("supersets" in member)
        throw new Error("Superset exercises cannot have supersets.");
    return [activity, ...activity.supersets].flatMap((main) => {
      if (!Array.isArray(main.alternatives))
        throw new Error("An activity is missing its alternatives.");
      for (const alternative of main.alternatives)
        if ("alternatives" in alternative || "supersets" in alternative)
          throw new Error("Alternatives cannot have alternatives.");
      return [main, ...main.alternatives];
    });
  });
  for (const activity of rows) {
    if (!activity.id.trim() || activityIds.has(activity.id))
      throw new Error("Invalid or duplicate activity ID.");
    activityIds.add(activity.id);
    const setIds = new Set<string>();
    for (const set of [
      ...activity.warmupSets,
      ...activity.mainSets,
      ...activity.dropSets,
    ]) {
      if (!set.id.trim() || setIds.has(set.id))
        throw new Error("Invalid or duplicate workout set ID.");
      setIds.add(set.id);
      if ((set.weightValue === null) !== (set.weightUnit === null))
        throw new Error("A workout weight requires a value and unit.");
      for (const value of [
        set.actualReps,
        set.weightValue,
        set.startMs,
        set.endMs,
      ]) {
        if (value !== null && !Number.isFinite(value))
          throw new Error("Workout values must be finite numbers.");
      }
    }
    if ((activity.loadValue === null) !== (activity.loadType === null))
      throw new Error("A workout load requires a value and type.");
    if (
      activity.dropPercent !== null &&
      !(activity.dropPercent >= 0 && activity.dropPercent < 1)
    )
      throw new Error(
        "A drop set percentage must be at least 0 and less than 100.",
      );
    for (const value of [
      activity.reps,
      activity.loadValue,
      activity.restMinutes,
    ]) {
      if (value !== null && !Number.isFinite(value))
        throw new Error("Workout values must be finite numbers.");
    }
  }
  for (const value of [draft.startMs, draft.endMs]) {
    if (value !== null && !Number.isFinite(value))
      throw new Error("Workout dates must be finite numbers.");
  }
}

function insertActivities(
  transaction: Db,
  programId: string,
  sessionId: string,
  activities: DraftActivity[],
) {
  // Superset members are main rows stored right after their leader, each
  // followed by its own alternatives so parents always precede children.
  let mainPosition = 0;
  const rows: {
    activity: DraftAlternative;
    position: number;
    parentId: string | null;
    supersetId: string | null;
  }[] = activities.flatMap((activity) =>
    supersetRows(activity).flatMap((main) => [
      {
        activity: main,
        position: mainPosition++,
        parentId: null,
        supersetId: main === activity ? null : activity.id,
      },
      ...main.alternatives.map((alternative, alternativePosition) => ({
        activity: alternative,
        position: alternativePosition,
        parentId: main.id,
        supersetId: null,
      })),
    ]),
  );
  for (const { activity, position, parentId, supersetId } of rows) {
    transaction.runSync(
      `INSERT INTO activities(program_id, session_id, id, parent_activity_id, superset_activity_id, exercise_id, position, reps, load_type, load_value, rest_minutes, drop_percent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      programId,
      sessionId,
      activity.id,
      parentId,
      supersetId,
      activity.exerciseId,
      position,
      activity.reps,
      activity.loadType,
      activity.loadValue,
      activity.restMinutes,
      activity.dropPercent,
    );
    for (const kind of SET_KINDS) {
      for (const [setPosition, set] of activity[setField(kind)].entries()) {
        transaction.runSync(
          `INSERT INTO workout_sets(program_id, session_id, activity_id, id, kind, position, status, feedback, actual_reps, weight_value, weight_unit, start_ms, end_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          programId,
          sessionId,
          activity.id,
          set.id,
          kind,
          setPosition,
          set.status,
          set.feedback,
          set.actualReps,
          set.weightValue,
          set.weightUnit,
          set.startMs,
          set.endMs,
        );
      }
    }
  }
}

/** Create a planned session and establish its lineage atomically. */
export function createPlannedSession(
  transaction: Db,
  programId: string,
  sessionId: string,
  draft: SessionDraft,
  template: TemplateSource | null,
  nowMs: number,
) {
  validateDraft(draft);
  let lineageId: string | null = null;
  if (template) {
    const source = transaction.getFirstSync<CurrentSession>(
      "SELECT revision, status, end_ms AS endMs, lineage_id AS lineageId FROM sessions WHERE program_id = ? AND id = ?",
      programId,
      template.sessionId,
    );
    if (!source) throw new Error("Template session not found.");
    if (source.revision !== template.baseRevision)
      throw new Error("The template session changed. Reload before saving.");
    lineageId = source.lineageId ?? template.newLineageId;
    if (source.lineageId === null) {
      transaction.runSync(
        "INSERT INTO session_lineages(program_id, id) VALUES (?, ?)",
        programId,
        lineageId,
      );
      transaction.runSync(
        "UPDATE sessions SET lineage_id = ?, last_activity_at_ms = ?, revision = revision + 1 WHERE program_id = ? AND id = ?",
        lineageId,
        nowMs,
        programId,
        template.sessionId,
      );
    }
  }
  transaction.runSync(
    `INSERT INTO sessions(program_id, id, lineage_id, name, position, status, deload, last_activity_at_ms)
     VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position) + 1, 0) FROM sessions WHERE program_id = ?), 'Planned', ?, ?)`,
    programId,
    sessionId,
    lineageId,
    normalizeSingleLineText(draft.name),
    programId,
    Number(draft.deload),
    nowMs,
  );
  insertActivities(transaction, programId, sessionId, draft.activities);
}

/** Save one session's draft without replacing newer or finalized workout data. */
export function saveSessionDraft(
  transaction: Db,
  programId: string,
  sessionId: string,
  baseRevision: number,
  draft: SessionDraft,
  renameLineage: boolean,
  nowMs: number,
) {
  validateDraft(draft);
  const current = transaction.getFirstSync<CurrentSession>(
    "SELECT revision, status, end_ms AS endMs, lineage_id AS lineageId FROM sessions WHERE program_id = ? AND id = ?",
    programId,
    sessionId,
  );
  if (!current) throw new Error("Session not found.");
  if (current.revision !== baseRevision)
    throw new Error("The session changed. Reload before saving.");
  const terminal = current.status === "Done" || current.status === "Incomplete";
  const hasNonterminalSets = draft.activities
    .flatMap(supersetRows)
    .flatMap((activity) => [activity, ...activity.alternatives])
    .some((activity) =>
      [...activity.warmupSets, ...activity.mainSets, ...activity.dropSets].some(
        (set) => set.status === "Planned" || set.status === "Ready",
      ),
    );
  const nextName = normalizeSingleLineText(draft.name);
  if (renameLineage) {
    transaction.runSync(
      `UPDATE sessions SET name = ?, revision = revision + 1
       WHERE program_id = ? AND COALESCE(lineage_id, id) = ? AND id <> ?`,
      nextName,
      programId,
      current.lineageId ?? sessionId,
      sessionId,
    );
  }
  transaction.runSync(
    `UPDATE sessions SET name = ?, deload = ?, start_ms = ?, end_ms = ?,
       last_activity_at_ms = ?, revision = revision + 1 WHERE program_id = ? AND id = ?`,
    nextName,
    Number(draft.deload),
    draft.startMs,
    terminal ? (draft.endMs ?? current.endMs ?? nowMs) : draft.endMs,
    nowMs,
    programId,
    sessionId,
  );
  if (!terminal || !hasNonterminalSets) {
    // The draft carries no body loads (see recordBodyLoads), so rewriting the
    // sets would drop them. A set keeps its own while its activity keeps the
    // exercise; the load of a changed exercise is recorded afresh.
    const bodyLoads = transaction.getAllSync<{
      activityId: string;
      setId: string;
      exerciseId: string | null;
      value: number;
      unit: string;
    }>(
      `SELECT w.activity_id AS activityId, w.id AS setId, a.exercise_id AS exerciseId,
         w.body_load_value AS value, w.body_load_unit AS unit
       FROM workout_sets w JOIN activities a ON a.program_id = w.program_id
         AND a.session_id = w.session_id AND a.id = w.activity_id
       WHERE w.program_id = ? AND w.session_id = ? AND w.body_load_value IS NOT NULL`,
      programId,
      sessionId,
    );
    transaction.runSync(
      "DELETE FROM activities WHERE program_id = ? AND session_id = ?",
      programId,
      sessionId,
    );
    insertActivities(transaction, programId, sessionId, draft.activities);
    for (const load of bodyLoads)
      transaction.runSync(
        `UPDATE workout_sets SET body_load_value = ?, body_load_unit = ?
         WHERE program_id = ? AND session_id = ? AND activity_id = ? AND id = ?
           AND status = 'Done' AND EXISTS(SELECT 1 FROM activities a
             WHERE a.program_id = workout_sets.program_id AND a.session_id = workout_sets.session_id
               AND a.id = workout_sets.activity_id AND a.exercise_id IS ?)`,
        load.value,
        load.unit,
        programId,
        sessionId,
        load.activityId,
        load.setId,
        load.exerciseId,
      );
  }
}
