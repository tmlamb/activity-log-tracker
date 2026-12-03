import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import type { BodyWeightSample, HealthStore } from "~/utils/health-store";
import { recordBodyLoads } from "./body-load-sync";
import { migrateDatabase, MIGRATIONS } from "./database/migrations";
import { createTestDb, nodeDb } from "./database/test-db";
import { calculateDeloadCandidate } from "./domain/deload-candidate";
import { buildExerciseSeriesProjection } from "./domain/exercise-series";
import { buildProgramInsightProjection } from "./domain/program-insights";
import { applyExerciseSelection } from "./domain/session-editor-draft";
import { createDefaultExercises } from "./legacy/exercise-defaults";
import { setBodyWeightEnabled } from "./repositories/body-loads";
import { readDeloadCandidateFacts } from "./repositories/deload-candidate";
import { readExerciseSeriesFacts } from "./repositories/exercise-series";
import { editExercise, getSavedExercise } from "./repositories/exercises";
import { readProgramInsightFacts } from "./repositories/program-insights";
import { getSetExecutionContext } from "./repositories/set-context";

const DAY_MS = 24 * 60 * 60 * 1000;
const jan = (day: number) => new Date(2026, 0, day, 12).getTime();

/** A health store that only answers with body weights. */
function storeWith(samples: BodyWeightSample[]): HealthStore {
  const unused = () => Promise.reject(new Error("unused"));
  return {
    isAvailable: () => true,
    openApp: unused,
    requestAccess: unused,
    canSaveWorkouts: () => false,
    saveWorkout: unused,
    deleteWorkout: unused,
    readBodyWeights: () => Promise.resolve(samples),
  };
}

/**
 * Pull-ups (all of body weight) done on Jan 1 with 10 kg added and on Jan 15
 * unweighted, a set still planned, and push-ups (65%) done on Jan 15.
 */
function setup() {
  const db = createTestDb(`
    INSERT INTO programs VALUES ('p', 'Program', 0);
    INSERT INTO session_lineages VALUES ('p', 'lineage');
    INSERT INTO sessions(program_id,id,lineage_id,name,position,status,deload,start_ms,end_ms)
      VALUES ('p','old','lineage','Pull',0,'Done',0,${jan(1)},${jan(1) + 1000}),
             ('p','new','lineage','Pull',1,'Ready',0,${jan(15)},NULL);
    INSERT INTO muscle_labels(id,name,normalized_name) VALUES (1,'Back','back');
    INSERT INTO exercises(id,name,normalized_name,position,load_kind,bodyweight_percent)
      VALUES ('pull','Pull-up','pull-up',0,'SINGLE_WEIGHT',1),
             ('push','Push-up','push-up',1,'SINGLE_WEIGHT',0.65),
             ('row','Row','row',2,'SINGLE_WEIGHT',NULL);
    INSERT INTO exercise_muscles VALUES ('pull',0,1), ('push',0,1), ('row',0,1);
    INSERT INTO activities(program_id,session_id,id,exercise_id,position,reps,load_type,load_value)
      VALUES ('p','old','a','pull',0,5,'RPE',8), ('p','new','a','pull',0,5,'RPE',8),
             ('p','new','b','push',1,10,'RPE',8), ('p','new','c','row',2,10,'RPE',8);
    INSERT INTO workout_sets(program_id,session_id,activity_id,id,kind,position,status,feedback,actual_reps,weight_value,weight_unit,end_ms)
      VALUES ('p','old','a','m1','Main',0,'Done','Neutral',5,10,'kg',${jan(1)}),
             ('p','new','a','m1','Main',0,'Done','Neutral',5,NULL,NULL,${jan(15)}),
             ('p','new','a','m2','Main',1,'Planned','Neutral',NULL,NULL,NULL,NULL),
             ('p','new','b','m1','Main',0,'Done','Neutral',10,NULL,NULL,${jan(15)}),
             ('p','new','c','m1','Main',0,'Done','Neutral',10,50,'lbs',${jan(15)});`);
  setBodyWeightEnabled(db, true);
  return db;
}

/** 200 lbs until Jan 10, then 190 lbs. */
const samples: BodyWeightSample[] = [
  { atMs: jan(1) - DAY_MS, value: 200, unit: "lbs" },
  { atMs: jan(10), value: 190, unit: "lbs" },
];

const bodyLoads = (db: ReturnType<typeof setup>) =>
  db.raw
    .prepare(
      `SELECT session_id || '/' || activity_id || '/' || id AS id,
         body_load_value AS value, body_load_unit AS unit
       FROM workout_sets ORDER BY session_id DESC, activity_id, id`,
    )
    .all();

