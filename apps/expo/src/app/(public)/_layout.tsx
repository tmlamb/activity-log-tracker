import { useEffect } from "react";
import { useNativeVariable } from "react-native-css";
import { Stack, useSegments } from "expo-router";

import { captureException, posthog } from "~/utils/posthog";

export default function PublicLayout() {
  const backgroundColor = useNativeVariable("--background") as string;
  // File segments keep dynamic placeholders such as [sessionId], rather
  // than actual workout IDs. Query parameters can include names and loads.
  const screenName = `/${useSegments()
    .filter((segment) => !segment.startsWith("("))
    .join("/")}`;

  useEffect(() => {
    posthog?.screen(screenName).catch(captureException);
  }, [screenName]);

  return (
    <Stack
      screenOptions={{
        headerTitleAlign: "center",
        headerShadowVisible: false,
        contentStyle: { backgroundColor },
      }}
    >
      <Stack.Screen name="(app)" options={{ headerShown: false }} />
    </Stack>
  );
}
