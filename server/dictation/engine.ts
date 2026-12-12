/**
 * What the dictation sessions need from a speech recognizer. The one implementation is Paseo's
 * own dictation on the daemon, reached through Paseo's internal daemon client
 * (`./daemon-link.ts`); tests use a fake. Keeping the interface this small is what isolates the
 * undocumented dependency: nothing else in the plugin knows how the daemon is reached.
 */
import type { DictationProblem, DictationReason } from "../../shared/dictation";

export interface DictationAvailability {
  available: boolean;
  reason?: DictationReason;
  detail?: string;
}

/** One running dictation on the recognizer. */
export interface DictationStream {
  /** One chunk of 16 kHz 16-bit mono PCM; `seq` from 0, in order. */
  send(seq: number, pcm: Uint8Array): void;
  /** No more chunks after `finalSeq`; resolves with the whole text. Throws a `DictationFailure`. */
  finish(finalSeq: number): Promise<string>;
  /** Stops it without a result. */
  cancel(): void;
}

export interface DictationHandlers {
  /** What was heard so far (the whole text, not a piece). */
  partial(text: string): void;
  /** The recognizer gave up on this dictation. */
  error(problem: DictationProblem): void;
}

export interface DictationEngine {
  availability(): Promise<DictationAvailability>;
  /** Starts a dictation; throws a `DictationFailure` when it cannot. */
  open(id: string, handlers: DictationHandlers): Promise<DictationStream>;
  /** Lets go of the connection (the plugin stops). */
  close(): void;
}

export class DictationFailure extends Error {
  constructor(readonly problem: DictationProblem) {
    super(problem.detail ?? problem.reason);
  }
}

/** A `DictationProblem` for anything thrown. */
export function problemOf(error: unknown, fallback: DictationReason = "failed"): DictationProblem {
  if (error instanceof DictationFailure) return error.problem;
  const detail = error instanceof Error ? error.message : String(error);
  return { reason: fallback, ...(detail ? { detail } : {}) };
}
