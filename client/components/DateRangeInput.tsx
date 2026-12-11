/** The mix-in catalog's `DateRangeInput`: a period of whole days picked on one calendar with
 * two taps. The field and the picker are DateTimeInput's (`calendar.tsx`: the same field, the
 * same host `Modal`, a sheet on phones, the same month header and grid); what is selected,
 * enabled and said is decided in `date-range-logic.ts`.
 *
 * "Done" writes the two days to the paths `start` and `end` are bound to, each as an edit of
 * its own path (only a value that changed), so drafts, change tracking and conflicts work per
 * path. "Clear" empties both. The month shown moves only when the user moves it. */
import { Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import type { Translate } from "../message";
import { useRenderContext, useSelectableText, type Theme } from "../renderer/context";
import { FONT_SMALL, leafMargin } from "../renderer/styles";
import { MonthGrid, MonthHeader, PickerField, TextButton, today, type MonthView } from "./calendar";
import {
  EMPTY_SELECTION,
  dayEnabled,
  dayRole,
  daySpoken,
  initialMonth,
  lengthHint,
  pickDay,
  pickerPrompt,
  problemText,
  rangeLimits,
  rangeProblem,
  rangeSpoken,
  rangeText,
  readSelection,
  writtenValues,
  type RangeLimits,
  type RangeSelection,
} from "./date-range-logic";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";

interface PickerProps {
  initial: RangeSelection;
  limits: RangeLimits;
  theme: Theme;
  /** Passed in: the host may draw the modal outside the form's React subtree. */
  t: Translate;
  onDone(selection: RangeSelection): void;
}

function RangePicker({ initial, limits, theme, t, onDone }: PickerProps) {
  const [selection, setSelection] = useState<RangeSelection>(initial);
  // Read once: the month stays where the user puts it, also after the first tap.
  const [view, setView] = useState<MonthView>(() => initialMonth(initial, limits, today()));
  const problem = rangeProblem(selection, limits);
  const problemLine = problemText(t, problem, limits);
  const hint = lengthHint(t, limits);
  const muted = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };

  return (
    <View style={{ gap: 12 }}>
      <View>
        {/* Which tap comes next, or the period picked: read out as it changes. */}
        <Text selectable accessibilityLiveRegion="polite" style={{ color: theme.colors.foreground, fontSize: FONT_SMALL, fontWeight: "600" }}>
          {pickerPrompt(t, selection)}
        </Text>
        {hint ? (
          <Text selectable style={[muted, { marginTop: 2 }]}>
            {hint}
          </Text>
        ) : null}
      </View>
      <View>
        <MonthHeader view={view} onChange={setView} theme={theme} t={t} />
        <MonthGrid
          view={view}
          theme={theme}
          t={t}
          look={(cell) => {
            const role = dayRole(cell, selection);
            return { role, enabled: dayEnabled(cell, selection, limits), label: daySpoken(t, cell, role) };
          }}
          onPick={(cell) => setSelection((current) => pickDay(current, cell, limits))}
        />
      </View>
      {problemLine ? (
        <Text selectable accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
          {problemLine}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        <TextButton label={t("common.clear")} theme={theme} onPress={() => onDone(EMPTY_SELECTION)} />
        <TextButton label={t("common.done")} primary theme={theme} disabled={problem !== null} onPress={() => onDone(selection)} />
      </View>
    </View>
  );
}

export function DateRangeInputComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths } = useRenderContext();
  const [open, setOpen] = useState(false);
  const label = def.label !== undefined ? evaluateString(def.label, scope).value : "";
  const shownName = useShownLabel(label);
  // Its own label, else the title of the Question it is in: names it and its picker's sheet.
  const name = useInputName(label);
  const selectable = useSelectableText();
  const start = evaluateString(def.start, scope).value.trim();
  const end = evaluateString(def.end, scope).value.trim();
  const startPath = boundPath(def.start, scope);
  const endPath = boundPath(def.end, scope);
  const failures = useFailingChecks(def, scope);
  const limits = rangeLimits(
    def.min !== undefined ? evaluateString(def.min, scope).value : undefined,
    def.max !== undefined ? evaluateString(def.max, scope).value : undefined,
    evaluateSafe(def.minDays, scope).value,
    evaluateSafe(def.maxDays, scope).value,
  );
  // Both days are written: without both bindings the field is shown, not edited.
  const disabled = locked || startPath === null || endPath === null;
  const showErrors = showAllErrors || (startPath !== null && touchedPaths.has(startPath)) || (endPath !== null && touchedPaths.has(endPath));
  const shown = rangeText(t, start, end);
  const title = name || t("range.title");

  const finish = (selection: RangeSelection) => {
    const next = writtenValues(selection);
    // One edit per path, and only for a day that changed: each is its own draft and conflict.
    if (startPath && next.start !== start) setValue(startPath, next.start);
    if (endPath && next.end !== end) setValue(endPath, next.end);
    setOpen(false);
  };

  return (
    <View style={{ margin: leafMargin(layout) }}>
      <PickerField
        shownName={shownName}
        selectable={selectable}
        text={shown}
        placeholder={t("range.select")}
        icon="CalendarRange"
        spoken={a11y.label ?? t("picker.value", { name: title, value: rangeSpoken(t, start, end) || t("picker.notSet") })}
        hint={a11y.hint ?? (disabled ? undefined : t("picker.hint"))}
        disabled={disabled}
        locked={locked}
        open={open}
        invalid={showErrors && failures.length > 0}
        onOpen={() => setOpen(true)}
        theme={theme}
      />
      <CheckMessages failures={failures} visible={showErrors} />
      <Modal title={title} open={open} onOpenChange={setOpen}>
        <Modal.Content contentContainerStyle={{ padding: layout.compact ? 12 : 20 }}>
          {open ? <RangePicker initial={readSelection(start, end)} limits={limits} theme={theme} t={t} onDone={finish} /> : null}
        </Modal.Content>
      </Modal>
    </View>
  );
}
