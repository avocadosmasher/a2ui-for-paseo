/**
 * Paseo serves a settings document to the client only if the plugin's server registers it:
 * a document the client reads but the server never registers fails at run time with
 * "does not contribute RPC settings.<id>.read". Every settings definition must be registered
 * in `index.server.ts`.
 */
import { describe, expect, it } from "vitest";
import serverSource from "../index.server.ts?raw";
import serverSettingsSource from "../server/settings.ts?raw";
import { promptSettings } from "../shared/settings";
import { timePickerTrialSettings } from "../shared/time-picker-trial";

describe("every settings document the client reads is registered by the server", () => {
  it("the prompt settings are registered", () => {
    expect(promptSettings.id).toBeTruthy();
    expect(serverSettingsSource).toMatch(/registerSettings\(promptSettings\)/);
    expect(serverSource).toMatch(/registerPromptSettings\(server\)/);
  });

  it("the time picker trial settings are registered", () => {
    expect(timePickerTrialSettings.id).toBe("time-picker-trial");
    expect(serverSource).toMatch(/registerSettings\(timePickerTrialSettings\)/);
  });
});
