/** Small helpers used by several component renderers. */
import { Icon as PluginIcon } from "@getpaseo/plugin/client/ui";
import { useContext, useMemo, type ReactNode } from "react";
import { Text, View } from "react-native";
import { getPathOf, isDataBinding } from "../../shared/a2ui/dynamic";
import type { ComponentDef } from "../../shared/a2ui/types";
import type { FunctionScope } from "../../shared/functions/types";
import { resolvePath } from "../../shared/model/pointer";
import { say } from "../message";
import { QuestionTitleContext, useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_SMALL } from "../renderer/styles";
import { checkText, shownChecks, type ShownCheck } from "./check-text";
import { IconBoundary } from "./Icon";
import { inputName, shownLabel } from "./question-logic";
import type { Counter } from "./text-field-logic";

/** The input's name for screen readers: its label, else the title of the `Question` it is in. */
export function useInputName(label: string): string {
  return inputName(label, useContext(QuestionTitleContext));
}

/**
 * A Lucide icon by name for the renderer's own controls. A host that does not know the name
 * may throw; `fallback` (nothing by default) is drawn then, never a broken form.
 */
export function SafeIcon({ name, size, color, fallback = null }: { name: string; size: number; color: string; fallback?: ReactNode }) {
  return (
    <IconBoundary fallback={fallback}>
      <PluginIcon name={name} size={size} color={color} />
    </IconBoundary>
  );
}

/** Under a text field: its check messages on the left, its character counter on the right. */
export function FieldFooter({ failures, showErrors, counter }: { failures: ShownCheck[]; showErrors: boolean; counter: Counter | null }) {
  if (counter === null) return <CheckMessages failures={failures} visible={showErrors} />;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <CheckMessages failures={failures} visible={showErrors} />
      </View>
      <CharacterCounter counter={counter} />
    </View>
  );
}

/**
 * `132 / 200` under a field whose `@checks` state a character limit. Muted while there is
 * room, the warning colour from 90 % of the limit, the danger colour above it. Screen
 * readers are told only when it is close to or over the limit, not on every keystroke.
 */
export function CharacterCounter({ counter }: { counter: Counter }) {
  const { theme, t } = useRenderContext();
  const selectable = useSelectableText();
  const color = counter.state === "over" ? theme.colors.statusDanger : counter.state === "near" ? theme.colors.statusWarning : theme.colors.foregroundMuted;
  return (
    <Text
      selectable={selectable}
      accessibilityLabel={say(t, counter.spoken)}
      accessibilityLiveRegion={counter.state === "ok" ? "none" : "polite"}
      style={{ color, fontSize: FONT_SMALL, fontWeight: counter.state === "ok" ? "400" : "600", marginTop: 2, marginLeft: 8, fontVariant: ["tabular-nums"] }}
    >
      {counter.text}
    </Text>
  );
}

/** Absolute data path an input writes to, or null when its value is not a binding. */
export function boundPath(value: unknown, scope: FunctionScope): string | null {
  if (!isDataBinding(value)) return null;
  try {
    return resolvePath(getPathOf(value), scope.scopePath);
  } catch {
    return null;
  }
}

/**
 * The label an input draws: its own, or "" inside a `Question` whose title it only repeats.
 * The input keeps `label` as its accessibility label either way.
 */
export function useShownLabel(label: string): string {
  return shownLabel(label, useContext(QuestionTitleContext));
}

/** The title of the `Question` this input is drawn in, or null outside one. */
export function useQuestionTitle(): string | null {
  return useContext(QuestionTitleContext);
}

export function useFailingChecks(def: ComponentDef, scope: FunctionScope): ShownCheck[] {
  return useMemo(() => shownChecks(def, scope), [def, scope]);
}

/** Validation messages under an input; hidden until the field is edited or a submit was tried. */
export function CheckMessages({ failures, visible }: { failures: ShownCheck[]; visible: boolean }) {
  const { theme, t } = useRenderContext();
  const selectable = useSelectableText();
  if (!visible || failures.length === 0) return null;
  return (
    <View accessibilityLiveRegion="polite">
      {failures.map((failure) => (
        <Text
          key={failure.ruleIndex}
          selectable={selectable}
          style={{
            color:
              failure.severity === "warning"
                ? theme.colors.statusWarning
                : failure.severity === "info"
                  ? theme.colors.foregroundMuted
                  : theme.colors.statusDanger,
            fontSize: FONT_SMALL,
            marginTop: 2,
          }}
        >
          {checkText(failure, t) ?? t("checks.invalid")}
        </Text>
      ))}
    </View>
  );
}
