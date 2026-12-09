/** Basic catalog `Image`: React Native `Image` sized by `variant`, scaled by `fit`. A URL
 * that is not allowed, or an image that fails to load, shows a small placeholder with the
 * description instead of an empty hole. A URL computed from the data model is not fetched
 * until the user taps the placeholder (see `needsLoadConsent`). */
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Image as RNImage, Pressable, Text, View, type ImageResizeMode, type ImageStyle, type ViewStyle } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_SMALL, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { allowLoad, checkMediaUrl, hostOf, isLoadAllowed, needsLoadConsent } from "./media-url";
import type { ComponentProps } from "./types";

// React Native has no "scale-down"; "contain" is the closest (never enlarges beyond the box).
const RESIZE: Record<string, ImageResizeMode> = {
  contain: "contain",
  cover: "cover",
  fill: "stretch",
  none: "center",
  scaleDown: "contain",
};

/** Box of each variant (guide: icon 24, avatar 40, small 100, medium up to 300 wide, large up to 400 tall, header 200 tall). */
function boxFor(variant: string): ViewStyle & ImageStyle {
  switch (variant) {
    case "icon":
      return { width: 24, height: 24 };
    case "avatar":
      return { width: 40, height: 40, borderRadius: 20 };
    case "smallFeature":
      return { width: 100, height: 100 };
    case "largeFeature":
      return { width: "100%", aspectRatio: 4 / 3, maxHeight: 400 };
    case "header":
      return { width: "100%", height: 200 };
    default:
      return { width: "100%", maxWidth: 300, aspectRatio: 3 / 2 };
  }
}

export function ImageComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t } = useRenderContext();
  const selectable = useSelectableText();
  const [failed, setFailed] = useState<string | null>(null);
  const [, setAllowedCount] = useState(0);
  const check = checkMediaUrl(evaluateString(def.url, scope).value, { allowData: true });
  const description = def.description !== undefined ? evaluateString(def.description, scope).value : "";
  const variant = typeof def.variant === "string" ? def.variant : "mediumFeature";
  const fit = typeof def.fit === "string" ? def.fit : variant === "header" ? "cover" : "fill";
  const box = boxFor(variant);
  const label = a11y.label ?? (description || undefined);

  if (check.ok && needsLoadConsent(def.url, check) && !isLoadAllowed(check.url)) {
    const host = hostOf(check.url) || t("image.otherSite");
    const small = variant === "icon" || variant === "avatar" || variant === "smallFeature";
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ? t("image.loadNamed", { name: label, host }) : t("image.load", { host })}
        accessibilityHint={t("image.loadHint")}
        onPress={() => {
          allowLoad(check.url);
          setAllowedCount((count) => count + 1);
        }}
        style={({ pressed }) => [
          {
            margin: leafMargin(layout),
            alignSelf: "flex-start",
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 1,
            borderStyle: "dashed",
            borderColor: theme.colors.border,
            borderRadius: 8,
            padding: 6,
            minWidth: MIN_TOUCH,
            minHeight: MIN_TOUCH,
            opacity: pressed ? 0.6 : 1,
          },
          small ? null : { width: "100%", maxWidth: 300, minHeight: 60 },
        ]}
      >
        <Icon name="Download" size={18} color={theme.colors.foregroundMuted} />
        {small && variant !== "smallFeature" ? null : (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL, textAlign: "center", marginTop: 4 }}>
            {t("image.tapToLoad", { host })}
          </Text>
        )}
      </Pressable>
    );
  }

  const broken = !check.ok || failed === (check.ok ? check.url : null);
  if (broken) {
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label ? t("image.unavailableNamed", { name: label }) : t("image.unavailable")}
        style={[
          { margin: leafMargin(layout), alignSelf: "flex-start", alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, borderRadius: 8, padding: 6 },
          variant === "icon" || variant === "avatar" || variant === "smallFeature" ? { width: box.width, height: box.height } : { width: "100%", minHeight: 60 },
        ]}
      >
        {variant === "icon" || variant === "avatar" ? null : (
          <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL, textAlign: "center" }}>
            {description || t("image.unavailable")}
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={{ margin: leafMargin(layout), alignSelf: variant === "header" || variant === "largeFeature" ? "stretch" : "flex-start", maxWidth: "100%" }}>
      <RNImage
        source={{ uri: check.url }}
        resizeMode={RESIZE[fit] ?? "stretch"}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        accessibilityHint={a11y.hint}
        onError={() => setFailed(check.url)}
        style={[{ backgroundColor: theme.colors.surface2, borderRadius: variant === "avatar" ? 20 : 6 }, box as ImageStyle]}
      />
    </View>
  );
}
