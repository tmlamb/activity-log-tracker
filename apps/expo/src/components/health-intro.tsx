import { Text } from "./font-scale-text";
import { HelperText } from "./Typography";

// Written as JSX so the text can wrap in the source: line breaks and
// indentation inside a paragraph collapse to single spaces.
const PARAGRAPHS = [
  {
    key: "workouts",
    text: (
      <>
        Activity Log can save each session you finish to the Health app as a
        strength training workout, so your training shows up alongside the rest
        of your activity.
      </>
    ),
  },
  {
    key: "weight",
    text: (
      <>
        It can also read your weight to count what bodyweight exercises such as
        pull-ups and push-ups move. Only that result is kept with each set, not
        your weight.
      </>
    ),
  },
];

/**
 * What the app does with Apple Health, said the same way wherever it is
 * explained: as body text in the introduction shown before asking for access,
 * and as helper text under the settings on the Apple Health screen.
 */
export default function HealthIntro({
  variant,
}: {
  variant: "body" | "helper";
}) {
  return PARAGRAPHS.map(({ key, text }) =>
    variant === "helper" ? (
      <HelperText key={key} placement="formInset" className="pt-2">
        {text}
      </HelperText>
    ) : (
      <Text key={key} className="text-foreground text-lg">
        {text}
      </Text>
    ),
  );
}
