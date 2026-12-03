import type { Db } from "./database/db";
import type { BodyWeightSample, HealthStore } from "~/utils/health-store";
import { transaction } from "./database/db";
import {
  getBodyWeightEnabled,
  listSetsMissingBodyLoad,
  recordBodyLoad,
} from "./repositories/body-loads";

const LBS_PER_KG = 2.2046226218;

/**
 * The measurement that best tells the body weight at `atMs`: the latest one
 * up to then, or else the earliest one after. `samples` are oldest first.
 */
function weightAt(samples: readonly BodyWeightSample[], atMs: number | null) {
  let best = samples[0];
  if (atMs === null) return samples.at(-1);
  for (const sample of samples) {
    if (sample.atMs > atMs) break;
    best = sample;
  }
  return best;
}

/**
 * Record the weight each performed set of a bodyweight exercise moved from
 * the user's body: their weight when the set was performed, from the health
 * store, times the exercise's share of it. Only that product is stored, never
 * the body weight, and from then on insights need no health store.
 *
 * Like the workout sync, this fixes whatever is missing rather than hooking
 * each way a set can be completed, so it also fills in history when an
 * exercise is first marked as bodyweight. Returns how many sets it recorded.
 */
export async function recordBodyLoads(db: Db, store: HealthStore) {
  if (!getBodyWeightEnabled(db)) return 0;
  const sets = listSetsMissingBodyLoad(db);
  if (!sets.length) return 0;
  const samples = await store.readBodyWeights();
  if (!samples.length) return 0;
  transaction(db, () => {
    for (const set of sets) {
      const sample = weightAt(samples, set.atMs);
      if (!sample) continue;
      // In the unit of the set's added weight, so the two add up as shown.
      const unit = set.weightUnit ?? sample.unit;
      const bodyWeight =
        unit === sample.unit
          ? sample.value
          : unit === "kg"
            ? sample.value / LBS_PER_KG
            : sample.value * LBS_PER_KG;
      const value = Math.round(bodyWeight * set.percent * 10) / 10;
      if (value > 0) recordBodyLoad(db, set, { value, unit });
    }
  });
  return sets.length;
}
