/** Maps catalog `justify` / `align` values to React Native flexbox values. */
import type { FlexStyle } from "react-native";

export function justifyContent(value: unknown): FlexStyle["justifyContent"] {
  switch (value) {
    case "center":
      return "center";
    case "end":
      return "flex-end";
    case "spaceAround":
      return "space-around";
    case "spaceBetween":
      return "space-between";
    case "spaceEvenly":
      return "space-evenly";
    default:
      // "start" and "stretch" (children stretch through their own weight)
      return "flex-start";
  }
}

export function alignItems(value: unknown): FlexStyle["alignItems"] {
  switch (value) {
    case "start":
      return "flex-start";
    case "center":
      return "center";
    case "end":
      return "flex-end";
    default:
      return "stretch";
  }
}
