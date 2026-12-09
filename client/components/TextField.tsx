/** Basic catalog `TextField` (shortText, longText, number, obscured). Uses Paseo's
 * TextInput so the on-screen keyboard can raise the field on phones.
 *
 * `number` and `obscured` are one fixed line. `shortText` and `longText` grow with their
 * content up to a cap (then scroll inside), show a character counter when their `@checks`
 * state a limit, and carry an expand button that opens the form's large editor
 * (`../renderer/FieldEditor.tsx`). A `shortText` value stays one line: it is drawn as a
 * wrapping input so the user sees all of it, the Return key ends editing, and a pasted
 * line break becomes a space. All of these decisions are pure functions in
 * `./text-field-logic.ts`; nothing about the stored value or its validation differs
 * between the variants. */
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useRef } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { CHECKS_KEY } from "../../shared/a2ui/spec";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { boundPath, CheckMessages, FieldFooter, SafeIcon, useFailingChecks, useInputName, useShownLabel } from "./shared";
import {
  counterOf,
  growthMode,
  inlineHeights,
  isGrowing,
  lengthLimit,
  mirrorText,
  SINGLE_LINE_INPUT,
  TEXT_LINE_HEIGHT,
  TEXT_PADDING_VERTICAL,
  valueToStore,
  variantOf,
  type GrowingVariant,
} from "./text-field-logic";
import type { ComponentProps } from "./types";

export function TextFieldComponent(props: ComponentProps) {
  const variant = variantOf(props.def.variant);
  return isGrowing(variant) ? <GrowingTextField {...props} variant={variant} /> : <FixedTextField {...props} variant={variant} />;
}

/** `number` and `obscured`: one 44 pt line, as before. */
function FixedTextField({ def, scope, a11y, variant }: ComponentProps & { variant: "number" | "obscured" }) {
  const { theme, layout, locked, setValue, showAllErrors, touchedPaths } = useRenderContext();
  const label = evaluateString(def.label, scope).value;
  const value = evaluateString(def.value, scope).value;
  const placeholder = def.placeholder !== undefined ? evaluateString(def.placeholder, scope).value : undefined;
  const path = boundPath(def.value, scope);
  const failures = useFailingChecks(def, scope);
  const editable = !locked && path !== null;
  const showErrors = showAllErrors || (path !== null && touchedPaths.has(path));
  const shown = useShownLabel(label);
  const inputName = useInputName(label);
  const selectable = useSelectableText();

  return (
    <View style={{ margin: leafMargin(layout) }}>
      {shown ? (
        <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION, marginBottom: 4 }}>{shown}</Text>
      ) : null}
      <TextInput
        value={value}
        // An obscured input says so with every edit: the server must never word its value as text.
        onChangeText={(text) => path && setValue(path, text, variant === "obscured" ? { masked: true } : undefined)}
        editable={editable}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.foregroundMuted}
        accessibilityLabel={a11y.label ?? inputName}
        accessibilityHint={a11y.hint}
        multiline={false}
        secureTextEntry={variant === "obscured"}
        keyboardType={variant === "number" ? "decimal-pad" : "default"}
        autoCapitalize={variant === "obscured" ? "none" : "sentences"}
        textAlignVertical="center"
        style={{
          minHeight: MIN_TOUCH,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: showErrors && failures.length ? theme.colors.statusDanger : theme.colors.border,
          backgroundColor: editable ? theme.colors.surface2 : theme.colors.surface1,
          color: theme.colors.foreground,
          fontSize: FONT_BODY,
        }}
      />
      <CheckMessages failures={failures} visible={showErrors} />
    </View>
  );
}

