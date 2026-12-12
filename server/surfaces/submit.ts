/**
 * Submit: the user pressed a Button with an `action.event`. The server (not the client)
 * resolves the action context from its own copy of the form, builds the spec `action`
 * message, sends the answer to the agent as a queued prompt and then locks the form.
 *
 * The answer goes before the lock because the daemon writes rows only for an agent it has
 * loaded, and an agent that waited an hour for the answer has been unloaded; the prompt loads
 * it again. If the lock cannot be written after the answer went out, the form still counts as
 * answered (no second answer) and the device is told (`not_marked`); a note in the plugin's
 * folder keeps it answered across a restart until the row is written (`./answered.ts`). If the
 * answer cannot be sent, nothing is locked and the edits that came with the request are kept.
 * If it is not known whether it was sent (the connection dropped, the request timed out), it
 * is not sent again and the user is told (`send_unknown`).
 *
 * An answer is only sent when it was given on the form as it is now, with nothing left to
 * review:
 * - `stale`: the client named an older agent revision (the agent updated the form while
 *   the user pressed the button). Nothing is sent; the row already carries the changes, so
 *   the client shows them for acknowledgement.
 * - `review`: unacknowledged agent changes, notices or unresolved conflicts exist.
 * In both cases the edits that came with the request are still saved, so nothing typed is lost.
 *
 * Two devices submitting at once: the first request locks the form, the second gets `locked`.
 */
import type { RpcInput } from "@getpaseo/plugin";
import { buildActionMessage, eventActionOf } from "../../shared/action/build-action";
import { summarizeAnswers } from "../../shared/action/summary";
import { formatLogEntry } from "../../shared/changes/diff";
import { shorten } from "../../shared/changes/display";
import { MAX_ANSWER_CHARS, MAX_ANSWER_LINES } from "../../shared/changes/limits";
import { blockingChecks, createScope, failingChecks } from "../../shared/eval/evaluate";
import { errorMessage } from "../../shared/eval/errors";
import { FUNCTIONS } from "../../shared/functions/registry";
import { normalizePointer } from "../../shared/model/pointer";
import type { submitRpc, SurfaceRpcResult, unlockRpc } from "../../shared/protocol/rpc";
import type { SubmissionSnapshot } from "../../shared/protocol/timeline";
import { CHECKS_KEY } from "../../shared/a2ui/spec";
import { prepareAttachments, type PreparedAttachments } from "../attachments/fields";
import type { AttachmentStore } from "../attachments/store";
import { IMAGES_NOT_ATTACHED, buildSubmitPrompt } from "../prompt/submit-prompt";
import { RENDERER_TO_AGENT_ID, validatorFor } from "../validation/schemas";
import { passwordsAtSubmit, planSeen, planUserEdits } from "./changes";
import { commitUserChange, lockedResult, notFoundResult, tooLargeResult } from "./drafts";
import { fitRecord, needsReview, RowTooLargeError, withClearAtUpdate, type PaseoApi, type SurfaceRecord } from "./record";
import type { SurfaceStore } from "./store";
import { writeSurfaceRow } from "./timeline-sync";

const MAX_ACKNOWLEDGED_LINES = 12;

/**
 * Agent changes since the previous answer. A submit is refused while any of them is
 * unacknowledged, so at this point the user has seen them all; saying so tells the agent
 * that the answer was given on the updated values, not on the ones it first showed.
 */
export function acknowledgedChangesSection(record: SurfaceRecord): string {
  const since = record.lastSubmission?.revision ?? 0;
  const entries = record.changeLog.entries.filter(
    (entry) => entry.revision > since && (entry.kind === "value" || entry.kind === "list" || entry.kind === "layout" || entry.kind === "action"),
  );
  if (entries.length === 0) return "";
  const shown = entries.slice(-MAX_ACKNOWLEDGED_LINES);
  const hidden = entries.length - shown.length + (since === 0 ? record.changeLog.omitted : 0);
  return [
    "",
    "Changes you made to this form since it was first shown or last answered (the user acknowledged all of them before submitting; the answers above were given on the latest values). These lines are shortened display text, with whitespace collapsed and long text cut; they are for orientation only, the exact values are in the answers and JSON above:",
    ...(hidden > 0 ? [`- (${hidden} earlier change(s) not listed)`] : []),
    ...shown.map((entry) => `- ${formatLogEntry(entry)}`),
  ].join("\n");
}

