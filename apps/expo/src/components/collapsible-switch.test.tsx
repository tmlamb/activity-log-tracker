import type { PropsWithChildren } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

import { CollapsibleSwitch } from "./collapsible-switch";

vi.mock("react-native", () => ({
  View: ({
    children,
    pointerEvents,
    accessibilityElementsHidden,
  }: PropsWithChildren<{
    pointerEvents?: string;
    accessibilityElementsHidden?: boolean;
  }>) => (
    <div data-pointer={pointerEvents} data-hidden={accessibilityElementsHidden}>
      {children}
    </div>
  ),
}));
vi.mock("./Card", () => ({
  default: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("./CollapsibleSection", () => ({
  CollapsibleSectionBody: ({
    collapsed,
    children,
  }: PropsWithChildren<{ collapsed: boolean }>) => (
    <section data-collapsed={collapsed}>{children}</section>
  ),
}));
vi.mock("./font-scale-text", () => ({
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
vi.mock("./PressableThemed", () => ({
  default: ({
    children,
    onPress,
    accessibilityState,
  }: PropsWithChildren<{
    onPress: () => void;
    accessibilityState: { checked: boolean };
  }>) => (
    <button data-checked={accessibilityState.checked} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("./SwitchThemed", () => ({ default: () => null }));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("collapsible switch", () => {
  it("opens its content while on and keeps closed content mounted but out of reach", () => {
    const change = vi.fn();
    const render = (value: boolean) => (
      <CollapsibleSwitch
        label="More"
        accessibilityLabel="More settings"
        value={value}
        onValueChange={change}
      >
        <p>Details</p>
      </CollapsibleSwitch>
    );
    let renderer: ReturnType<typeof create> | undefined;
    act(() => {
      renderer = create(render(false));
    });
    const root = renderer?.root;
    if (!root) throw new Error("Renderer not created");
    const body = () => root.findByType("section");
    const content = () => root.findByType("p").parent;
    expect(body().props["data-collapsed"]).toBe(true);
    expect(content()?.props).toMatchObject({
      "data-pointer": "none",
      "data-hidden": true,
    });

    act(() =>
      (root.findByType("button").props as { onClick: () => void }).onClick(),
    );
    expect(change).toHaveBeenCalledWith(true);
    act(() => renderer?.update(render(true)));
    expect(body().props["data-collapsed"]).toBe(false);
    expect(content()?.props).toMatchObject({
      "data-pointer": "auto",
      "data-hidden": false,
    });
    expect(root.findByType("button").props["data-checked"]).toBe(true);
    act(() => renderer?.unmount());
  });
});