describe("body loads", () => {
  it("records what each performed bodyweight set moved, at the weight of its day", async () => {
    const db = setup();
    expect(await recordBodyLoads(db, storeWith(samples))).toBe(3);
    expect(bodyLoads(db)).toEqual([
      // 200 lbs on Jan 1, in the kilograms of the set's added weight.
      { id: "old/a/m1", value: 90.7, unit: "kg" },
      { id: "new/a/m1", value: 190, unit: "lbs" },
      // Not performed yet.
      { id: "new/a/m2", value: null, unit: null },
      { id: "new/b/m1", value: 123.5, unit: "lbs" },
      // Not a bodyweight exercise.
      { id: "new/c/m1", value: null, unit: null },
    ]);
    // Nothing is left to record, so the health store isn't needed again.
    expect(await recordBodyLoads(db, storeWith([]))).toBe(0);
    db.raw.close();
  });

  it("uses the earliest weight for sets from before any was measured", async () => {
    const db = setup();
    await recordBodyLoads(
      db,
      storeWith([{ atMs: jan(20), value: 80, unit: "kg" }]),
    );
    expect(bodyLoads(db).slice(0, 2)).toEqual([
      { id: "old/a/m1", value: 80, unit: "kg" },
      { id: "new/a/m1", value: 80, unit: "kg" },
    ]);
    db.raw.close();
  });

  it("records nothing while turned off or without any weight to read", async () => {
    const db = setup();
    expect(await recordBodyLoads(db, storeWith([]))).toBe(0);
    setBodyWeightEnabled(db, false);
    expect(await recordBodyLoads(db, storeWith(samples))).toBe(0);
    expect(bodyLoads(db).every(({ value }) => value === null)).toBe(true);
    db.raw.close();
  });

  it("rescales recorded loads when the exercise's share changes, and clears them with it", async () => {
    const db = setup();
    await recordBodyLoads(db, storeWith(samples));
    const push = getSavedExercise(db, "push");
    if (!push) throw new Error("Missing exercise");
    editExercise(db, "push", push.revision, {
      ...push,
      bodyweightPercent: 0.5,
    });
    expect(bodyLoads(db)[3]).toEqual({
      id: "new/b/m1",
      value: 95,
      unit: "lbs",
    });
    editExercise(db, "push", push.revision + 1, {
      ...push,
      bodyweightPercent: null,
    });
    expect(bodyLoads(db)[3]).toMatchObject({ value: null, unit: null });
    // Other exercises keep theirs.
    expect(bodyLoads(db)[1]).toMatchObject({ value: 190 });
    expect(() =>
      editExercise(db, "push", push.revision + 2, {
        ...push,
        bodyweightPercent: 1.5,
      }),
    ).toThrow("Body weight share");
    expect(() =>
      editExercise(db, "push", push.revision + 2, {
        ...push,
        bodyweightPercent: null,
        assisted: true,
      }),
    ).toThrow("must be a body weight exercise");
    db.raw.close();
  });

  it("counts body loads in exercise insights, expecting the latest for a planned set", async () => {
    const db = setup();
    await recordBodyLoads(db, storeWith(samples));
    const facts = readExerciseSeriesFacts(db, {
      programId: "p",
      sessionId: "new",
      activityId: "a",
      setId: "m1",
    });
    if (!facts) throw new Error("Missing facts");
    const { series } = buildExerciseSeriesProjection(facts, jan(15));
    const weights = series.map(({ points }) =>
      points
        .filter(({ sessionId }) => !sessionId.startsWith("missing"))
        .map(({ weightLbs }) => Math.round(weightLbs)),
    );
    // Jan 1: 10 kg added to 200 lbs. Jan 15: 190 lbs, done and then planned.
    expect(weights).toEqual([
      [222, 190],
      [0, 190],
    ]);
    db.raw.close();
  });

  it("counts body loads in program insights volume", async () => {
    const db = setup();
    const volume = () => {
      const facts = readProgramInsightFacts(db, "p");
      if (!facts) throw new Error("Missing facts");
      const { weeks } = buildProgramInsightProjection(facts, jan(15));
      return weeks.map(({ muscleGroups }) => ({
        done: Math.round(muscleGroups[0]?.volumeLbs ?? 0),
        pending: Math.round(muscleGroups[0]?.pending.volumeLbs ?? 0),
      }));
    };
    // Before: only added weight counts. 5 × 10 kg, then the row's 10 × 50 lbs.
    expect(volume()).toEqual([
      { done: 110, pending: 0 },
      { done: 0, pending: 0 },
      { done: 500, pending: 0 },
    ]);
    await recordBodyLoads(db, storeWith(samples));
    expect(volume()).toEqual([
      // Plus 5 × 200 lbs.
      { done: 1110, pending: 0 },
      { done: 0, pending: 0 },
      // Plus 5 × 190 and 10 × 123.5 lbs; the planned 5 reps expect 190 lbs.
      { done: 2685, pending: 950 },
    ]);
    db.raw.close();
  });
});

