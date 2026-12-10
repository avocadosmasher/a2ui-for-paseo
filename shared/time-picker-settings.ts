/**
 * The settings document that chooses how the time part of a `DateTimeInput` picker is drawn:
 * steppers (default) or wheels. Shared because Paseo serves a settings document only if the
 * plugin's server registers it (`index.server.ts`); the client reads and writes it.
 * Renderer-side only: nothing the agents send or receive depends on it. Host-scoped, so one
 * choice applies on every device.
 */
import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const TIME_PICKER_STYLES = ["steppers", "wheels"] as const;
export type TimePickerStyle = (typeof TIME_PICKER_STYLES)[number];

export const timePickerSettings = defineSettings({
  id: "time-picker",
  scope: "host",
  version: 1,
  schema: z.object({
    style: z.enum(TIME_PICKER_STYLES).default("steppers"),
  }),
});