function snapshotOf(record: SurfaceRecord, lines: string[], at: string, action: string): SubmissionSnapshot {
  const answers = lines.slice(0, MAX_ANSWER_LINES).map((line) => shorten(line, MAX_ANSWER_CHARS));
  return {
    at,
    action,
    revision: record.revision,
    generation: record.generation,
    answers,
    omitted: lines.length - answers.length,
  };
}

/**
 * A send whose outcome is not known: the connection to the daemon dropped or the request timed
 * out after it was made, so the answer may have been queued. Sending again could answer twice.
 */
export class SendOutcomeUnknown extends Error {
  override readonly cause: unknown;
  constructor(cause: unknown) {
    super(errorMessage(cause));
    this.name = "SendOutcomeUnknown";
    this.cause = cause;
  }
}

/** Whether `error` leaves it open whether the request reached the daemon (`DaemonConnectionError` of Paseo's client, a timeout). */
export function outcomeUnknown(error: unknown): boolean {
  const facts = (typeof error === "object" && error !== null ? error : {}) as { code?: unknown; outcome?: unknown; name?: unknown; message?: unknown };
  if (facts.outcome === "unknown" || facts.name === "DaemonConnectionError") return true;
  if (facts.code === "DAEMON_CONNECTION_LOST" || facts.code === "DAEMON_REQUEST_TIMEOUT") return true;
  const message = typeof facts.message === "string" ? facts.message : String(error);
  return /\btimed? ?out\b|\btimeout\b|connection (?:was )?(?:lost|closed|reset)|socket hang up|ECONNRESET|disconnected/i.test(message);
}

/** One send: a failure whose outcome is unknown becomes `SendOutcomeUnknown`. */
async function sendOnce(agentRef: ReturnType<PaseoApi["agents"]["ref"]>, text: string, options: Parameters<ReturnType<PaseoApi["agents"]["ref"]>["send"]>[1]): Promise<void> {
  try {
    await agentRef.send(text, options);
  } catch (error) {
    throw outcomeUnknown(error) ? new SendOutcomeUnknown(error) : error;
  }
}

/**
 * Queues the answer to the agent. A host that refused the image blocks (the send failed before
 * it was queued) gets it without them; when it is not known whether the first send was queued,
 * nothing is sent again (`SendOutcomeUnknown`).
 */
async function sendAnswer(agentRef: ReturnType<PaseoApi["agents"]["ref"]>, prompt: string, images: PreparedAttachments["images"]): Promise<void> {
  if (images.length === 0) {
    await sendOnce(agentRef, prompt, { activeTurnBehavior: "queue" });
    return;
  }
  try {
    await sendOnce(agentRef, prompt, { activeTurnBehavior: "queue", images });
  } catch (error) {
    if (error instanceof SendOutcomeUnknown) throw error;
    // Refused, so not queued: the paths of the files are in the answer.
    console.error("[a2ui-for-paseo] sending the answer with images failed; sending it without them:", error);
    await sendOnce(agentRef, `${prompt}\n\n${IMAGES_NOT_ATTACHED}`, { activeTurnBehavior: "queue" });
  }
}

