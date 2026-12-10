/**
 * TRIAL SETTING: remove once the owner has picked a time picker (see
 * `client/components/time-picker/trial-setting.ts` for the full removal list).
 *
 * The settings document that chooses which candidate draws the time part of a `DateTimeInput`.
 * Shared because Paseo serves a settings document only if the plugin's server registers it
 * (`index.server.ts`); the client reads and writes it. Renderer-side only: nothing the agents
 * send or receive depends on it.
 */
import { defineSettings } from "@getpaseo/plugin";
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
