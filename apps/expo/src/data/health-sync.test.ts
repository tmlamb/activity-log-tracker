import { describe, expect, it, vi } from "vitest";

import type { HealthStore, HealthWorkout } from "~/utils/health-store";
import { transaction } from "./database/db";
import { createTestDb } from "./database/test-db";
import { syncHealthWorkouts } from "./health-sync";
import { defaultDomainData, replaceDomainData } from "./lifecycle/replace";
import {
  getHealthSyncSinceMs,
  listRecordedWorkouts,
  setHealthSyncSinceMs,
} from "./repositories/health-workouts";

/** Program p: session s ran 1000–2000 with a set done; saving on since 1500. */
function setup() {
  const db = createTestDb(`
    INSERT INTO programs VALUES ('p', 'Program', 0);
    INSERT INTO sessions(program_id, id, name, position, status, deload, start_ms, end_ms)
      VALUES ('p', 's', 'Push', 0, 'Done', 0, 1000, 2000);
    INSERT INTO activities(program_id, session_id, id, position) VALUES ('p', 's', 'a', 0);
    INSERT INTO workout_sets(program_id, session_id, activity_id, id, kind, position, status, feedback, actual_reps)
      VALUES ('p', 's', 'a', 'set', 'Main', 0, 'Done', 'Neutral', 5);`);
  setHealthSyncSinceMs(db, 1500);
  return db;
}

/** A health store that holds workouts by sync ID, as HealthKit replaces them. */
function fakeStore() {
  const workouts = new Map<string, HealthWorkout & { healthId: string }>();
  const access = { allowed: true };
  let saves = 0;
  const saveWorkout = vi.fn((workout: HealthWorkout) => {
    const healthId = `health-${++saves}`;
    workouts.set(workout.syncId, { ...workout, healthId });
    return Promise.resolve(healthId);
  });
  const deleteWorkout = vi.fn((healthId: string) => {
    for (const [syncId, workout] of workouts)
      if (workout.healthId === healthId) workouts.delete(syncId);
    return Promise.resolve();
  });
  const store: HealthStore = {
    isAvailable: () => true,
    openApp: () => Promise.resolve(),
    requestAccess: () => Promise.resolve(),
    canSaveWorkouts: () => access.allowed,
    saveWorkout,
    deleteWorkout,
    readBodyWeights: () => Promise.resolve([]),
  };
  return { ...store, saveWorkout, deleteWorkout, workouts, access };
}

const held = (store: ReturnType<typeof fakeStore>) =>
  [...store.workouts.values()].map(({ name, startMs, endMs }) => ({
    name,
    startMs,
    endMs,
  }));

describe("health workout sync", () => {
  it("saves a finished session once", async () => {
    const db = setup();
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    expect(store.saveWorkout).toHaveBeenCalledWith({
      syncId: "p/s",
      syncVersion: 5000,
      name: "Push",
      startMs: 1000,
      endMs: 2000,
    });
    expect(listRecordedWorkouts(db)).toEqual([
      {
        programId: "p",
        sessionId: "s",
        healthId: "health-1",
        startMs: 1000,
        endMs: 2000,
      },
    ]);
    await syncHealthWorkouts(db, store, 6000);
    expect(store.saveWorkout).toHaveBeenCalledOnce();
    db.raw.close();
  });

  it("skips sessions that are not workouts or ended before saving was on", async () => {
    const db = setup();
    db.raw.exec(`
      INSERT INTO sessions(program_id, id, name, position, status, deload, start_ms, end_ms) VALUES
        ('p', 'early', 'Early', 1, 'Done', 0, 100, 1400),
        ('p', 'running', 'Running', 2, 'Ready', 0, 1600, NULL),
        ('p', 'empty', 'Empty', 3, 'Incomplete', 0, 1600, 1900),
        ('p', 'untimed', 'Untimed', 4, 'Done', 0, NULL, 1900),
        ('p', 'timed-out', 'Timed out', 5, 'Incomplete', 0, 1600, 1900);
      INSERT INTO activities(program_id, session_id, id, position)
        SELECT 'p', id, 'a', 0 FROM sessions WHERE id <> 's';
      INSERT INTO workout_sets(program_id, session_id, activity_id, id, kind, position, status, feedback, actual_reps)
        SELECT 'p', id, 'a', 'set', 'Main', 0, 'Done', 'Neutral', 5 FROM sessions
        WHERE id NOT IN ('s', 'empty');`);
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    expect(held(store).map(({ name }) => name)).toEqual(["Push", "Timed out"]);
    db.raw.close();
  });

  it("replaces the workout when the session's times change", async () => {
    const db = setup();
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    db.raw.exec("UPDATE sessions SET end_ms = 2500");
    await syncHealthWorkouts(db, store, 6000);
    expect(held(store)).toEqual([{ name: "Push", startMs: 1000, endMs: 2500 }]);
    expect(listRecordedWorkouts(db)).toMatchObject([
      { healthId: "health-2", endMs: 2500 },
    ]);
    db.raw.close();
  });

  it("removes the workout of a session that is reset or deleted", async () => {
    const db = setup();
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    db.raw.exec("UPDATE sessions SET status = 'Planned'");
    await syncHealthWorkouts(db, store, 6000);
    expect(held(store)).toEqual([]);
    expect(listRecordedWorkouts(db)).toEqual([]);

    db.raw.exec("UPDATE sessions SET status = 'Done'");
    await syncHealthWorkouts(db, store, 7000);
    db.raw.exec("DELETE FROM programs");
    await syncHealthWorkouts(db, store, 8000);
    expect(held(store)).toEqual([]);
    expect(listRecordedWorkouts(db)).toEqual([]);
    db.raw.close();
  });

  it("keeps the setting and saved workouts through a reset, then removes them", async () => {
    const db = setup();
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    transaction(db, () => replaceDomainData(db, defaultDomainData()));
    expect(getHealthSyncSinceMs(db)).toBe(1500);
    expect(listRecordedWorkouts(db)).toHaveLength(1);
    await syncHealthWorkouts(db, store, 6000);
    expect(held(store)).toEqual([]);
    expect(listRecordedWorkouts(db)).toEqual([]);
    db.raw.close();
  });

  it("changes nothing while saving is off or not allowed", async () => {
    const db = setup();
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    db.raw.exec("DELETE FROM programs");

    setHealthSyncSinceMs(db, null);
    await syncHealthWorkouts(db, store, 6000);
    setHealthSyncSinceMs(db, 9000);
    store.access.allowed = false;
    await syncHealthWorkouts(db, store, 7000);
    expect(held(store)).toHaveLength(1);
    expect(store.deleteWorkout).not.toHaveBeenCalled();
    db.raw.close();
  });

  it("keeps a saved workout when saving is turned off and on again later", async () => {
    const db = setup();
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    setHealthSyncSinceMs(db, null);
    setHealthSyncSinceMs(db, 9000);
    await syncHealthWorkouts(db, store, 10000);
    expect(held(store)).toEqual([{ name: "Push", startMs: 1000, endMs: 2000 }]);
    expect(store.saveWorkout).toHaveBeenCalledOnce();
    db.raw.close();
  });

  it("saves again without duplicating when a save was not recorded", async () => {
    const db = setup();
    const store = fakeStore();
    await syncHealthWorkouts(db, store, 5000);
    // As after a crash between saving the workout and recording it.
    db.raw.exec("DELETE FROM health_workouts");
    await syncHealthWorkouts(db, store, 6000);
    expect(held(store)).toHaveLength(1);
    expect(listRecordedWorkouts(db)).toMatchObject([{ healthId: "health-2" }]);
    db.raw.close();
  });
});
