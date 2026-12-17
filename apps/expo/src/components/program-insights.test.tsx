import type { PropsWithChildren } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

import type { BarChartPoint } from "./BarChart";
import ProgramInsights from "./program-insights";

const env = vi.hoisted(() => ({ points: [] as BarChartPoint[] }));

vi.mock("react-native", () => ({
  ScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("react-native-reanimated", () => ({
  default: {
    View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  },
  FadeIn: { duration: () => undefined },
}));
vi.mock("./BarChart", () => ({
  default: ({ points }: { points: BarChartPoint[] }) => {
    env.points = points;
    return null;
  },
  formatBarChartValue: (value: number) => String(value),
}));
vi.mock("./Card", () => ({
  default: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("./CardRow", () => ({ DetailCardRow: () => null }));
vi.mock("./font-scale-text", () => ({
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock("./PressableThemed", () => ({
  default: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("./Typography", () => ({
  HelperText: ({ children }: PropsWithChildren) => <p>{children}</p>,
}));

const metrics = (sets: number) => ({
  sets,
  reps: sets * 8,
  volumeLbs: sets * 800,
  hardSets: 0,
  easySets: 0,
});

const exercise = (muscles: string[], sets: number) => ({
  muscles,
  ...metrics(sets),
  pending: metrics(0),
  drop: metrics(0),
  dropPending: metrics(0),
  partial: false,
});

describe("program insights", () => {
  it("combines selected muscles once per exercise and resets All to the first muscle", () => {
    let renderer: ReturnType<typeof create>;
    act(() => {
      renderer = create(
        <ProgramInsights
          programName="Strength"
          insights={{
            muscleGroups: ["Chest", "Triceps", "Legs"],
            weeks: [
              {
                week: 1,
                start: new Date(0),
                end: new Date(0),
                muscleGroups: [],
                exerciseTotals: [
                  exercise(["Chest", "Triceps"], 3),
                  exercise(["Triceps"], 2),
                  exercise(["Legs"], 4),
                ],
              },
            ],
          }}
        />,
      );
    });
    const press = (accessibilityLabel: string) =>
      act(() => {
        const { onPress } = renderer.root.findByProps({ accessibilityLabel })
          .props as { onPress: () => void };
        onPress();
      });
    expect(env.points[0]?.value).toBe(2400);
    press("Sets");
    expect(env.points[0]?.value).toBe(3);
    press("Triceps");
    expect(env.points[0]?.value).toBe(5);
    press("All");
    expect(env.points[0]?.value).toBe(9);
    press("Chest");
    expect(env.points[0]?.value).toBe(9);
    press("Triceps");
    expect(env.points[0]?.value).toBe(4);
    press("All");
    press("All");
    expect(env.points[0]?.value).toBe(3);
    press("Chest");
    expect(env.points[0]?.value).toBe(3);
    press("Reps");
    expect(env.points[0]?.value).toBe(24);
    act(() => renderer.unmount());
  });

  it("shows drop sets as muted segments on top of each week's bar", () => {
    act(() => {
      create(
        <ProgramInsights
          programName="Strength"
          insights={{
            muscleGroups: ["Chest"],
            weeks: [
              {
                week: 1,
                start: new Date(0),
                end: new Date(0),
                muscleGroups: [],
                exerciseTotals: [
                  {
                    ...exercise(["Chest"], 5),
                    // 5 completed sets (2 drop), 3 pending (1 drop).
                    pending: metrics(3),
                    drop: metrics(2),
                    dropPending: metrics(1),
                  },
                ],
              },
            ],
          }}
        />,
      );
    });
    const [point] = env.points;
    expect(point?.value).toBe(6400);
    expect(point?.display).toMatchObject({
      type: "bar",
      tone: "primary",
      lines: [{ text: "2400" }],
      pending: { value: 1600, lines: [{ text: "1600" }, { text: "Pending" }] },
      segments: [
        {
          value: 1600,
          tone: "muted",
          lines: [{ text: "1600" }, { text: "Drop" }],
        },
        {
          value: 800,
          tone: "muted",
          outline: "dotted",
          lines: [{ text: "800" }, { text: "Drop" }, { text: "Pending" }],
        },
      ],
    });
    expect(point?.accessibilityLabel).toContain(
      "including drop sets: 1,600 completed and 800 pending pounds moved",
    );
  });
});
