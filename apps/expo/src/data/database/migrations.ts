import type { Db } from "./db";
import { ACTIVITY_ALTERNATIVES_MIGRATION } from "./activity-alternatives-migration";
import { ACTIVITY_DROP_PERCENT_MIGRATION } from "./activity-drop-percent-migration";
import { ACTIVITY_DROP_SETS_MIGRATION } from "./activity-drop-sets-migration";
import { ACTIVITY_SUPERSETS_MIGRATION } from "./activity-supersets-migration";
import { ASSISTED_EXERCISES_MIGRATION } from "./assisted-exercises-migration";
import { BODYWEIGHT_MIGRATION } from "./bodyweight-migration";
import { HEALTH_WORKOUTS_MIGRATION } from "./health-workouts-migration";
import { SCHEMA } from "./schema";

/**
 * Every schema change, in order. Step N takes a database from version N - 1 to
 * N; the version is stored in `PRAGMA user_version`.
 *
 * Only ever append a step. Never edit or reorder one that has shipped: devices
 * that already ran it will not run it again.
 */
export const MIGRATIONS: readonly string[] = [
  // 1: the initial relational schema.
  SCHEMA,
  // 2: alternative exercises (activities.parent_activity_id).
  ACTIVITY_ALTERNATIVES_MIGRATION,
  // 3: supersets (activities.superset_activity_id).
  ACTIVITY_SUPERSETS_MIGRATION,
  // 4: drop sets (activities.drop_percent, workout_sets.kind 'Drop').
  ACTIVITY_DROP_SETS_MIGRATION,
  // 5: a drop percentage of zero (activities.drop_percent >= 0).
  ACTIVITY_DROP_PERCENT_MIGRATION,
  // 6: saving sessions to Apple Health (device_settings, health_workouts).
  HEALTH_WORKOUTS_MIGRATION,
  // 7: bodyweight exercises (bodyweight_percent, workout_sets.body_load_*).
  BODYWEIGHT_MIGRATION,
  // 8: assisted exercises (exercises.assisted, exercise_presets.assisted).
  ASSISTED_EXERCISES_MIGRATION,
];

/** Every step in order: the current schema, for tests that build databases. */
export const CURRENT_SCHEMA = MIGRATIONS.join("\n");

/**
 * Apply the steps this database hasn't run yet and record the new version.
 * Run inside a transaction so a failed step leaves the database unchanged.
 * Returns the version the database was at before migrating (0 when new).
 */
export function migrateDatabase(
  db: Db,
  migrations: readonly string[] = MIGRATIONS,
) {
  const from =
    db.getFirstSync<{ user_version: number }>("PRAGMA user_version")
      ?.user_version ?? 0;
  if (from > migrations.length)
    throw new Error("This workout database requires a newer app version.");
  for (const step of migrations.slice(from)) db.execSync(step);
  if (from < migrations.length)
    db.execSync(`PRAGMA user_version = ${migrations.length}`);
  return from;
}
