import Papa from "papaparse";

import type { Exercise } from "@activity-log/ui/utils";
import {
  normalizeExerciseName,
  normalizeMuscleGroups,
  sortRecordsByName,
} from "@activity-log/ui/utils";

// These are presets that will be available in the app by default.
// bodyweightPercent is the share of the user's body weight an exercise moves,
// for those that move it: about all of it hanging from a bar, about 65% in a
// push-up (Ebben et al. 2011), and by body segment mass otherwise.
// assisted marks exercises whose weight is help, as on an assist machine.
const exerciseData = `name,loadKind,primaryMuscles,bodyweightPercent,assisted
Back Squat,BARBELL,Quads,,
Dumbbell Incline Press,WEIGHT_PAIR,Chest,,
Lying Leg Curl,SINGLE_WEIGHT,Hamstrings,,
Leg Curl,SINGLE_WEIGHT,Hamstrings,,
Pronated Pulldown,SINGLE_WEIGHT,Back,,
Supinated EZ Bar Curl,BARBELL,Biceps,,
Hanging Leg Raise,SINGLE_WEIGHT,Core,35,
Barbell Bench Press,BARBELL,Chest,,
Low To High Cable Fly,WEIGHT_PAIR,Chest,,
Barbell Hip Thrust,BARBELL,Glutes,,
Romanian Deadlift,BARBELL,"Hamstrings|Glutes",,
Chest-supported T-Bar Row,SINGLE_WEIGHT,Back,,
Arnold Press,WEIGHT_PAIR,Shoulders,,
Tricep Press-down,SINGLE_WEIGHT,Triceps,,
Dumbbell Shrug,WEIGHT_PAIR,Traps,,
Hex Bar Shrug,BARBELL,Traps,,
Smith Machine Shrug,BARBELL,Traps,,
Weighted Pull-up,SINGLE_WEIGHT,Back,100,
Humble Row,WEIGHT_PAIR,"Traps|Back|Shoulders",,
Leg Press,SINGLE_WEIGHT,"Quads|Hamstrings|Glutes",,
Standing Calf Raise,SINGLE_WEIGHT,Calves,,
Cable Rope Upright Row,SINGLE_WEIGHT,"Shoulders|Traps",,
Hammer Curl,WEIGHT_PAIR,"Biceps|Forearms",,
Deadlift,BARBELL,"Glutes|Hamstrings|Back",,
Weighted Dip,SINGLE_WEIGHT,"Chest|Triceps",100,
Glute Ham Raise,SINGLE_WEIGHT,"Hamstrings|Glutes",,
Leg Extension,SINGLE_WEIGHT,Quads,,
Cable Pull-over,SINGLE_WEIGHT,Back,,
Dumbbell Lateral Raise,WEIGHT_PAIR,Shoulders,,
EZ Bar Skull Crusher,BARBELL,Triceps,,
Overhead Press,WEIGHT_PAIR,Shoulders,,
Egyptian Lateral Raise,SINGLE_WEIGHT,Shoulders,,
Cable Seated Row,SINGLE_WEIGHT,Back,,
Seated Hip Abduction,SINGLE_WEIGHT,Abductors,,
Incline Dumbbell Curl,WEIGHT_PAIR,Biceps,,
Bicycle Crunch,SINGLE_WEIGHT,Core,,
Push-up,SINGLE_WEIGHT,"Chest",65,
Swiss Ball Leg Curl,SINGLE_WEIGHT,Hamstrings,,
Chin-up,SINGLE_WEIGHT,"Back|Biceps",100,
Ab Wheel Rollout,SINGLE_WEIGHT,Core,,
Low Incline Dumbbell Press,WEIGHT_PAIR,Chest,,
Dumbbell Row,WEIGHT_PAIR,Back,,
Overhead Tricep Extension,SINGLE_WEIGHT,Triceps,,
Single-Leg Leg Press,SINGLE_WEIGHT,"Quads|Glutes",,
Decline Bench Press,BARBELL,Chest,,
Pendlay Row,BARBELL,Back,,
EZ Bar Curl,BARBELL,Biceps,,
Cable Crunch,SINGLE_WEIGHT,Core,,
Lat Pulldown,SINGLE_WEIGHT,Back,,
Rope Face Pull,SINGLE_WEIGHT,"Shoulders",,
Tricep Kickback,SINGLE_WEIGHT,Triceps,,
Dumbbell Lunge,WEIGHT_PAIR,Quads,,
Cable Upright Row,SINGLE_WEIGHT,"Shoulders|Traps",,
Sissy Squat,SINGLE_WEIGHT,Quads,,
Reverse Dumbbell Fly,WEIGHT_PAIR,Shoulders,,
Skull Crusher,WEIGHT_PAIR,Triceps,,
Lateral Band Walk,SINGLE_WEIGHT,"Glutes|Abductors",,
Pull-up,SINGLE_WEIGHT,"Back|Biceps",100,
Dip,SINGLE_WEIGHT,"Chest|Triceps",100,
Muscle-up,SINGLE_WEIGHT,"Back|Triceps",100,
Handstand Push-up,SINGLE_WEIGHT,"Shoulders|Triceps",95,
Pistol Squat,SINGLE_WEIGHT,"Quads|Glutes",90,
Bodyweight Squat,SINGLE_WEIGHT,"Quads|Glutes",85,
Bodyweight Lunge,SINGLE_WEIGHT,"Quads|Glutes",85,
Decline Push-up,SINGLE_WEIGHT,"Chest|Shoulders",70,
Inverted Row,SINGLE_WEIGHT,Back,60,
Knee Push-up,SINGLE_WEIGHT,Chest,50,
Incline Push-up,SINGLE_WEIGHT,Chest,45,
Assisted Pull-up,SINGLE_WEIGHT,"Back|Biceps",100,1
Assisted Dip,SINGLE_WEIGHT,"Chest|Triceps",100,1`;

