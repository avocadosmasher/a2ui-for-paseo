/**
 * Paseo serves a settings document to the client only if the plugin's server registers it:
 * a document the client reads but the server never registers fails at run time with
 * "does not contribute RPC settings.<id>.read". Every settings definition must be registered
 * in `index.server.ts`.
 */
import { describe, expect, it } from "vitest";
import serverSource from "../index.server.ts?raw";
import dictationSource from "../server/dictation/rpc.ts?raw";
import serverSettingsSource from "../server/settings.ts?raw";
import { promptSettings } from "../shared/settings";
import { TIME_PICKER_STYLES, timePickerSettings } from "../shared/time-picker-settings";
import { voiceTypingSettings } from "../shared/voice-typing-settings";

describe("every settings document the client reads is registered by the server", () => {
  it("the prompt settings are registered", () => {
    expect(promptSettings.id).toBeTruthy();
    expect(serverSettingsSource).toMatch(/registerSettings\(promptSettings\)/);
    expect(serverSource).toMatch(/registerPromptSettings\(server\)/);
  });

  it("the time picker settings are registered", () => {
    expect(timePickerSettings.id).toBe("time-picker");
    expect(serverSource).toMatch(/registerSettings\(timePickerSettings\)/);
  });

  it("the time picker setting offers steppers and wheels, steppers by default, one choice for the host", () => {
    expect(TIME_PICKER_STYLES).toEqual(["steppers", "wheels"]);
    expect(timePickerSettings.scope).toBe("host");
    expect(timePickerSettings.schema.parse({})).toEqual({ style: "steppers" });
    expect(timePickerSettings.schema.safeParse({ style: "grid" }).success).toBe(false);
  });

  it("the voice typing setting is registered", () => {
    expect(voiceTypingSettings.id).toBe("voice-typing");
    expect(dictationSource).toMatch(/registerSettings\(voiceTypingSettings\)/);
    expect(serverSource).toMatch(/registerDictation\(server, /);
  });

  it("voice typing is off unless the user turns it on, one choice for the host", () => {
    expect(voiceTypingSettings.scope).toBe("host");
    expect(voiceTypingSettings.schema.parse({})).toEqual({ enabled: false });
    expect(voiceTypingSettings.schema.parse({ enabled: true })).toEqual({ enabled: true });
    expect(voiceTypingSettings.schema.safeParse({ enabled: "yes" }).success).toBe(false);
  });
});
