/** Basic catalog `DateTimeInput`. No native date picker can be imported into a plugin, so the
 * field opens Paseo's modal (a sheet on phones) with a month grid and +/- steppers made of
 * 44 pt buttons. `enableDate`/`enableTime` choose the parts, `min`/`max` grey out and refuse
 * values outside the range, and the stored value is an ISO 8601 string (see `datetime-value.ts`).
 *
 * The stored value has no language. What the user reads (month and weekday names, the date
 * in the field) is worded from the locale files (`datetime-text.ts`), in the app's language. */
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import type { Translate } from "../message";
import { useRenderContext, useSelectableText, type Layout, type Theme } from "../renderer/context";
import { FONT_SMALL, leafMargin } from "../renderer/styles";
import { MonthGrid, MonthHeader, PickerField, TextButton, sameYmd, today } from "./calendar";
import { fullDateText, mediumDateText, outOfRangeText } from "./datetime-text";
import {
  dateAllowed,
  hmText,
  modeOf,
  parseBound,
  parseValue,
  valueAllowed,
  writeValue,
  type Bound,
  type Hms,
  type ParsedValue,
  type PickerMode,
  type Ymd,
} from "./datetime-value";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";
import type { TimePartProps } from "./time-picker/parts";
import { StepperTime } from "./time-picker/StepperTime";
import { timeAllowedOn } from "./time-picker/time-logic";
import { useTimePickerStyle, type TimePickerStyle } from "./time-picker/time-picker-style";
import { WheelTime } from "./time-picker/WheelTime";

/** The time part, by the `time-picker` setting: the steppers (default) or the wheels. */
const TIME_STYLES: Record<TimePickerStyle, (props: TimePartProps) => ReactNode> = {
  steppers: StepperTime,
  wheels: WheelTime,
};

function clockNow(): Hms {
  const now = new Date();
  return { hour: now.getHours(), minute: now.getMinutes(), second: 0 };
}

interface PickerProps {
  mode: PickerMode;
  initial: ParsedValue | null;
  min: Bound | null;
  max: Bound | null;
  theme: Theme;
  layout: Layout;
  /** Passed in: the host may draw the modal outside the form's React subtree. */
  t: Translate;
  onDone(value: string): void;
  /** Which style draws the time (the `time-picker` setting). */
  timeStyle: TimePickerStyle;
  /** A wheel holds a finger; the sheet's scroller must not scroll meanwhile. */
  onGrab(grabbed: boolean): void;
}