interface DefaultExerciseRow {
  name: string;
  loadKind: Exercise["loadKind"];
  primaryMuscles: string;
  bodyweightPercent: string;
  assisted: string;
}

export function createDefaultExercises() {
  const results = Papa.parse<DefaultExerciseRow>(exerciseData, {
    header: true,
  });
  const rows = results.data.map(
    ({ primaryMuscles, bodyweightPercent, assisted, ...exercise }) => ({
      ...exercise,
      primaryMuscles: normalizeMuscleGroups(primaryMuscles.split("|")),
      /** A fraction, as stored; null when the exercise moves no body weight. */
      bodyweightPercent: bodyweightPercent
        ? Number(bodyweightPercent) / 100
        : null,
      assisted: assisted === "1",
    }),
  );
  sortRecordsByName(rows);
  return rows;
}

export const createDefaultMuscleGroups = () =>
  Array.from(
    new Set(
      createDefaultExercises().flatMap((exercise) => exercise.primaryMuscles),
    ),
  ).sort((a, b) => a.localeCompare(b));

export interface ExerciseStoreData {
  exercises: Pick<Exercise, "name" | "loadKind" | "primaryMuscles">[];
}

/**
 * The default share of body weight for an exercise name, or null. Data from
 * before bodyweight exercises (a retired store or an older backup) gets it by
 * name, as the database migration marked existing exercises.
 */
export function defaultBodyweightPercent(name: string) {
  return defaultsFor(name)?.bodyweightPercent ?? null;
}

/** Whether an exercise name is assisted by default (see above). */
export function defaultAssisted(name: string) {
  return defaultsFor(name)?.assisted ?? false;
}

function defaultsFor(name: string) {
  defaultsByName ??= new Map(
    createDefaultExercises().map((item) => [
      normalizeExerciseName(item.name),
      item,
    ]),
  );
  return defaultsByName.get(normalizeExerciseName(name));
}
let defaultsByName:
  | Map<string, ReturnType<typeof createDefaultExercises>[number]>
  | undefined;
