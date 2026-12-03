import { ScrollView, View } from "react-native";

import { connectHealth, dismissHealthPrimer } from "~/data/actions";
import { healthStore } from "~/utils/health-store";
import { captureException } from "~/utils/posthog";
import { PrimaryCardAction } from "./CardRow";
import { Text } from "./font-scale-text";
import HealthIntro from "./health-intro";
import PressableThemed from "./PressableThemed";
import { HelperText } from "./Typography";

/**
 * Shown once, in place of the app, before the system asks for access to
 * Apple Health: what the app does with it, so the system's sheet isn't the
 * first the user hears of it. Continue leads to that sheet; either way the
 * app follows, and the Apple Health screen offers to connect later.
 */
export default function HealthPrimer({ onDone }: { onDone: () => void }) {
  const connect = () => {
    healthStore
      .requestAccess()
      .then(connectHealth)
      .catch((error: unknown) => {
        // Not asked after all; the Apple Health screen still offers to.
        captureException(error);
        dismissHealthPrimer();
      })
      .finally(onDone);
  };
  const skip = () => {
    dismissHealthPrimer();
    onDone();
  };
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      // The explanation and its choices together, centered on the screen.
      contentContainerClassName="grow justify-center gap-8 px-8 py-10"
    >
      <View className="gap-4">
        <Text
          accessibilityRole="header"
          className="text-foreground text-3xl font-semibold"
        >
          Connect Apple Health
        </Text>
        <HealthIntro variant="body" />
        <Text className="text-foreground text-lg">
          On the next screen, turn on{" "}
          <Text className="font-bold">Workouts</Text> and{" "}
          <Text className="font-bold">Weight</Text>, then tap{" "}
          <Text className="font-bold">Allow</Text>.
        </Text>
      </View>
      <View className="gap-2">
        {/* One prominent, filled choice, and a plain one for later. */}
        <PrimaryCardAction
          label="Continue"
          accessibilityLabel="Continue to Apple Health access"
          onPress={connect}
          cardClassName="bg-primary justify-center"
          labelClassName="text-primary-foreground font-semibold"
        />
        <PressableThemed
          className="mt-2 min-h-11 items-center justify-center"
          accessibilityRole="button"
          accessibilityLabel="Skip connecting Apple Health for now"
          onPress={skip}
        >
          <Text maxFontSizeMultiplier={2.5} className="text-primary text-xl">
            Not Now
          </Text>
        </PressableThemed>
        <HelperText className="text-center">
          You can connect later from the menu on the home screen, and change
          access at any time in the Health app.
        </HelperText>
      </View>
    </ScrollView>
  );
}
