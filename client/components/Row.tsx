/** Basic catalog `Row`: horizontal layout. Wraps on compact (phone) layouts so content
 * never runs off the screen. */
import { View } from "react-native";
import { renderChildList } from "../renderer/children";
import { useRenderContext } from "../renderer/context";
import { alignItems, justifyContent } from "./flex";
import type { ComponentProps } from "./types";

export function RowComponent({ def, scope, depth, a11y }: ComponentProps) {
  const { layout, components } = useRenderContext();
  return (
    <View
      accessibilityLabel={a11y.label}
      accessibilityHint={a11y.hint}
      style={{
        flexDirection: "row",
        flexWrap: layout.compact ? "wrap" : "nowrap",
        justifyContent: justifyContent(def.justify),
        alignItems: alignItems(def.align),
      }}
    >
      {renderChildList(def.children, scope, depth, {
        ownerId: def.id,
        // Children shrink instead of overflowing; `weight` becomes flex-grow.
        wrap: (node, key, id) => {
          const weight = components[id]?.weight;
          return (
            <View
              key={key}
              style={typeof weight === "number" ? { flexGrow: weight, flexShrink: 1, flexBasis: 0, minWidth: 0 } : { flexShrink: 1, minWidth: 0 }}
            >
              {node}
            </View>
          );
        },
      })}
    </View>
  );
}
