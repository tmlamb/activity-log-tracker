import type { PropsWithChildren, ReactNode } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import HealthAccess from "./health-access";

const env = vi.hoisted(() => ({
  available: true,
  connected: false,
  canSave: true,
  weights: [] as unknown[],
  request: vi.fn(),
  readWeights: vi.fn<() => Promise<unknown[]>>(),
  connect: vi.fn(),
  open: vi.fn(),
  alert: vi.fn(),
  report: vi.fn(),
  resume: undefined as ((state: string) => void) | undefined,
}));

vi.mock("react-native", () => ({
  Alert: { alert: env.alert },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      env.resume = listener;
      return { remove: vi.fn() };
    },
  },
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("~/data/actions", () => ({ connectHealth: env.connect }));
vi.mock("~/data/queries", () => ({
  useHealthConnected: () => env.connected,
}));
vi.mock("~/utils/health-store", () => ({
  healthStore: {
    isAvailable: () => env.available,
    canSaveWorkouts: () => env.canSave,
    readBodyWeights: env.readWeights,
    requestAccess: env.request,
    openApp: env.open,
  },
}));
vi.mock("~/utils/posthog", () => ({ captureHealthFailure: env.report }));
vi.mock("./CardRow", () => ({
  DetailCardRow: ({ label, value }: { label: string; value: string }) => (
    <p data-row={label}>{value}</p>
  ),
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
    accessibilityLabel,
    onPress,
    children,
  }: {
    accessibilityLabel: string;
    onPress: () => void;
    children?: ReactNode;
  }) => (
    <button data-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("./Typography", () => ({
  HelperText: ({ children }: PropsWithChildren) => <small>{children}</small>,
  SectionHeading: ({ children }: PropsWithChildren) => <h2>{children}</h2>,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

async function render() {
  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(<HealthAccess />);
    await Promise.resolve();
  });
  if (!renderer) throw new Error("Renderer not created");
  const { root } = renderer;
  return {
    unmount: () => act(() => renderer?.unmount()),
    /** The status rows' values, in order: workouts, then body weight. */
    statuses: () =>
      root
        .findAll((node) => typeof node.props["data-row"] === "string")
        .map((node) =>
          node.children.filter((child) => typeof child === "string").join(""),
        ),
    headings: () =>
      root
        .findAllByType("h2")
        .map((node) =>
          node.children.filter((child) => typeof child === "string").join(""),
        ),
    help: () =>
      root
        .findAllByType("small")
        .flatMap((node) =>
          node.children.filter((child) => typeof child === "string"),
        )
        .join(""),
    press: async (label: string) => {
      await act(async () => {
        (
          root.findByProps({ "data-label": label }).props as {
            onClick: () => void;
          }
        ).onClick();
        await Promise.resolve();
      });
    },
  };
}

describe("Apple Health access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    env.available = true;
    env.connected = false;
    env.canSave = true;
    env.weights = [];
    env.readWeights.mockImplementation(() => Promise.resolve(env.weights));
    env.request.mockResolvedValue(undefined);
    env.open.mockResolvedValue(undefined);
  });

  it("is hidden on a device without a health store", async () => {
    env.available = false;
    const view = await render();
    expect(view.help()).toContain("no Apple Health");
    view.unmount();
  });

  it("asks for access once, then connects", async () => {
    const view = await render();
    expect(view.statuses()).toEqual([]);
    await view.press("Connect Apple Health");
    expect(env.request).toHaveBeenCalledOnce();
    expect(env.connect).toHaveBeenCalledOnce();
    view.unmount();
  });

  it("stays unconnected and says so when Health can't be reached", async () => {
    env.request.mockRejectedValue(new Error("Private HealthKit data: 72.4 kg"));
    const view = await render();
    await view.press("Connect Apple Health");
    expect(env.connect).not.toHaveBeenCalled();
    expect(env.alert).toHaveBeenCalledWith(
      "Apple Health Unavailable",
      expect.any(String),
    );
    expect(env.report).toHaveBeenCalledExactlyOnceWith("connect");
    view.unmount();
  });

  it("excludes body-weight errors from analytics", async () => {
    env.connected = true;
    env.readWeights.mockRejectedValue(
      new Error("Private body mass sample: 72.4 kg", {
        cause: new Error("Private HealthKit sample"),
      }),
    );
    const view = await render();
    expect(env.report).toHaveBeenCalledExactlyOnceWith("access");
    view.unmount();
  });

  it("excludes errors opening Health from analytics", async () => {
    env.connected = true;
    env.open.mockRejectedValue(new Error("Private HealthKit data"));
    const view = await render();
    await view.press("Open Apple Health");
    expect(env.report).toHaveBeenCalledExactlyOnceWith("open");
    view.unmount();
  });

  it("shows what Health allows, with no explanation when all of it is on", async () => {
    env.connected = true;
    env.weights = [{}];
    const view = await render();
    expect(view.statuses()).toEqual(["On", "On"]);
    expect(view.headings()).toEqual([]);
    await view.press("Open Apple Health");
    expect(env.open).toHaveBeenCalledOnce();
    view.unmount();
  });

  it("explains what is off and checks again on returning to the app", async () => {
    env.connected = true;
    env.canSave = false;
    const view = await render();
    expect(view.statuses()).toEqual(["Off", "Not Found"]);
    // A section of what to do for each thing that is off.
    expect(view.headings()).toHaveLength(2);

    env.canSave = true;
    env.weights = [{}];
    await act(async () => {
      env.resume?.("active");
      await Promise.resolve();
    });
    expect(view.statuses()).toEqual(["On", "On"]);
    expect(view.headings()).toEqual([]);
    view.unmount();
  });
});
