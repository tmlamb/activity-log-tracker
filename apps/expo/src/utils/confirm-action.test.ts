import { beforeEach, describe, expect, it, vi } from "vitest";

import { confirmAction } from "./confirm-action";

interface SheetOptions {
  title: string;
  message?: string;
  options: string[];
  destructiveButtonIndex?: number;
  cancelButtonIndex: number;
}
interface AlertButton {
  text: string;
  style: string;
  onPress?: () => void;
}

const native = vi.hoisted(() => ({
  os: "ios",
  sheet:
    vi.fn<(options: SheetOptions, callback: (index: number) => void) => void>(),
  alert:
    vi.fn<
      (
        title: string,
        message: string | undefined,
        buttons: AlertButton[],
        options: { onDismiss?: () => void },
      ) => void
    >(),
}));
vi.mock("react-native", () => ({
  ActionSheetIOS: { showActionSheetWithOptions: native.sheet },
  Alert: { alert: native.alert },
  Platform: {
    get OS() {
      return native.os;
    },
  },
}));

const onConfirm = vi.fn();
const onCancel = vi.fn();
const ask = (options: Partial<Parameters<typeof confirmAction>[0]> = {}) =>
  confirmAction({
    title: "Delete Program?",
    message: "This will permanently delete this program.",
    confirmText: "Delete Program",
    onConfirm,
    onCancel,
    ...options,
  });

beforeEach(() => {
  vi.clearAllMocks();
  native.os = "ios";
});

describe("confirm action", () => {
  it("asks with an action sheet on iOS, destructive choice first", () => {
    ask();
    expect(native.alert).not.toHaveBeenCalled();
    expect(native.sheet).toHaveBeenCalledOnce();
    expect(native.sheet.mock.calls[0]?.[0]).toEqual({
      title: "Delete Program?",
      message: "This will permanently delete this program.",
      options: ["Delete Program", "Cancel"],
      destructiveButtonIndex: 0,
      cancelButtonIndex: 1,
    });
    native.sheet.mock.calls[0]?.[1](0);
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("cancels from the sheet's cancel button or a dismissal", () => {
    ask({ cancelText: "Keep Editing", destructive: false });
    const [options, choose] = native.sheet.mock.calls[0] ?? [];
    expect(options?.options).toEqual(["Delete Program", "Keep Editing"]);
    expect(options?.destructiveButtonIndex).toBeUndefined();
    choose?.(1);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("interrupts with an alert when asked to, for data-wiping actions", () => {
    ask({ presentation: "alert" });
    expect(native.sheet).not.toHaveBeenCalled();
    const [title, message, buttons, options] = native.alert.mock.calls[0] ?? [];
    expect([title, message]).toEqual([
      "Delete Program?",
      "This will permanently delete this program.",
    ]);
    expect(buttons?.map(({ text, style }) => [text, style])).toEqual([
      ["Cancel", "cancel"],
      ["Delete Program", "destructive"],
    ]);
    buttons?.[1]?.onPress?.();
    expect(onConfirm).toHaveBeenCalledOnce();
    options?.onDismiss?.();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("uses an alert on Android, which has no action sheet", () => {
    native.os = "android";
    ask();
    expect(native.sheet).not.toHaveBeenCalled();
    expect(native.alert).toHaveBeenCalledOnce();
  });
});
