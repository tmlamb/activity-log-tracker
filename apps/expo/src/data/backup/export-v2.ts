import type { Db } from "../database/db";
import type { SetKind } from "../repositories/session-detail";
import type { PortableDataV2 } from "./portable-v2";
import { setField } from "../repositories/session-detail";

type Unit = "lbs" | "kg";
type Status = "Planned" | "Ready" | "Done" | "Incomplete";
type LoadKind = "BARBELL" | "WEIGHT_PAIR" | "SINGLE_WEIGHT" | null;

function weight(value: number | null, unit: Unit | null) {
  if (value === null && unit === null) return null;
  if (value === null || unit === null)
    throw new Error("A saved weight is incomplete.");
  return { value, unit };
}

/** Read ordered rows inside a single snapshot; reconstruct only after it closes. */
export function readPortableFactsV2(reader: Db) {
  const programs = reader.getAllSync<{ id: string; name: string }>(
    "SELECT id, name FROM programs ORDER BY position",
  );
  const lineages = reader.getAllSync<{ programId: string; id: string }>(
    "SELECT program_id AS programId, id FROM session_lineages ORDER BY program_id, id",
  );
  const sessions = reader.getAllSync<{
    programId: string;
    id: string;
    lineageId: string | null;
    name: string;
    status: Status;
    deload: number;
    startMs: number | null;
    endMs: number | null;
    lastActivityAtMs: number | null;
  }>(
    "SELECT program_id AS programId, id, lineage_id AS lineageId, name, status, deload, start_ms AS startMs, end_ms AS endMs, last_activity_at_ms AS lastActivityAtMs FROM sessions ORDER BY program_id, position",
  );
  const activities = reader.getAllSync<{
    programId: string;
    sessionId: string;
    id: string;
    parentActivityId: string | null;
    supersetActivityId: string | null;
    exerciseId: string | null;
    reps: number | null;
    loadType: "PERCENT" | "RPE" | null;
    loadValue: number | null;
    restMinutes: number | null;
    dropPercent: number | null;
  }>(
    // Main activities sort before alternatives so parents exist when nesting;
    // superset members follow their leader among the main activities.
    "SELECT program_id AS programId, session_id AS sessionId, id, parent_activity_id AS parentActivityId, superset_activity_id AS supersetActivityId, exercise_id AS exerciseId, reps, load_type AS loadType, load_value AS loadValue, rest_minutes AS restMinutes, drop_percent AS dropPercent FROM activities ORDER BY program_id, session_id, parent_activity_id IS NOT NULL, parent_activity_id, position",
  );
  const sets = reader.getAllSync<{
    programId: string;
    sessionId: string;
    activityId: string;
    id: string;
    kind: SetKind;
    position: number;
    status: Status;
    feedback: "Easy" | "Neutral" | "Hard";
    actualReps: number | null;
    value: number | null;
    unit: Unit | null;
    bodyValue: number | null;
    bodyUnit: Unit | null;
    startMs: number | null;
    endMs: number | null;
  }>(
    "SELECT program_id AS programId, session_id AS sessionId, activity_id AS activityId, id, kind, position, status, feedback, actual_reps AS actualReps, weight_value AS value, weight_unit AS unit, body_load_value AS bodyValue, body_load_unit AS bodyUnit, start_ms AS startMs, end_ms AS endMs FROM workout_sets ORDER BY program_id, session_id, activity_id, kind, position",
  );
  const exercises = reader.getAllSync<{
    id: string;
    name: string;
    loadKind: LoadKind;
    barbellId: string | null;
    maxValue: number | null;
    maxUnit: Unit | null;
    notes: string | null;
    deleted: number;
    bodyweightPercent: number | null;
    assisted: number;
  }>(
    "SELECT id, name, load_kind AS loadKind, barbell_id AS barbellId, one_rep_max_value AS maxValue, one_rep_max_unit AS maxUnit, notes, deleted, bodyweight_percent AS bodyweightPercent, assisted FROM exercises ORDER BY position",
  );
  const presets = reader.getAllSync<{
    id: string;
    name: string;
    loadKind: LoadKind;
    bodyweightPercent: number | null;
    assisted: number;
  }>(
    "SELECT id, name, load_kind AS loadKind, bodyweight_percent AS bodyweightPercent, assisted FROM exercise_presets ORDER BY position",
  );
  const exerciseMuscles = reader.getAllSync<{
    ownerId: string;
    name: string;
  }>(
    "SELECT m.exercise_id AS ownerId, l.name FROM exercise_muscles m JOIN muscle_labels l ON l.id = m.muscle_id ORDER BY m.exercise_id, m.position",
  );
  const presetMuscles = reader.getAllSync<{
    ownerId: string;
    name: string;
  }>(
    "SELECT m.preset_id AS ownerId, l.name FROM preset_muscles m JOIN muscle_labels l ON l.id = m.muscle_id ORDER BY m.preset_id, m.position",
  );
  const muscleGroups = reader.getAllSync<{ name: string }>(
    "SELECT l.name FROM muscle_catalog m JOIN muscle_labels l ON l.id = m.muscle_id ORDER BY m.position",
  );
  const barbells = reader.getAllSync<{
    id: string;
    value: number;
    unit: Unit;
  }>("SELECT id, value, unit FROM barbells ORDER BY position");
  const plates = reader.getAllSync<{
    id: string;
    value: number;
    unit: Unit;
    quantity: number;
  }>("SELECT id, value, unit, quantity FROM plates ORDER BY position");

  return {
    programs,
    lineages,
    sessions,
    activities,
    sets,
    exercises,
    presets,
    exerciseMuscles,
    presetMuscles,
    muscleGroups,
    barbells,
    plates,
  };
}

