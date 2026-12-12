/**
 * The one voice typing controller of this app session (`./dictation.ts`), with the device's
 * raw-audio recorder and the upload registry. On a phone a dictation is interrupted and held
 * when the app goes to the background (the microphone is shared with Paseo's own dictation, and
 * the OS takes it from a background app); the desktop app and browsers keep listening while
 * another window is in front.
 */
import { AppState, Platform } from "react-native";
import { dictationAudioKey, forgetRecording } from "../components/recording-player";
import { createPcmRecorder, releasePreview } from "../media/sources";
import { DictationController } from "./dictation";
import { uploads } from "./uploads-instance";

export const dictation = new DictationController({
  createRecorder: (keepAudio) => createPcmRecorder({ keepAudio }),
  onBackground: (listener) => {
    if (Platform.OS === "web") return () => undefined;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") listener();
    });
    return () => subscription.remove();
  },
  adopt: (key, ref, previewUri) => uploads.adopt(key, ref, previewUri),
  releasePreview,
  // Used or discarded: the daemon side deleted its audio, and what was prepared here to play it goes.
  onResolved: (sessionId) => forgetRecording(dictationAudioKey(sessionId)),
});

/** For `useSyncExternalStore`: stable functions. */
export const subscribeDictation = (listener: () => void): (() => void) => dictation.subscribe(listener);
export const dictationVersion = (): number => dictation.getVersion();
