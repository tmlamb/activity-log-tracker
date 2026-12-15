import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, View } from "react-native";

import { connectHealth } from "~/data/actions";
import { useHealthConnected } from "~/data/queries";
import { healthStore } from "~/utils/health-store";
import { captureHealthFailure } from "~/utils/posthog";
import { DetailCardRow, PrimaryCardAction } from "./CardRow";
import HealthIntro from "./health-intro";
import { HelperText, SectionHeading } from "./Typography";

/** What the Health app currently lets this app do; null until checked. */
interface Access {
  workouts: boolean;
  bodyWeight: boolean;
}

/**
 * The Apple Health screen: a button that asks for access once, then what the
 * user currently allows and how to fix what is off. There is no switch of
 * the app's own: access is turned on and off in the Health app, which the
 * link opens.
 */
export default function HealthAccess() {
  const connected = useHealthConnected();
  const [access, setAccess] = useState<Access | null>(null);
  const check = useCallback(() => {
    // Reading is never reported as allowed or denied, only whether there is
    // a weight to read.
    healthStore
      .readBodyWeights()
      .then((weights) =>
        setAccess({
          workouts: healthStore.canSaveWorkouts(),
          bodyWeight: weights.length > 0,
        }),
      )
      .catch(() => captureHealthFailure("access"));
  }, []);
  // Access changes in the Health app, so look again on coming back from it.
  useEffect(() => {
    if (!connected) return;
    check();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") check();
    });
    return () => subscription.remove();
  }, [check, connected]);
  if (!healthStore.isAvailable())
    return (
      <HelperText placement="formInset">
        This device has no Apple Health to connect.
      </HelperText>
    );
  const connect = () => {
    healthStore
      .requestAccess()
      .then(connectHealth)
      .catch(() => {
        captureHealthFailure("connect");
        Alert.alert(
          "Apple Health Unavailable",
          "Apple Health could not be reached. Please try again.",
        );
      });
  };
  if (!connected)
    return (
      <View>
        <PrimaryCardAction
          label="Connect Apple Health"
          accessibilityLabel="Connect Apple Health"
          accessibilityHint="Asks for access to save workouts and read your weight"
          onPress={connect}
        />
        <HelperText placement="formInset" className="pt-2">
          Saves each session you finish from now on to the Health app as a
          strength training workout, and reads your weight to count what
          bodyweight exercises such as pull-ups move. Only that result is kept
          with each set, not your weight.
        </HelperText>
      </View>
    );
  return (
    <View className="gap-6">
      <View>
        <DetailCardRow
          label="Workout Sync Access"
          value={access === null ? "" : access.workouts ? "On" : "Off"}
          stack={{ index: 0, size: 2 }}
        />
        <DetailCardRow
          label="Body Weight Access"
          value={access === null ? "" : access.bodyWeight ? "On" : "Not Found"}
          stack={{ index: 1, size: 2 }}
        />
        <HealthIntro variant="helper" />
      </View>
      {access?.workouts === false && (
        <View>
          <SectionHeading placement="inlineInset">
            Workouts Aren&apos;t Being Saved
          </SectionHeading>
          <HelperText placement="formInset">
            To turn it on, open Health, tap your picture, then Apps, then
            Activity Log, and turn on Workouts.
          </HelperText>
        </View>
      )}
      {access?.bodyWeight === false && (
        <View>
          <SectionHeading placement="inlineInset">
            No Weight Was Found
          </SectionHeading>
          <HelperText placement="formInset">
            Check Access: open Health, tap your picture, then Apps, then
            Activity Log, and turn on Weight.
          </HelperText>
          <HelperText placement="formInset" className="pt-2">
            Add Recorded weight: in Health, tap Browse, then Body Measurements,
            then Weight, and add your weight.
          </HelperText>
        </View>
      )}
      <PrimaryCardAction
        label="Open Apple Health"
        accessibilityLabel="Open the Health app"
        onPress={() =>
          void healthStore.openApp().catch(() => captureHealthFailure("open"))
        }
      />
    </View>
  );
}
