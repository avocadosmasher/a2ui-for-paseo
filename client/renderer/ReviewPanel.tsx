/**
 * Under the form, only while something needs the user: what the agent changed and the
 * control to acknowledge it, every unresolved conflict, and a link that opens the change
 * history. Once everything is acknowledged the panel is gone: the
 * user has been asked and has answered, so the form does not keep reporting it. It sits below the
 * form on purpose, so it never pushes the form itself off a small screen; the changed
 * values are marked in place by `ReviewFrame`.
 *
 * Conflicts are ALWAYS listed here, whether or not their field is drawn, but their two
 * choices are drawn once. A field that shows them in its `ReviewFrame` registers its path in
 * the form's `inlineConflicts` (`../state/inline-conflicts.ts`); such a conflict is listed by
 * the field's name and "Choose next to the field above". Every other conflict gets both values
 * and the choices here: the field may sit in a closed Modal or a tab that is not selected
 * (neither is mounted), or the agent may have replaced the input with plain text (`orphan`).
 * Without them such a conflict could not be resolved and the form could never be submitted.
 *
 * Everything the row stores about changes is worded here, in the app's language: notices
 * and log lines are codes, names and values are text or tokens (`shared/i18n/render.ts`).
 * A notice about a removed edit also shows the text the user had typed, whole and selectable
 * (`NoticeQuote`), because acknowledging removes the notice.
 *
 * Phone layout: every line is wrapping text; the two choices are 44 pt buttons that share a
 * row when there is room and wrap below each other on a narrow screen.
 *
 * Only "is the history expanded" is component state (safe to lose when the row scrolls
 * out); everything else is read from the row.
 */
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { renderLabel, renderLogEntry, renderNotice, renderShown } from "../../shared/i18n/render";
import type { StoredTranslate } from "../../shared/i18n/stored-en";
import { copyableTextOf } from "../../shared/i18n/text";
import type { ChangeLog } from "../../shared/protocol/timeline";
import type { Translate } from "../message";
import { conflictPanelMode, type InlineConflictRegistry } from "../state/inline-conflicts";
import type { ConflictItem, ReviewInfo } from "../state/review";
import { useDrawnConflicts } from "../state/useDrawnConflicts";
import type { Layout, Theme } from "./context";
import { NoticeQuote } from "./NoticeQuote";
import { ChoiceButton } from "./ReviewFrame";
import { FONT_CAPTION, FONT_SMALL, MIN_TOUCH } from "./styles";

/** Changed values named in the panel before "and N more". */
const LISTED_VALUES = 4;

/**
 * A conflict whose field shows the two choices: named here, chosen there. Plain selectable
 * text, read by a screen reader like the rest of the panel; the field's own buttons act.
 */
function ConflictGuidance({ item, theme, t, stored }: { item: ConflictItem; theme: Theme; t: Translate; stored: StoredTranslate }) {
  return (
    <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
      <Text selectable style={{ color: theme.colors.foreground, fontSize: FONT_CAPTION, fontWeight: "600" }}>
        {renderLabel(item.label, stored)}
      </Text>
      <Text selectable style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL, marginTop: 2 }}>
        {t("conflict.chooseInline")}
      </Text>
    </View>
  );
}

