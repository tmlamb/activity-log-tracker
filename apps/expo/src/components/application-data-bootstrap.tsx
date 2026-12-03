import type { PropsWithChildren } from "react";
import { Fragment, useEffect, useState } from "react";
import { AppState, ScrollView } from "react-native";
import * as SplashScreen from "expo-splash-screen";

import type { Db } from "~/data/database/db";
import { cleanupInactiveSessions } from "~/data/actions";
import { scheduleHealthSync } from "~/data/health-sync-runner";
import { openDatabase, optimizeDatabase } from "~/data/open-database";
import { isHealthPrimerPending } from "~/data/repositories/health-workouts";
import { useSelectionHandoff } from "~/data/selection-handoff";
import {
  read,
  refresh,
  setDatabase,
  subscribe,
  useGeneration,
} from "~/data/store";
import { healthStore } from "~/utils/health-store";
import { captureException } from "~/utils/posthog";
import { PrimaryCardAction } from "./CardRow";
import { Text } from "./font-scale-text";
import HealthPrimer from "./health-primer";
import { HelperText } from "./Typography";

const cleanupIntervalMs = 60_000;
let opened = false;

/** Open the database once per app process; returns the failure, if any. */
function ensureDatabase(): unknown {
  if (opened) return undefined;
  try {
    const db = openDatabase();
    setDatabase(db);
    opened = true;
    runOptimize(db);
    cleanupInactiveSessions();
    return undefined;
  } catch (error) {
    captureException(error);
    return error ?? new Error("The workout database could not be opened.");
  }
}

/** Statistics only speed up queries, so a failure doesn't stop the app. */
function runOptimize(db: Db) {
  try {
    optimizeDatabase(db);
  } catch (error) {
    captureException(error);
  }
}

function runCleanup() {
  try {
    cleanupInactiveSessions();
  } catch (error) {
    captureException(error);
  }
}

/** Finish abandoned sessions periodically and refresh clock-based data on resume. */
function useForegroundMaintenance() {
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(interval);
      interval = setInterval(runCleanup, cleanupIntervalMs);
    };
    if (AppState.currentState === "active") start();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        runCleanup();
        refresh();
        start();
      } else clearInterval(interval);
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, []);
}

function OpenDatabase({ children }: PropsWithChildren) {
  const generation = useGeneration();
  useForegroundMaintenance();
  // Any change may add, move or remove a session's workout in the health
  // store. Resuming refreshes, so it also retries after a failure.
  useEffect(() => {
    scheduleHealthSync();
    return subscribe(scheduleHealthSync);
  }, []);
  useEffect(() => {
    useSelectionHandoff.getState().clearOtherGenerations(generation);
  }, [generation]);
  // Before the app is first shown on a device with a health store, introduce
  // it once; the app follows whether or not the user connects it.
  const [primer, setPrimer] = useState(
    () => healthStore.isAvailable() && read(isHealthPrimerPending),
  );
  if (primer) return <HealthPrimer onDone={() => setPrimer(false)} />;
  // Replacing the dataset remounts every screen so no stale form state survives.
  return <Fragment key={generation}>{children}</Fragment>;
}

export function ApplicationDataBootstrap({ children }: PropsWithChildren) {
  const [error, setError] = useState(ensureDatabase);
  useEffect(() => {
    void SplashScreen.hideAsync().catch(captureException);
  }, []);
  if (error === undefined) return <OpenDatabase>{children}</OpenDatabase>;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="grow justify-center gap-5 px-8 py-10"
    >
      <Text className="text-foreground text-center text-2xl font-semibold">
        Workout data needs attention
      </Text>
      <HelperText selectable>
        {error instanceof Error
          ? error.message
          : "The workout database could not be opened."}
      </HelperText>
      <PrimaryCardAction
        label="Try Again"
        accessibilityLabel="Retry opening workout data"
        onPress={() => setError(ensureDatabase())}
      />
    </ScrollView>
  );
}
