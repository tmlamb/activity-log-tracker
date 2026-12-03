import type { Db } from "../database/db";

/** A session as the health store should hold it. */
export interface SessionWorkout {
  programId: string;
  sessionId: string;
  name: string;
  startMs: number;
  endMs: number;
}

/** A workout this device saved to the health store, and what it held. */
export interface RecordedWorkout {
  programId: string;
  sessionId: string;
  healthId: string;
  startMs: number;
  endMs: number;
}

const SINCE_KEY = "health_workouts_since_ms";

/**
 * When saving sessions to the health store was turned on, or null while it
 * is off. Only sessions that ended since then are saved.
 */
export function getHealthSyncSinceMs(db: Db): number | null {
  const row = db.getFirstSync<{ value: string }>(
    "SELECT value FROM device_settings WHERE key = ?",
    SINCE_KEY,
  );
  const sinceMs = row ? Number(row.value) : NaN;
  return Number.isFinite(sinceMs) ? sinceMs : null;
}

export function setHealthSyncSinceMs(transaction: Db, sinceMs: number | null) {
  if (sinceMs === null)
    transaction.runSync("DELETE FROM device_settings WHERE key = ?", SINCE_KEY);
  else
    transaction.runSync(
      `INSERT INTO device_settings (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      SINCE_KEY,
      String(sinceMs),
    );
}

const PRIMER_KEY = "health_primer_dismissed";

/**
 * Whether the user has yet to be told about the health store: they have
 * neither connected it nor declined the introduction.
 */
export function isHealthPrimerPending(db: Db): boolean {
  return (
    getHealthSyncSinceMs(db) === null &&
    !db.getFirstSync<{ value: string }>(
      "SELECT value FROM device_settings WHERE key = ?",
      PRIMER_KEY,
    )
  );
}

export function dismissHealthPrimer(transaction: Db) {
  transaction.runSync(
    `INSERT INTO device_settings (key, value) VALUES (?, '1')
     ON CONFLICT (key) DO NOTHING`,
    PRIMER_KEY,
  );
}

/**
 * Every session that is a workout: finished or timed out, with a start, a
 * later end, and at least one set performed.
 */
export function listSessionWorkouts(db: Db): SessionWorkout[] {
  return db.getAllSync<SessionWorkout>(
    `SELECT s.program_id AS programId, s.id AS sessionId, s.name,
       s.start_ms AS startMs, s.end_ms AS endMs
     FROM sessions s
     WHERE s.status IN ('Done', 'Incomplete') AND s.end_ms > s.start_ms
       AND EXISTS(SELECT 1 FROM workout_sets w
         WHERE w.program_id = s.program_id AND w.session_id = s.id
           AND w.status = 'Done' AND w.actual_reps > 0)`,
  );
}

export function listRecordedWorkouts(db: Db): RecordedWorkout[] {
  return db.getAllSync<RecordedWorkout>(
    `SELECT program_id AS programId, session_id AS sessionId,
       health_id AS healthId, start_ms AS startMs, end_ms AS endMs
     FROM health_workouts`,
  );
}

export function recordWorkout(db: Db, workout: RecordedWorkout) {
  db.runSync(
    `INSERT INTO health_workouts (program_id, session_id, health_id, start_ms, end_ms)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (program_id, session_id) DO UPDATE SET
       health_id = excluded.health_id, start_ms = excluded.start_ms, end_ms = excluded.end_ms`,
    workout.programId,
    workout.sessionId,
    workout.healthId,
    workout.startMs,
    workout.endMs,
  );
}

export function forgetWorkout(db: Db, programId: string, sessionId: string) {
  db.runSync(
    "DELETE FROM health_workouts WHERE program_id = ? AND session_id = ?",
    programId,
    sessionId,
  );
}
