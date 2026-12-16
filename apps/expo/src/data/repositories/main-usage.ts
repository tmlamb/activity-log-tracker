import type { Db } from "../database/db";

/** How many recent lineage sessions decide which exercise is planned as main. */
export const MAIN_USAGE_SESSION_COUNT = 5;

/**
 * Count each exercise once per recent finished session in the source lineage
 * if it had a completed set with reps, even if it was later swapped out.
 */
export function getRecentMainUsage(
  reader: Db,
  programId: string,
  sourceSessionId: string,
): Map<string, number> {
  // CROSS JOIN keeps `recent` as the outer loop. Without table statistics,
  // SQLite may otherwise scan every activity in the program and rebuild
  // `recent` for each one, which takes seconds on a long history.
  const rows = reader.getAllSync<{ exerciseId: string; count: number }>(
    `WITH recent AS (
       SELECT s.id FROM sessions s
       JOIN sessions source ON source.program_id = s.program_id AND source.id = ?
       WHERE s.program_id = ? AND COALESCE(s.lineage_id, s.id) = COALESCE(source.lineage_id, source.id)
         AND s.status IN ('Done', 'Incomplete')
       ORDER BY COALESCE(s.start_ms, s.end_ms, 0) DESC, s.position DESC
       LIMIT ?
     )
     SELECT a.exercise_id AS exerciseId, COUNT(DISTINCT a.session_id) AS count
     FROM recent CROSS JOIN activities a
       ON a.program_id = ? AND a.session_id = recent.id
     WHERE a.exercise_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM workout_sets w
       WHERE w.program_id = a.program_id AND w.session_id = a.session_id
         AND w.activity_id = a.id AND w.status = 'Done' AND w.actual_reps > 0
     )
     GROUP BY a.exercise_id`,
    sourceSessionId,
    programId,
    MAIN_USAGE_SESSION_COUNT,
    programId,
  );
  return new Map(rows.map((row) => [row.exerciseId, row.count]));
}
