import type { Db } from "./database/db";
import type { SessionWorkout } from "./repositories/health-workouts";
import type { HealthStore } from "~/utils/health-store";
import {
  forgetWorkout,
  getHealthSyncSinceMs,
  listRecordedWorkouts,
  listSessionWorkouts,
  recordWorkout,
} from "./repositories/health-workouts";

const keyOf = (workout: { programId: string; sessionId: string }) =>
  `${workout.programId}/${workout.sessionId}`;

/**
 * Make the health store hold one workout for each session that belongs
 * there, and nothing else this device saved.
 *
 * Sessions change in many places: completing, timing out, resetting, editing,
 * deleting, and restoring a backup. Rather than hook each one, this compares
 * the sessions with the workouts recorded as saved and fixes the difference,
 * so it is safe to run after any change and to run again after a failure.
 *
 * A session belongs once it ended after saving was turned on. One already
 * saved stays for as long as it is still a workout, even if saving was turned
 * off and on again later. While saving is off or not allowed nothing changes,
 * including the workouts already saved.
 */
export async function syncHealthWorkouts(
  db: Db,
  store: HealthStore,
  nowMs: number,
) {
  const sinceMs = getHealthSyncSinceMs(db);
  if (sinceMs === null || !store.canSaveWorkouts()) return;
  const recorded = new Map(
    listRecordedWorkouts(db).map((workout) => [keyOf(workout), workout]),
  );
  const wanted = new Map<string, SessionWorkout>();
  for (const session of listSessionWorkouts(db)) {
    const key = keyOf(session);
    if (session.endMs >= sinceMs || recorded.has(key)) wanted.set(key, session);
  }
  for (const [key, workout] of recorded) {
    if (wanted.has(key)) continue;
    await store.deleteWorkout(workout.healthId);
    forgetWorkout(db, workout.programId, workout.sessionId);
  }
  for (const [key, session] of wanted) {
    const saved = recorded.get(key);
    if (saved?.startMs === session.startMs && saved.endMs === session.endMs)
      continue;
    // The sync ID makes a save that is repeated, as after a crash before it
    // was recorded, replace the earlier copy. Versions only need to rise.
    const healthId = await store.saveWorkout({
      syncId: key,
      syncVersion: nowMs,
      name: session.name,
      startMs: session.startMs,
      endMs: session.endMs,
    });
    recordWorkout(db, {
      programId: session.programId,
      sessionId: session.sessionId,
      healthId,
      startMs: session.startMs,
      endMs: session.endMs,
    });
    if (saved && saved.healthId !== healthId)
      await store.deleteWorkout(saved.healthId);
  }
}
