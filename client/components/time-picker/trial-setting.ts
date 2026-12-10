/**
 * TRIAL SETTING: remove once the owner has picked a time picker.
 *
 * Which candidate draws the time part of a `DateTimeInput`. Renderer-side only: what agents
 * send and receive, and the stored value, are the same for every candidate. A separate
 * host-scoped document (not a field of `prompt`), so the server never reads it, and removing
 * it later touches nothing else; host scope means one switch applies on every device
 * (change `scope` to "device" to choose per device instead). Read while loading or on any
 * error: the current steppers.
 *
 * To remove: delete this file, `shared/time-picker-trial.ts` and its registration in
 * `index.server.ts` and the losing candidates, `client/settings/TimePickerTrialSettings.tsx`
 * and its use in `PromptSettings.tsx`, the `settings.timePicker*` messages, and pass the
 * winner directly in `DateTimeInput.tsx`.
 */
import { useSettings } from "@getpaseo/plugin/client";
import { timePickerTrialSettings, type TimePickerStyle } from "../../../shared/time-picker-trial";

export type { TimePickerStyle };

/** The candidate to draw; the steppers until the setting is read, and when it cannot be. */
export function useTimePickerStyle(): TimePickerStyle {
  const settings = useSettings(timePickerTrialSettings);
  return settings.status === "ready" ? settings.values.style : "steppers";
}
