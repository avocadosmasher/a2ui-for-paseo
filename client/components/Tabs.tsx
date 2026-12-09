/** Basic catalog `Tabs`: a scrollable row of tab headers; only the selected tab's child is
 * drawn. The selected tab is view state of this device and is not part of the answer. */
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import { isJsonObject } from "../../shared/model/json";
import { useRenderContext } from "../renderer/context";
import { Node } from "../renderer/Node";
import { FONT_BODY, MIN_TOUCH, leafMargin } from "../renderer/styles";
import type { ComponentProps } from "./types";

export function TabsComponent({ def, scope, depth, a11y }: ComponentProps) {
  const { theme, layout, t } = useRenderContext();
  const [selected, setSelected] = useState(0);
  const tabs = (Array.isArray(def.tabs) ? def.tabs : [])
    .filter(isJsonObject)
    .filter((tab) => typeof tab.child === "string")
    .map((tab) => ({ title: evaluateString(tab.title, scope).value, child: tab.child as string }));
  if (tabs.length === 0) return null;
  const index = Math.min(selected, tabs.length - 1);
  const active = tabs[index]!;

  return (
    <View accessibilityLabel={a11y.label} accessibilityHint={a11y.hint} style={{ margin: layout.compact ? 0 : 2 }}>
      <View style={{ borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" style={{ flexGrow: 0 }}>
          {tabs.map((tab, position) => {
            const isActive = position === index;
            const title = tab.title || t("tabs.fallback", { n: position + 1 });
            return (
              <Pressable
                key={`${tab.child}:${position}`}
                accessibilityRole="tab"
                accessibilityLabel={title}
                accessibilityState={{ selected: isActive }}
                onPress={() => setSelected(position)}
                style={({ pressed }) => ({
                  minHeight: MIN_TOUCH,
                  minWidth: 64,
                  maxWidth: 220,
                  paddingHorizontal: 14,
                  justifyContent: "center",
                  alignItems: "center",
                  borderBottomWidth: 3,
                  borderBottomColor: isActive ? theme.colors.accent : "transparent",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text
                  numberOfLines={1}
                  style={{ color: isActive ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: FONT_BODY, fontWeight: isActive ? "700" : "500" }}
                >
                  {title}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <View style={{ paddingTop: leafMargin(layout) }}>
        <Node id={active.child} scope={scope} depth={depth + 1} />
      </View>
    </View>
  );
}