describe("assisted sets", () => {
  /** The Jan 15 pull-up set done with `assist` lbs of help. */
  async function assisted(assist: number, withBodyWeight: boolean) {
    const db = setup();
    db.raw.exec(
      `UPDATE workout_sets SET weight_value = ${-assist}, weight_unit = 'lbs'
       WHERE session_id = 'new' AND activity_id = 'a' AND id = 'm1'`,
    );
    if (withBodyWeight) await recordBodyLoads(db, storeWith(samples));
    const series = readExerciseSeriesFacts(db, {
      programId: "p",
      sessionId: "new",
      activityId: "a",
      setId: "m1",
    });
    const insights = readProgramInsightFacts(db, "p");
    if (!series || !insights) throw new Error("Missing facts");
    const point = buildExerciseSeriesProjection(
      series,
      jan(15),
    ).series[0]?.points.at(-1);
    const week = buildProgramInsightProjection(insights, jan(15)).weeks.at(-1);
    db.raw.close();
    return {
      weightLbs: Math.round(point?.weightLbs ?? NaN),
      setVolumeLbs: Math.round(point?.volumeLbs ?? NaN),
      weekVolumeLbs: Math.round(week?.muscleGroups[0]?.volumeLbs ?? NaN),
    };
  }

  it("take the assistance from the body weight moved", async () => {
    // 190 lbs less 50, for 5 reps; the week also has 10 × 123.5 and 10 × 50.
    expect(await assisted(50, true)).toEqual({
      weightLbs: 140,
      setVolumeLbs: 700,
      weekVolumeLbs: 700 + 1235 + 500,
    });
  });

  it("never count below zero, with more assistance than body weight or none known", async () => {
    expect(await assisted(300, true)).toEqual({
      weightLbs: 0,
      setVolumeLbs: 0,
      weekVolumeLbs: 1235 + 500,
    });
    // Without body loads only the row's 10 × 50 lbs has any weight.
    expect(await assisted(50, false)).toEqual({
      weightLbs: 0,
      setVolumeLbs: 0,
      weekVolumeLbs: 500,
    });
  });
});

