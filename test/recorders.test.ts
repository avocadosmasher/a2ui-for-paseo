/**
 * The raw-audio recorders let go of what they hold whenever they are released, also when they
 * never started: the browser's closes the stream its permission opened, and the phone's hands
 * the shared audio session back only if it took it (the app counts the session's holders, and
 * the composer's dictation shares the engine, so a release it never took could pull the session
 * from under the composer). Releasing twice does nothing more.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ OS: "web" as string }));
vi.mock("react-native", () => ({ Platform: platform, Linking: { openURL: async () => undefined }, TurboModuleRegistry: { get: () => null } }));

const g = globalThis as Record<string, unknown>;
const saved = { navigator: g.navigator, AudioContext: g.AudioContext, expo: g.expo };
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete g[key];
    else g[key] = value;
  }
});

describe("the browser's raw-audio recorder", () => {
  it("closes the stream the permission opened when it is cancelled before it starts", async () => {
    platform.OS = "web";
    const stopped: string[] = [];
    const stream = { getTracks: () => [{ stop: () => stopped.push("track") }] };
    Object.defineProperty(g, "navigator", { configurable: true, writable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
    g.AudioContext = function AudioContext() {};
    const { createWebPcmRecorder } = await import("../client/web");
    const recorder = createWebPcmRecorder({ keepAudio: false })!;
    expect(await recorder.permission()).toBe(true);
    await recorder.cancel();
    expect(stopped).toEqual(["track"]);
    await recorder.cancel();
    expect(stopped).toEqual(["track"]);
  });
});

describe("the phone's raw-audio recorder", () => {
  function fakeEngine() {
    const calls: string[] = [];
    const engine = {
      initialize: async () => {
        calls.push("initialize");
        return true;
      },
      toggleRecording: (on: boolean) => {
        calls.push(`toggleRecording(${on})`);
        return true;
      },
      startDictation: () => {
        calls.push("startDictation");
        return true;
      },
      isRecording: () => false,
      addListener: () => ({ remove: () => undefined }),
      requestMicrophonePermissionsAsync: async () => ({ granted: true }),
      releaseAudioSession: () => calls.push("releaseAudioSession"),
    };
    g.expo = { modules: { ExpoTwoWayAudio: engine } };
    return calls;
  }

  it("does not hand back an audio session it never took", async () => {
    platform.OS = "android";
    const calls = fakeEngine();
    const { createNativePcmRecorder } = await import("../client/media/native");
    const recorder = createNativePcmRecorder({ keepAudio: false })!;
    expect(await recorder.permission()).toBe(true);
    await recorder.cancel();
    expect(calls).toEqual([]);
  });

  it("hands it back once after it started, however often it is released", async () => {
    platform.OS = "android";
    const calls = fakeEngine();
    const { createNativePcmRecorder } = await import("../client/media/native");
    const recorder = createNativePcmRecorder({ keepAudio: false })!;
    await recorder.start();
    await recorder.stop();
    await recorder.cancel();
    expect(calls.filter((call) => call === "releaseAudioSession")).toHaveLength(1);
    expect(calls).toContain("toggleRecording(false)");
  });
});

describe("previews in the browser", () => {
  it("an object URL is revoked when its preview is let go of; other URIs are left alone", async () => {
    platform.OS = "web";
    const revoked: string[] = [];
    const url = globalThis.URL as unknown as { revokeObjectURL(uri: string): void };
    const original = url.revokeObjectURL;
    url.revokeObjectURL = (uri: string) => void revoked.push(uri);
    try {
      const { releaseWebPreview } = await import("../client/web");
      releaseWebPreview("blob:http://localhost/1234");
      releaseWebPreview("file:///cache/photo.jpg");
      expect(revoked).toEqual(["blob:http://localhost/1234"]);
    } finally {
      url.revokeObjectURL = original;
    }
  });
});
