/**
 * Which style draws the time part of a `DateTimeInput`: steppers or wheels (the host-scoped
 * `time-picker` setting, `shared/time-picker-settings.ts`, chosen in Settings > Plugins > A2UI
 * for Paseo). Renderer-side only: what agents send and receive, and the stored value, are the
 * same for both. Read while loading or on any error: the steppers.
 */
import { useSettings } from "@getpaseo/plugin/client";
import { timePickerSettings, type TimePickerStyle } from "../../../shared/time-picker-settings";

export type { TimePickerStyle };

/** The style to draw; the steppers until the setting is read, and when it cannot be. */
export function useTimePickerStyle(): TimePickerStyle {
  const settings = useSettings(timePickerSettings);
  return settings.status === "ready" ? settings.values.style : "steppers";
}
