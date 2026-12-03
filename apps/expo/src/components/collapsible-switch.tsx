import type { ReactNode } from "react";
import { View } from "react-native";

import type { variantClasses } from "./Card";
import Card from "./Card";
import { CollapsibleSectionBody } from "./CollapsibleSection";
import { Text } from "./font-scale-text";
import PressableThemed from "./PressableThemed";
import SwitchThemed from "./SwitchThemed";

interface SwitchCardProps {
  label: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  testID?: string;
  cardVariants?: (keyof typeof variantClasses)[];
  /** The card's place in a stack of cards, as for Card. */
  stack?: { index: number; size: number };
}

/** A card with a label and a switch; pressing anywhere on it toggles. */
export function SwitchCard({
  label,
  accessibilityLabel,
  accessibilityHint,
  value,
  onValueChange,
  testID,
  cardVariants,
  stack,
}: SwitchCardProps) {
  return (
    <PressableThemed
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
    >
      <Card variants={cardVariants} stack={stack}>
        <Text
          accessible={false}
          maxFontSizeMultiplier={2}
          className="text-muted text-xl tracking-tight"
        >
          {label}
        </Text>
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        >
          <SwitchThemed value={value} testID={testID} />
        </View>
      </Card>
    </PressableThemed>
  );
}

/**
 * A switch that reveals more settings while it is on, such as the fields
 * that only apply to what it turns on.
 *
 * The content opens and closes as a collapsible section's does (see
 * CollapsibleSectionBody), by its height, so what follows moves with it and
 * a page scrolled to its end follows the content as it closes instead of
 * jumping. The content stays mounted while closed, so don't let hidden
 * fields block a form. To stack the content's cards under the switch, give
 * the switch a `stack` of the whole stack's size while it is on.
 */
export function CollapsibleSwitch({
  helper,
  children,
  ...card
}: SwitchCardProps & {
  /** Shown under the switch, above the revealed content. */
  helper?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View>
      <SwitchCard {...card} />
      {helper}
      <CollapsibleSectionBody collapsed={!card.value}>
        <View
          // Closed content is clipped, not gone: keep it from being used.
          pointerEvents={card.value ? "auto" : "none"}
          accessibilityElementsHidden={!card.value}
          importantForAccessibility={
            card.value ? "auto" : "no-hide-descendants"
          }
        >
          {children}
        </View>
      </CollapsibleSectionBody>
    </View>
  );
}
