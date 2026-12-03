/**
 * Migration step 7: bodyweight exercises.
 *
 * An exercise or preset can move a share of the user's body weight
 * (`bodyweight_percent`, a fraction: 1 for a pull-up, 0.65 for a push-up). A
 * set of such an exercise records the weight that share came to when it was
 * performed (`body_load_value`, `body_load_unit`), on top of any added weight
 * in `weight_value`. The body weight itself is never stored.
 *
 * The presets below are a snapshot of the default list at this step. They are
 * frozen here: changing the defaults later must not change what this step did.
 * Existing presets and saved exercises with these names are marked too, and
 * presets a device doesn't have yet are added, then the presets are put back
 * in name order.
 */
const PERCENT_CHECK = (column: string) =>
  `CHECK (${column} IS NULL OR (${column} > 0 AND ${column} <= 1))`;

/** Name, share of body weight, and for a new preset its muscles. */
const BODYWEIGHT_PRESETS: readonly [string, number, readonly string[]][] = [
  ["Pull-up", 1, ["Back", "Biceps"]],
  ["Weighted Pull-up", 1, ["Back"]],
  ["Chin-up", 1, ["Back", "Biceps"]],
  ["Dip", 1, ["Chest", "Triceps"]],
  ["Weighted Dip", 1, ["Chest", "Triceps"]],
  ["Muscle-up", 1, ["Back", "Triceps"]],
  ["Handstand Push-up", 0.95, ["Shoulders", "Triceps"]],
  ["Pistol Squat", 0.9, ["Quads", "Glutes"]],
  ["Bodyweight Squat", 0.85, ["Quads", "Glutes"]],
  ["Bodyweight Lunge", 0.85, ["Quads", "Glutes"]],
  ["Decline Push-up", 0.7, ["Chest", "Shoulders"]],
  ["Push-up", 0.65, ["Chest"]],
  ["Inverted Row", 0.6, ["Back"]],
  ["Knee Push-up", 0.5, ["Chest"]],
  ["Incline Push-up", 0.45, ["Chest"]],
  ["Hanging Leg Raise", 0.35, ["Core"]],
];

/** As normalizeExerciseName: no spaces, lower case. */
const normalized = (name: string) => name.replace(/\s+/g, "").toLowerCase();
const NORMALIZED_PRESET_NAME = "lower(replace(name, ' ', ''))";

function presetSql([
  name,
  percent,
  muscles,
]: (typeof BODYWEIGHT_PRESETS)[number]) {
  const key = normalized(name);
  const id = `preset-bodyweight-${key}`;
  return `
UPDATE exercise_presets SET bodyweight_percent = ${percent}
  WHERE ${NORMALIZED_PRESET_NAME} = '${key}';
UPDATE exercises SET bodyweight_percent = ${percent}
  WHERE normalized_name = '${key}' AND deleted = 0;
INSERT INTO exercise_presets (id, name, position, load_kind, bodyweight_percent)
  SELECT '${id}', '${name}', (SELECT COALESCE(MAX(position), -1) + 1 FROM exercise_presets), 'SINGLE_WEIGHT', ${percent}
  WHERE NOT EXISTS (SELECT 1 FROM exercise_presets WHERE ${NORMALIZED_PRESET_NAME} = '${key}')
    -- A new database has no presets yet and gets the whole default list.
    AND EXISTS (SELECT 1 FROM exercise_presets);
${muscles
  .map(
    (muscle, position) => `
INSERT INTO muscle_labels (name, normalized_name)
  SELECT '${muscle}', '${muscle.toLowerCase()}'
  WHERE NOT EXISTS (SELECT 1 FROM muscle_labels WHERE normalized_name = '${muscle.toLowerCase()}')
    AND EXISTS (SELECT 1 FROM exercise_presets WHERE id = '${id}');
INSERT INTO preset_muscles (preset_id, position, muscle_id)
  SELECT '${id}', ${position}, (SELECT id FROM muscle_labels WHERE normalized_name = '${muscle.toLowerCase()}' ORDER BY id LIMIT 1)
  WHERE EXISTS (SELECT 1 FROM exercise_presets WHERE id = '${id}');`,
  )
  .join("")}`;
}

export const BODYWEIGHT_MIGRATION = `
ALTER TABLE exercises ADD COLUMN bodyweight_percent REAL ${PERCENT_CHECK("bodyweight_percent")};
ALTER TABLE exercise_presets ADD COLUMN bodyweight_percent REAL ${PERCENT_CHECK("bodyweight_percent")};
ALTER TABLE workout_sets ADD COLUMN body_load_value REAL
  CHECK (body_load_value IS NULL OR body_load_value > 0);
ALTER TABLE workout_sets ADD COLUMN body_load_unit TEXT
  CHECK (body_load_unit IS NULL OR body_load_unit IN ('lbs', 'kg'));
${BODYWEIGHT_PRESETS.map(presetSql).join("")}
-- Back in name order. Positions are unique, so move them out of the way first.
UPDATE exercise_presets SET position = position + (SELECT COUNT(*) + MAX(position) + 1 FROM exercise_presets);
UPDATE exercise_presets SET position = (
  SELECT COUNT(*) FROM exercise_presets other
  WHERE other.name COLLATE NOCASE < exercise_presets.name COLLATE NOCASE
    OR (other.name COLLATE NOCASE = exercise_presets.name COLLATE NOCASE AND other.id < exercise_presets.id));
`;