/** Full reconstruction is reserved for explicit backup. */
export function buildPortableDataV2(
  facts: Awaited<ReturnType<typeof readPortableFactsV2>>,
): PortableDataV2 {
  const {
    programs,
    lineages,
    sessions,
    activities,
    sets,
    exercises,
    presets,
    exerciseMuscles,
    presetMuscles,
    muscleGroups,
    barbells,
    plates,
  } = facts;
  const key = (...parts: string[]) => JSON.stringify(parts);
  const programMap = new Map(
    programs.map((program) => [
      program.id,
      {
        ...program,
        lineages: [] as string[],
        sessions: [] as PortableDataV2["programs"][number]["sessions"],
      },
    ]),
  );
  for (const lineage of lineages) {
    const program = programMap.get(lineage.programId);
    if (!program) throw new Error("A lineage has no owning program.");
    program.lineages.push(lineage.id);
  }
  const sessionMap = new Map<
    string,
    PortableDataV2["programs"][number]["sessions"][number]
  >();
  for (const { programId, deload, ...session } of sessions) {
    const program = programMap.get(programId);
    if (!program) throw new Error("A session has no owning program.");
    const item = { ...session, deload: deload === 1, activities: [] };
    program.sessions.push(item);
    sessionMap.set(key(programId, session.id), item);
  }
  type PortableActivity =
    PortableDataV2["programs"][number]["sessions"][number]["activities"][number];
  type PortableMember = PortableActivity["supersets"][number];
  type PortableAlternative = PortableActivity["alternatives"][number];
  const leaderMap = new Map<string, PortableActivity>();
  const mainMap = new Map<string, PortableMember>();
  const activityMap = new Map<string, PortableAlternative>();
  for (const {
    programId,
    sessionId,
    parentActivityId,
    supersetActivityId,
    loadType,
    loadValue,
    ...activity
  } of activities) {
    const session = sessionMap.get(key(programId, sessionId));
    if (!session) throw new Error("An activity has no owning session.");
    if ((loadType === null) !== (loadValue === null))
      throw new Error("A saved load is incomplete.");
    const item: PortableAlternative = {
      ...activity,
      load:
        loadType !== null && loadValue !== null
          ? { type: loadType, value: loadValue }
          : null,
      warmupSets: [],
      mainSets: [],
      dropSets: [],
    };
    if (parentActivityId === null && supersetActivityId !== null) {
      const leader = leaderMap.get(
        key(programId, sessionId, supersetActivityId),
      );
      if (!leader)
        throw new Error("A superset member has no leading activity.");
      const member: PortableMember = { ...item, alternatives: [] };
      leader.supersets.push(member);
      mainMap.set(key(programId, sessionId, activity.id), member);
      activityMap.set(key(programId, sessionId, activity.id), member);
    } else if (parentActivityId === null) {
      const main: PortableActivity = {
        ...item,
        alternatives: [],
        supersets: [],
      };
      session.activities.push(main);
      leaderMap.set(key(programId, sessionId, activity.id), main);
      mainMap.set(key(programId, sessionId, activity.id), main);
      activityMap.set(key(programId, sessionId, activity.id), main);
    } else {
      const parent = mainMap.get(key(programId, sessionId, parentActivityId));
      if (!parent) throw new Error("An alternative has no owning activity.");
      parent.alternatives.push(item);
      activityMap.set(key(programId, sessionId, activity.id), item);
    }
  }
  for (const {
    programId,
    sessionId,
    activityId,
    kind,
    position: _position,
    value,
    unit,
    bodyValue,
    bodyUnit,
    ...set
  } of sets) {
    const activity = activityMap.get(key(programId, sessionId, activityId));
    if (!activity) throw new Error("A set has no owning activity.");
    activity[setField(kind)].push({
      ...set,
      weight: weight(value, unit),
      bodyLoad: weight(bodyValue, bodyUnit),
    });
  }
  const memberships = (rows: { ownerId: string; name: string }[]) => {
    const map = new Map<string, string[]>();
    for (const row of rows) {
      const labels = map.get(row.ownerId) ?? [];
      labels.push(row.name);
      map.set(row.ownerId, labels);
    }
    return map;
  };
  const exerciseLabels = memberships(exerciseMuscles);
  const presetLabels = memberships(presetMuscles);
  return {
    programs: [...programMap.values()],
    exercises: exercises.map(
      ({ maxValue, maxUnit, deleted, assisted, ...exercise }) => ({
        ...exercise,
        assisted: assisted === 1,
        deleted: deleted === 1,
        oneRepMax: weight(maxValue, maxUnit),
        primaryMuscles: exerciseLabels.get(exercise.id) ?? [],
      }),
    ),
    presets: presets.map(({ assisted, ...preset }) => ({
      ...preset,
      assisted: assisted === 1,
      primaryMuscles: presetLabels.get(preset.id) ?? [],
    })),
    equipment: { barbells, plates },
    muscleGroups: muscleGroups.map(({ name }) => name),
  };
}

/** Convenience for callers already managing their own snapshot lifetime. */
export function readPortableDataV2(reader: Db): PortableDataV2 {
  return buildPortableDataV2(readPortableFactsV2(reader));
}
