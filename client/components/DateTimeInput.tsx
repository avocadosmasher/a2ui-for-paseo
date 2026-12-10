/** Basic catalog `DateTimeInput`. No native date picker can be imported into a plugin, so the
 * field opens Paseo's modal (a sheet on phones) with a month grid and +/- steppers made of
 * 44 pt buttons. `enableDate`/`enableTime` choose the parts, `min`/`max` grey out and refuse
 * values outside the range, and the stored value is an ISO 8601 string (see `datetime-value.ts`).
 *
 * The stored value has no language. What the user reads (month and weekday names, the date
 * in the field) is worded from the locale files (`datetime-text.ts`), in the app's language. */
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import type { Translate } from "../message";
import { useRenderContext, useSelectableText, type Layout, type Theme } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, FONT_SMALL, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { fullDateText, mediumDateText, monthYearText, weekdayInitials } from "./datetime-text";
import {
  dateAllowed,
  hmText,
  modeOf,
  monthGrid,
  parseBound,
  parseValue,
  shiftMonth,
  valueAllowed,
  writeValue,
  ymdText,
  type Bound,
  type Hms,
  type ParsedValue,
  type PickerMode,
  type Ymd,
} from "./datetime-value";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";
import { GridTime } from "./time-picker/GridTime";
import { ListTime } from "./time-picker/ListTime";
import type { TimePartProps } from "./time-picker/parts";
import { timeAllowedOn } from "./time-picker/time-logic";
import { useTimePickerStyle, type TimePickerStyle } from "./time-picker/trial-setting";
import { WheelTime } from "./time-picker/WheelTime";

/** TRIAL: the candidates for the time part besides the steppers ("steppers", drawn below). */
const TIME_CANDIDATES: Record<Exclude<TimePickerStyle, "steppers">, (props: TimePartProps) => ReactNode> = {
  list: ListTime,
  grid: GridTime,
  wheels: WheelTime,
};

function today(): Ymd {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}
function clockNow(): Hms {
  const now = new Date();
  return { hour: now.getHours(), minute: now.getMinutes(), second: 0 };
}

function IconButton({ icon, label, onPress, disabled, theme }: { icon: string; label: string; onPress(): void; disabled?: boolean; theme: Theme }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: MIN_TOUCH,
        height: MIN_TOUCH,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: MIN_TOUCH / 2,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <Icon name={icon} size={20} color={theme.colors.foreground} />
    </Pressable>
  );
}

function TextButton({ label, onPress, theme, primary, disabled }: { label: string; onPress(): void; theme: Theme; primary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: MIN_TOUCH,
        paddingHorizontal: 18,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? theme.colors.accent : theme.colors.surface2,
        borderWidth: primary ? 0 : 1,
        borderColor: theme.colors.border,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ color: primary ? theme.colors.accentForeground : theme.colors.foreground, fontSize: FONT_BODY, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/** `- 14 +` that wraps around at both ends. `label` names what is stepped ("hour"). */
function Stepper({ label, value, size, onChange, theme, t }: { label: string; value: number; size: number; onChange(value: number): void; theme: Theme; t: Translate }) {
  const wrap = (delta: number) => onChange((((value + delta) % size) + size) % size);
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }} accessible={false}>
      <IconButton icon="Minus" label={t("picker.decrease", { name: label })} onPress={() => wrap(-1)} theme={theme} />
      <Text
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: String(value).padStart(2, "0") }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => wrap(event.nativeEvent.actionName === "increment" ? 1 : -1)}
        style={{ minWidth: 40, textAlign: "center", color: theme.colors.foreground, fontSize: 22, fontWeight: "600" }}
      >
        {String(value).padStart(2, "0")}
      </Text>
      <IconButton icon="Plus" label={t("picker.increase", { name: label })} onPress={() => wrap(1)} theme={theme} />
    </View>
  );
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
  /** TRIAL: which candidate draws the time (`time-picker/trial-setting.ts`). */
  timeStyle: TimePickerStyle;
  /** TRIAL: a wheel holds a finger; the sheet's scroller must not scroll meanwhile. */
  onGrab(grabbed: boolean): void;
}

