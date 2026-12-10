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
 * To remove: delete this file and the losing candidates, `client/settings/TimePickerTrialSettings.tsx`
 * and its use in `PromptSettings.tsx`, the `settings.timePicker*` messages, and pass the
 * winner directly in `DateTimeInput.tsx`.
 */
import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { z } from "zod";

export const TIME_PICKER_STYLES = ["steppers", "list", "grid", "wheels"] as const;
export type TimePickerStyle = (typeof TIME_PICKER_STYLES)[number];

export const timePickerTrialSettings = defineSettings({
  id: "time-picker-trial",
  scope: "host",
  version: 1,
  schema: z.object({
    style: z.enum(TIME_PICKER_STYLES).default("steppers"),
  }),
});

/** The candidate to draw; the steppers until the setting is read, and when it cannot be. */
export function useTimePickerStyle(): TimePickerStyle {
  const settings = useSettings(timePickerTrialSettings);
  return settings.status === "ready" ? settings.values.style : "steppers";
}
