/** `StylePreview` of the plugin's mix-in catalog (`urn:a2ui-for-paseo:catalog:v1`): one child,
 * the sample, drawn in a marked box with style values that are data (a literal, or bound to
 * a path an input writes, so the sample follows a Slider or a ChoicePicker on the device).
 *
 * Three boxes, outside in: a caption ("Preview", or "Preview · <label>") over a dashed frame
 * in the theme's border colour, which marks the content as a sample and is never styled by the
 * agent's values; then the styled box (fill, border, corner radius, padding, opacity); then the
 * child, with the text values (font size, weight, foreground colour) handed down through
 * `PreviewStyleContext` to `Text`, `Icon` and `Divider`. Nothing outside the frame changes.
 * The values are resolved in `./style-preview-logic.ts`: an invalid or missing one is the
 * theme's. With opacity 0 the frame and the caption are still drawn, so the sample is visibly
 * "nothing" and not a gap in the form.
 *
 * Only the caption is read by screen readers; the style values are not announced. */
import { useContext } from "react";
import { Text, View } from "react-native";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import { stripMarkdown } from "../../shared/text/markdown";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { Node } from "../renderer/Node";
import { PreviewStyleContext } from "../renderer/preview-style";
import { FONT_SMALL, leafMargin } from "../renderer/styles";
import { STYLE_PREVIEW_PROPERTIES, resolvePreviewStyle, type PreviewStyleValues } from "./style-preview-logic";
import type { ComponentProps } from "./types";

/** Space between the dashed frame and the styled box, so a border of the sample reads as the sample's. */
const FRAME_GAP = 4;

export function StylePreviewComponent({ def, scope, depth, a11y }: ComponentProps) {
  const { theme, layout, t } = useRenderContext();
  const selectable = useSelectableText();
  const inherited = useContext(PreviewStyleContext);
  const values: PreviewStyleValues = {};
  for (const name of STYLE_PREVIEW_PROPERTIES) {
    // A binding or call that fails resolves to nothing: that value is the theme's.
    if (def[name] !== undefined) values[name] = evaluateSafe(def[name], scope).value;
  }
  const { box, text } = resolvePreviewStyle(values, inherited);
  // On one line: the caption is a name, not content.
  const label = def.label !== undefined ? stripMarkdown(evaluateString(def.label, scope).value).replace(/\s+/g, " ").trim() : "";
  const caption = label ? t("stylePreview.captionWith", { label }) : t("stylePreview.caption");
  const margin = leafMargin(layout);

  return (
    // `minWidth: 0` and `maxWidth`: in a Row the preview shrinks with its cell; it never sets a width of its own.
    <View accessibilityLabel={a11y.label} accessibilityHint={a11y.hint} style={{ margin, alignSelf: "stretch", minWidth: 0, maxWidth: "100%" }}>
      <Text selectable={selectable} numberOfLines={2} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL, marginBottom: 4 }}>
        {caption}
      </Text>
      <View style={{ borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, borderRadius: 10, padding: FRAME_GAP, overflow: "hidden" }}>
        <View
          style={{
            backgroundColor: box.backgroundColor ?? undefined,
            borderWidth: box.borderWidth,
            borderColor: box.borderColor ?? theme.colors.border,
            borderRadius: box.cornerRadius,
            padding: box.padding,
            opacity: box.opacity,
            // Text larger than the box wraps; anything else that is wider is cut at the box.
            overflow: "hidden",
            minWidth: 0,
          }}
        >
          <PreviewStyleContext.Provider value={text}>
            {typeof def.child === "string" ? <Node id={def.child} scope={scope} depth={depth + 1} /> : null}
          </PreviewStyleContext.Provider>
        </View>
      </View>
    </View>
  );
}
