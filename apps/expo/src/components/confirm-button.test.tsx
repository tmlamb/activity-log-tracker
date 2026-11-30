import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

import type { confirmAction } from "~/utils/confirm-action";
import ConfirmButton from "./ConfirmButton";

type Options = Parameters<typeof confirmAction>[0];
const env = vi.hoisted(() => ({
  confirm: vi.fn<(options: Options) => void>(),
}));
vi.mock("~/utils/confirm-action", () => ({ confirmAction: env.confirm }));
vi.mock("./Card", () => ({ default: () => null }));
vi.mock("./font-scale-text", () => ({ Text: () => null }));
vi.mock("./PressableThemed", () => ({
  default: ({ onPress }: { onPress: () => void }) => (
    <button onClick={onPress} />
  ),
}));

describe("confirm button", () => {
  it("opens one confirmation at a time", () => {
    const onConfirm = vi.fn();
    let renderer: ReturnType<typeof create> | undefined;
    act(() => {
      renderer = create(
        <ConfirmButton
          title="Delete?"
          message="Sure?"
          confirmText="Delete"
          accessibilityLabel="Delete"
          onConfirm={onConfirm}
        >
          Delete
        </ConfirmButton>,
      );
    });
    const press = () =>
      (
        renderer?.root.findByType("button").props as { onClick: () => void }
      ).onClick();
    press();
    press();
    expect(env.confirm).toHaveBeenCalledOnce();
    expect(env.confirm.mock.calls[0]?.[0]).toMatchObject({
      title: "Delete?",
      message: "Sure?",
      confirmText: "Delete",
    });
    // Cancelling allows asking again; confirming runs once.
    env.confirm.mock.calls[0]?.[0].onCancel?.();
    press();
    expect(env.confirm).toHaveBeenCalledTimes(2);
    env.confirm.mock.calls[1]?.[0].onConfirm();
    expect(onConfirm).toHaveBeenCalledOnce();
    act(() => renderer?.unmount());
  });
});
