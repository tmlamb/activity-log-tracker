import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  recordBodyLoads: vi.fn<() => Promise<number>>(),
  syncWorkouts: vi.fn<() => Promise<void>>(),
  report: vi.fn(),
}));
vi.mock("~/utils/health-store", () => ({
  healthStore: { isAvailable: () => true },
}));
vi.mock("~/utils/posthog", () => ({ captureHealthFailure: env.report }));
vi.mock("./body-load-sync", () => ({ recordBodyLoads: env.recordBodyLoads }));
vi.mock("./health-sync", () => ({ syncHealthWorkouts: env.syncWorkouts }));
vi.mock("./store", () => ({ getDb: () => ({}), refresh: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  env.recordBodyLoads.mockResolvedValue(0);
  env.syncWorkouts.mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

describe("health sync failure reporting", () => {
  it.each(["body weights", "workouts"])(
    "excludes %s errors from analytics and still retries",
    async (source) => {
      const failure = new Error("Private Workout: 72.4 kg at 2026-12-06", {
        cause: new Error("Private HealthKit sample"),
      });
      if (source === "body weights")
        env.recordBodyLoads.mockRejectedValueOnce(failure);
      else env.syncWorkouts.mockRejectedValueOnce(failure);

      const { scheduleHealthSync } = await import("./health-sync-runner");
      scheduleHealthSync();
      await vi.advanceTimersByTimeAsync(1000);
      expect(env.report).toHaveBeenCalledExactlyOnceWith("sync");

      scheduleHealthSync();
      await vi.advanceTimersByTimeAsync(1000);
      expect(env.recordBodyLoads).toHaveBeenCalledTimes(2);
      expect(env.syncWorkouts).toHaveBeenCalledTimes(
        source === "body weights" ? 1 : 2,
      );
      expect(env.report).toHaveBeenCalledOnce();
    },
  );
});
