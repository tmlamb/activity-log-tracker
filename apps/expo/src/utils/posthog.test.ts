import type { PostHogOptions } from "posthog-react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  construct: vi.fn<(apiKey: string, options: PostHogOptions) => void>(),
  captureException: vi.fn<(error: unknown) => void>(),
}));

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        posthogApiKey: "test-key",
        posthogHost: "https://analytics.test",
      },
    },
  },
}));
vi.mock("posthog-react-native", () => ({
  default: class {
    constructor(apiKey: string, options: PostHogOptions) {
      env.construct(apiKey, options);
    }
    captureException = env.captureException;
  },
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("analytics privacy", () => {
  it("disables replay and automatic exception/console capture", async () => {
    await import("./posthog");
    expect(env.construct).toHaveBeenCalledWith(
      "test-key",
      expect.objectContaining({
        enableSessionReplay: false,
        errorTracking: { autocapture: false },
      }),
    );
  });

  it("removes the entire launch URL while retaining lifecycle metrics", async () => {
    await import("./posthog");
    const beforeSend = env.construct.mock.calls[0]?.[1].before_send;
    if (typeof beforeSend !== "function")
      throw new Error("Expected an analytics privacy filter");
    const filtered = beforeSend({
      event: "Application Opened",
      properties: {
        url: "activitylog://program/private-program/session/private-session/set?title=Private%20Workout&bodyWeight=72.4&loadValue=8",
        $app_version: "2.4.1",
        $os_name: "iOS",
      },
    });
    expect(filtered).toEqual({
      event: "Application Opened",
      properties: { $app_version: "2.4.1", $os_name: "iOS" },
    });
    expect(beforeSend(null)).toBeNull();
  });

  it("reports only fixed operation-level HealthKit failures", async () => {
    const { captureHealthFailure } = await import("./posthog");
    for (const operation of ["connect", "access", "sync", "open"] as const)
      captureHealthFailure(operation);
    expect(env.captureException).toHaveBeenCalledTimes(4);
    for (const [error] of env.captureException.mock.calls) {
      expect(error).toBeInstanceOf(Error);
      expect(error).toHaveProperty(
        "message",
        expect.stringMatching(/^Apple Health /),
      );
      expect(error).not.toHaveProperty("cause");
      expect(Object.keys(error as Error)).toEqual([]);
    }
  });
});
