import { useRef } from "react";

import type { variantClasses } from "./Card";
import { confirmAction } from "~/utils/confirm-action";
import Card from "./Card";
import { Text } from "./font-scale-text";
import PressableThemed from "./PressableThemed";

interface Props {
  className?: string;
  onConfirm: () => void;
  accessibilityLabel: string;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** "alert" for rare actions that wipe data; see `confirmAction`. */
  presentation?: "sheet" | "alert";
  children: React.ReactNode;
  cardVariants?: (keyof typeof variantClasses)[];
}

export default function ConfirmButton({
  className,
  onConfirm,
  accessibilityLabel,
  title,
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  presentation,
  children,
  cardVariants,
}: Props) {
  // A quick second tap would queue a second confirmation behind the first.
  const open = useRef(false);
  const close = () => {
    open.current = false;
  };
  return (
    <PressableThemed
      onPress={() => {
        if (open.current) return;
        open.current = true;
        confirmAction({
          title,
          message,
          confirmText,
          cancelText,
          presentation,
          onConfirm: () => {
            close();
            onConfirm();
          },
          onCancel: close,
        });
      }}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
    >
      <Card className={className} variants={cardVariants}>
        <Text maxFontSizeMultiplier={2.5} className="text-destructive text-xl">
          {children}
        </Text>
      </Card>
    </PressableThemed>
  );
}
