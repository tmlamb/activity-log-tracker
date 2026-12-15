import type { BodyWeightSample, HealthStore } from "~/utils/health-store";
import { healthStore } from "~/utils/health-store";
import { captureHealthFailure } from "~/utils/posthog";
import { recordBodyLoads } from "./body-load-sync";
import { syncHealthWorkouts } from "./health-sync";
import { getDb, refresh } from "./store";

/** Writes come in bursts, as when sets are recorded; sync once they pause. */
const SYNC_DELAY_MS = 1000;

/** How long body weights read from the health store are reused. */
const BODY_WEIGHTS_TTL_MS = 60_000;

let bodyWeights:
  | { atMs: number; samples: Promise<BodyWeightSample[]> }
  | undefined;
/** The health store, reading body weights at most once a minute. */
const store: HealthStore = {
  ...healthStore,
  readBodyWeights: () => {
    if (!bodyWeights || Date.now() - bodyWeights.atMs > BODY_WEIGHTS_TTL_MS)
      bodyWeights = {
        atMs: Date.now(),
        samples: healthStore.readBodyWeights(),
      };
    return bodyWeights.samples;
  },
};

let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let again = false;
let reported = false;

async function run() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    // Insights read the recorded body loads, so show them once they exist.
    // That refresh schedules another run, which finds nothing left to do.
    if ((await recordBodyLoads(getDb(), store)) > 0) refresh();
    await syncHealthWorkouts(getDb(), store, Date.now());
  } catch {
    bodyWeights = undefined;
    // The next change retries, so a failure that persists is reported once.
    if (!reported) captureHealthFailure("sync");
    reported = true;
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleHealthSync();
    }
  }
}

/**
 * Bring the health store up to date shortly, without blocking the caller.
 * Call after anything that may have changed which sessions belong there.
 */
export function scheduleHealthSync() {
  if (!healthStore.isAvailable()) return;
  clearTimeout(timer);
  timer = setTimeout(() => void run(), SYNC_DELAY_MS);
}
