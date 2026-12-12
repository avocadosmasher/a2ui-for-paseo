/**
 * The message for a request the server refused, from its machine-readable `code` and
 * `reason` (`shared/protocol/rpc.ts`). The server also sends an English sentence (`error`);
 * it is used only for a refusal this device has no words for (a newer daemon), so the user
 * is always told something.
 *
 * `detail` is text that is not the plugin's wording (an error of the daemon); it is shown
 * as it is inside the translated sentence.
 */
import type { SurfaceRpcResult } from "../../shared/protocol/rpc";
import { msg, type Message, type MessageKey } from "../message";

const BY_REASON: Readonly<Record<string, MessageKey>> = {
  stale_review: "error.staleReview",
  stale_updated: "error.staleUpdated",
  stale_acknowledge: "error.staleAcknowledge",
  stale_conflict: "error.staleConflict",
  no_action: "error.noAction",
  schema: "error.schema",
  no_field: "error.noField",
  surface_full: "error.surfaceFull",
  no_upload: "error.noUpload",
};

/** Attachment refusals: the sentence takes the daemon's `detail` (a file or field name, a size). */
const WITH_DETAIL: Readonly<Record<string, MessageKey>> = {
  attachment_missing: "error.attachmentMissing",
  attachment_count: "error.attachmentCount",
  attachment_size: "error.attachmentSize",
  attachment_type: "error.attachmentType",
};

const BY_CODE: Readonly<Record<string, MessageKey>> = {
  not_found: "error.notFound",
  locked: "error.locked",
  too_large: "error.tooLarge",
  review: "error.review",
  checks: "error.checks",
};

/** The message for the refused `result`; `fallback` when it says nothing about why. */
export function refusalMessage(result: SurfaceRpcResult, fallback: MessageKey): Message {
  const detail = result.detail ?? "";
  if (result.reason === "bad_values") return msg("error.badValues", { detail });
  if (result.reason !== undefined && Object.prototype.hasOwnProperty.call(WITH_DETAIL, result.reason)) return msg(WITH_DETAIL[result.reason]!, { detail });
  if (result.reason !== undefined && Object.prototype.hasOwnProperty.call(BY_REASON, result.reason)) return msg(BY_REASON[result.reason]!);
  if (result.reason === "send_unknown") return msg("error.sendUnknown", { detail });
  if (result.code === "send_failed" && result.detail !== undefined) return msg("error.sendFailed", { detail });
  // A failed check: the message the agent wrote for it says more than a general sentence.
  if (result.code === "checks" && detail.trim()) return msg("error.detail", { detail });
  if (result.code !== undefined && Object.prototype.hasOwnProperty.call(BY_CODE, result.code)) return msg(BY_CODE[result.code]!);
  // No words of our own for it: what the daemon said, else the general message.
  const said = result.detail ?? result.error;
  return said ? msg("error.detail", { detail: said }) : msg(fallback);
}