describe("bodyweight migration", () => {
  /** A database as the previous app version left it. */
  function previous(seed: string) {
    const db = nodeDb(new DatabaseSync(":memory:"));
    db.raw.exec("PRAGMA foreign_keys = ON");
    migrateDatabase(db, MIGRATIONS.slice(0, 6));
    db.raw.exec(seed);
    migrateDatabase(db);
    return db;
  }

  it("marks existing presets and exercises and adds the missing presets in name order", () => {
    const db = previous(`
      INSERT INTO muscle_labels(id,name,normalized_name) VALUES (1,'Chest','chest');
      INSERT INTO exercise_presets VALUES ('one','Push-up',0,'SINGLE_WEIGHT'),
        ('two','Back Squat',1,'BARBELL'), ('three','pull up',2,'SINGLE_WEIGHT');
      INSERT INTO preset_muscles VALUES ('one',0,1);
      INSERT INTO exercises(id,name,normalized_name,position,load_kind,deleted) VALUES
        ('chin','Chin-Up','chin-up',0,'SINGLE_WEIGHT',0),
        ('bench','Bench','bench',1,'BARBELL',0),
        ('dip','Dip','dip',2,'SINGLE_WEIGHT',1);`);
    const presets = db.raw
      .prepare(
        `SELECT p.name, p.bodyweight_percent AS percent,
           (SELECT group_concat(l.name, '|') FROM preset_muscles m
            JOIN muscle_labels l ON l.id = m.muscle_id WHERE m.preset_id = p.id) AS muscles
         FROM exercise_presets p ORDER BY p.position`,
      )
      .all() as { name: string; percent: number | null; muscles: string }[];
    expect(presets.map(({ name }) => name)).toEqual(
      presets.map(({ name }) => name).sort((a, b) => a.localeCompare(b)),
    );
    const byName = new Map(presets.map((preset) => [preset.name, preset]));
    expect(byName.get("Push-up")).toMatchObject({ percent: 0.65 });
    expect(byName.get("Back Squat")).toMatchObject({ percent: null });
    // An existing preset is matched ignoring case and spaces only.
    expect(byName.get("pull up")).toMatchObject({ percent: null });
    expect(byName.get("Pull-up")).toEqual({
      name: "Pull-up",
      percent: 1,
      muscles: "Back|Biceps",
    });
    expect(byName.get("Inverted Row")).toMatchObject({ percent: 0.6 });
    // Step 8 adds the assisted presets.
    expect(
      db.raw
        .prepare(
          "SELECT name, bodyweight_percent AS percent, assisted FROM exercise_presets WHERE assisted = 1 ORDER BY name",
        )
        .all(),
    ).toEqual([
      { name: "Assisted Dip", percent: 1, assisted: 1 },
      { name: "Assisted Pull-up", percent: 1, assisted: 1 },
    ]);
    expect(
      db.raw
        .prepare(
          "SELECT id, bodyweight_percent AS percent FROM exercises ORDER BY position",
        )
        .all(),
    ).toEqual([
      { id: "chin", percent: 1 },
      { id: "bench", percent: null },
      // A deleted exercise is left alone.
      { id: "dip", percent: null },
    ]);
    expect(db.raw.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    db.raw.close();
  });

  it("gives an existing install the same bodyweight presets as a new one", () => {
    const db = previous(
      "INSERT INTO exercise_presets VALUES ('one','Back Squat',0,'BARBELL');",
    );
    const migrated = db.raw
      .prepare(
        "SELECT name, bodyweight_percent AS percent FROM exercise_presets WHERE bodyweight_percent IS NOT NULL ORDER BY name",
      )
      .all();
    const defaults = createDefaultExercises()
      .filter(({ bodyweightPercent }) => bodyweightPercent !== null)
      .map(({ name, bodyweightPercent }) => ({
        name,
        percent: bodyweightPercent,
      }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    expect(migrated).toEqual(defaults);
    expect(
      db.raw
        .prepare(
          "SELECT name FROM exercise_presets WHERE assisted = 1 ORDER BY name",
        )
        .all(),
    ).toEqual(
      createDefaultExercises()
        .filter(({ assisted }) => assisted)
        .map(({ name }) => ({ name }))
        .sort((a, b) => (a.name < b.name ? -1 : 1)),
    );
    db.raw.close();
  });

  it("adds no presets to a new database, which gets the default list", () => {
    const db = createTestDb();
    expect(
      db.raw.prepare("SELECT COUNT(*) AS count FROM exercise_presets").get(),
    ).toEqual({ count: 0 });
    expect(
      db.raw.prepare("SELECT COUNT(*) AS count FROM muscle_labels").get(),
    ).toEqual({ count: 0 });
    db.raw.close();
  });
});

describe("deload detection with body weight", () => {
  /**
   * Pull-ups (all of body weight) in a lineage: `old` then `current`, each a
   * main set at `old` and `current` reps, with these weights and body loads.
   */
  function deload(sets: {
    old: { reps: number; weight: number | null; body: number | null };
    current: { reps: number; weight: number | null; body: number | null };
    assisted?: boolean;
    loadType?: "RPE" | "PERCENT";
  }) {
    const db = createTestDb(`
      INSERT INTO programs VALUES ('p','P',0);
      INSERT INTO session_lineages VALUES ('p','l');
      INSERT INTO sessions(program_id,id,lineage_id,name,position,status,deload,start_ms)
        VALUES ('p','old','l','Pull',0,'Done',0,100), ('p','current','l','Pull',1,'Done',0,200);
      INSERT INTO exercises(id,name,normalized_name,position,load_kind,bodyweight_percent,assisted,one_rep_max_value,one_rep_max_unit)
        VALUES ('e','Pull-up','pull-up',0,'SINGLE_WEIGHT',1,${Number(sets.assisted ?? false)},NULL,NULL);
      INSERT INTO activities(program_id,session_id,id,exercise_id,position,reps,load_type,load_value)
        VALUES ('p','old','a','e',0,${sets.old.reps},'${sets.loadType ?? "RPE"}',${sets.loadType === "PERCENT" ? 0.75 : 8}),
               ('p','current','a','e',0,${sets.current.reps},'${sets.loadType ?? "RPE"}',${sets.loadType === "PERCENT" ? 0.75 : 8});
      INSERT INTO workout_sets(program_id,session_id,activity_id,id,kind,position,status,feedback,actual_reps,weight_value,weight_unit,body_load_value,body_load_unit)
        VALUES ${(["old", "current"] as const)
          .map((id) => {
            const { reps, weight, body } = sets[id];
            return `('p','${id}','a','m','Main',0,'Done','Neutral',${reps},${weight ?? "NULL"},${weight === null ? "NULL" : "'lbs'"},${body ?? "NULL"},${body === null ? "NULL" : "'lbs'"})`;
          })
          .join(", ")};`);
    const facts = readDeloadCandidateFacts(db, "p", "current");
    db.raw.close();
    if (!facts) throw new Error("Missing facts");
    return calculateDeloadCandidate(facts);
  }

  it("counts the body weight moved, so a lighter bodyweight session is found", () => {
    // 10 × 180 lbs, then 5 × 180 lbs: half the volume.
    expect(
      deload({
        old: { reps: 10, weight: null, body: 180 },
        current: { reps: 5, weight: null, body: 180 },
      }),
    ).toEqual({ candidate: true, partial: false });
    expect(
      deload({
        old: { reps: 10, weight: null, body: 180 },
        current: { reps: 9, weight: null, body: 180 },
      }),
    ).toEqual({ candidate: false, partial: false });
    // Without body loads, as before Health is connected, there is no volume
    // to compare, so nothing is found.
    expect(
      deload({
        old: { reps: 10, weight: null, body: null },
        current: { reps: 5, weight: null, body: null },
      }),
    ).toEqual({ candidate: false, partial: false });
  });

  it("takes assistance off the body weight moved, never below zero", () => {
    // 10 × (180 − 50), then 10 × (180 − 120): less than half.
    expect(
      deload({
        assisted: true,
        old: { reps: 10, weight: -50, body: 180 },
        current: { reps: 10, weight: -120, body: 180 },
      }),
    ).toEqual({ candidate: true, partial: false });
    expect(
      deload({
        assisted: true,
        old: { reps: 10, weight: -50, body: 180 },
        current: { reps: 10, weight: -50, body: 180 },
      }),
    ).toEqual({ candidate: false, partial: false });
    // A percent load on an assisted exercise needs no one rep max.
    expect(
      deload({
        assisted: true,
        loadType: "PERCENT",
        old: { reps: 10, weight: -50, body: 180 },
        current: { reps: 10, weight: -50, body: 180 },
      }),
    ).toEqual({ candidate: false, partial: false });
  });
});

describe("assisted planning", () => {
  it("plans an assisted percent set from the last assistance, not the one rep max", () => {
    const db = createTestDb(`
      INSERT INTO programs VALUES ('p','P',0);
      INSERT INTO session_lineages VALUES ('p','l');
      INSERT INTO sessions(program_id,id,lineage_id,name,position,status,deload,start_ms)
        VALUES ('p','old','l','Pull',0,'Done',0,100), ('p','new','l','Pull',1,'Planned',0,NULL);
      INSERT INTO exercises(id,name,normalized_name,position,load_kind,bodyweight_percent,assisted,one_rep_max_value,one_rep_max_unit)
        VALUES ('e','Assisted Pull-up','assistedpull-up',0,'SINGLE_WEIGHT',1,1,100,'lbs');
      INSERT INTO activities(program_id,session_id,id,exercise_id,position,reps,load_type,load_value)
        VALUES ('p','old','a','e',0,8,'PERCENT',0.75), ('p','new','a','e',0,8,'PERCENT',0.75);
      INSERT INTO workout_sets(program_id,session_id,activity_id,id,kind,position,status,feedback,actual_reps,weight_value,weight_unit,end_ms)
        VALUES ('p','old','a','m','Main',0,'Done','Neutral',8,-40,'lbs',100),
               ('p','new','a','m','Main',0,'Planned','Neutral',NULL,NULL,NULL,NULL);`);
    const target = () =>
      getSetExecutionContext(db, {
        programId: "p",
        sessionId: "new",
        activityId: "a",
        setId: "m",
      })?.targetWeight;
    expect(target()).toEqual({ value: -40, unit: "lbs" });
    // Not assisted: 75% of the one rep max, as before.
    db.raw.exec("UPDATE exercises SET assisted = 0");
    expect(target()).toEqual({ value: 75, unit: "lbs" });
    db.raw.close();
  });

  it("starts a newly selected assisted exercise on an RPE load", () => {
    const row = applyExerciseSelection(
      {
        id: "a",
        exerciseId: null,
        reps: 8,
        loadType: null,
        loadValue: null,
        restMinutes: null,
        dropPercent: null,
        warmupSets: [],
        mainSets: [],
        dropSets: [],
      },
      { id: "e", oneRepMax: { value: 100 }, assisted: true },
    );
    expect(row).toMatchObject({ loadType: "RPE", loadValue: 8 });
  });
});
