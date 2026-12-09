/** Basic catalog `Text`: Markdown body text, or a muted caption.
 *
 * Inside a `StylePreview` that sets a font size, weight or colour (`PreviewStyleContext`),
 * the text is drawn plain in that style, Markdown marks removed: Paseo's `Markdown` takes
 * only a string and draws it in the host's own sizes and colours, so it cannot show them. */
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useContext } from "react";
import { Text as RNText, View } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import { stripMarkdown, toMarkdownSubset } from "../../shared/text/markdown";
import { ContentColorContext, useRenderContext, useSelectableText } from "../renderer/context";
import { PreviewStyleContext } from "../renderer/preview-style";
import { FONT_BODY, FONT_CAPTION, leafMargin } from "../renderer/styles";
import type { ComponentProps } from "./types";

/** Text that needs the Markdown renderer; anything else is drawn as plain text. */
export const MARKDOWN_SYNTAX = /[*_`#>\[\]|~]|^\s*[-+]\s|^\s*\d+\.\s|\n/m;

export function TextComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout } = useRenderContext();
  const inheritedColor = useContext(ContentColorContext);
  // A button's own colour wins inside it; elsewhere in a preview the sample's style applies.
  const preview = useContext(PreviewStyleContext);
  // Selectable, except inside a button or a modal's trigger (the press comes first there).
  const selectable = useSelectableText();
  const text = evaluateString(def.text, scope).value;
  const caption = def.variant === "caption";
  const margin = inheritedColor ? 0 : leafMargin(layout);

  // Inside a button (inherited colour) or for captions, draw plain text in the given colour.
  if (inheritedColor || caption || preview || !MARKDOWN_SYNTAX.test(text)) {
    const plain = caption || inheritedColor || (preview !== null && MARKDOWN_SYNTAX.test(text));
    return (
      <RNText
        selectable={selectable && !inheritedColor}
        accessibilityLabel={a11y.label}
        accessibilityHint={a11y.hint}
        style={{
          margin,
          color: inheritedColor ?? preview?.color ?? (caption ? theme.colors.foregroundMuted : theme.colors.foreground),
          fontSize: preview?.fontSize ?? (caption ? FONT_CAPTION : FONT_BODY),
          fontWeight: inheritedColor ? "600" : (preview?.fontWeight ?? undefined),
        }}
      >
        {plain ? stripMarkdown(text) : text}
      </RNText>
    );
  }
  return (
    <View style={{ margin }} accessibilityLabel={a11y.label} accessibilityHint={a11y.hint}>
      {/* Images and links are not part of the catalog's Markdown subset; an image would also be fetched as soon as it is drawn.
          Selection here is Paseo's: `Markdown` takes only its text, and the host decides whether it can be selected. */}
      <Markdown>{toMarkdownSubset(text)}</Markdown>
    </View>
  );
}
