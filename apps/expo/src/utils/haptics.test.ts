import { beforeEach, describe, expect, it, vi } from "vitest";

import { sessionCompletedHaptic, setCompletedHaptic } from "./haptics";

const native = vi.hoisted(() => ({
  impactAsync: vi.fn<(style: string) => Promise<void>>(),
  notificationAsync: vi.fn<(type: string) => Promise<void>>(),
}));
vi.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Medium: "medium" },
  NotificationFeedbackType: { Success: "success" },
  impactAsync: native.impactAsync,
  notificationAsync: native.notificationAsync,
}));

beforeEach(() => {
  native.impactAsync.mockReset().mockResolvedValue();
  native.notificationAsync.mockReset().mockResolvedValue();
});

describe("haptics", () => {
  it("taps once for a set and plays the success pattern for a session", () => {
    setCompletedHaptic();
    sessionCompletedHaptic();
    expect(native.impactAsync).toHaveBeenCalledExactlyOnceWith("medium");
    expect(native.notificationAsync).toHaveBeenCalledExactlyOnceWith("success");
  });

  // A build made before expo-haptics was added has no native module: every
  // call rejects. Updates sent to those builds must carry on regardless.
  it("ignores a build without the native haptics module", async () => {
    const unavailable = new Error("Haptics.impactAsync is not available");
    native.impactAsync.mockRejectedValue(unavailable);
    native.notificationAsync.mockRejectedValue(unavailable);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      expect(() => {
        setCompletedHaptic();
        sessionCompletedHaptic();
      }).not.toThrow();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});
