/**
 * Client side of one surface. The server row is the source of truth; this hook draws this
 * device's edits that the server has not applied yet on top of it, and sends button
 * actions, acknowledgements and conflict choices.
 *
 * Typing never waits for the server: an edit shows at once and is saved a moment later.
 * The unsaved edits do not live in this component but in the surface's outbox
 * (`./outbox.ts`): rows are virtualised and a form moves to a new row when a turn ends, and
 * neither may lose what was typed. The outbox saves when the row unmounts and when the app
 * goes to the background, and sends a save again that did not reach the server. Edits leave
 * the overlay as soon as the row reports them applied (`clientSeqs[CLIENT_ID]`), so another
 * device's edits and agent updates show up as they arrive.
 *
 * What to do when the server refuses a request is decided in `./save-policy.ts`: the screen
 * never keeps showing an edit the server did not store.
 *
 * Everything about agent changes (highlights, conflicts, notices, the lock) comes from the
 * row; see `./review.ts`. Nothing of that is kept in component state.
 */
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { hashJson } from "../../shared/changes/hash";
import type { JsonValue } from "../../shared/model/json";
import {
  acknowledgeRpc,
  resolveConflictRpc,
  saveDraftRpc,
  seenRpc,
  submitRpc,
  unlockRpc,
} from "../../shared/protocol/rpc";
import type { SurfaceRow } from "../../shared/protocol/timeline";
import { msg, type Message } from "../message";
import { CLIENT_ID, nextSeq } from "./client-id";
import { applyEdits, outboxFor, sweepOutboxes, toOps } from "./outbox";
import { maskedBasesOf, reviewInfoOf, type MaskedBases, type ReviewInfo } from "./review";
import { refusalMessage } from "./rpc-message";
import { submitOutcome, type SaveState } from "./save-policy";
import { needsSeenReport, reportSeen, seenKey, seenRegistry } from "./seen";

export type { SaveState } from "./save-policy";

export interface SurfaceSession {
  dataModel: JsonValue;
  locked: boolean;
  /**
   * `options.masked`: the value is typed into an `obscured` input; the server never words it as text.
   * `options.transient`: a value passed during a drag; drawn at once, saved with the write that ends the drag.
   */
  setValue(path: string, value: JsonValue, options?: { masked?: boolean; transient?: boolean }): void;
  submit(input: { componentId: string; scopePath: string; indexStack: number[] }): Promise<void>;
  unlock(): Promise<void>;
  /** "I have seen the changes" for the revision on screen. */
  acknowledge(): Promise<void>;
  resolveConflict(path: string, choice: "mine" | "theirs"): Promise<void>;
  review: ReviewInfo;
  /** An acknowledgement or conflict choice is being sent. */
  reviewBusy: boolean;
  busyComponentId: string | null;
  /** What went wrong, as messages the form words in the app's language; null when nothing did. */
  error: readonly Message[] | null;
  saveState: SaveState;
  showAllErrors: boolean;
  touchedPaths: ReadonlySet<string>;
  /** Paths with edits of this device that the server has not applied yet. */
  unsavedPaths: ReadonlySet<string>;
  /** What paths holding a typed password read as in change lines (`maskedBasesOf`). */
  maskedBases: MaskedBases;
}

