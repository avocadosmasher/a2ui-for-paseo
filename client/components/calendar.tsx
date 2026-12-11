/**
 * The pieces both date pickers draw (`DateTimeInput` and the mix-in's `DateRangeInput`): the
 * field that opens the picker, the 44 pt buttons, the month header with its steppers, the
 * weekday initials and the month grid. One look and one theme for both; the decisions about
 * which day is selected, enabled or inside a period stay with each component
 * (`datetime-value.ts`, `date-range-logic.ts`) and reach the grid as a `DayLook` per day.
 *
 * Words come from the locale files (`datetime-text.ts`), never `Intl`.
 */
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { Translate } from "../message";
import type { Theme } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, FONT_SMALL, MIN_TOUCH } from "../renderer/styles";
import { monthYearText, weekdayInitials } from "./datetime-text";
import { monthGrid, shiftMonth, type Ymd } from "./datetime-value";
import { SafeIcon } from "./shared";

/**
 * The field of a date picker in the form: its label (unless a Question's title already says
 * it), then a 44 pt box with the value or the placeholder and an icon. A press opens the
 * picker; the box is greyed out and inert when the field cannot be edited.
 */
export function PickerField({
  shownName,
  selectable,
  text,
  placeholder,
  icon,
  spoken,
  hint,
  disabled,
  locked,
  open,
  invalid,
  onOpen,
  theme,
}: {
  shownName: string;
  selectable: boolean;
  /** The value as the field shows it; "" shows the placeholder. */
  text: string;
  placeholder: string;
  icon: string;
  /** What a screen reader says for the field: its name and its value. */
  spoken: string;
  hint: string | undefined;
  disabled: boolean;
  locked: boolean;
  open: boolean;
  /** A check fails and its message is shown: the border says so too. */
  invalid: boolean;
  onOpen(): void;
  theme: Theme;
}) {
  return (
    <>
      {shownName ? (
        <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION, marginBottom: 4 }}>
          {shownName}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={spoken}
        accessibilityHint={hint}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={onOpen}
        style={({ pressed }) => ({
          minHeight: MIN_TOUCH,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 12,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: invalid ? theme.colors.statusDanger : theme.colors.border,
          backgroundColor: disabled ? theme.colors.surface1 : theme.colors.surface2,
          opacity: pressed ? 0.8 : disabled && !locked ? 0.6 : 1,
        })}
      >
        <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: text ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: FONT_BODY }}>
          {text || placeholder}
        </Text>
        <SafeIcon name={icon} size={18} color={theme.colors.foregroundMuted} fallback={<SafeIcon name="Calendar" size={18} color={theme.colors.foregroundMuted} />} />
      </Pressable>
    </>
  );
}

/** The device's today, as a day of the grid. */
export function today(): Ymd {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

export function sameYmd(a: Ymd | null, b: Ymd | null): boolean {
  return a !== null && b !== null && a.year === b.year && a.month === b.month && a.day === b.day;
}

export function IconButton({ icon, label, onPress, disabled, theme }: { icon: string; label: string; onPress(): void; disabled?: boolean; theme: Theme }) {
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

export function TextButton({ label, onPress, theme, primary, disabled }: { label: string; onPress(): void; theme: Theme; primary?: boolean; disabled?: boolean }) {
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

/** The month shown: a year and a month (1 to 12). */
export interface MonthView {
  year: number;
  month: number;
}

/** Previous year, previous month, the month's name, next month, next year. */
export function MonthHeader({ view, onChange, theme, t }: { view: MonthView; onChange(view: MonthView): void; theme: Theme; t: Translate }) {
  const move = (delta: number) => onChange(shiftMonth(view.year, view.month, delta));
  return (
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
  );
}

/**
 * How one day of the grid is drawn. `role` places it in a selection: `single` is a selected
 * day on its own (DateTimeInput's choice, a one-day period), `start` and `end` the two ends of
 * a period, `inside` a day between them (drawn on a band that joins the ends).
 */
export interface DayLook {
  role: "single" | "start" | "end" | "inside" | null;
  enabled: boolean;
  /** What a screen reader says for the day (its date, and its place in a period). */
  label: string;
}

/** The band behind a period: from the middle of its first day to the middle of its last, across the days between. */
function Band({ role, theme }: { role: DayLook["role"]; theme: Theme }) {
  if (role !== "start" && role !== "end" && role !== "inside") return null;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 1,
        bottom: 1,
        left: role === "start" ? "50%" : 0,
        right: role === "end" ? "50%" : 0,
        backgroundColor: theme.colors.accent,
        opacity: 0.18,
      }}
    />
  );
}

/**
 * The weekday initials and the weeks of `view`, Sunday first. Each day is drawn as `look`
 * says; a tap on an enabled day calls `onPick`. Today has an accent outline when it is not
 * selected.
 */
export function MonthGrid({ view, look, onPick, theme, t }: { view: MonthView; look(day: Ymd): DayLook; onPick(day: Ymd): void; theme: Theme; t: Translate }) {
  const todayYmd = today();
  return (
    <View>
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
            if (day === null) return <View key={column} style={{ flex: 1, height: MIN_TOUCH + 2 }} />;
            const cell: Ymd = { year: view.year, month: view.month, day };
            const { role, enabled, label } = look(cell);
            const filled = role === "single" || role === "start" || role === "end";
            const isToday = sameYmd(todayYmd, cell);
            return (
              <View key={column} style={{ flex: 1, padding: 1 }}>
                <Band role={role} theme={theme} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: filled, disabled: !enabled }}
                  disabled={!enabled}
                  onPress={() => onPick(cell)}
                  style={({ pressed }) => ({
                    height: MIN_TOUCH,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 8,
                    borderWidth: isToday && !filled ? 1 : 0,
                    borderColor: theme.colors.accent,
                    backgroundColor: filled ? theme.colors.accent : "transparent",
                    opacity: !enabled ? 0.3 : pressed ? 0.7 : 1,
                  })}
                >
                  <Text style={{ color: filled ? theme.colors.accentForeground : theme.colors.foreground, fontSize: FONT_BODY, fontWeight: filled ? "700" : "400" }}>{day}</Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
