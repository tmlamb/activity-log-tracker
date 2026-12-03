import type { HealthStore } from "./health-store-types";

export type {
  BodyWeightSample,
  HealthStore,
  HealthWorkout,
} from "./health-store-types";

const unavailable = () =>
  Promise.reject(new Error("This device has no health store."));

/** No health store: only iOS has one (see `health-store.ios.ts`). */
export const healthStore: HealthStore = {
  isAvailable: () => false,
  openApp: unavailable,
  requestAccess: unavailable,
  canSaveWorkouts: () => false,
  saveWorkout: unavailable,
  deleteWorkout: unavailable,
  readBodyWeights: () => Promise.resolve([]),
};
