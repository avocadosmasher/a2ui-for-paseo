/**
 * The text of an edit that the agent's change removed, shown whole under the notice that says
 * so: selectable, line breaks and spaces as the user typed them, set apart like a quotation.
 * The notice goes away when it is acknowledged, so this is where the user takes the text back
 * (select it, or press Copy) before they do.
 *
 * Phone layout: long text is collapsed to a few lines with a "Show all" / "Show less" control;
 * both controls are 44 pt high and wrap below each other when the row is too narrow.
 *
 * Only transient UI state lives here (expanded, copy result); the text comes from the row.
 */
import { copyText } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Translate } from "../message";
import type { Layout, Theme } from "./context";
import { isLongQuote, QUOTE_COLLAPSED_LINES } from "./notice-quote";
import { FONT_CAPTION, FONT_SMALL, MIN_TOUCH } from "./styles";

type CopyState = "idle" | "copied" | "failed";

/** How long "Copied" stays on the button. */
const COPIED_MS = 2000;

export function NoticeQuote({ text, theme, layout, t }: { text: string; theme: Theme; layout: Layout; t: Translate }) {
  const [expanded, setExpanded] = useState(false);
  const [copy, setCopy] = useState<CopyState>("idle");
  const long = isLongQuote(text, layout.compact);

  useEffect(() => {
    if (copy !== "copied") return undefined;
    const timer = setTimeout(() => setCopy("idle"), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copy]);

  // A different text (another notice in this place) starts closed and uncopied.
  useEffect(() => {
    setExpanded(false);
    setCopy("idle");
  }, [text]);

  const copyAll = () => {
    // `copyText` rejects when the device has no clipboard or denies it; the text stays selectable.
    copyText(text).then(
      () => setCopy("copied"),
      () => setCopy("failed"),
    );
  };

  const action = { minHeight: MIN_TOUCH, justifyContent: "center" as const, paddingRight: 16 };
  return (
    <View
      style={{
        marginTop: 6,
        paddingVertical: 6,
        paddingLeft: layout.compact ? 8 : 10,
        paddingRight: 8,
        borderLeftWidth: 3,
        borderLeftColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        borderRadius: 4,
      }}
    >
      <Text selectable numberOfLines={long && !expanded ? QUOTE_COLLAPSED_LINES : undefined} style={{ color: theme.colors.foreground, fontSize: FONT_CAPTION }}>
        {text}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", marginTop: 2 }}>
        {long ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={expanded ? t("quote.showLessSpoken") : t("quote.showAllSpoken")}
            onPress={() => setExpanded((value) => !value)}
            hitSlop={4}
            style={({ pressed }) => [action, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={{ color: theme.colors.accent, fontSize: FONT_SMALL, fontWeight: "600" }}>{expanded ? t("quote.showLess") : t("quote.showAll")}</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("quote.copySpoken")}
          onPress={copyAll}
          hitSlop={4}
          style={({ pressed }) => [action, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.accent, fontSize: FONT_SMALL, fontWeight: "600" }}>
            {copy === "copied" ? t("quote.copied") : t("quote.copy")}
          </Text>
        </Pressable>
      </View>
      {copy === "failed" ? (
        <Text selectable accessibilityLiveRegion="polite" style={{ color: theme.colors.statusWarning, fontSize: FONT_SMALL }}>
          {t("quote.copyFailed")}
        </Text>
      ) : null}
    </View>
  );
}
