import type { PropsWithChildren } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

import { captureException } from "~/utils/posthog";
import { ApplicationDataBootstrap } from "./application-data-bootstrap";

const env = vi.hoisted(() => ({
  change: undefined as ((state: string) => void) | undefined,
  failure: undefined as Error | undefined,
  database: { name: "database" },
  optimize: vi.fn(),
  cleanup: vi.fn(),
  refresh: vi.fn(),
  healthSync: vi.fn(),
  health: { available: false, pending: true },
  unsubscribe: vi.fn(),
  subscribe: vi.fn((_listener: () => void) => env.unsubscribe),
}));

vi.mock("react-native", () => ({
  ScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  AppState: {
    currentState: "active",
    addEventListener: (_event: string, listener: (state: string) => void) => {
      env.change = listener;
      return { remove: vi.fn() };
    },
  },
}));
vi.mock("expo-splash-screen", () => ({
  hideAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/utils/posthog", () => ({ captureException: vi.fn() }));
vi.mock("~/data/open-database", () => ({
  openDatabase: () => {
    if (env.failure) throw env.failure;
    return env.database;
  },
  optimizeDatabase: env.optimize,
}));
vi.mock("~/data/actions", () => ({ cleanupInactiveSessions: env.cleanup }));
vi.mock("~/data/health-sync-runner", () => ({
  scheduleHealthSync: env.healthSync,
}));
vi.mock("~/data/store", () => ({
  setDatabase: vi.fn(),
  refresh: env.refresh,
  subscribe: env.subscribe,
  read: () => env.health.pending,
  useGeneration: () => 1,
}));
vi.mock("~/utils/health-store", () => ({
  healthStore: { isAvailable: () => env.health.available },
}));
vi.mock("./health-primer", () => ({
  default: ({ onDone }: { onDone: () => void }) => (
    <button data-label="primer" onClick={onDone} />
  ),
}));
vi.mock("./CardRow", () => ({
  PrimaryCardAction: ({ onPress }: { onPress: () => void }) => (
    <button onClick={onPress}>Try Again</button>
  ),
}));
vi.mock("./font-scale-text", () => ({
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock("./Typography", () => ({
  HelperText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("application data bootstrap", () => {
  it("shows the failure and opens the database on retry", () => {
    env.failure = new Error("Migration failed: disk full");
    let renderer: ReturnType<typeof create> | undefined;
    act(() => {
      renderer = create(
        <ApplicationDataBootstrap>
          <p>Existing screen</p>
        </ApplicationDataBootstrap>,
      );
    });
    expect(JSON.stringify(renderer?.toJSON())).toContain(
      "Migration failed: disk full",
    );

    env.failure = undefined;
    // Statistics are optional: a failed optimize is reported, not shown.
    const optimizeFailure = new Error("database is locked");
    env.optimize.mockImplementationOnce(() => {
      throw optimizeFailure;
    });
    act(() => {
      (
        renderer?.root.findByType("button").props as { onClick: () => void }
      ).onClick();
    });
    expect(JSON.stringify(renderer?.toJSON())).toContain("Existing screen");
    expect(env.optimize).toHaveBeenCalledExactlyOnceWith(env.database);
    expect(captureException).toHaveBeenCalledWith(optimizeFailure);
    expect(env.cleanup).toHaveBeenCalledOnce();

    act(() => env.change?.("background"));
    act(() => env.change?.("active"));
    expect(env.cleanup).toHaveBeenCalledTimes(2);
    expect(env.refresh).toHaveBeenCalledOnce();
    act(() => renderer?.unmount());
  });

  it("introduces Apple Health once before showing the app", () => {
    const render = () => {
      let renderer: ReturnType<typeof create> | undefined;
      act(() => {
        renderer = create(
          <ApplicationDataBootstrap>
            <p>Existing screen</p>
          </ApplicationDataBootstrap>,
        );
      });
      if (!renderer) throw new Error("Renderer not created");
      return renderer;
    };
    env.health.available = true;
    const first = render();
    expect(JSON.stringify(first.toJSON())).not.toContain("Existing screen");
    act(() => {
      (
        first.root.findByProps({ "data-label": "primer" }).props as {
          onClick: () => void;
        }
      ).onClick();
    });
    expect(JSON.stringify(first.toJSON())).toContain("Existing screen");
    act(() => first.unmount());

    // Connected or declined: the app opens directly.
    env.health.pending = false;
    const later = render();
    expect(JSON.stringify(later.toJSON())).toContain("Existing screen");
    act(() => later.unmount());

    // Without a health store there is nothing to introduce.
    env.health.available = false;
    env.health.pending = true;
    const without = render();
    expect(JSON.stringify(without.toJSON())).toContain("Existing screen");
    act(() => without.unmount());
  });
});
