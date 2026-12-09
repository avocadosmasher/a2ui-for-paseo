/** Basic catalog `Text`: Markdown body text, or a muted caption. */
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useContext } from "react";
import { Text as RNText, View } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import { stripMarkdown, toMarkdownSubset } from "../../shared/text/markdown";
import { ContentColorContext, useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, leafMargin } from "../renderer/styles";
import type { ComponentProps } from "./types";

/** Text that needs the Markdown renderer; anything else is drawn as plain text. */
export const MARKDOWN_SYNTAX = /[*_`#>\[\]|~]|^\s*[-+]\s|^\s*\d+\.\s|\n/m;

export function TextComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout } = useRenderContext();
  const inheritedColor = useContext(ContentColorContext);
  // Selectable, except inside a button or a modal's trigger (the press comes first there).
  const selectable = useSelectableText();
  const text = evaluateString(def.text, scope).value;
  const caption = def.variant === "caption";
  const margin = inheritedColor ? 0 : leafMargin(layout);

  // Inside a button (inherited colour) or for captions, draw plain text in the given colour.
  if (inheritedColor || caption || !MARKDOWN_SYNTAX.test(text)) {
    return (
      <RNText
        selectable={selectable && !inheritedColor}
        accessibilityLabel={a11y.label}
        accessibilityHint={a11y.hint}
        style={{
          margin,
          color: inheritedColor ?? (caption ? theme.colors.foregroundMuted : theme.colors.foreground),
          fontSize: caption ? FONT_CAPTION : FONT_BODY,
          fontWeight: inheritedColor ? "600" : undefined,
        }}
      >
        {caption || inheritedColor ? stripMarkdown(text) : text}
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
