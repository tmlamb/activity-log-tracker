import type { PropsWithChildren } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PublicLayout from "../app/(public)/_layout";

const env = vi.hoisted(() => ({
  segments: ["(public)", "(app)"],
  pathname: "/",
  params: {},
  screen: vi.fn<(...args: unknown[]) => Promise<void>>(),
}));

vi.mock("react-native-css", () => ({ useNativeVariable: () => "white" }));
vi.mock("expo-router", () => ({
  useSegments: () => env.segments,
  usePathname: () => env.pathname,
  useGlobalSearchParams: () => env.params,
  Stack: Object.assign(
    ({ children }: PropsWithChildren) => <div>{children}</div>,
    { Screen: () => null },
  ),
}));
vi.mock("~/utils/posthog", () => ({
  posthog: { screen: env.screen },
  captureException: vi.fn(),
}));

beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  env.screen.mockResolvedValue();
  env.params = {
    programId: "private-program",
    sessionId: "private-session",
    title: "Private Workout",
    loadValue: "8",
    bodyWeight: "72.4",
  };
});

describe("screen tracking privacy", () => {
  it.each([
    [[], "/"],
    [["load"], "/load"],
    [
      ["program", "[programId]", "session", "[sessionId]", "set"],
      "/program/[programId]/session/[sessionId]/set",
    ],
  ] as const)(
    "reports only the route template for %j",
    (segments, expected) => {
      env.segments = ["(public)", "(app)", ...segments];
      env.pathname = expected
        .replace("[programId]", "private-program")
        .replace("[sessionId]", "private-session");
      let renderer: ReturnType<typeof create> | undefined;
      act(() => {
        renderer = create(<PublicLayout />);
      });
      expect(env.screen).toHaveBeenCalledExactlyOnceWith(expected);
      act(() => renderer?.unmount());
    },
  );

  it("does not report changes to workout IDs or other route parameters", () => {
    env.segments = ["(public)", "(app)", "program", "[programId]"];
    env.pathname = "/program/private-program";
    let renderer: ReturnType<typeof create> | undefined;
    act(() => {
      renderer = create(<PublicLayout />);
    });
    env.pathname = "/program/another-private-program";
    env.params = {
      programId: "another-private-program",
      title: "Another Workout",
    };
    act(() => renderer?.update(<PublicLayout />));
    expect(env.screen).toHaveBeenCalledExactlyOnceWith("/program/[programId]");
    act(() => renderer?.unmount());
  });
});
