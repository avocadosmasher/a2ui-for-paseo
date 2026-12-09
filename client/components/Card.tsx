/** Basic catalog `Card`: an outlined container with one child (outline, not fill, so
 * nested cards stay distinct in every theme). */
import { View } from "react-native";
import { Node } from "../renderer/Node";
import { useRenderContext } from "../renderer/context";
import { cardPadding, leafMargin } from "../renderer/styles";
import type { ComponentProps } from "./types";

export function CardComponent({ def, scope, depth, a11y }: ComponentProps) {
  const { theme, layout } = useRenderContext();
  return (
    <View
      accessibilityLabel={a11y.label}
      accessibilityHint={a11y.hint}
      style={{
        margin: leafMargin(layout),
        padding: cardPadding(layout) - leafMargin(layout),
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 12,
      }}
    >
      {typeof def.child === "string" ? <Node id={def.child} scope={scope} depth={depth + 1} /> : null}
    </View>
  );
}
