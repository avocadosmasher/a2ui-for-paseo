/** Basic catalog `Divider`: a one-point line in the theme's border colour, or in the foreground
 * colour of a `StylePreview` around it. */
import { useContext } from "react";
import { View } from "react-native";
import { useRenderContext } from "../renderer/context";
import { PreviewStyleContext } from "../renderer/preview-style";
import { leafMargin } from "../renderer/styles";
import type { ComponentProps } from "./types";

export function DividerComponent({ def }: ComponentProps) {
  const { theme, layout } = useRenderContext();
  const margin = leafMargin(layout) + 2;
  const color = useContext(PreviewStyleContext)?.color ?? theme.colors.border;
  if (def.axis === "vertical") {
    return <View style={{ width: 1, alignSelf: "stretch", marginHorizontal: margin, backgroundColor: color }} />;
  }
  return <View style={{ height: 1, alignSelf: "stretch", marginVertical: margin, backgroundColor: color }} />;
}
