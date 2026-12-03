import { ScrollView } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";

import { useHeaderButtonProps } from "~/components/header-toolbar";
import HealthAccess from "~/components/health-access";
import useRouter from "~/hooks/use-router";

/** Apple Health: connecting it, what it currently allows, and how to fix it. */
export default function HealthScreen() {
  const router = useRouter();
  const headerButton = useHeaderButtonProps();
  // Opened over a modal, such as the exercise form, this is a sheet of its
  // own with no back button, so it needs a way to dismiss it other than the
  // swipe. Pushed from the home screen it has the system back button.
  const { presented } = useLocalSearchParams<{ presented?: string }>();
  return (
    <>
      {presented === "modal" && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            {...headerButton("primary", "bold")}
            accessibilityLabel="Close Apple Health"
            onPress={() => router.back()}
          >
            Done
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
      <ScrollView
        className="flex-1"
        contentContainerClassName="grow px-5 pt-5 pb-18"
        contentInsetAdjustmentBehavior="automatic"
      >
        <HealthAccess />
      </ScrollView>
    </>
  );
}
