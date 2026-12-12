/**
 * The settings document of voice typing ("Voice typing (experimental)"): off by default. When
 * on, text fields get a microphone button and a `VoiceInput` recording gets its words, both
 * through Paseo's own speech recognition on the computer that runs Paseo (see "Voice typing"
 * in ARCHITECTURE.md). Host-scoped: one choice for every device of this computer. The server
 * registers it (Paseo serves a settings document only then) and reads it before it starts a
 * dictation; the client reads it to draw the buttons.
 */
import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const voiceTypingSettings = defineSettings({
  id: "voice-typing",
  scope: "host",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(false),
  }),
});
