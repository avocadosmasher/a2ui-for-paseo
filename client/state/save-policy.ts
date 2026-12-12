/**
 * What a device does with its unsaved edits after the server answered (or did not).
 * Pure decisions, used by the outbox and the session hook and tested without a renderer.
 *
 * The rule behind every case: the screen must not keep showing an edit the server never
 * stored and never will. Either the edit is on its way (shown, with "saving" or "not saved
 * yet"), or it is in the row, or it is gone and the user is told why.
 */
import type { SurfaceRpcResult } from "../../shared/protocol/rpc";
import { msg, type Message } from "../message";
import { refusalMessage } from "./rpc-message";

/**
 * - `pending`: typed, waiting for the save delay;
 * - `saving`: a save request is running;
 * - `retrying`: the last save did not reach the server (connection); it is sent again;
 * - `error`: the server refused the edits; they were removed from the screen.
 */
export type SaveState = "idle" | "pending" | "saving" | "retrying" | "error";

export interface EditOutcome {
  /** Remove the edits from the screen: the server did not store them and will not. */
  dropEdits: boolean;
  /**
   * Shown to the user, one sentence after the other; null when there is nothing to say.
   * Messages, not text: the form that draws them words them in the app's language.
   */
  message: readonly Message[] | null;
}

const LOST = msg("error.editsLost");

/** After `surface.save_draft` answered. */
export function saveOutcome(result: SurfaceRpcResult): EditOutcome {
  if (result.ok) return { dropEdits: false, message: null };
  // locked, not_found, invalid, too_large: the edits were not applied.
  return { dropEdits: true, message: [refusalMessage(result, "error.notSaved")] };
}

/**
 * After `surface.submit` answered. `hadEdits`: the request carried edits that were not
 * saved before. The server applies them before it checks anything else, except when the
 * form is locked or gone (nothing is applied) or the edits themselves are refused.
 */
export function submitOutcome(result: SurfaceRpcResult, hadEdits: boolean): EditOutcome & { sent: boolean } {
  if (result.ok) {
    // The agent has the answer, but the form could not be marked as answered on other devices.
    const message = result.reason === "not_marked" ? [msg("error.notMarked", { detail: result.detail ?? "" })] : null;
    return { sent: true, dropEdits: false, message };
  }
  const reason = refusalMessage(result, "error.notSent");
  switch (result.code) {
    case "locked":
    case "not_found":
    case "invalid":
    case "too_large":
      return { sent: false, dropEdits: true, message: hadEdits ? [reason, LOST] : [reason] };
    default:
      // stale, review, checks, send_failed: not sent, but the edits are stored in the row.
      return { sent: false, dropEdits: false, message: [reason] };
  }
}

const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 30000;

/** Delay before retry number `attempt` (1, 2, ...) of a save that did not reach the server. */
export function retryDelayMs(attempt: number): number {
  const step = Math.max(1, Math.floor(attempt));
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(step - 1, 10));
}

/**
 * Retries made while no row of the form is on screen (it scrolled out, or the app is in the
 * background). After these the edits wait until the form is shown again.
 */
export const MAX_UNATTENDED_RETRIES = 6;

/** The short status under the form; null when there is nothing to say. */
export function saveLabel(state: SaveState, hasDrafts: boolean): Message | null {
  switch (state) {
    case "pending":
    case "saving":
      return msg("save.saving");
    case "retrying":
      return msg("save.retrying");
    case "error":
      return msg("save.failed");
    default:
      return hasDrafts ? msg("save.draftSaved") : null;
  }
}
