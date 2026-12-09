/** Shown for components this renderer does not draw yet, and for render failures. */
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_SMALL, MIN_TOUCH, leafMargin } from "../renderer/styles";

/** Shown in a list that is cut off because the form is larger than every device draws. */
export function TruncationNotice({ hidden, limit }: { hidden: number; limit: number }) {
  const { theme, layout, t } = useRenderContext();
  const selectable = useSelectableText();
  const text = t("list.truncated", { count: hidden, limit });
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={text}
      style={{ margin: leafMargin(layout), paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.statusWarning, borderRadius: 8 }}
    >
      <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL }}>
        {text}
      </Text>
    </View>
  );
}

/** Shown where an expression of a component could not be evaluated, instead of silent blank text. */
export function ExpressionErrorMark({ messages }: { messages: string[] }) {
  const { theme, layout, t } = useRenderContext();
  const selectable = useSelectableText();
  // The messages are the evaluator's own (the same text the agent is given as a warning).
  const text = t("component.expressionError", { detail: messages.join("; ") });
  return (
    <View accessible accessibilityRole="alert" accessibilityLabel={text} style={{ flexDirection: "row", alignItems: "flex-start", marginHorizontal: leafMargin(layout), marginBottom: 2 }}>
      <Icon name="TriangleAlert" size={14} color={theme.colors.statusWarning} />
      <Text selectable={selectable} numberOfLines={3} style={{ flexShrink: 1, marginLeft: 4, color: theme.colors.statusWarning, fontSize: FONT_SMALL }}>
        {text}
      </Text>
    </View>
  );
}

/** Why a component is not drawn; without a reason, this renderer does not draw its type. */
export type PlaceholderReason = { why: "tooDeep" } | { why: "renderFailed"; detail: string };

export function Placeholder({ type, reason }: { type: string; reason?: PlaceholderReason }) {
  const { theme, layout, t } = useRenderContext();
  const selectable = useSelectableText();
  const text =
    reason?.why === "tooDeep"
      ? t("component.tooDeep", { type })
      : reason?.why === "renderFailed"
        ? t("component.renderFailed", { type, detail: reason.detail })
        : t("component.unsupported", { type });
  return (
    <View
      accessible
      accessibilityLabel={text}
      style={{
        margin: leafMargin(layout),
        minHeight: MIN_TOUCH,
        justifyContent: "center",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: theme.colors.border,
        borderRadius: 8,
      }}
    >
      <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL }}>
        {text}
      </Text>
    </View>
  );
}
