/** Basic catalog `Icon`: a catalog name mapped to a Lucide icon (unknown names fall back to a
 * plain circle), or an `svgPath` drawn as inline SVG. Uses the colour of the surrounding
 * content (e.g. inside a primary Button), else the foreground colour of a `StylePreview`
 * around it, else the text colour. */
import { Icon as PluginIcon } from "@getpaseo/plugin/client/ui";
import { Component, useContext, type ReactNode } from "react";
import { View } from "react-native";
import { isJsonObject } from "../../shared/model/json";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import { isDataBinding } from "../../shared/a2ui/dynamic";
import { ContentColorContext, useRenderContext } from "../renderer/context";
import { PreviewStyleContext } from "../renderer/preview-style";
import { leafMargin } from "../renderer/styles";
import { FALLBACK_ICON, humanizeIconName, iconLabelKey, lucideNameFor, svgFromPath } from "./icon-map";
import type { ComponentProps } from "./types";

const SIZE = 24;

/** The host throws for a Lucide name it does not know; draw the fallback instead. */
export class IconBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function IconComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t } = useRenderContext();
  const inherited = useContext(ContentColorContext);
  const preview = useContext(PreviewStyleContext);
  const color = inherited ?? preview?.color ?? theme.colors.foreground;

  // `name` is a catalog name, a binding to one, or { svgPath }.
  const raw = isDataBinding(def.name) ? evaluateSafe(def.name, scope).value : def.name;
  let content: ReactNode;
  let described: string;
  if (isJsonObject(raw) && "svgPath" in raw) {
    const svg = svgFromPath(evaluateString(raw.svgPath, scope).value, color);
    described = t("icon.generic");
    content = svg ? (
      <IconBoundary fallback={<PluginIcon name={FALLBACK_ICON} size={SIZE} color={color} />}>
        <PluginIcon icon={{ svg }} size={SIZE} color={color} />
      </IconBoundary>
    ) : (
      <PluginIcon name={FALLBACK_ICON} size={SIZE} color={color} />
    );
  } else {
    const name = typeof raw === "string" ? raw : "";
    // A catalog icon is named in the app's language; any other name is read as the agent wrote it.
    const key = iconLabelKey(name);
    described = key ? t(key) : name ? humanizeIconName(name) : t("icon.generic");
    content = (
      <IconBoundary fallback={null}>
        <PluginIcon name={lucideNameFor(name)} size={SIZE} color={color} />
      </IconBoundary>
    );
  }

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={a11y.label ?? described}
      accessibilityHint={a11y.hint}
      style={{ margin: inherited ? 0 : leafMargin(layout), width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center", alignSelf: "flex-start" }}
    >
      {content}
    </View>
  );
}
