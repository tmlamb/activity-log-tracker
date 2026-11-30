import * as Haptics from "expo-haptics";

/*
 * Haptics for meaningful completions only, as in Apple's apps: used sparingly
 * so they keep their meaning. They follow the system's haptics setting, and a
 * device without a haptic engine simply does nothing.
 */

// Feedback is a nicety: a failure must never interrupt what the user did.
const ignore = () => undefined;

/** A single tap for finishing a set, which happens many times a workout. */
export function setCompletedHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(ignore);
}

/** The system's success pattern for completing a whole session. */
export function sessionCompletedHaptic() {
  void Haptics.notificationAsync(
    Haptics.NotificationFeedbackType.Success,
  ).catch(ignore);
}
