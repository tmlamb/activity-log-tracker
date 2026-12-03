import { useState } from "react";
import { useNativeVariable } from "react-native-css";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Link, Stack, useLocalSearchParams } from "expo-router";

import type { Exercise } from "@activity-log/ui/utils";
import {
  normalizeExerciseName,
  sortRecordsByName,
} from "@activity-log/ui/utils";

import { NavigationCardRow } from "~/components/CardRow";
import { headerIcons, useHeaderButtonProps } from "~/components/header-toolbar";
import { LegendSectionListStyled } from "~/components/Styled";
import { SectionHeading } from "~/components/Typography";
import { useExerciseLibrary } from "~/data/queries";
import useRouter from "~/hooks/use-router";

interface ExerciseListItem {
  name: string;
  exerciseId?: string;
  loadKind?: Exercise["loadKind"];
  primaryMuscles?: string[];
  deleted?: boolean;
  bodyweightPercent?: number;
  assisted?: boolean;
}
interface ExerciseSection {
  key: "used" | "available";
  title: string;
  data: ExerciseListItem[];
}

export default function ExerciseSettingsScreen() {
  const library = useExerciseLibrary();
  return (
    <ExerciseSettingsContent
      availableExercises={library.presets.map(
        ({ name, loadKind, primaryMuscles, bodyweightPercent, assisted }) => ({
          name,
          loadKind: loadKind ?? undefined,
          primaryMuscles,
          bodyweightPercent: bodyweightPercent ?? undefined,
          assisted,
        }),
      )}
      storedExercises={library.saved.map(
        ({ id, name, loadKind, primaryMuscles, deleted }) => ({
          exerciseId: id,
          name,
          loadKind: loadKind ?? undefined,
          primaryMuscles,
          deleted,
        }),
      )}
    />
  );
}

function ExerciseSettingsContent({
  availableExercises,
  storedExercises,
}: {
  availableExercises: ExerciseListItem[];
  storedExercises: ExerciseListItem[];
}) {
  const { parentRoute } = useLocalSearchParams<{ parentRoute?: string }>();
  const router = useRouter();
  const headerButton = useHeaderButtonProps();
  const primaryColor = useNativeVariable("--primary") as string;
  const usedExercises = storedExercises.filter((exercise) => !exercise.deleted);
  const storedExerciseNames = new Set(
    storedExercises.map((exercise) => normalizeExerciseName(exercise.name)),
  );
  const [searchFilter, setSearchFilter] = useState<string>();
  const normalizedSearchFilter = searchFilter
    ? normalizeExerciseName(searchFilter)
    : undefined;

  const filteredUsedExercises = usedExercises.filter((ue) =>
    normalizedSearchFilter
      ? normalizeExerciseName(ue.name).includes(normalizedSearchFilter)
      : true,
  );

  const filteredAvailableExercises = availableExercises.filter((ae) =>
    normalizedSearchFilter
      ? normalizeExerciseName(ae.name).includes(normalizedSearchFilter)
      : true,
  );

  const sortedFilteredUsedExercises = sortRecordsByName([
    ...filteredUsedExercises,
  ]);
  const filteredUnusedExercises = filteredAvailableExercises.filter(
    (ae) => !storedExerciseNames.has(normalizeExerciseName(ae.name)),
  );
  const exerciseSections: ExerciseSection[] = [];

  if (sortedFilteredUsedExercises.length > 0) {
    exerciseSections.push({
      key: "used",
      title: "Your Exercises",
      data: sortedFilteredUsedExercises,
    });
  }
  if (filteredUnusedExercises.length > 0 || exerciseSections.length === 0) {
    exerciseSections.push({
      key: "available",
      title: "Available Exercises",
      data: filteredUnusedExercises,
    });
  }

  const exerciseCount = exerciseSections.reduce(
    (count, section) => count + section.data.length,
    0,
  );

  return (
    <>
      <Stack.Screen
        options={{
          // The Back toolbar button below replaces the native back button.
          ...(parentRoute === "select" && { headerBackVisible: false }),
          headerSearchBarOptions: {
            placeholder: "Search Exercises",
            onChangeText: (event) => {
              setSearchFilter(event.nativeEvent.text);
            },
            onSearchButtonPress: () => {
              setSearchFilter("");
            },
          },
        }}
      />
      {parentRoute === "select" && (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            {...headerButton("foreground")}
            accessibilityLabel="Go back to exercise selection"
            onPress={() => router.back()}
          >
            Back
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={headerIcons.plus}
          tintColor={primaryColor}
          disabled={exerciseCount > 1000}
          accessibilityLabel="Navigate to Create Exercise Form"
          onPress={() => router.push("/(public)/(app)/exercise/form")}
        />
      </Stack.Toolbar>
      {/* Add Exercise button */}
      <LegendSectionListStyled
        className="flex-1"
        contentContainerClassName="px-5"
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        recycleItems={false}
        maintainVisibleContentPosition={false}
        sections={exerciseSections}
        stickySectionHeadersEnabled={false}
        keyExtractor={(item) => item.exerciseId ?? item.name}
        renderSectionHeader={({ section }) => (
          <SectionHeading className="leading-snug">
            {section.title}
          </SectionHeading>
        )}
        renderItem={({ item, index, section }) => (
          <Animated.View entering={FadeIn} exiting={FadeOut}>
            <Link
              href={
                item.exerciseId
                  ? `/(public)/(app)/exercise/form?exerciseId=${encodeURIComponent(item.exerciseId)}`
                  : `/(public)/(app)/exercise/form?name=${encodeURIComponent(item.name)}${item.loadKind ? `&loadKind=${item.loadKind}` : "&unknownLoadKind=1"}${item.primaryMuscles?.length ? `&primaryMuscles=${encodeURIComponent(JSON.stringify(item.primaryMuscles))}` : ""}${item.bodyweightPercent ? `&bodyweightPercent=${item.bodyweightPercent}` : ""}${item.assisted ? "&assisted=1" : ""}`
              }
              asChild
            >
              <NavigationCardRow
                title={item.name}
                cardVariants={["multiline"]}
                stack={{
                  index,
                  size: section.data.length,
                }}
                cardClassName={
                  index === section.data.length - 1 ? "mb-6" : undefined
                }
                titleClassName="shrink pr-0"
                accessibilityLabel={`Navigate to Edit Exercise with name ${item.name}`}
              />
            </Link>
          </Animated.View>
        )}
      />
    </>
  );
}
