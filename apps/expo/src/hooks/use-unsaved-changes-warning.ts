import { useRef } from "react";

import { confirmAction } from "~/utils/confirm-action";
import useReleasablePreventRemove from "./use-releasable-prevent-remove";

/**
 * Warn before discarding unsaved changes. Call `leaveWithoutWarning` after a
 * successful save; from then on `hasLeft()` is true, so save handlers can
 * ignore extra taps while the screen closes instead of saving twice.
 */
export default function useUnsavedChangesWarning(hasUnsavedChanges: boolean) {
  const left = useRef(false);

  const { release } = useReleasablePreventRemove(
    hasUnsavedChanges,
    ({ repeat }) => {
      confirmAction({
        title: "Discard Changes?",
        message: "You have unsaved changes. Discard them and leave this form?",
        confirmText: "Discard Changes",
        cancelText: "Keep Editing",
        onConfirm: repeat,
      });
    },
    {
      // Still here after all: let save handlers run again.
      onRearm: () => {
        left.current = false;
      },
    },
  );

  return {
    leaveWithoutWarning: (navigate: () => void) => {
      left.current = true;
      release();
      navigate();
    },
    hasLeft: () => left.current,
  };
}
