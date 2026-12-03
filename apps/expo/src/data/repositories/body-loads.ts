import type { Db } from "../database/db";

type Unit = "lbs" | "kg";

/** A performed set of a bodyweight exercise with no body load recorded yet. */
export interface SetMissingBodyLoad {
  programId: string;
  sessionId: string;
  activityId: string;
  setId: string;
  /** The exercise's share of body weight, as a fraction. */
  percent: number;
  /** The unit of the set's added weight, if it has any. */
  weightUnit: Unit | null;
  /** When the set was performed, as nearly as is known. */
  atMs: number | null;
}

const ENABLED_KEY = "health_body_weight";

/** Whether body weight is read from the health store to record body loads. */
export function getBodyWeightEnabled(db: Db): boolean {
  return (
    db.getFirstSync<{ value: string }>(
      "SELECT value FROM device_settings WHERE key = ?",
      ENABLED_KEY,
    )?.value === "1"
  );
}

export function setBodyWeightEnabled(transaction: Db, enabled: boolean) {
  if (enabled)
    transaction.runSync(
      `INSERT INTO device_settings (key, value) VALUES (?, '1')
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      ENABLED_KEY,
    );
  else
    transaction.runSync(
      "DELETE FROM device_settings WHERE key = ?",
      ENABLED_KEY,
    );
}

/**
 * Starts from the few bodyweight exercises, so a long history of other
 * exercises isn't read.
 */
export function listSetsMissingBodyLoad(db: Db): SetMissingBodyLoad[] {
  return db.getAllSync<SetMissingBodyLoad>(
    `SELECT w.program_id AS programId, w.session_id AS sessionId,
       w.activity_id AS activityId, w.id AS setId, e.bodyweight_percent AS percent,
       w.weight_unit AS weightUnit,
       COALESCE(w.end_ms, w.start_ms, s.end_ms, s.start_ms) AS atMs
     FROM exercises e
     JOIN activities a ON a.exercise_id = e.id
     JOIN workout_sets w ON w.program_id = a.program_id AND w.session_id = a.session_id
       AND w.activity_id = a.id
     JOIN sessions s ON s.program_id = a.program_id AND s.id = a.session_id
     WHERE e.bodyweight_percent IS NOT NULL AND w.body_load_value IS NULL
       AND w.status = 'Done' AND w.actual_reps > 0`,
  );
}

/** Record a set's body load unless one was recorded meanwhile. */
export function recordBodyLoad(
  transaction: Db,
  set: Pick<
    SetMissingBodyLoad,
    "programId" | "sessionId" | "activityId" | "setId"
  >,
  load: { value: number; unit: Unit },
) {
  transaction.runSync(
    `UPDATE workout_sets SET body_load_value = ?, body_load_unit = ?
     WHERE program_id = ? AND session_id = ? AND activity_id = ? AND id = ?
       AND body_load_value IS NULL`,
    load.value,
    load.unit,
    set.programId,
    set.sessionId,
    set.activityId,
    set.setId,
  );
}
