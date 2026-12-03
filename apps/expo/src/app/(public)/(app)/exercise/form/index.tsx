import type { Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import Animated, {
  FadeInUp,
  FadeOutUp,
  LinearTransition,
} from "react-native-reanimated";
import { Link, Stack, useLocalSearchParams } from "expo-router";
import { Controller, useForm, useWatch } from "react-hook-form";

import type { Equipment, Exercise } from "@activity-log/ui/utils";
import {
  exerciseNamesMatch,
  normalizeMuscleGroups,
} from "@activity-log/ui/utils";

import type { ExerciseInput } from "~/data/repositories/exercises";
import { Text } from "~/components/font-scale-text";

import "react-native-get-random-values";

import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import _ from "lodash";
import { twMerge } from "tailwind-merge";
import { v4 as uuidv4 } from "uuid";

import { PrimaryCardAction, SelectableCardRow } from "~/components/CardRow";
import { CollapsibleSwitch, SwitchCard } from "~/components/collapsible-switch";
import ConfirmButton from "~/components/ConfirmButton";
import { useHeaderButtonProps } from "~/components/header-toolbar";
import MissingDataRedirect from "~/components/MissingDataRedirect";
import MultilineTextInputThemed from "~/components/MultilineTextInputThemed";
import PressableThemed from "~/components/PressableThemed";
import SegmentedInputThemed from "~/components/SegmentedInputThemed";
import TextInputThemed from "~/components/TextInputThemed";
import { HelperText, SectionHeading } from "~/components/Typography";
import {
  createExercise,
  editExercise,
  restoreExercise,
  setExerciseDeleted,
} from "~/data/actions";
import {
  useEquipment,
  useExerciseLibrary,
  useExerciseUsage,
  useMuscleCatalog,
} from "~/data/queries";
import { useBodyWeightAvailability } from "~/hooks/use-body-weight-availability";
import useRouter from "~/hooks/use-router";
import useUnsavedChangesWarning from "~/hooks/use-unsaved-changes-warning";

const decimalTextToNumber = (text: string) => {
  if (!text || text === ".") return undefined;

  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};

const inferLoadKindFromName = (
  name: string,
): Exercise["loadKind"] | undefined => {
  if (/\bdumbbells?\b/i.test(name)) return "WEIGHT_PAIR";
  if (/\bbarbells?\b/i.test(name)) return "BARBELL";
  return undefined;
};

const isLoadKind = (value?: string): value is Exercise["loadKind"] =>
  value === "BARBELL" || value === "WEIGHT_PAIR" || value === "SINGLE_WEIGHT";

/** A preset's share of body weight from its link, as a fraction. */
const parseBodyweightPercent = (value?: string) => {
  const percent = Number(value);
  return value && percent > 0 && percent <= 1 ? percent : undefined;
};

const parsePresetMuscles = (value?: string) => {
  try {
    const muscles = JSON.parse(value ?? "[]") as unknown;
    return Array.isArray(muscles) ? normalizeMuscleGroups(muscles) : [];
  } catch {
    return [];
  }
};

type EditorExercise = Omit<Exercise, "loadKind"> & {
  loadKind?: Exercise["loadKind"];
  revision?: number;
};

function sqliteExerciseInput(data: Exercise): ExerciseInput {
  return {
    name: data.name,
    loadKind: data.loadKind,
    barbellId: data.loadKind === "BARBELL" ? (data.barbellId ?? null) : null,
    oneRepMax: data.oneRepMax ?? null,
    primaryMuscles: data.primaryMuscles ?? [],
    notes: data.notes?.trim() ? data.notes : null,
    bodyweightPercent: data.bodyweightPercent ?? null,
    assisted: data.assisted ?? false,
  };
}

/**
 * Whether `current` differs from `base` only in what removing equipment or
 * muscle groups takes off an exercise, which this form's links can lead to.
 */
function onlyPruned(base: EditorExercise, current: EditorExercise) {
  return (
    base.name === current.name &&
    base.loadKind === current.loadKind &&
    base.notes === current.notes &&
    base.deleted === current.deleted &&
    base.bodyweightPercent === current.bodyweightPercent &&
    base.assisted === current.assisted &&
    _.isEqual(base.oneRepMax, current.oneRepMax) &&
    (current.barbellId === undefined || current.barbellId === base.barbellId) &&
    (current.primaryMuscles ?? []).every((muscle) =>
      base.primaryMuscles?.includes(muscle),
    )
  );
}

export default function ExerciseFormScreen() {
  const { exerciseId } = useLocalSearchParams<{ exerciseId?: string }>();
  const library = useExerciseLibrary();
  const equipment = useEquipment();
  const muscles = useMuscleCatalog();
  const usedInWorkout = useExerciseUsage(exerciseId);
  const rows: EditorExercise[] = library.saved.map((item) => ({
    exerciseId: item.id,
    name: item.name,
    loadKind: item.loadKind ?? undefined,
    barbellId: item.barbellId ?? undefined,
    oneRepMax: item.oneRepMax ?? undefined,
    primaryMuscles: item.primaryMuscles,
    notes: item.notes ?? undefined,
    deleted: item.deleted,
    bodyweightPercent: item.bodyweightPercent ?? undefined,
    assisted: item.assisted,
    revision: item.revision,
  }));
  const exercise = rows.find((item) => item.exerciseId === exerciseId);
  if (exerciseId && !exercise)
    return <MissingDataRedirect href="/(public)/(app)/exercise/settings" />;
  const revision = exercise?.revision;
  return (
    <ExerciseEditor
      key={exerciseId ?? "new"}
      exercise={exercise}
      exercises={rows}
      equipment={equipment}
      muscleGroups={muscles}
      usedInWorkout={usedInWorkout}
      save={(data) => {
        if (!exercise)
          createExercise(data.exerciseId, sqliteExerciseInput(data));
        else if (revision === undefined)
          throw new Error("The exercise revision is unavailable.");
        else if (exercise.deleted)
          restoreExercise(
            exercise.exerciseId,
            revision,
            sqliteExerciseInput(data),
          );
        else
          editExercise(
            exercise.exerciseId,
            revision,
            sqliteExerciseInput(data),
          );
      }}
      remove={(id) => {
        if (revision === undefined)
          throw new Error("The exercise revision is unavailable.");
        setExerciseDeleted(id, true, revision);
      }}
    />
  );
}

function ExerciseEditor({
  exercise: suppliedExercise,
  exercises,
  equipment,
  muscleGroups,
  usedInWorkout,
  save,
  remove,
}: {
  exercise?: EditorExercise;
  exercises: EditorExercise[];
  equipment: Equipment;
  muscleGroups: string[];
  usedInWorkout: boolean;
  save: (data: Exercise) => void;
  remove: (id: string) => void;
}) {
  const {
    name: presetName,
    loadKind: presetLoadKind,
    primaryMuscles: presetPrimaryMuscles,
    bodyweightPercent: presetBodyweightPercent,
    assisted: presetAssisted,
    unknownLoadKind,
  } = useLocalSearchParams<{
    name?: string;
    loadKind?: string;
    primaryMuscles?: string;
    bodyweightPercent?: string;
    assisted?: string;
    unknownLoadKind?: string;
  }>();
  const router = useRouter();
  const headerButton = useHeaderButtonProps();
  // The form works from the exercise it opened with; saving checks the captured
  // revision, so a change made elsewhere is reported rather than overwritten.
  // Equipment and muscle groups stay live, as this form links to their settings.
  const [exercise] = useState(suppliedExercise);
  const [newId] = useState(() => uuidv4());
  const [actions, setActions] = useState(() => ({
    revision: suppliedExercise?.revision,
    save,
    remove,
  }));
  if (
    exercise &&
    suppliedExercise &&
    suppliedExercise.revision !== actions.revision &&
    onlyPruned(exercise, suppliedExercise)
  )
    setActions({ revision: suppliedExercise.revision, save, remove });
  const heaviestBarbell = _.maxBy(equipment.barbells, "value");
  const defaultLoadKind = exercise
    ? exercise.loadKind
    : unknownLoadKind === "1"
      ? undefined
      : ((isLoadKind(presetLoadKind) ? presetLoadKind : undefined) ??
        inferLoadKindFromName(presetName ?? "") ??
        "SINGLE_WEIGHT");
  const [oneRepMaxInput, setOneRepMaxInput] = useState(
    exercise?.oneRepMax?.value && exercise.oneRepMax.value > 0
      ? String(exercise.oneRepMax.value)
      : "",
  );

  const defaultBodyweightPercent = exercise
    ? exercise.bodyweightPercent
    : parseBodyweightPercent(presetBodyweightPercent);
  // Shown and typed as a percentage; kept as a fraction.
  const [bodyweightInput, setBodyweightInput] = useState(
    defaultBodyweightPercent === undefined
      ? ""
      : String(_.round(defaultBodyweightPercent * 100, 2)),
  );

  // Whether the exercise moves body weight. Off, it has no share of it and
  // can't be assisted; the fields for those are shown only while it is on.
  const [bodyweight, setBodyweight] = useState(
    defaultBodyweightPercent !== undefined,
  );

  const {
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { isDirty },
  } = useForm<Exercise>({
    defaultValues: {
      name: exercise?.name ?? presetName ?? "",
      loadKind: defaultLoadKind,
      barbellId: exercise ? exercise.barbellId : heaviestBarbell?.barbellId,
      oneRepMax: exercise?.oneRepMax ?? undefined,
      primaryMuscles: (
        exercise?.primaryMuscles ?? parsePresetMuscles(presetPrimaryMuscles)
      ).filter((muscleGroup) => muscleGroups.includes(muscleGroup)),
      notes: exercise?.notes ?? undefined,
      bodyweightPercent: defaultBodyweightPercent,
      assisted: exercise
        ? (exercise.assisted ?? false)
        : presetAssisted === "1",
    },
  });
  const bodyWeight = useBodyWeightAvailability();
  const changeBodyweight = (enabled: boolean) => {
    setBodyweight(enabled);
    // Starts at all of it, as for pull-ups and dips.
    setBodyweightInput(enabled ? "100" : "");
    setValue("bodyweightPercent", enabled ? 1 : undefined, {
      shouldDirty: true,
    });
    if (!enabled) setValue("assisted", false, { shouldDirty: true });
  };
  const { leaveWithoutWarning, hasLeft } = useUnsavedChangesWarning(isDirty);
  const selectedLoadKind = useWatch({ control, name: "loadKind" });
  const selectedBarbellId = useWatch({ control, name: "barbellId" });
  const selectedName = useWatch({ control, name: "name" });
  const selectedPrimaryMuscles = useWatch({
    control,
    name: "primaryMuscles",
  });
  const hasManuallySelectedLoadKindRef = useRef(false);
  const nameIsBlank = !selectedName.trim();
  // Only a blank new exercise opens with the keyboard up.
  const [focusNameOnOpen] = useState(() => !exercise && !presetName);

  // A barbell exercise always has a valid barbell, so Save never fails on it:
  // when nothing is selected, or the selected barbell was removed, use the
  // first barbell, or none (no bar weight) when there are no barbells.
  const firstBarbellId = equipment.barbells[0]?.barbellId;
  useEffect(() => {
    if (
      selectedLoadKind !== "BARBELL" ||
      selectedBarbellId === firstBarbellId ||
      equipment.barbells.some(
        (barbell) => barbell.barbellId === selectedBarbellId,
      )
    )
      return;
    // Replacing a removed barbell changes the exercise; filling in a missing
    // one is only a default, so opening and closing the form asks nothing.
    setValue("barbellId", firstBarbellId, {
      shouldDirty: selectedBarbellId !== undefined,
    });
  }, [
    equipment.barbells,
    firstBarbellId,
    selectedBarbellId,
    selectedLoadKind,
    setValue,
  ]);

  useEffect(() => {
    const inferredLoadKind = inferLoadKindFromName(selectedName);
    if (
      exercise ||
      unknownLoadKind === "1" ||
      hasManuallySelectedLoadKindRef.current ||
      !inferredLoadKind ||
      selectedLoadKind === inferredLoadKind
    ) {
      return;
    }

    setValue("loadKind", inferredLoadKind, { shouldDirty: true });
  }, [exercise, selectedLoadKind, selectedName, setValue, unknownLoadKind]);

  useEffect(() => {
    const currentPrimaryMuscles = selectedPrimaryMuscles ?? [];
    const nextPrimaryMuscles = currentPrimaryMuscles.filter((muscleGroup) =>
      muscleGroups.includes(muscleGroup),
    );

    if (nextPrimaryMuscles.length !== currentPrimaryMuscles.length) {
      setValue("primaryMuscles", nextPrimaryMuscles, { shouldDirty: true });
    }
  }, [muscleGroups, selectedPrimaryMuscles, setValue]);

  const hasDuplicateExerciseName = (name: string) =>
    exercises.some(
      (e) =>
        e.exerciseId !== exercise?.exerciseId &&
        !e.deleted &&
        exerciseNamesMatch(e.name, name),
    );
  const onSubmit = (data: Exercise) => {
    if (hasLeft()) return;
    const notes = data.notes?.trim() ? data.notes : undefined;

    if (hasDuplicateExerciseName(data.name)) {
      setError("name", {
        type: "validate",
        message: "Exercise name already exists",
      });
      return;
    }

    try {
      actions.save({
        exerciseId: exercise?.exerciseId ?? newId,
        name: data.name,
        loadKind: data.loadKind,
        barbellId: data.loadKind === "BARBELL" ? data.barbellId : undefined,
        oneRepMax: data.oneRepMax,
        primaryMuscles: data.primaryMuscles,
        notes,
        deleted: exercise?.deleted,
        bodyweightPercent: bodyweight ? data.bodyweightPercent : undefined,
        assisted: bodyweight && data.assisted,
      });
      leaveWithoutWarning(() => router.back());
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "Exercise name already exists"
      ) {
        setError("name", {
          type: "validate",
          message: "Exercise name already exists",
        });
        return;
      }
      Alert.alert(
        "Save Failed",
        error instanceof Error &&
          error.message.startsWith("The exercise changed.")
          ? "This exercise changed while the form was open. Your draft is still here; reopen the form before saving."
          : "The exercise could not be saved. Please try again.",
      );
    }
  };

  const onDelete = () => {
    if (!exercise || hasLeft()) return;
    try {
      actions.remove(exercise.exerciseId);
      leaveWithoutWarning(() => router.back());
    } catch {
      Alert.alert(
        "Delete Failed",
        "The exercise could not be deleted. Please try again.",
      );
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: exercise ? "Edit Exercise" : "Add Exercise",
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          {...headerButton("foreground")}
          onPress={() => router.back()}
        >
          Cancel
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        {!exercise?.deleted && (
          <Stack.Toolbar.Button
            {...headerButton("primary", "bold")}
            accessibilityLabel="Save exercise"
            disabled={nameIsBlank}
            onPress={() => void handleSubmit(onSubmit)()}
          >
            Save
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
      <KeyboardAwareScrollView
        bottomOffset={40}
        className="flex-1"
        contentContainerClassName={twMerge("pt-5 pb-18 gap-10")}
        contentInsetAdjustmentBehavior="automatic"
        mode="layout"
      >
        <View>
          <Controller
            name="name"
            control={control}
            rules={{
              required: "Required",
              validate: (value) =>
                !hasDuplicateExerciseName(value) ||
                "Exercise name already exists",
            }}
            render={({
              field: { ref, onChange, onBlur, value },
              fieldState: { error },
            }) => (
              <MultilineTextInputThemed
                label="Exercise Name"
                innerRef={ref}
                onChangeText={onChange}
                onBlur={onBlur}
                value={value}
                maxLength={50}
                autoFocus={focusNameOnOpen}
                error={error?.message}
                cardVariants={["square"]}
              />
            )}
          />
          {exercise && usedInWorkout && (
            <HelperText placement="formInset" className="pt-2">
              Warning: Modifying the exercise name reflects in existing workouts
              where it&apos;s been used.
            </HelperText>
          )}
        </View>
        <Controller
          name="notes"
          control={control}
          render={({ field: { ref, onChange, onBlur, value } }) => (
            <MultilineTextInputThemed
              label="Notes"
              innerRef={ref}
              onChangeText={onChange}
              onBlur={onBlur}
              value={value}
              cardVariants={["square"]}
            />
          )}
        />
        <Controller
          name="loadKind"
          control={control}
          rules={{ required: "Required" }}
          render={({ field: { onChange, value }, fieldState: { error } }) => (
            <View>
              <SegmentedInputThemed
                label="Equipment"
                value={value}
                error={error?.message}
                accessibilityLabel="Exercise equipment style"
                options={[
                  {
                    label: "Single",
                    value: "SINGLE_WEIGHT",
                    accessibilityLabel: "Exercise uses a single weight",
                  },
                  {
                    label: "Barbell",
                    value: "BARBELL",
                    accessibilityLabel: "Exercise uses a barbell",
                  },
                  {
                    label: "Pair",
                    value: "WEIGHT_PAIR",
                    accessibilityLabel: "Exercise uses a pair of weights",
                  },
                ]}
                onChange={(nextLoadKind) => {
                  hasManuallySelectedLoadKindRef.current = true;
                  onChange(nextLoadKind);
                }}
                cardVariants={["square"]}
              />
              <HelperText placement="formInset" className="pt-2">
                Sets how weight is counted. Pair means one weight per side (e.g.
                dumbbells); Single means one weight (e.g. kettlebells or
                machines).
              </HelperText>
            </View>
          )}
        />
        {selectedLoadKind === "BARBELL" && (
          <Animated.View
            entering={FadeInUp}
            exiting={FadeOutUp}
            layout={LinearTransition}
          >
            <EditableSectionHeading
              title="Barbell Weight"
              href="/(public)/(app)/equipment"
              editAccessibilityLabel="Edit equipment"
            />
            {equipment.barbells.length > 0 ? (
              <Controller
                name="barbellId"
                control={control}
                render={({ field: { onChange, value } }) => (
                  <>
                    {equipment.barbells.map((barbell, index) => (
                      <SelectableCardRow
                        key={barbell.barbellId}
                        title={`${barbell.value}${barbell.unit}`}
                        selected={barbell.barbellId === value}
                        onPress={() => onChange(barbell.barbellId)}
                        accessibilityLabel={`Use ${barbell.value} pound barbell for this exercise`}
                        cardVariants={["square"]}
                        stack={{ index, size: equipment.barbells.length }}
                      />
                    ))}
                  </>
                )}
              />
            ) : (
              <HelperText placement="formInset">
                No barbells in your equipment yet. Use Edit to add one.
              </HelperText>
            )}
          </Animated.View>
        )}
        {/* Remount rather than move when barbells change: that happens as the
            equipment sheet and keyboard close, when a layout transition can
            end out of place (react-native-reanimated#10171, fixed in 4.6). */}
        <Animated.View
          key={equipment.barbells.map(({ barbellId }) => barbellId).join()}
          layout={LinearTransition}
          className="gap-10"
        >
          <CollapsibleSwitch
            label="Body Weight Exercise"
            accessibilityLabel="Body weight exercise"
            accessibilityHint="Counts a share of your body weight in each set"
            value={bodyweight}
            onValueChange={changeBodyweight}
            testID="exercise-bodyweight-toggle"
            cardVariants={["square"]}
            // One stack with the cards it reveals; a card of its own otherwise.
            stack={{ index: 0, size: bodyweight ? 3 : 1 }}
          >
            <View>
              <Controller
                name="assisted"
                control={control}
                render={({ field: { onChange, value = false } }) => (
                  <SwitchCard
                    label="Assisted"
                    accessibilityLabel="Assisted exercise"
                    accessibilityHint="Treats the weight of each set as assistance"
                    value={value}
                    onValueChange={onChange}
                    testID="exercise-assisted-toggle"
                    cardVariants={["square"]}
                    stack={{ index: 1, size: 3 }}
                  />
                )}
              />
              <Controller
                name="bodyweightPercent"
                control={control}
                rules={{
                  // The field stays mounted while the switch is off.
                  validate: (value) =>
                    !bodyweight ||
                    (value !== undefined && value > 0 && value <= 1) ||
                    "Enter 1 to 100",
                }}
                render={({
                  field: { onChange, onBlur },
                  fieldState: { error },
                }) => (
                  <TextInputThemed
                    label="Body Weight (%)"
                    onChangeText={(text) => {
                      const percent = decimalTextToNumber(text);
                      setBodyweightInput(text);
                      onChange(percent ? percent / 100 : undefined);
                    }}
                    onBlur={() => {
                      const percent = decimalTextToNumber(bodyweightInput);
                      setBodyweightInput(percent ? String(percent) : "");
                      onBlur();
                    }}
                    value={bodyweightInput}
                    placeholder="0"
                    maxLength={5}
                    keyboardType="decimal-pad"
                    numeric
                    decimalPlaces={1}
                    error={error?.message}
                    accessibilityLabel="Percent of your body weight this exercise moves"
                    cardVariants={["square"]}
                    stack={{ index: 2, size: 3 }}
                  />
                )}
              />
              <HelperText placement="formInset" className="pt-2">
                The share of your body weight each rep moves. About 100 for
                pull-ups and dips, 65 for push-ups.
                {bodyWeight === "unavailable" && (
                  <>
                    {" "}
                    <Text className="text-warning">
                      Unavailable: To use setup
                    </Text>{" "}
                    <InlineLink
                      accessibilityLabel="Open Apple Health settings"
                      // Over this modal it opens as a sheet, which needs a Done.
                      onPress={() =>
                        router.push({
                          pathname: "/(public)/(app)/health",
                          params: { presented: "modal" },
                        })
                      }
                    >
                      Apple Health
                    </InlineLink>
                  </>
                )}
                {bodyWeight === "unsupported" &&
                  " Not counted on this device, which has no Apple Health."}
              </HelperText>
            </View>
          </CollapsibleSwitch>
          <View>
            <EditableSectionHeading
              title="Primary Muscles"
              href="/(public)/(app)/exercise/muscles"
              editAccessibilityLabel="Edit muscle groups"
            />
            <Controller
              name="primaryMuscles"
              control={control}
              render={({ field: { onChange, value = [] } }) => (
                <>
                  {muscleGroups.map((muscleGroup, index) => {
                    const selected = value.includes(muscleGroup);

                    return (
                      <SelectableCardRow
                        key={muscleGroup}
                        title={muscleGroup}
                        selected={selected}
                        onPress={() =>
                          onChange(
                            selected
                              ? value.filter((item) => item !== muscleGroup)
                              : [...value, muscleGroup],
                          )
                        }
                        accessibilityLabel={`${selected ? "Remove" : "Add"} ${muscleGroup} as a primary muscle`}
                        cardVariants={["square"]}
                        stack={{ index, size: muscleGroups.length }}
                      />
                    );
                  })}
                </>
              )}
            />
          </View>
          <Controller
            name="oneRepMax"
            control={control}
            rules={{ required: false, min: 5 }}
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInputThemed
                label={`One Rep Max (${exercise?.oneRepMax?.unit ?? "lbs"})`}
                onChangeText={(text) => {
                  const numericValue = decimalTextToNumber(text);
                  setOneRepMaxInput(text);
                  onChange(
                    numericValue != null
                      ? {
                          unit:
                            value?.unit ?? exercise?.oneRepMax?.unit ?? "lbs",
                          value: numericValue,
                        }
                      : undefined,
                  );
                }}
                onBlur={() => {
                  const numericValue = decimalTextToNumber(oneRepMaxInput);
                  setOneRepMaxInput(
                    numericValue != null ? String(numericValue) : "",
                  );
                  onBlur();
                }}
                value={oneRepMaxInput}
                placeholder="0"
                maxLength={7}
                keyboardType="decimal-pad"
                numeric
                decimalPlaces={2}
                accessibilityLabel={`One Rep Max in ${exercise?.oneRepMax?.unit === "kg" ? "kilograms" : "pounds"}`}
                cardVariants={["square"]}
              />
            )}
          />
          {exercise?.deleted ? (
            <PrimaryCardAction
              label="Undo Deletion"
              disabled={nameIsBlank}
              onPress={() => void handleSubmit(onSubmit)()}
              accessibilityLabel={`Restore exercise with name ${exercise.name}`}
              cardVariants={["square"]}
            />
          ) : exercise ? (
            <ConfirmButton
              accessibilityLabel={`Delete Exercise with name ${exercise.name}`}
              title="Delete Exercise?"
              message="This will hide the exercise from selection and management. Existing workouts will keep it."
              confirmText="Delete Exercise"
              onConfirm={onDelete}
              cardVariants={["square"]}
            >
              Delete This Exercise
            </ConfirmButton>
          ) : null}
        </Animated.View>
      </KeyboardAwareScrollView>
    </>
  );
}

/** A link within a sentence of helper text. */
function InlineLink({
  accessibilityLabel,
  onPress,
  children,
}: {
  accessibilityLabel: string;
  onPress: () => void;
  children: string;
}) {
  return (
    <Text
      className="text-primary"
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
    >
      {children}
    </Text>
  );
}

/**
 * A form section's heading with a right-aligned Edit button that opens the
 * screen managing the section's options, like the Edit button on a section
 * header in Apple's Health app.
 */
function EditableSectionHeading({
  title,
  href,
  editAccessibilityLabel,
}: {
  title: string;
  href: Href;
  editAccessibilityLabel: string;
}) {
  return (
    <View className="mb-2 ml-5 flex-row items-center justify-between">
      <SectionHeading placement="inline">{title}</SectionHeading>
      <Link href={href} asChild>
        {/* At least 44pt square, though the word is smaller. */}
        <PressableThemed
          className="-my-3 h-11 min-w-11 items-center justify-center px-5"
          accessibilityRole="button"
          accessibilityLabel={editAccessibilityLabel}
        >
          <Text maxFontSizeMultiplier={2.5} className="text-primary text-xl">
            Edit
          </Text>
        </PressableThemed>
      </Link>
    </View>
  );
}
