import { ActionSheetIOS, Alert, Platform } from "react-native";

interface ConfirmActionOptions {
  title: string;
  message?: string;
  /** The button that goes ahead, named for what it does: "Delete Program". */
  confirmText: string;
  cancelText?: string;
  /** Shows the confirming button in the destructive style. */
  destructive?: boolean;
  /**
   * "sheet" (the default) suits a choice about something the person just
   * did, like tapping Delete or leaving a form with changes. "alert" is for
   * rare actions that wipe data and can't be undone, where interrupting is
   * the point.
   */
  presentation?: "sheet" | "alert";
  onConfirm: () => void;
  /** Also called when the prompt is dismissed without choosing. */
  onCancel?: () => void;
}

/**
 * Ask before going ahead with something the person started. On iOS this is
 * an action sheet, as Apple's apps use for an intentional action; unexpected
 * problems are reported with `Alert` directly instead. Android has no action
 * sheet, so it always uses an alert.
 */
export function confirmAction({
  title,
  message,
  confirmText,
  cancelText = "Cancel",
  destructive = true,
  presentation = "sheet",
  onConfirm,
  onCancel,
}: ConfirmActionOptions) {
  if (Platform.OS === "ios" && presentation === "sheet") {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        // The destructive choice goes first, where it is most noticeable.
        options: [confirmText, cancelText],
        destructiveButtonIndex: destructive ? 0 : undefined,
        cancelButtonIndex: 1,
      },
      (index) => {
        if (index === 0) onConfirm();
        else onCancel?.();
      },
    );
    return;
  }
  Alert.alert(
    title,
    message,
    [
      { text: cancelText, style: "cancel", onPress: onCancel },
      {
        text: confirmText,
        style: destructive ? "destructive" : "default",
        onPress: onConfirm,
      },
    ],
    { onDismiss: onCancel },
  );
}