function outOfRangeText(t: Translate, min: Bound | null, max: Bound | null): string {
  if (min && max) return t("picker.outOfRangeBetween", { min: boundText(min), max: boundText(max) });
  if (min) return t("picker.outOfRangeFrom", { min: boundText(min) });
  if (max) return t("picker.outOfRangeUntil", { max: boundText(max) });
  return t("picker.outOfRange");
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
  const move = (delta: number) => setView((current) => shiftMonth(current.year, current.month, delta));
  const todayYmd = today();
  const TimeCandidate = timeStyle === "steppers" ? null : TIME_CANDIDATES[timeStyle];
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
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <IconButton icon="ChevronsLeft" label={t("picker.previousYear")} onPress={() => move(-12)} theme={theme} />
            <IconButton icon="ChevronLeft" label={t("picker.previousMonth")} onPress={() => move(-1)} theme={theme} />
            {/* Takes the room the four 44 pt buttons leave; a long month name shrinks instead of pushing them out. */}
            <Text
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{ flex: 1, minWidth: 0, textAlign: "center", color: theme.colors.foreground, fontSize: FONT_BODY, fontWeight: "700" }}
            >
              {monthYearText(t, view.year, view.month)}
            </Text>
            <IconButton icon="ChevronRight" label={t("picker.nextMonth")} onPress={() => move(1)} theme={theme} />
            <IconButton icon="ChevronsRight" label={t("picker.nextYear")} onPress={() => move(12)} theme={theme} />
          </View>
          <View style={{ flexDirection: "row" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {weekdayInitials(t).map((name, index) => (
              <Text key={index} style={{ flex: 1, textAlign: "center", color: theme.colors.foregroundMuted, fontSize: FONT_SMALL, paddingVertical: 4 }}>
                {name}
              </Text>
            ))}
          </View>
          {monthGrid(view.year, view.month).map((week, row) => (
            <View key={row} style={{ flexDirection: "row" }}>
              {week.map((day, column) => {
                if (day === null) return <View key={column} style={{ flex: 1, height: MIN_TOUCH }} />;
                const cell: Ymd = { year: view.year, month: view.month, day };
                const selected = date !== null && date.year === cell.year && date.month === cell.month && date.day === cell.day;
                const isToday = todayYmd.year === cell.year && todayYmd.month === cell.month && todayYmd.day === cell.day;
                const enabled = dateAllowed(cell, min, max);
                return (
                  <Pressable
                    key={column}
                    accessibilityRole="button"
                    accessibilityLabel={fullDateText(t, cell)}
                    accessibilityState={{ selected, disabled: !enabled }}
                    disabled={!enabled}
                    onPress={() => {
                      setDate(cell);
                      if (mode === "date") finish(cell, null);
                    }}
                    style={({ pressed }) => ({
                      flex: 1,
                      height: MIN_TOUCH,
                      margin: 1,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 8,
                      borderWidth: isToday && !selected ? 1 : 0,
                      borderColor: theme.colors.accent,
                      backgroundColor: selected ? theme.colors.accent : "transparent",
                      opacity: !enabled ? 0.3 : pressed ? 0.7 : 1,
                    })}
                  >
                    <Text style={{ color: selected ? theme.colors.accentForeground : theme.colors.foreground, fontSize: FONT_BODY, fontWeight: selected ? "700" : "400" }}>{day}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
      {showTime && TimeCandidate ? (
        <View style={{ alignItems: "center" }}>
          <TimeCandidate time={time} onChange={setTime} allowed={allowedTime} onSubmit={submitTime} onGrab={onGrab} theme={theme} layout={layout} t={t} />
        </View>
      ) : showTime ? (
        <View style={{ alignItems: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap" }}>
            <Stepper label={t("picker.hour")} value={time.hour} size={24} onChange={(hour) => setTime({ ...time, hour })} theme={theme} t={t} />
            <Text style={{ color: theme.colors.foreground, fontSize: 22, fontWeight: "700", marginHorizontal: 2 }}>:</Text>
            <Stepper label={t("picker.minute")} value={time.minute} size={60} onChange={(minute) => setTime({ ...time, minute })} theme={theme} t={t} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center" }}>
            {[0, 15, 30, 45].map((minute) => {
              const selected = time.minute === minute;
              return (
                <Pressable
                  key={minute}
                  accessibilityRole="button"
                  accessibilityLabel={t("picker.setMinutes", { minute })}
                  accessibilityState={{ selected }}
                  onPress={() => setTime({ ...time, minute })}
                  style={{ minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, margin: 2, paddingHorizontal: 12, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: selected ? theme.colors.accent : theme.colors.border, backgroundColor: selected ? theme.colors.accent : theme.colors.surface2 }}
                >
                  <Text style={{ color: selected ? theme.colors.accentForeground : theme.colors.foreground, fontSize: FONT_CAPTION + 1 }}>:{String(minute).padStart(2, "0")}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {!allowed ? (
        <Text selectable accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
          {outOfRangeText(t, min, max)}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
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
        {showTime && timeStyle !== "list" ? <TextButton label={t("picker.now")} theme={theme} onPress={() => setTime(clockNow())} /> : null}
        <TextButton label={t("common.clear")} theme={theme} onPress={() => onDone("")} />
        {mode !== "date" ? <TextButton label={t("common.done")} primary theme={theme} disabled={!canFinish} onPress={() => finish()} /> : null}
      </View>
    </View>
  );
}

function boundText(bound: Bound): string {
  return [bound.date ? ymdText(bound.date) : "", bound.time ? hmText(bound.time) : ""].filter(Boolean).join(" ");
}

export function DateTimeInputComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths } = useRenderContext();
  const [open, setOpen] = useState(false);
  // TRIAL: the time picker candidate, and whether a wheel holds a finger (the sheet then does not scroll).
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
      {shownName ? (
        <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION, marginBottom: 4 }}>
          {shownName}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11y.label ?? t("picker.value", { name: title, value: shown || t("picker.notSet") })}
        accessibilityHint={a11y.hint ?? (disabled ? undefined : t("picker.hint"))}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          minHeight: MIN_TOUCH,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 12,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: showErrors && failures.length ? theme.colors.statusDanger : theme.colors.border,
          backgroundColor: disabled ? theme.colors.surface1 : theme.colors.surface2,
          opacity: pressed ? 0.8 : disabled && !locked ? 0.6 : 1,
        })}
      >
        <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: shown ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: FONT_BODY }}>
          {shown || placeholder}
        </Text>
        <Icon name={icon} size={18} color={theme.colors.foregroundMuted} />
      </Pressable>
      <CheckMessages failures={failures} visible={showErrors} />
      <Modal title={title} open={open} onOpenChange={setOpen}>
        {timeStyle === "wheels" && mode !== "date" ? (
          // TRIAL: the wheels need a scroller they can stop while a finger is on them, so the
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
