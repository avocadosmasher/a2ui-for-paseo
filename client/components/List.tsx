/** Basic catalog `List`. Vertical lists render in place (the chat already scrolls);
 * horizontal lists use Paseo's gesture-aware horizontal ScrollView. */
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { renderChildList } from "../renderer/children";
import { alignItems } from "./flex";
import type { ComponentProps } from "./types";

export function ListComponent({ def, scope, depth, a11y }: ComponentProps) {
  if (def.direction === "horizontal") {
    return (
      <ScrollView horizontal style={{ flexGrow: 0 }} accessibilityLabel={a11y.label}>
        {renderChildList(def.children, scope, depth, {
          ownerId: def.id,
          wrap: (node, key) => (
            <View key={key} style={{ maxWidth: 280 }}>
              {node}
            </View>
          ),
        })}
      </ScrollView>
    );
  }
  return (
    <View accessibilityLabel={a11y.label} accessibilityHint={a11y.hint} style={{ alignItems: alignItems(def.align) }}>
      {renderChildList(def.children, scope, depth, { ownerId: def.id, questionGaps: true })}
    </View>
  );
}
