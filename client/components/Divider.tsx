/** Basic catalog `Divider`. */
import { View } from "react-native";
import { useRenderContext } from "../renderer/context";
import { leafMargin } from "../renderer/styles";
import type { ComponentProps } from "./types";

export function DividerComponent({ def }: ComponentProps) {
  const { theme, layout } = useRenderContext();
  const margin = leafMargin(layout) + 2;
  if (def.axis === "vertical") {
    return <View style={{ width: 1, alignSelf: "stretch", marginHorizontal: margin, backgroundColor: theme.colors.border }} />;
  }
  return <View style={{ height: 1, alignSelf: "stretch", marginVertical: margin, backgroundColor: theme.colors.border }} />;
}
