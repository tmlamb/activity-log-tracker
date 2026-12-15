import Constants from "expo-constants";
import PostHog from "posthog-react-native";

const { posthogApiKey, posthogHost } = Constants.expoConfig?.extra ?? {};
const apiKey = typeof posthogApiKey === "string" ? posthogApiKey.trim() : "";
const host =
  typeof posthogHost === "string" && posthogHost.trim()
    ? posthogHost.trim()
    : "https://us.i.posthog.com";

export const posthog = apiKey
  ? new PostHog(apiKey, {
      host,
      enableSessionReplay: false,
      errorTracking: { autocapture: false },
      before_send: (event) => {
        // Lifecycle capture includes the initial deep link, which can carry
        // workout IDs, names, and loads in its path and query parameters.
        if (event?.event === "Application Opened" && event.properties)
          delete event.properties.url;
        return event;
      },
    })
  : undefined;

export function captureException(error: unknown) {
  posthog?.captureException(error);
}

const healthFailureMessages = {
  connect: "Apple Health connection failed.",
  access: "Apple Health access check failed.",
  sync: "Apple Health synchronization failed.",
  open: "Apple Health could not be opened.",
} as const;

/** Native errors can contain health data in their message, stack, or cause. */
export function captureHealthFailure(
  operation: keyof typeof healthFailureMessages,
) {
  posthog?.captureException(new Error(healthFailureMessages[operation]));
}