export async function submitSurface(
  store: SurfaceStore,
  paseo: PaseoApi,
  input: RpcInput<typeof submitRpc>,
  /** Where the files of attachment fields are stored; a form with attachments is refused without it. */
  files?: AttachmentStore,
): Promise<SurfaceRpcResult> {
  return store.run(paseo, input.agentId, async (agent) => {
    const stored = agent.surfaces.get(input.surfaceId);
    if (!stored) return notFoundResult();
    if (stored.status !== "open") return lockedResult();

    // Save what the user typed first: a refused submit must not lose edits. `record` is the
    // form with those edits; it replaces the stored record only when its row is written.
    // Pressing a button is looking at the form: if no device had reported it as shown yet,
    // it counts as shown at the revision this request names (a newer one shows as changes).
    const shown = stored.seenRevision === 0 ? (planSeen(stored, input.seenRevision, new Date().toISOString()) ?? stored) : stored;
    const plan = planUserEdits(shown, input.clientId, input.seq, input.ops, input.seenRevision);
    if (plan && "failure" in plan) return plan.failure;
    const record: SurfaceRecord = plan ? plan.next : shown;
    const refuse = async (result: SurfaceRpcResult): Promise<SurfaceRpcResult> => {
      if (record === stored) return result;
      return (await commitUserChange(paseo, stored, record)) ?? result;
    };

    if (input.seenRevision !== record.revision) {
      console.log(`[a2ui-for-paseo] agent ${input.agentId}: submit of ${input.surfaceId} was made on r${input.seenRevision}, form is at r${record.revision}; not sent`);
      return refuse({
        ok: false,
        code: "stale",
        reason: needsReview(record) ? "stale_review" : "stale_updated",
        revision: record.revision,
        error: needsReview(record)
          ? "The agent changed this form while you were answering, so nothing was sent. Check the highlighted changes, acknowledge them and submit again."
          : "The agent updated this form while you were answering, so nothing was sent. Check it and submit again.",
      });
    }
    if (needsReview(record)) {
      return refuse({
        ok: false,
        code: "review",
        revision: record.revision,
        error: "The agent changed this form. Acknowledge the changes and resolve the fields marked as conflicts, then submit again.",
      });
    }

    const component = record.state.components[input.sourceComponentId];
    const event = component ? eventActionOf(component) : null;
    if (!component || !event) return refuse({ ok: false, code: "invalid", reason: "no_action", error: "This button has no agent action." });

    let scopePath: string;
    try {
      scopePath = normalizePointer(input.scopePath);
    } catch (error) {
      return refuse({ ok: false, code: "invalid", detail: errorMessage(error), error: errorMessage(error) });
    }
    const scope = createScope(record.state.dataModel, FUNCTIONS, {
      scopePath,
      indexStack: input.indexStack,
      userActivated: true,
    });
    const failed = blockingChecks(failingChecks(component[CHECKS_KEY], scope));
    if (failed.length > 0) {
      // `detail` carries only messages the agent wrote; without one the client words the refusal.
      const written = failed.map((check) => check.message ?? "").filter((message) => message.trim()).join(" ");
      return refuse({
        ok: false,
        code: "checks",
        ...(written ? { detail: written } : {}),
        error: failed.map((check) => check.message ?? "A check failed.").join(" "),
      });
    }

    const timestamp = new Date().toISOString();
    let action;
    try {
      action = buildActionMessage({ surfaceId: record.state.surfaceId, component, event, scope, timestamp });
    } catch (error) {
      return refuse({
        ok: false,
        code: "invalid",
        reason: "bad_values",
        detail: errorMessage(error),
        error: `Could not read the form values: ${errorMessage(error)}`,
      });
    }
    const validAction = validatorFor(RENDERER_TO_AGENT_ID);
    if (!validAction(action)) {
      console.error("[a2ui-for-paseo] built an action that fails renderer_to_agent.json:", validAction.errors);
      return refuse({ ok: false, code: "invalid", reason: "schema", error: "Internal error: the answer did not match the A2UI schema." });
    }
    // Nothing is pending here, so the form state is exactly what the user acknowledged.
    // What the user filled through an obscured input: every input that reads it is "(hidden)"
    // in the readable list, not only the obscured one; and where it is, so it is set back
    // before the agent's next update (`clearAtUpdate`).
    const passwords = passwordsAtSubmit(record);
    // Every attachment must be one the daemon stored for this form; the answer names the saved
    // files by their absolute paths, and images go with it as image blocks.
    const attached = await prepareAttachments(record.state, FUNCTIONS, input.agentId, files);
    if (!attached.ok) return refuse(attached.result);
    const { lines: summaryLines, openChoice, attachments } = summarizeAnswers(record.state, FUNCTIONS, passwords.hidden, passwords.model, attached.prepared.resolve);
    const prompt =
      buildSubmitPrompt({
        action,
        summaryLines,
        dataModel: record.state.sendDataModel ? record.state.dataModel : null,
        typedChoices: openChoice,
        attachments,
      }) + acknowledgedChangesSection(record);
    const { images, ids: attachmentIds } = attached.prepared;

    const submitted: SurfaceRecord = {
      // A password the user sends becomes the form's data; its path stays read as hidden.
      // The values stay as sent (the conformance case checks the data model right after the
      // action); the agent's next update or reopen of the form sets them back first.
      ...withClearAtUpdate(record, passwords.entries),
      status: "submitted",
      // Answering is looking: whatever the agent changes afterwards is a change.
      seenRevision: record.seenRevision || record.revision,
      history: new Map(),
      submittedAt: timestamp,
      submittedAction: event.name,
      lastSubmission: snapshotOf(record, summaryLines, timestamp, event.name),
      // The answer is sent: the edits are no longer drafts but the values the agent knows.
      drafts: {},
      conflictInfo: {},
      updatedAt: timestamp,
    };
    // The form must fit its row as answered before anything is sent: a form that cannot be
    // marked would stay open after the answer went out.
    let marked: SurfaceRecord;
    try {
      marked = fitRecord(submitted);
    } catch (error) {
      if (error instanceof RowTooLargeError) return tooLargeResult();
      throw error;
    }

    // The answer first, the row after. Paseo closes the runtime of an agent that sat idle for
    // an hour (a form waiting for an answer does) and then refuses rows for it until something
    // loads it again; sending a prompt does. Marking first would hold the answer back exactly
    // when the user comes back to the form. `store.run` keeps every other request for this
    // agent waiting until the submit is done, so nothing reads the form in between.
    try {
      await sendAnswer(paseo.agents.ref(input.agentId), prompt, images);
    } catch (error) {
      console.error("[a2ui-for-paseo] sending the answer failed:", error);
      // Nothing was sent and the form stays open. The edits that came with the request are
      // saved, so the device can show them as stored and the user can submit again.
      if (record !== stored) {
        try {
          const refused = await commitUserChange(paseo, stored, record);
          if (refused) return refused;
        } catch (failure) {
          // Not stored either (the agent could not be started): a failed request, so the
          // device keeps the edits and saves them again on its own.
          console.error("[a2ui-for-paseo] could not save the edits of a submit that was not sent:", failure);
          throw new Error(`The answer was not sent: ${errorMessage(error)}. Your edits are kept on this device.`);
        }
      }
      if (error instanceof SendOutcomeUnknown) {
        return {
          ok: false,
          code: "send_failed",
          reason: "send_unknown",
          detail: error.message,
          error: `It is not known whether the answer reached the agent (${error.message}). Check the conversation before you submit again.`,
        };
      }
      return { ok: false, code: "send_failed", detail: errorMessage(error), error: `Could not send the answer to the agent: ${errorMessage(error)}` };
    }

    // From here the agent has the answer, so the form counts as answered whatever happens to
    // its row: pressing the button again must not send the answer twice.
    let notMarked: string | null = null;
    try {
      await writeSurfaceRow(paseo, marked);
    } catch (error) {
      console.error(`[a2ui-for-paseo] agent ${input.agentId}: the answer to ${record.state.surfaceId} was sent, but the form could not be marked as answered:`, error);
      notMarked = errorMessage(error);
      // Kept answered across a restart too, until the row can be written.
      await store.journal?.write(marked).catch((failure) => console.error("[a2ui-for-paseo] could not note the answered form either:", failure));
    }
    Object.assign(stored, marked);
    if (attachmentIds.length > 0 && files) {
      await files.markSubmitted(input.agentId, record.state.surfaceId, attachmentIds).catch((error) => {
        console.error("[a2ui-for-paseo] could not record the submitted attachments:", error);
      });
    }
    console.log(`[a2ui-for-paseo] agent ${input.agentId}: submitted ${record.state.surfaceId} r${record.revision} (${event.name}); answer queued to the agent`);
    if (notMarked !== null) {
      return {
        ok: true,
        revision: record.revision,
        reason: "not_marked",
        detail: notMarked,
        error: `The answer was sent, but the form could not be marked as answered: ${notMarked}`,
      };
    }
    return { ok: true, revision: record.revision };
  });
}

/** "Edit again": reopens a submitted form for input. Idempotent. */
export async function unlockSurface(
  store: SurfaceStore,
  paseo: PaseoApi,
  input: RpcInput<typeof unlockRpc>,
): Promise<SurfaceRpcResult> {
  return store.run(paseo, input.agentId, async (agent) => {
    const record = agent.surfaces.get(input.surfaceId);
    if (!record) return notFoundResult();
    if (record.status === "open") return { ok: true, revision: record.revision };
    const refused = await commitUserChange(paseo, record, { ...record, status: "open", updatedAt: new Date().toISOString() });
    return refused ?? { ok: true, revision: record.revision };
  });
}
