/** A workout to save to the device's health store. */
export interface HealthWorkout {
  /**
   * Identifies the workout across saves: saving again with the same value and
   * a higher `syncVersion` replaces the earlier copy instead of adding one.
   */
  syncId: string;
  syncVersion: number;
  name: string;
  startMs: number;
  endMs: number;
}

/** The user's body weight as measured at a time. */
export interface BodyWeightSample {
  atMs: number;
  value: number;
  unit: "lbs" | "kg";
}

/**
 * The device's health store, as `health-store` provides it: Apple Health on
 * iOS, and none on other platforms.
 */
export interface HealthStore {
  /** Whether this device has a health store at all. */
  isAvailable(): boolean;
  /**
   * Open the health app. It has no link to a page within it: access is under
   * the profile picture, then Apps, and weight is under Body Measurements.
   */
  openApp(): Promise<void>;
  /**
   * Ask to save workouts and read body weight. The system shows its sheet the
   * first time only; after that the user changes access in the Health app.
   */
  requestAccess(): Promise<void>;
  /** Whether saving workouts is currently allowed. */
  canSaveWorkouts(): boolean;
  /** Save `workout` and resolve to the health store's ID for it. */
  saveWorkout(workout: HealthWorkout): Promise<string>;
  /** Remove a workout this app saved. A workout already gone is not an error. */
  deleteWorkout(healthId: string): Promise<void>;
  /**
   * Every body weight measurement the app may read, oldest first. Whether
   * reading is allowed is never revealed: a denied read looks like no data.
   */
  readBodyWeights(): Promise<BodyWeightSample[]>;
}
