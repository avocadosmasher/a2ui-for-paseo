/** `Question` of the plugin's mix-in catalog (`urn:a2ui-for-paseo:catalog:v1`): the title, then
 * a short explanation (`summary`), then a "More" / "Less" control when there is more to read
 * (`details`, or a summary longer than three lines), then the component that answers it.
 *
 * The title reads like an input label (bold body text); the summary and details are muted,
 * Markdown as in `Text`. A summary longer than three lines is cut there until "More" (as plain
 * text, links reduced to their text); whether it is longer comes from two invisible copies,
 * laid out whole and cut to three lines, whose heights are compared (`onLayout` works on every
 * platform, `onTextLayout` not on the web; the font scale cancels out). An input inside whose label only repeats the
 * title draws it for screen readers only (`QuestionTitleContext`). The decisions are in
 * `./question-logic.ts`. */
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useContext, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import { markdownAsPlainText, stripMarkdown, toMarkdownSubset } from "../../shared/text/markdown";
import { QuestionTitleContext, useRenderContext, useSelectableText, type Theme } from "../renderer/context";
import { Node } from "../renderer/Node";
import { FONT_BODY, FONT_CAPTION, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { EXPLANATION_LINE_HEIGHT, SUMMARY_LINES, innerQuestionTitle, questionFold, summaryOverflows } from "./question-logic";
import { MARKDOWN_SYNTAX } from "./Text";
import type { ComponentProps } from "./types";

/** An explanation in full: Markdown when it has any, else muted plain text. */
function Explanation({ text, theme, selectable }: { text: string; theme: Theme; selectable: boolean }) {
  if (MARKDOWN_SYNTAX.test(text)) return <Markdown>{toMarkdownSubset(text)}</Markdown>;
  return (
    <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION + 1, lineHeight: EXPLANATION_LINE_HEIGHT }}>
      {text}
    </Text>
  );
}

export function QuestionComponent({ def, scope, depth, a11y }: ComponentProps) {
  const { theme, layout, t } = useRenderContext();
  const selectable = useSelectableText();
  const outerTitle = useContext(QuestionTitleContext);
  const [expanded, setExpanded] = useState(false);
  // Heights of the invisible whole and cut copies of the summary, for the text they were measured for.
  const [measured, setMeasured] = useState<{ text: string; full: number | null; clamped: number | null }>({ text: "", full: null, clamped: null });
  const title = evaluateString(def.title, scope).value;
  const summary = def.summary !== undefined ? evaluateString(def.summary, scope).value : "";
  const details = def.details !== undefined ? evaluateString(def.details, scope).value : "";
  const hasSummary = summary.trim() !== "";
  // As the reader sees it: links and images as their text (no URL), markers removed.
  const plainSummary = markdownAsPlainText(summary);
  const current = measured.text === plainSummary ? measured : { text: plainSummary, full: null, clamped: null };
  const measure = (which: "full" | "clamped", height: number) => {
    setMeasured((previous) => {
      const base = previous.text === plainSummary ? previous : { text: plainSummary, full: null, clamped: null };
      return base[which] === height ? previous : { ...base, [which]: height };
    });
  };
  const fold = questionFold({
    hasSummary,
    summaryOverflows: summaryOverflows(current.full, current.clamped),
    hasDetails: details.trim() !== "",
    expanded,
  });
  const inset = leafMargin(layout);
  const muted = { color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION + 1, lineHeight: EXPLANATION_LINE_HEIGHT };

  return (
    <View accessibilityLabel={a11y.label} accessibilityHint={a11y.hint}>
      <View style={{ marginHorizontal: inset, marginTop: inset }}>
        <Text selectable={selectable} accessibilityRole="header" style={{ color: theme.colors.foreground, fontSize: FONT_BODY, fontWeight: "600" }}>
          {stripMarkdown(title)}
        </Text>
        {hasSummary ? (
          // Clipped: the invisible copies below must not add to the height (or a web page's scroll).
          <View style={{ marginTop: 2, overflow: "hidden" }}>
            {/* Invisible, at the same width: the summary laid out whole and cut to three lines.
                It is longer than three lines when the whole one is taller. Keyed by the text:
                a copy whose height does not change reports no layout again, so a new summary
                gets new copies (and only they are mounted again). */}
            <View
              key={plainSummary}
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ position: "absolute", top: 0, left: 0, right: 0, opacity: 0, pointerEvents: "none" }}
            >
              <Text selectable={false} onLayout={(event) => measure("full", event.nativeEvent.layout.height)} style={muted}>
                {plainSummary}
              </Text>
              <Text selectable={false} numberOfLines={SUMMARY_LINES} onLayout={(event) => measure("clamped", event.nativeEvent.layout.height)} style={muted}>
                {plainSummary}
              </Text>
            </View>
            {fold.clampSummary ? (
              <Text selectable={selectable} numberOfLines={SUMMARY_LINES} style={muted}>
                {plainSummary}
              </Text>
            ) : (
              <Explanation text={summary} theme={theme} selectable={selectable} />
            )}
          </View>
        ) : null}
        {fold.showDetails ? (
          <View style={{ marginTop: 6 }}>
            <Explanation text={details} theme={theme} selectable={selectable} />
          </View>
        ) : null}
      </View>
      {fold.toggle !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: fold.toggle === "less" }}
          onPress={() => setExpanded(fold.toggle === "more")}
          hitSlop={4}
          // No dimming while pressed: the text below opens or closes at once.
          style={{ alignSelf: "flex-start", minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: "center", paddingHorizontal: inset }}
        >
          <Text style={{ color: theme.colors.accent, fontSize: FONT_CAPTION + 1, fontWeight: "600" }}>{fold.toggle === "less" ? t("question.less") : t("question.more")}</Text>
        </Pressable>
      ) : (
        <View style={{ height: 4 }} />
      )}
      <QuestionTitleContext.Provider value={innerQuestionTitle(title, outerTitle)}>
        {typeof def.child === "string" ? <Node id={def.child} scope={scope} depth={depth + 1} /> : null}
      </QuestionTitleContext.Provider>
    </View>
  );
}
