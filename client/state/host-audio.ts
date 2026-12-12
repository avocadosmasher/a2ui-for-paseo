/**
 * Paseo's own audio output for plugins (`PluginClientContext.playAudio` of the plugin SDK): a
 * base64 audio file played on this client through the app's audio engine, the path Paseo plays
 * its own encoded audio on (`playEncodedAudio` in Paseo's `audio-engine.native.ts`: the audio
 * mode set for playback, expo-audio's `createAudioPlayer` on a cache file, load and decode
 * failures reported). It resolves when the audio ended and rejects with why it could not play.
 * It cannot be paused or stopped. Set by `index.client.tsx` when the plugin is installed.
 */
export type HostPlayAudio = (source: { base64: string; mimeType: string }) => Promise<void>;

let current: HostPlayAudio | null = null;

export function setHostPlayAudio(play: HostPlayAudio | null): void {
  current = play;
}

/** The app's `playAudio`, or null on a Paseo without it. */
export function hostPlayAudio(): HostPlayAudio | null {
  return current;
}
