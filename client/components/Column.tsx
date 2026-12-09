/** Basic catalog `Column`: vertical layout, no spacing of its own. */
import { View } from "react-native";
import { renderChildList } from "../renderer/children";
import { alignItems, justifyContent } from "./flex";
import type { ComponentProps } from "./types";

export function ColumnComponent({ def, scope, depth, a11y }: ComponentProps) {
  return (
    <View
      accessibilityLabel={a11y.label}
      accessibilityHint={a11y.hint}
      style={{ flexDirection: "column", justifyContent: justifyContent(def.justify), alignItems: alignItems(def.align) }}
    >
      {renderChildList(def.children, scope, depth, { ownerId: def.id, inFlexContainer: true, questionGaps: true })}
    </View>
  );
}
