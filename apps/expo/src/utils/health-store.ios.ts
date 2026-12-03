import { Linking } from "react-native";
import {
  AuthorizationStatus,
  authorizationStatusFor,
  deleteObjects,
  getPreferredUnit,
  isHealthDataAvailable,
  queryQuantitySamples,
  requestAuthorization,
  saveWorkoutSample,
  WorkoutActivityType,
  WorkoutTypeIdentifier,
} from "@kingstinct/react-native-healthkit";

import type { HealthStore } from "./health-store-types";

export type {
  BodyWeightSample,
  HealthStore,
  HealthWorkout,
} from "./health-store-types";

const BODY_MASS = "HKQuantityTypeIdentifierBodyMass" as const;

/** Apple Health. An iPad without the Health app reports it unavailable. */
export const healthStore: HealthStore = {
  isAvailable: () => isHealthDataAvailable(),
  // Health permissions aren't in the Settings app's page for this app; the
  // Health app lists them under the profile picture, then Apps.
  openApp: async () => {
    await Linking.openURL("x-apple-health://");
  },
  requestAccess: async () => {
    await requestAuthorization({
      toShare: [WorkoutTypeIdentifier],
      toRead: [BODY_MASS],
    });
  },
  canSaveWorkouts: () =>
    isHealthDataAvailable() &&
    authorizationStatusFor(WorkoutTypeIdentifier) ===
      AuthorizationStatus.sharingAuthorized,
  saveWorkout: async (workout) => {
    // HealthKit has no type for sets, reps or weight, so a session is a
    // strength workout with its times. It carries no energy: the app has no
    // basis for an estimate, and Apple prohibits writing inaccurate data.
    const saved = await saveWorkoutSample(
      WorkoutActivityType.traditionalStrengthTraining,
      [],
      new Date(workout.startMs),
      new Date(workout.endMs),
      undefined,
      {
        HKSyncIdentifier: workout.syncId,
        HKSyncVersion: workout.syncVersion,
        HKExternalUUID: workout.syncId,
        ActivityLogSessionName: workout.name,
      },
    );
    return saved.uuid;
  },
  deleteWorkout: async (healthId) => {
    await deleteObjects(WorkoutTypeIdentifier, { uuid: healthId });
  },
  readBodyWeights: async () => {
    // In the unit the user keeps their weight in; stones read as pounds.
    const unit = (await getPreferredUnit(BODY_MASS)) === "kg" ? "kg" : "lb";
    const samples = await queryQuantitySamples(BODY_MASS, {
      unit,
      limit: 0,
      ascending: true,
    });
    return samples.map((sample) => ({
      atMs: sample.startDate.getTime(),
      value: sample.quantity,
      unit: unit === "kg" ? "kg" : "lbs",
    }));
  },
};
