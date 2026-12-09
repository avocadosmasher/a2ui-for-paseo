/** Basic catalog `Button`. An `action.event` is sent to the agent through the server
 * (submit); a failing `@checks` rule disables the button and shows why. */
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { blockingChecks } from "../../shared/eval/evaluate";
import { ContentColorContext, InsidePressableContext, useRenderContext, useSelectableText } from "../renderer/context";
import { Node } from "../renderer/Node";
import { FONT_SMALL, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { checkText } from "./check-text";
import { useFailingChecks } from "./shared";
import type { ComponentProps } from "./types";

export function ButtonComponent({ def, scope, depth, a11y }: ComponentProps) {
  const { theme, layout, t, locked, busyComponentId, triggerAction } = useRenderContext();
  const failures = useFailingChecks(def, scope);
  const selectable = useSelectableText();
  // Why the button cannot be pressed: the first failing check, in its own words when it has any.
  const reason = failures[0] ? checkText(failures[0], t) : null;
  const isEvent = typeof def.action === "object" && def.action !== null && "event" in def.action;
  const busy = busyComponentId === def.id;
  // Agent actions are what "submitted" locks; local functions stay usable.
  const disabled = blockingChecks(failures).length > 0 || busy || busyComponentId !== null || (locked && isEvent);
  const variant = def.variant === "primary" || def.variant === "borderless" ? def.variant : "default";
  const background =
    variant === "primary" ? theme.colors.accent : variant === "borderless" ? "transparent" : theme.colors.surface2;
  const contentColor =
    variant === "primary" ? theme.colors.accentForeground : variant === "borderless" ? theme.colors.accent : theme.colors.foreground;

  return (
    <View style={{ margin: leafMargin(layout), alignSelf: layout.compact ? "stretch" : "flex-start" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11y.label}
        accessibilityHint={a11y.hint ?? (reason || undefined)}
        accessibilityState={{ disabled, busy }}
        disabled={disabled}
        onPress={() => triggerAction(def, scope)}
        style={({ pressed }) => ({
          minHeight: MIN_TOUCH,
          paddingHorizontal: 16,
          borderRadius: 8,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: background,
          borderWidth: variant === "default" ? 1 : 0,
          borderColor: theme.colors.border,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        })}
      >
        {busy ? <ActivityIndicator size="small" color={contentColor} style={{ marginRight: 8 }} /> : null}
        <ContentColorContext.Provider value={contentColor}>
          {/* Text inside is not selectable: a long press or a drag would compete with the press. */}
          <InsidePressableContext.Provider value={true}>
            {typeof def.child === "string" ? <Node id={def.child} scope={scope} depth={depth + 1} /> : null}
          </InsidePressableContext.Provider>
        </ContentColorContext.Provider>
      </Pressable>
      {failures.length > 0 && !locked ? (
        <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL, marginTop: 4 }}>
          {reason ?? t("checks.incomplete")}
        </Text>
      ) : null}
    </View>
  );
}
