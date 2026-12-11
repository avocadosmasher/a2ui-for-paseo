/**
 * Draws what the user has to review around ONE component, whatever its type:
 * - values the agent changed since the last acknowledgement: "old → new" on an input, only
 *   "was old" on a display-only component, which shows the new value itself
 *   (`change-mark.ts`);
 * - a conflict (the agent changed a field the user had edited) with both values and the
 *   two choices, one per data path the component writes (a DateRangeInput writes two). While
 *   it shows them, the frame registers the path in the form's `inlineConflicts`, and the
 *   panel under the form lists that conflict without choices;
 * - why a submit button is paused.
 *
 * `Node` wraps a component in this frame; component renderers contain no code for it.
 * The frame always renders the same element tree around its child (an empty frame is a
 * plain View), so a change that arrives while the user types does not remount the input.
 * Phone layout: every line is plain wrapping text, the choices are full-width 44 pt
 * buttons that wrap, and nothing depends on hover.
 */
import { useContext, useLayoutEffect, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { ComponentDef } from "../../shared/a2ui/types";
import { displayValue } from "../../shared/changes/display";
import { matchesHash } from "../../shared/changes/hash";
import type { FunctionScope } from "../../shared/functions/types";
import { renderPartName, renderShown } from "../../shared/i18n/render";
import type { StoredTranslate } from "../../shared/i18n/stored-en";
import type { DraftEntry } from "../../shared/protocol/timeline";
import type { Translate } from "../message";
import { inlineConflictTexts, withMaskedBases, type NodeChange } from "../state/review";
import { changeMarkKind, type ChangeMarkKind } from "./change-mark";
import { ScreenReaderHiddenContext, useRenderContext, useSelectableText, type Theme } from "./context";
import { FONT_CAPTION, FONT_SMALL, MIN_TOUCH, leafMargin } from "./styles";

/**
 * Which part of the component changed, when it is not its main text or value: the name of
 * the property in the app's language (`Label`, `Option`), with a capital where the language
 * has one. A property the locale files do not name keeps its catalog name.
 */
function partName(propPath: string, stored: StoredTranslate): string {
  if (propPath === "text" || propPath === "value") return "";
  const part = /^options\/\d+\/label$/.test(propPath) ? "option" : (propPath.split("/").pop() ?? propPath);
  const name = renderPartName(part, stored);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

interface Line {
  key: string;
  part: string;
  from: string;
  to: string;
  kind: ChangeMarkKind;
}

function ChangeLine({ line, theme, t }: { line: Line; theme: Theme; t: Translate }) {
  const prefix = line.part ? `${line.part}: ` : "";
  const muted = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };
  if (line.kind === "was") {
    // A display-only component shows the new value right below: only the old one is said
    // here, muted and not struck through ("was" already says it is gone, and struck text is
    // hard to read at this size, in Hangul especially).
    return (
      <Text selectable style={muted} numberOfLines={4} accessibilityLabel={`${prefix}${t("change.spokenLong", { from: line.from })}`}>
        {`${prefix}${t("change.wasValue", { from: line.from })}`}
      </Text>
    );
  }
  if (line.kind === "wasLong") {
    return (
      <Text selectable style={muted} numberOfLines={4} accessibilityLabel={`${prefix}${t("change.spokenLong", { from: line.from })}`}>
        {`${prefix}${t("change.was")} `}
        <Text style={{ textDecorationLine: "line-through" }}>{line.from}</Text>
      </Text>
    );
  }
  return (
    <Text selectable style={muted} accessibilityLabel={`${prefix}${t("change.spoken", { from: line.from, to: line.to })}`}>
      {prefix}
      <Text style={{ textDecorationLine: "line-through" }}>{line.from}</Text>
      {" → "}
      <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>{line.to}</Text>
    </Text>
  );
}

export function ChoiceButton({
  label,
  hint,
  primary,
  disabled,
  onPress,
  theme,
}: {
  label: string;
  hint: string;
  primary?: boolean;
  disabled: boolean;
  onPress(): void;
  theme: Theme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: MIN_TOUCH,
        minWidth: 120,
        flexGrow: 1,
        flexShrink: 1,
        margin: 3,
        paddingHorizontal: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: primary ? theme.colors.accent : theme.colors.border,
        backgroundColor: primary ? theme.colors.accent : theme.colors.surface1,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      {/* A longer wording in another language wraps inside the button instead of being cut. */}
      <Text style={{ color: primary ? theme.colors.accentForeground : theme.colors.foreground, fontSize: FONT_CAPTION, fontWeight: "600", textAlign: "center", paddingVertical: 4 }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** One unresolved conflict on a data path the component writes. */
export interface FrameConflict {
  /** The input property bound to the path (`value`, or `start` / `end` of a DateRangeInput). */
  prop: string;
  path: string;
  entry: DraftEntry;
}

export interface ReviewFrameProps {
  def: ComponentDef;
  scope: FunctionScope;
  changes: readonly NodeChange[] | undefined;
  /**
   * The conflicts on the data paths the component's input properties are bound to: at most
   * one for an input with a `value`, one per day for a DateRangeInput (each path is a draft
   * and a conflict of its own).
   */
  conflicts: readonly FrameConflict[];
  /** The component writes more than one path: each conflict then names its part (`Start`). */
  severalInputs: boolean;
  /** Shown under a button whose agent action is paused. */
  blockedHint: string | null;
  children: ReactNode;
}

/**
 * The conflict on one path, with both values and the two choices. While it shows them where
 * they can be pressed and read, it registers its path in the form's `inlineConflicts`, and the
 * panel under the form lists that conflict without choices.
 */
function ConflictBox({ def, scope, conflict, part, reachable }: { def: ComponentDef; scope: FunctionScope; conflict: FrameConflict; part: string; reachable: boolean }) {
  const { theme, layout, t, stored, resolveConflict, reviewBusy, locked, inlineConflicts } = useRenderContext();
  const { path: conflictPath, entry } = conflict;
  const choicesPath = reachable ? conflictPath : null;
  // Registered before paint, so the panel never shows the choices a second time for a frame.
  useLayoutEffect(() => {
    if (choicesPath === null) return undefined;
    return inlineConflicts.register(choicesPath);
  }, [inlineConflicts, choicesPath]);

  const inset = leafMargin(layout);
  const texts = inlineConflictTexts(def, scope, conflictPath, entry);
  const mine = renderShown(texts.mine, stored);
  const theirs = renderShown(texts.theirs, stored);
  const small = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        marginHorizontal: inset,
        marginBottom: inset,
        padding: layout.compact ? 8 : 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.statusWarning,
        backgroundColor: theme.colors.surface2,
      }}
    >
      <Text selectable style={{ color: theme.colors.foreground, fontSize: FONT_SMALL, fontWeight: "600" }}>
        {part ? `${part}: ${t("conflict.title")}` : t("conflict.title")}
      </Text>
      <Text selectable style={[small, { marginTop: 4 }]} numberOfLines={3}>
        {`${t("conflict.mine")} `}
        <Text style={{ color: theme.colors.foreground }}>{mine}</Text>
      </Text>
      <Text selectable style={small} numberOfLines={3}>
        {`${t("conflict.theirs")} `}
        <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>{theirs}</Text>
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", margin: -3, marginTop: 5 }}>
        <ChoiceButton
          label={t("conflict.keepMine")}
          hint={t("conflict.keepMineHint", { value: mine })}
          disabled={reviewBusy || locked}
          onPress={() => resolveConflict(conflictPath, "mine")}
          theme={theme}
        />
        <ChoiceButton
          label={t("conflict.useTheirs")}
          hint={t("conflict.useTheirsHint", { value: theirs })}
          primary
          disabled={reviewBusy || locked}
          onPress={() => resolveConflict(conflictPath, "theirs")}
          theme={theme}
        />
      </View>
    </View>
  );
}

export function ReviewFrame({ def, scope, changes, conflicts, severalInputs, blockedHint, children }: ReviewFrameProps) {
  const { theme, layout, t, stored, unsavedPaths, maskedBases } = useRenderContext();

  // Compared as the canonical text (the same on every device); worded only to be shown. A path
  // holding a typed password reads the agent's value there, as on the server.
  const compared = withMaskedBases(scope, maskedBases);
  const lines: Line[] = [];
  for (const { propPath, entry } of changes ?? []) {
    // The user is overwriting this input right now; the server drops the highlight on save.
    if (entry.path !== undefined && unsavedPaths.has(entry.path)) continue;
    const now = displayValue(def, propPath, compared);
    // Reads like the acknowledged text again (for example after the user's own edit).
    if (matchesHash(now.text, entry.fromHash)) continue;
    const from = renderShown(entry.from, stored);
    const to = renderShown(now.shown, stored);
    lines.push({ key: propPath, part: partName(propPath, stored), from, to, kind: changeMarkKind(def.component, from, to) });
  }

  const showConflict = conflicts.length > 0;
  // The choices count as drawn only where they can be pressed and read: not inside a
  // pressable (a Button, a Modal's trigger, which takes no touches of its own) and not in a
  // part hidden from screen readers. Elsewhere the panel under the form keeps them.
  const outsidePressable = useSelectableText();
  const hiddenFromScreenReaders = useContext(ScreenReaderHiddenContext);
  const reachable = outsidePressable && !hiddenFromScreenReaders;

  const inset = leafMargin(layout);
  const marked = lines.length > 0 || showConflict;
  const small = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };

  return (
    <View
      style={[
        // Shrinks with its cell in a Row, so a long change line wraps instead of overflowing.
        { flexShrink: 1, minWidth: 0 },
        marked
          ? { borderLeftWidth: 3, borderLeftColor: theme.colors.statusWarning, paddingLeft: layout.compact ? 2 : 4, marginVertical: 2 }
          : null,
      ]}
    >
      {lines.length > 0 ? (
        <View style={{ marginHorizontal: inset, marginTop: 2 }} accessibilityLiveRegion="polite">
          {lines.map((line) => (
            <ChangeLine key={line.key} line={line} theme={theme} t={t} />
          ))}
        </View>
      ) : null}
      {children}
      {conflicts.map((conflict) => (
        <ConflictBox
          key={conflict.path}
          def={def}
          scope={scope}
          conflict={conflict}
          part={severalInputs ? partName(conflict.prop, stored) : ""}
          reachable={reachable}
        />
      ))}
      {blockedHint ? (
        <Text selectable style={[small, { marginHorizontal: inset, marginBottom: inset }]} accessibilityLiveRegion="polite">
          {blockedHint}
        </Text>
      ) : null}
    </View>
  );
}
