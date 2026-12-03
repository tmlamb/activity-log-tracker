/**
 * Migration step 8: assisted exercises.
 *
 * On an assisted exercise, such as a pull-up on an assist machine, the weight
 * of a set is how much help it had. It is stored negative in
 * `workout_sets.weight_value`, so it takes from what the set moved and never
 * adds to it.
 *
 * As in step 7, the presets here are a frozen snapshot of the defaults at
 * this step, added only to a database that already has presets.
 */
const ASSISTED_CHECK = "INTEGER NOT NULL DEFAULT 0 CHECK (assisted IN (0, 1))";

/** Name and muscles; each moves all of the user's body weight. */
const ASSISTED_PRESETS: readonly [string, readonly string[]][] = [
  ["Assisted Pull-up", ["Back", "Biceps"]],
  ["Assisted Dip", ["Chest", "Triceps"]],
];

/** As normalizeExerciseName: no spaces, lower case. */
const normalized = (name: string) => name.replace(/\s+/g, "").toLowerCase();
const NORMALIZED_PRESET_NAME = "lower(replace(name, ' ', ''))";

function presetSql([name, muscles]: (typeof ASSISTED_PRESETS)[number]) {
  const key = normalized(name);
  const id = `preset-assisted-${key}`;
  return `
UPDATE exercise_presets SET assisted = 1, bodyweight_percent = COALESCE(bodyweight_percent, 1)
  WHERE ${NORMALIZED_PRESET_NAME} = '${key}';
UPDATE exercises SET assisted = 1, bodyweight_percent = COALESCE(bodyweight_percent, 1)
  WHERE normalized_name = '${key}' AND deleted = 0;
INSERT INTO exercise_presets (id, name, position, load_kind, bodyweight_percent, assisted)
  SELECT '${id}', '${name}', (SELECT COALESCE(MAX(position), -1) + 1 FROM exercise_presets), 'SINGLE_WEIGHT', 1, 1
  WHERE NOT EXISTS (SELECT 1 FROM exercise_presets WHERE ${NORMALIZED_PRESET_NAME} = '${key}')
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

export const ASSISTED_EXERCISES_MIGRATION = `
ALTER TABLE exercises ADD COLUMN assisted ${ASSISTED_CHECK};
ALTER TABLE exercise_presets ADD COLUMN assisted ${ASSISTED_CHECK};
${ASSISTED_PRESETS.map(presetSql).join("")}
-- Back in name order. Positions are unique, so move them out of the way first.
UPDATE exercise_presets SET position = position + (SELECT COUNT(*) + MAX(position) + 1 FROM exercise_presets);
UPDATE exercise_presets SET position = (
  SELECT COUNT(*) FROM exercise_presets other
  WHERE other.name COLLATE NOCASE < exercise_presets.name COLLATE NOCASE
    OR (other.name COLLATE NOCASE = exercise_presets.name COLLATE NOCASE AND other.id < exercise_presets.id));
`;