/** A request that did not get through; the error text is the host's and is shown as it is. */
function failureOf(failure: unknown, key: "error.requestFailed" | "error.notSentDetail" = "error.requestFailed"): Message[] {
  return [msg(key, { detail: failure instanceof Error ? failure.message : String(failure) })];
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useSurfaceSession(agentId: string, row: SurfaceRow): SurfaceSession {
  // useRpc may return a new function per render; keep the latest in refs so callbacks
  // (and the outbox, which outlives this component) stay stable.
  const latestRpc = {
    saveDraft: useRpc(saveDraftRpc),
    submit: useRpc(submitRpc),
    unlock: useRpc(unlockRpc),
    acknowledge: useRpc(acknowledgeRpc),
    resolveConflict: useRpc(resolveConflictRpc),
    seen: useRpc(seenRpc),
  };
  const rpc = useRef(latestRpc);
  rpc.current = latestRpc;

  const [actionError, setError] = useState<readonly Message[] | null>(null);
  const [busyComponentId, setBusy] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [showAllErrors, setShowAllErrors] = useState(false);
  const [touchedPaths, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const identity = useRef({ agentId, surfaceId: row.surfaceId });
  identity.current = { agentId, surfaceId: row.surfaceId };
  const latestRow = useRef(row);
  latestRow.current = row;

  const box = useMemo(() => outboxFor(`${agentId}\n${row.surfaceId}`), [agentId, row.surfaceId]);
  const outbox = useSyncExternalStore(box.subscribe, box.getSnapshot, box.getSnapshot);

  const applied = row.clientSeqs[CLIENT_ID] ?? 0;
  const appliedRef = useRef(applied);
  appliedRef.current = applied;
  useEffect(() => {
    box.markApplied(applied);
  }, [box, applied]);

  useEffect(() => {
    box.send = ({ seq, ops }) => rpc.current.saveDraft({ ...identity.current, clientId: CLIENT_ID, seq, ops });
    // Edits an earlier mount of this form could not save are tried again now.
    box.resume();
    // Leaving the app: save at once, the debounce timer may never fire in the background.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") void box.flush();
    });
    return () => {
      subscription.remove();
      // The row unmounts (scrolled out of a virtualised list, or the form moved): save now.
      void box.flush().then(sweepOutboxes);
    };
  }, [box]);

  // Tell the server once that this device has drawn the form, while the row says nobody has.
  const unseen = needsSeenReport(row);
  useEffect(() => {
    if (!unseen) return;
    const key = seenKey(agentId, row.surfaceId, row.revision);
    if (!seenRegistry.claim(key)) return;
    const input = { agentId, surfaceId: row.surfaceId, revision: row.revision };
    void reportSeen(() => rpc.current.seen(input), wait).then((delivered) => {
      if (!delivered) seenRegistry.release(key);
    });
  }, [agentId, row.surfaceId, row.revision, unseen]);

  const visible = useMemo(() => outbox.edits.filter((edit) => edit.seq > applied), [outbox.edits, applied]);
  const dataModel = useMemo(() => applyEdits(row.dataModel as JsonValue, visible), [row.dataModel, visible]);
  const unsavedPaths = useMemo(() => new Set(visible.map((edit) => edit.path)), [visible]);
  const maskedBases = useMemo(() => maskedBasesOf(row.drafts, row.dataModel as JsonValue, visible), [row.drafts, row.dataModel, visible]);
  const review = useMemo(() => reviewInfoOf(row), [row.pending, row.drafts, row.notices, row.conflictInfo, row.dataModel]);

  const setValue = useCallback(
    (path: string, value: JsonValue, options?: { masked?: boolean; transient?: boolean }) => {
      box.edit({
        seq: nextSeq(),
        path,
        value,
        rowModel: latestRow.current.dataModel as JsonValue,
        applied: appliedRef.current,
        ...(options?.masked === true ? { masked: true } : {}),
        ...(options?.transient === true ? { transient: true } : {}),
      });
      setTouched((current) => (current.has(path) ? current : new Set([...current, path])));
      setError(null);
    },
    [box],
  );

  const submit = useCallback(
    ({ componentId, scopePath, indexStack }: { componentId: string; scopePath: string; indexStack: number[] }) => {
      // The revision on screen when the button was pressed: the server refuses the answer
      // if the agent has changed the form since, and the changes then show for review.
      const seenRevision = latestRow.current.revision;
      setBusy(componentId);
      setError(null);
      setShowAllErrors(true);
      return box.run(async () => {
        const batch = box.take();
        try {
          const result = await rpc.current.submit({
            ...identity.current,
            clientId: CLIENT_ID,
            seq: batch.length ? batch[batch.length - 1]!.seq : appliedRef.current,
            ops: toOps(batch),
            sourceComponentId: componentId,
            scopePath,
            indexStack,
            seenRevision,
          });
          const outcome = submitOutcome(result, batch.length > 0);
          // Locked, removed or refused edits were never stored: do not keep showing them.
          if (outcome.dropEdits) box.drop(batch);
          box.settle();
          if (outcome.message) setError(outcome.message);
        } catch (failure) {
          // The request did not get through: keep the edits and save them on their own.
          box.restore(batch);
          box.retryLater();
          setError(failureOf(failure, "error.notSentDetail"));
        } finally {
          setBusy(null);
        }
      });
    },
    [box],
  );

  const unlock = useCallback(async () => {
    setError(null);
    try {
      const result = await rpc.current.unlock(identity.current);
      if (!result.ok) setError([refusalMessage(result, "error.reopenFailed")]);
      setShowAllErrors(false);
    } catch (failure) {
      setError(failureOf(failure));
    }
  }, []);

  const acknowledge = useCallback(async () => {
    const seenRevision = latestRow.current.revision;
    setError(null);
    setReviewBusy(true);
    try {
      const result = await rpc.current.acknowledge({ ...identity.current, seenRevision });
      if (!result.ok) setError([refusalMessage(result, "error.acknowledgeFailed")]);
    } catch (failure) {
      setError(failureOf(failure));
    } finally {
      setReviewBusy(false);
    }
  }, []);

  const resolveConflict = useCallback(
    (path: string, choice: "mine" | "theirs") => {
      // The proposal the user is looking at; a newer one makes the server refuse the choice.
      const theirsHash = hashJson(latestRow.current.drafts[path]?.base);
      setError(null);
      setReviewBusy(true);
      // Unsaved typing goes first, so "use the agent's" is the last word on the field.
      void box.flush();
      return box.enqueue(async () => {
        try {
          const result = await rpc.current.resolveConflict({ ...identity.current, path, choice, theirsHash });
          if (!result.ok) setError([refusalMessage(result, "error.resolveFailed")]);
        } catch (failure) {
          setError(failureOf(failure));
        } finally {
          setReviewBusy(false);
        }
      });
    },
    [box],
  );

  return {
    dataModel,
    locked: row.status === "submitted",
    setValue,
    submit,
    unlock,
    acknowledge,
    resolveConflict,
    review,
    reviewBusy,
    busyComponentId,
    error: actionError ?? outbox.error,
    saveState: outbox.saveState,
    showAllErrors,
    touchedPaths,
    unsavedPaths,
    maskedBases,
  };
}
