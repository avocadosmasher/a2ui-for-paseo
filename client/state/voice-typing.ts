/**
 * Whether voice typing is on and works here: the setting (Settings > Plugins > A2UI for Paseo,
 * off by default), a device that can record raw audio, and Paseo's dictation answering on the
 * daemon (`dictation.status`, asked once and remembered for a while, so a form with many fields
 * asks once). Fields draw their microphone button only when all three hold.
 */
import { useSettings } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState } from "react";
import { voiceTypingSettings } from "../../shared/voice-typing-settings";
import { pcmCapable } from "../media/sources";
import type { DictationTransport } from "./dictation";

export interface VoiceTyping {
  transport: DictationTransport;
  /** The microphone buttons are drawn. */
  available: boolean;
}

export interface DictationStatus {
  available: boolean;
  reason?: string;
  detail?: string;
}

/** How long an answer of `dictation.status` is used before it is asked again. */
const STATUS_TTL_MS = 30_000;
let remembered: { status: DictationStatus; at: number } | null = null;
let asking: Promise<DictationStatus> | null = null;

/** Paseo's dictation as the daemon side reports it; remembered for `STATUS_TTL_MS`. */
export function dictationStatus(ask: () => Promise<DictationStatus>, fresh = false): Promise<DictationStatus> {
  if (!fresh && remembered && Date.now() - remembered.at < STATUS_TTL_MS) return Promise.resolve(remembered.status);
  asking ??= ask()
    .catch((error: unknown): DictationStatus => ({ available: false, reason: "daemon", detail: error instanceof Error ? error.message : String(error) }))
    .then((status) => {
      remembered = { status, at: Date.now() };
      return status;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}

export function useVoiceTyping(transport: DictationTransport): VoiceTyping {
  const settings = useSettings(voiceTypingSettings);
  const enabled = settings.status === "ready" && settings.values.enabled;
  const capable = useMemo(pcmCapable, []);
  const [available, setAvailable] = useState(() => enabled && capable && remembered?.status.available === true);
  useEffect(() => {
    if (!enabled || !capable) {
      setAvailable(false);
      return undefined;
    }
    let live = true;
    void dictationStatus(() => transport.status()).then((status) => {
      if (live) setAvailable(status.available);
    });
    return () => {
      live = false;
    };
  }, [enabled, capable, transport]);
  return useMemo(() => ({ transport, available: enabled && capable && available }), [transport, enabled, capable, available]);
}