function Picker({ mode, initial, min, max, theme, layout, t, onDone, timeStyle, onGrab }: PickerProps) {
  const start = initial?.date ?? today();
  const [date, setDate] = useState<Ymd | null>(initial?.date ?? null);
  const [time, setTime] = useState<Hms>(initial?.time ?? clockNow());
  const [view, setView] = useState({ year: start.year, month: start.month });
  const showDate = mode !== "time";
  const showTime = mode !== "date";
  const effectiveDate = date ?? (mode === "datetime" ? start : null);
  const allowed = valueAllowed(mode, effectiveDate, showTime ? time : null, min, max);
  const canFinish = allowed && (mode === "time" || effectiveDate !== null);
  const finish = (nextDate: Ymd | null = effectiveDate, nextTime: Hms | null = showTime ? time : null) =>
    onDone(writeValue(mode, nextDate, nextTime, initial));
  const todayYmd = today();
  const TimePart = TIME_STYLES[timeStyle];
  const allowedTime = (candidate: Hms) => timeAllowedOn(mode, effectiveDate, candidate, min, max);
  // Return in a typed time: take it and finish, when "Done" could.
  const submitTime = (next: Hms) => {
    setTime(next);
    if (valueAllowed(mode, effectiveDate, next, min, max) && (mode === "time" || effectiveDate !== null)) finish(effectiveDate, next);
  };

  return (
    <View style={{ gap: 12 }}>
      {showDate ? (
        <View>
          <MonthHeader view={view} onChange={setView} theme={theme} t={t} />
          <MonthGrid
            view={view}
            theme={theme}
            t={t}
            look={(cell) => ({ role: sameYmd(date, cell) ? "single" : null, enabled: dateAllowed(cell, min, max), label: fullDateText(t, cell) })}
            onPick={(cell) => {
              setDate(cell);
              if (mode === "date") finish(cell, null);
            }}
          />
        </View>
      ) : null}
      {showTime ? (
        <View style={{ alignItems: "center" }}>
          <TimePart time={time} onChange={setTime} allowed={allowedTime} onSubmit={submitTime} onGrab={onGrab} theme={theme} layout={layout} t={t} />
        </View>
      ) : null}
      {!allowed ? (
        <Text selectable accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
          {outOfRangeText(t, min, max)}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        {showDate ? (
          <TextButton
            label={t("picker.today")}
            theme={theme}
            disabled={!dateAllowed(todayYmd, min, max)}
            onPress={() => {
              setDate(todayYmd);
              setView({ year: todayYmd.year, month: todayYmd.month });
              if (mode === "date") finish(todayYmd, null);
            }}
          />
        ) : null}
        {showTime ? <TextButton label={t("picker.now")} theme={theme} onPress={() => setTime(clockNow())} /> : null}
        <TextButton label={t("common.clear")} theme={theme} onPress={() => onDone("")} />
        {mode !== "date" ? <TextButton label={t("common.done")} primary theme={theme} disabled={!canFinish} onPress={() => finish()} /> : null}
      </View>
    </View>
  );
}

export function DateTimeInputComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths } = useRenderContext();
  const [open, setOpen] = useState(false);
  // The time picker style, and whether a wheel holds a finger (the sheet then does not scroll).
  const timeStyle = useTimePickerStyle();
  const [grabbed, setGrabbed] = useState(false);
  const label = def.label !== undefined ? evaluateString(def.label, scope).value : "";
  const shownName = useShownLabel(label);
  // Its own label, else the title of the Question it is in: names it and its picker's sheet.
  const name = useInputName(label);
  const selectable = useSelectableText();
  const value = evaluateString(def.value, scope).value.trim();
  const path = boundPath(def.value, scope);
  const failures = useFailingChecks(def, scope);
  const mode = modeOf(def.enableDate, def.enableTime);
  const min = def.min !== undefined ? parseBound(evaluateString(def.min, scope).value) : null;
  const max = def.max !== undefined ? parseBound(evaluateString(def.max, scope).value) : null;
  const parsed = value ? parseValue(value) : null;
  const disabled = locked || path === null;
  const showErrors = showAllErrors || (path !== null && touchedPaths.has(path));

  const placeholder = mode === "date" ? t("picker.selectDate") : mode === "time" ? t("picker.selectTime") : t("picker.selectDateTime");
  // The time is shown as the picker sets it (24 hours), the date in the app's language.
  const shown = !value
    ? ""
    : !parsed
      ? value
      : [parsed.date ? mediumDateText(t, parsed.date) : "", parsed.time && mode !== "date" ? hmText(parsed.time) : ""].filter(Boolean).join("  ");
  const title = name || (mode === "date" ? t("picker.date") : mode === "time" ? t("picker.time") : t("picker.dateTime"));
  const icon = mode === "time" ? "Clock" : "Calendar";
  const picker = (
    <Picker
      mode={mode}
      initial={parsed}
      min={min}
      max={max}
      theme={theme}
      layout={layout}
      t={t}
      timeStyle={timeStyle}
      onGrab={setGrabbed}
      onDone={(next) => {
        if (path) setValue(path, next);
        setOpen(false);
      }}
    />
  );

  return (
    <View style={{ margin: leafMargin(layout) }}>
      <PickerField
        shownName={shownName}
        selectable={selectable}
        text={shown}
        placeholder={placeholder}
        icon={icon}
        spoken={a11y.label ?? t("picker.value", { name: title, value: shown || t("picker.notSet") })}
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
        {timeStyle === "wheels" && mode !== "date" ? (
          // The wheels need a scroller they can stop while a finger is on them, so the
          // body is not the modal's scroller here but a ScrollView of its own.
          <Modal.Content scrollable={false} contentContainerStyle={{ padding: 0, gap: 0 }}>
            <ScrollView scrollEnabled={!grabbed} contentContainerStyle={{ padding: layout.compact ? 12 : 20 }}>
              {open ? picker : null}
            </ScrollView>
          </Modal.Content>
        ) : (
          <Modal.Content contentContainerStyle={{ padding: layout.compact ? 12 : 20 }}>{open ? picker : null}</Modal.Content>
        )}
      </Modal>
    </View>
  );
}