/** `shortText` and `longText`. */
function GrowingTextField({ def, scope, a11y, variant }: ComponentProps & { variant: GrowingVariant }) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths, openEditor } = useRenderContext();
  const label = evaluateString(def.label, scope).value;
  const value = evaluateString(def.value, scope).value;
  const placeholder = def.placeholder !== undefined ? evaluateString(def.placeholder, scope).value : undefined;
  const path = boundPath(def.value, scope);
  const failures = useFailingChecks(def, scope);
  const editable = !locked && path !== null;
  const showErrors = showAllErrors || (path !== null && touchedPaths.has(path));
  const singleLine = variant === "shortText";
  const heights = inlineHeights(variant, layout.compact);
  const mirrored = growthMode(Platform.OS) === "mirror";
  const limit = useMemo(() => lengthLimit(def[CHECKS_KEY], def.value, scope.scopePath), [def, scope.scopePath]);
  const counter = limit === null ? null : counterOf(evaluateSafe(def.value, scope).value, limit);
  const inputName = useInputName(label);
  const name = a11y.label ?? inputName;
  const shown = useShownLabel(label);
  const selectable = useSelectableText();

  // The text of the last edit, also when two edits arrive before the next render.
  const latest = useRef(value);
  latest.current = value;
  const onChangeText = (text: string) => {
    if (!path) return;
    // The text is stored exactly as the input reports it, on every change. Only an edit
    // that adds a line break to a one-line value is changed (see `valueToStore`).
    const next = valueToStore(text, latest.current, singleLine);
    if (next === null) return;
    latest.current = next;
    setValue(path, next);
  };

  // The same metrics for the input and for the mirror, so both wrap at the same places.
  // The right padding keeps the text clear of the expand button.
  const metrics = {
    fontSize: FONT_BODY,
    lineHeight: TEXT_LINE_HEIGHT,
    paddingTop: TEXT_PADDING_VERTICAL,
    paddingBottom: TEXT_PADDING_VERTICAL,
    paddingLeft: 12,
    paddingRight: MIN_TOUCH,
  };

  return (
    <View style={{ margin: leafMargin(layout) }}>
      {shown ? (
        <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION, marginBottom: 4 }}>{shown}</Text>
      ) : null}
      <View>
        <View
          style={{
            minHeight: heights.min,
            maxHeight: heights.max,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: showErrors && failures.length ? theme.colors.statusDanger : theme.colors.border,
            backgroundColor: editable ? theme.colors.surface2 : theme.colors.surface1,
            overflow: "hidden",
          }}
        >
          {mirrored ? (
            // Web: this invisible copy of the text gives the box its height (see `growthMode`).
            <Text
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              selectable={false}
              style={[metrics, { opacity: 0, color: theme.colors.foreground }]}
            >
              {mirrorText(value, placeholder)}
            </Text>
          ) : null}
          <TextInput
            value={value}
            onChangeText={onChangeText}
            editable={editable}
            placeholder={placeholder}
            placeholderTextColor={theme.colors.foregroundMuted}
            accessibilityLabel={name}
            accessibilityHint={a11y.hint}
            multiline
            {...(singleLine ? SINGLE_LINE_INPUT : null)}
            autoCapitalize="sentences"
            textAlignVertical={singleLine ? "center" : "top"}
            style={[
              metrics,
              { color: theme.colors.foreground },
              mirrored
                ? { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" }
                : // iOS and Android grow the input themselves between these two heights.
                  { minHeight: heights.min - 2, maxHeight: heights.max - 2 },
            ]}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(editable ? "field.expand" : "field.read", { name: name || t("field.unnamed") })}
          accessibilityHint={editable ? t("field.expandHint") : t("field.readHint")}
          onPress={() => openEditor({ componentId: def.id, scopePath: scope.scopePath, indexStack: scope.indexStack })}
          style={({ pressed }) => ({
            position: "absolute",
            top: 0,
            right: 0,
            width: MIN_TOUCH,
            height: MIN_TOUCH,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <SafeIcon
            name="Maximize2"
            size={16}
            color={theme.colors.foregroundMuted}
            fallback={
              <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {t("field.open")}
              </Text>
            }
          />
        </Pressable>
      </View>
      <FieldFooter failures={failures} showErrors={showErrors} counter={counter} />
    </View>
  );
}
