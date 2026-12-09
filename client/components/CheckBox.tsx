/** Basic catalog `CheckBox`: a full-width tap target with a box and label. */
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { evaluateBoolean, evaluateString } from "../../shared/eval/evaluate";
import { useRenderContext } from "../renderer/context";
import { FONT_BODY, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";

export function CheckBoxComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, locked, setValue, showAllErrors, touchedPaths } = useRenderContext();
  const checked = evaluateBoolean(def.value, scope).value;
  const label = evaluateString(def.label, scope).value;
  const path = boundPath(def.value, scope);
  const failures = useFailingChecks(def, scope);
  const disabled = locked || path === null;
  // Inside a Question whose title it repeats, the box stands alone under the title.
  const shown = useShownLabel(label);
  const name = useInputName(label);

  return (
    <View style={{ margin: leafMargin(layout) }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={a11y.label ?? name}
        accessibilityHint={a11y.hint}
        accessibilityState={{ checked, disabled }}
        disabled={disabled}
        onPress={() => path && setValue(path, !checked)}
        // No dimming while pressed: the mark changes at once, and a dim on top of that
        // reads as the row blinking.
        style={{
          minHeight: MIN_TOUCH,
          flexDirection: "row",
          alignItems: "center",
          opacity: disabled && !locked ? 0.6 : 1,
        }}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 5,
            borderWidth: 2,
            borderColor: checked ? theme.colors.accent : theme.colors.foregroundMuted,
            backgroundColor: checked ? theme.colors.accent : "transparent",
            alignItems: "center",
            justifyContent: "center",
            marginRight: 10,
          }}
        >
          {checked ? <Icon name="Check" size={16} color={theme.colors.accentForeground} /> : null}
        </View>
        {shown ? <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: FONT_BODY }}>{shown}</Text> : null}
      </Pressable>
      <CheckMessages failures={failures} visible={showAllErrors || (path !== null && touchedPaths.has(path))} />
    </View>
  );
}
