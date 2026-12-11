/** What an inline text field is on a phone: a press target that looks like the field and opens
 * the form's editor (`../renderer/FieldEditor.tsx`: the docked input, whose expand icon
 * leads to the full-screen page). It never takes the keyboard itself.
 *
 * When the keyboard opens on a phone, Paseo moves the whole conversation up by the keyboard's
 * height without resizing or scrolling the list, and a plugin cannot scroll it: an inline input
 * in the lower half of the screen ends up behind the header. Typing therefore happens in a
 * surface the plugin owns (`inlineFieldMode` in `./text-field-logic.ts`). The web keeps its
 * inline inputs.
 *
 * The box is the inline field's: the same border (the danger colour while a check fails and is
 * shown), background (greyed when it cannot be typed in), padding and heights; the value, or the
 * placeholder in the muted colour, cut after `lines` lines. A password shows a dot per
 * character. Change marks and conflicts are drawn around the field by the review frame, as for
 * the inline input. */
import { Pressable, Text } from "react-native";
import { useRenderContext } from "../renderer/context";
import { FONT_BODY, MIN_TOUCH } from "../renderer/styles";
import { maskedText, TEXT_LINE_HEIGHT, TEXT_PADDING_VERTICAL } from "./text-field-logic";

export function PressField({
  name,
  value,
  placeholder,
  masked = false,
  editable,
  invalid,
  muted = false,
  lines,
  minHeight = MIN_TOUCH,
  maxHeight,
  paddingRight = 12,
  multiline = false,
  onPress,
}: {
  /** The field's name for a screen reader (its label, or the question's title). */
  name: string;
  value: string;
  placeholder?: string;
  /** An `obscured` field: dots on screen, "hidden" for a screen reader. */
  masked?: boolean;
  /** The field can be typed in; otherwise the press does nothing, as a locked inline input took no typing. */
  editable: boolean;
  /** A failing check is shown: the danger border. */
  invalid: boolean;
  /** Greyed text that is not part of the answer (the free-text row while it is not selected). */
  muted?: boolean;
  lines: number;
  minHeight?: number;
  maxHeight?: number;
  /** Room on the right, e.g. for the expand button laid over the box. */
  paddingRight?: number;
  /** A multi-line field: text starts at the top left, as the inline input's did (`textAlignVertical="top"`); a one-line field is centred. */
  multiline?: boolean;
  onPress(): void;
}) {
  const { theme, t } = useRenderContext();
  const empty = value === "";
  const shown = empty ? (placeholder ?? "") : masked ? maskedText(value) : value;
  const spoken = empty ? t("stored.token.empty") : masked ? t("stored.token.hidden") : value;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("field.pressLabel", { name: name || t("field.unnamed"), value: spoken })}
      accessibilityHint={editable ? t("field.pressHint") : undefined}
      accessibilityState={{ disabled: !editable }}
      disabled={!editable}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight,
        maxHeight,
        justifyContent: multiline ? "flex-start" : "center",
        paddingLeft: 12,
        paddingRight,
        paddingVertical: TEXT_PADDING_VERTICAL,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: invalid ? theme.colors.statusDanger : theme.colors.border,
        backgroundColor: editable ? theme.colors.surface2 : theme.colors.surface1,
        overflow: "hidden",
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text
        numberOfLines={lines}
        ellipsizeMode="tail"
        style={{ color: empty || muted ? theme.colors.foregroundMuted : theme.colors.foreground, fontSize: FONT_BODY, lineHeight: TEXT_LINE_HEIGHT }}
      >
        {shown || " "}
      </Text>
    </Pressable>
  );
}