function ConflictChoice({
  item,
  disabled,
  onResolve,
  theme,
  layout,
  t,
  stored,
}: {
  item: ConflictItem;
  disabled: boolean;
  onResolve(path: string, choice: "mine" | "theirs"): void;
  theme: Theme;
  layout: Layout;
  t: Translate;
  stored: StoredTranslate;
}) {
  const small = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };
  const name = renderLabel(item.label, stored);
  const mine = renderShown(item.mine, stored);
  const theirs = renderShown(item.theirs, stored);
  return (
    <View
      accessibilityLabel={t("conflict.spoken", { name, mine, theirs })}
      style={{
        marginTop: 8,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
      }}
    >
      <Text selectable style={{ color: theme.colors.foreground, fontSize: FONT_CAPTION, fontWeight: "600" }}>
        {name}
      </Text>
      <Text selectable style={[small, { marginTop: 2 }]} numberOfLines={4}>
        {`${t("conflict.mine")} `}
        <Text style={{ color: theme.colors.foreground }}>{mine}</Text>
      </Text>
      <Text selectable style={small} numberOfLines={4}>
        {`${t("conflict.theirs")} `}
        <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>{theirs}</Text>
      </Text>
      {item.orphan ? (
        <Text selectable style={[small, { marginTop: 2 }]}>
          {t("conflict.orphan")}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", margin: -3, marginTop: layout.compact ? 3 : 5 }}>
        <ChoiceButton
          label={t("conflict.keepMine")}
          hint={t("conflict.keepMineNamedHint", { name, value: mine })}
          disabled={disabled}
          onPress={() => onResolve(item.path, "mine")}
          theme={theme}
        />
        <ChoiceButton
          label={t("conflict.useTheirs")}
          hint={t("conflict.useTheirsNamedHint", { name, value: theirs })}
          primary
          disabled={disabled}
          onPress={() => onResolve(item.path, "theirs")}
          theme={theme}
        />
      </View>
    </View>
  );
}

export function ReviewPanel({
  review,
  changeLog,
  busy,
  locked,
  onAcknowledge,
  onResolve,
  inlineConflicts,
  theme,
  layout,
  t,
  stored,
}: {
  review: ReviewInfo;
  changeLog: ChangeLog;
  busy: boolean;
  /** The form is submitted: choices cannot be made until it is reopened. */
  locked: boolean;
  onAcknowledge(): void;
  onResolve(path: string, choice: "mine" | "theirs"): void;
  /** The form's registry of conflicts whose choices are drawn next to their field. */
  inlineConflicts: InlineConflictRegistry;
  theme: Theme;
  layout: Layout;
  t: Translate;
  stored: StoredTranslate;
}) {
  const [expanded, setExpanded] = useState(false);
  const drawn = useDrawnConflicts(inlineConflicts);
  const total = changeLog.entries.length + changeLog.omitted;
  // Nothing to do, nothing shown: once the user has acknowledged the agent's changes the
  // panel disappears. The history stays in the row and can be opened here the next time
  // something needs the user's attention.
  if (!review.required) return null;

  const small = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };
  const body = { color: theme.colors.foreground, fontSize: FONT_CAPTION };
  const listed = review.pending.slice(0, LISTED_VALUES);
  // What needs attention is listed above; the history itself opens on request.
  const lines = expanded ? changeLog.entries : [];
  const hiddenLines = total - lines.length;
  const toggleHistory = expanded ? t("history.showLess") : t("history.showAll", { count: total });

  return (
    <View style={{ marginHorizontal: layout.compact ? 4 : 6, marginTop: 4 }}>
      {review.required ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            padding: layout.compact ? 8 : 10,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: theme.colors.statusWarning,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <Text selectable style={[body, { fontWeight: "600" }]}>
            {t("review.title")}
          </Text>
          {review.notices.map((notice, index) => {
            // A removed edit carries what the user typed, to copy before acknowledging.
            const typed = copyableTextOf(notice);
            return (
              <View key={index} style={{ marginTop: 2 }}>
                <Text selectable style={body}>
                  {renderNotice(notice, stored)}
                </Text>
                {typed !== null ? <NoticeQuote text={typed} theme={theme} layout={layout} t={t} /> : null}
              </View>
            );
          })}
          {review.pending.length > 0 ? (
            <Text selectable style={[body, { marginTop: 2 }]}>
              {t("review.valuesChanged", { count: review.pending.length })}
            </Text>
          ) : null}
          {listed.map((entry, index) => (
            <Text key={index} selectable style={small} numberOfLines={2}>
              {t("review.wasLine", { name: renderLabel(entry.label, stored), value: renderShown(entry.from, stored) })}
            </Text>
          ))}
          {review.pending.length > listed.length ? (
            <Text selectable style={small}>
              {t("review.more", { n: review.pending.length - listed.length })}
            </Text>
          ) : null}
          {review.conflictCount > 0 ? (
            <Text selectable style={[body, { marginTop: 2 }]}>
              {t("review.conflicts", { count: review.conflictCount })}
            </Text>
          ) : null}
          {review.conflictItems.map((item) =>
            conflictPanelMode(item, drawn) === "guidance" ? (
              <ConflictGuidance key={item.path} item={item} theme={theme} t={t} stored={stored} />
            ) : (
              <ConflictChoice key={item.path} item={item} disabled={busy || locked} onResolve={onResolve} theme={theme} layout={layout} t={t} stored={stored} />
            ),
          )}
          <Text selectable style={[small, { marginTop: review.conflictCount > 0 ? 8 : 2 }]}>
            {t("review.paused")}
          </Text>
          {review.needsAcknowledge ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("review.acknowledge")}
              accessibilityHint={t("review.acknowledgeHint")}
              accessibilityState={{ disabled: busy, busy }}
              disabled={busy}
              onPress={onAcknowledge}
              style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                marginTop: 8,
                paddingHorizontal: 16,
                borderRadius: 8,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                alignSelf: layout.compact ? "stretch" : "flex-start",
                backgroundColor: theme.colors.accent,
                opacity: busy ? 0.5 : pressed ? 0.8 : 1,
              })}
            >
              {busy ? <ActivityIndicator size="small" color={theme.colors.accentForeground} style={{ marginRight: 8 }} /> : null}
              <Text style={{ flexShrink: 1, color: theme.colors.accentForeground, fontSize: FONT_CAPTION + 1, fontWeight: "600", textAlign: "center", paddingVertical: 4 }}>
                {t("review.acknowledge")}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {total > 0 ? (
        <View style={{ marginTop: review.required ? 6 : 0 }}>
          {lines.map((entry, index) => (
            <Text key={`${entry.revision}:${index}`} selectable style={small} numberOfLines={expanded ? 4 : 2}>
              {renderLogEntry(entry, stored)}
            </Text>
          ))}
          {expanded && changeLog.omitted > 0 ? (
            <Text selectable style={small}>
              {t("history.omitted", { count: changeLog.omitted })}
            </Text>
          ) : null}
          {hiddenLines > 0 || expanded ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={toggleHistory}
              onPress={() => setExpanded((value) => !value)}
              hitSlop={4}
              style={({ pressed }) => ({ minHeight: MIN_TOUCH, justifyContent: "center", alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}
            >
              <Text style={{ color: theme.colors.accent, fontSize: FONT_SMALL, fontWeight: "600" }}>{toggleHistory}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
