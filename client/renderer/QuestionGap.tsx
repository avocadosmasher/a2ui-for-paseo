/** The faint line between two adjacent `Question`s (decided in `./question-gaps.ts`). */
import { View } from "react-native";
import { useRenderContext } from "./context";
import { QUESTION_GAP_MARGIN, QUESTION_GAP_MARGIN_COMPACT, QUESTION_GAP_OPACITY, QUESTION_GAP_THICKNESS } from "./question-gaps";

export function QuestionGap() {
  const { theme, layout } = useRenderContext();
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        height: QUESTION_GAP_THICKNESS,
        alignSelf: "stretch",
        marginVertical: layout.compact ? QUESTION_GAP_MARGIN_COMPACT : QUESTION_GAP_MARGIN,
        backgroundColor: theme.colors.foregroundMuted,
        opacity: QUESTION_GAP_OPACITY,
      }}
    />
  );
}
