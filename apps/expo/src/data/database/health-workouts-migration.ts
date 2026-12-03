/**
 * Migration step 6: saving sessions to Apple Health.
 *
 * Both tables describe this device, not the user's training data, so a backup
 * neither exports nor replaces them.
 *
 * `health_workouts` records which sessions have a workout in the health
 * store. It has no foreign key to `sessions`: a row outlives its session
 * until the workout it points to has been removed too.
 */
export const HEALTH_WORKOUTS_MIGRATION = `
CREATE TABLE device_settings (
  key TEXT PRIMARY KEY CHECK (length(trim(key)) > 0),
  value TEXT NOT NULL
);
CREATE TABLE health_workouts (
  program_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  health_id TEXT NOT NULL CHECK (length(trim(health_id)) > 0),
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  PRIMARY KEY (program_id, session_id)
);
`;
