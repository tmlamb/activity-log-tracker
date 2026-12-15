import type { PropsWithChildren, ReactNode } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import HealthPrimer from "./health-primer";

const env = vi.hoisted(() => ({
  request: vi.fn(),
  connect: vi.fn(),
  dismiss: vi.fn(),
  report: vi.fn(),
}));

vi.mock("react-native", () => ({
  ScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("~/data/actions", () => ({
  connectHealth: env.connect,
  dismissHealthPrimer: env.dismiss,
}));
vi.mock("~/utils/health-store", () => ({
  healthStore: { requestAccess: env.request },
}));
vi.mock("~/utils/posthog", () => ({ captureHealthFailure: env.report }));
vi.mock("./CardRow", () => ({
  PrimaryCardAction: ({
    label,
    onPress,
  }: {
    label: string;
    onPress: () => void;
  }) => <button data-label={label} onClick={onPress} />,
}));
vi.mock("./font-scale-text", () => ({
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock("./PressableThemed", () => ({
  default: ({
    onPress,
    children,
  }: {
    onPress: () => void;
    children?: ReactNode;
  }) => (
    <button data-label="Not Now" onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("./Typography", () => ({ HelperText: () => null }));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

async function press(label: string) {
  const done = vi.fn();
  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(<HealthPrimer onDone={done} />);
  });
  await act(async () => {
    (
      renderer?.root.findByProps({ "data-label": label }).props as {
        onClick: () => void;
      }
    ).onClick();
    // The request, what follows it, and the finish.
    for (let turn = 0; turn < 4; turn++) await Promise.resolve();
  });
  act(() => renderer?.unmount());
  return done;
}

describe("Apple Health primer", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks for access on Continue, connects, and shows the app", async () => {
    env.request.mockResolvedValue(undefined);
    const done = await press("Continue");
    expect(env.request).toHaveBeenCalledOnce();
    expect(env.connect).toHaveBeenCalledOnce();
    expect(env.dismiss).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledOnce();
  });

  it("shows the app without asking on Not Now, and doesn't return", async () => {
    const done = await press("Not Now");
    expect(env.request).not.toHaveBeenCalled();
    expect(env.dismiss).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it("shows the app unconnected when Health can't be reached", async () => {
    env.request.mockRejectedValue(
      new Error("Private HealthKit data: 72.4 kg", {
        cause: new Error("Private Workout"),
      }),
    );
    const done = await press("Continue");
    expect(env.connect).not.toHaveBeenCalled();
    expect(env.dismiss).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
    expect(env.report).toHaveBeenCalledExactlyOnceWith("connect");
  });
});
