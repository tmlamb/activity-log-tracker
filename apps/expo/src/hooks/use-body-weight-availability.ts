import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

import { healthStore } from "~/utils/health-store";

/**
 * Whether the user's body weight can be had from the health store, which is
 * what bodyweight exercises count:
 *
 * - `unsupported`: this device has no health store.
 * - `unavailable`: no weight could be read. The app may not have access, or
 *   no weight may be recorded; the health store doesn't say which.
 * - `available`, or `checking` until that is known.
 */
export type BodyWeightAvailability =
  | "unsupported"
  | "checking"
  | "unavailable"
  | "available";

export function useBodyWeightAvailability(): BodyWeightAvailability {
  const supported = healthStore.isAvailable();
  const [readable, setReadable] = useState<boolean | null>(null);
  const check = useCallback(() => {
    if (!supported) return;
    healthStore
      .readBodyWeights()
      .then((weights) => setReadable(weights.length > 0))
      .catch(() => setReadable(false));
  }, [supported]);
  useEffect(() => {
    if (!supported) return;
    check();
    // Access and weight change in the Health app, so look again on return.
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") check();
    });
    return () => subscription.remove();
  }, [check, supported]);
  return !supported
    ? "unsupported"
    : readable === null
      ? "checking"
      : readable
        ? "available"
        : "unavailable";
}
