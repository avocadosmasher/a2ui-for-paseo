/** Draws one surface row: the component tree plus status (saving, submitted, errors). */
import { useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ROOT_COMPONENT_ID } from "../../shared/a2ui/spec";
import type { ComponentDef } from "../../shared/a2ui/types";
import { callFunction, createScope } from "../../shared/eval/evaluate";
import { errorMessage } from "../../shared/eval/errors";
import { FUNCTIONS } from "../../shared/functions/registry";
import type { FunctionScope } from "../../shared/functions/types";
import { isJsonObject } from "../../shared/model/json";
import { dictationCancelRpc, dictationChunkRpc, dictationFinishRpc, dictationAudioRpc, dictationHeldRpc, dictationResolveRpc, dictationStartRpc, dictationStatusRpc } from "../../shared/protocol/dictation";
import { attachmentAudioRpc, attachmentBeginRpc, attachmentChunkRpc, attachmentFinishRpc, attachmentPreviewRpc, attachmentRemoveRpc } from "../../shared/protocol/rpc";
import type { SurfaceRow } from "../../shared/protocol/timeline";
import { formatTime } from "../components/datetime-text";
import { msg, say, storedTranslate, type Message } from "../message";
import { useT } from "../messages";
import { capacityNotice } from "../state/capacity";
import { CLIENT_ID } from "../state/client-id";
import { createInlineConflictRegistry } from "../state/inline-conflicts";
import { otherTextMemory } from "../state/other-text-memory";
import { withRowDefaults } from "../state/review";
import { saveLabel } from "../state/save-policy";
import { useFieldEditor } from "../state/useFieldEditor";
import type { DictationTransport } from "../state/dictation";
import type { UploadTransport } from "../state/uploads";
import { useSurfaceSession } from "../state/useSurfaceSession";
import { useRestoreHeld } from "../components/DictationButton";
import { useVoiceTyping } from "../state/voice-typing";
import { useDiagInstance, useDiagSender } from "../diag/camera-diag"; // DIAG
import { RenderContext, type Layout, type RenderContextValue, type Theme } from "./context";
import { FieldEditor } from "./FieldEditor";
import { Node } from "./Node";
import { ReviewPanel } from "./ReviewPanel";
import { FONT_SMALL, MIN_TOUCH } from "./styles";

/** How long each step of the saving dots shows. */
const SAVING_STEP_MS = 400;

/**
 * "Saving" followed by one, two, then three dots, over and over, from the first keystroke
 * until the server has the edit. Three dots are always laid out and the ones not yet shown
 * are transparent, so the words never move. Nothing else appears while a save is on its way:
 * a spinner that showed only for the request itself flashed by between two texts.
 */
function SavingStatus({ label, color }: { label: string; color: string }) {
  const [dots, setDots] = useState(1);
  useEffect(() => {
    const timer = setInterval(() => setDots((count) => (count % 3) + 1), SAVING_STEP_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <Text accessibilityLiveRegion="polite" accessibilityLabel={label} style={{ flexShrink: 1, fontSize: FONT_SMALL, color }}>
      {label}
      {[1, 2, 3].map((step) => (
        <Text key={step} style={{ color: step <= dots ? color : "transparent" }}>
          .
        </Text>
      ))}
    </Text>
  );
}

/**
 * The upload requests of attachment fields. `useRpc` may hand a new function per render; the
 * transport object stays the same and calls the latest ones, so an upload that outlives a
 * render (or the row) keeps working.
 */
function useUploadTransport(): UploadTransport {
  const begin = useRpc(attachmentBeginRpc);
  const chunk = useRpc(attachmentChunkRpc);
  const finish = useRpc(attachmentFinishRpc);
  const remove = useRpc(attachmentRemoveRpc);
  const preview = useRpc(attachmentPreviewRpc);
  const audio = useRpc(attachmentAudioRpc);
  const latest = useRef({ begin, chunk, finish, remove, preview, audio });
  latest.current = { begin, chunk, finish, remove, preview, audio };
  return useMemo<UploadTransport>(
    () => ({
      begin: (input) => latest.current.begin(input),
      chunk: (bytes) => latest.current.chunk(bytes),
      finish: (input) => latest.current.finish(input),
      remove: (input) => latest.current.remove(input),
      preview: (input) => latest.current.preview(input),
      audio: (input) => latest.current.audio(input),
    }),
    [],
  );
}

/** The requests of voice typing, kept stable like the upload transport. */
function useDictationTransport(): DictationTransport {
  const status = useRpc(dictationStatusRpc);
  const start = useRpc(dictationStartRpc);
  const chunk = useRpc(dictationChunkRpc);
  const finish = useRpc(dictationFinishRpc);
  const cancel = useRpc(dictationCancelRpc);
  const resolve = useRpc(dictationResolveRpc);
  const held = useRpc(dictationHeldRpc);
  const audio = useRpc(dictationAudioRpc);
  const latest = useRef({ status, start, chunk, finish, cancel, resolve, held, audio });
  latest.current = { status, start, chunk, finish, cancel, resolve, held, audio };
  return useMemo<DictationTransport>(
    () => ({
      status: () => latest.current.status({}),
      start: (input) => latest.current.start(input),
      chunk: (bytes) => latest.current.chunk(bytes),
      finish: (input) => latest.current.finish(input),
      cancel: (input) => latest.current.cancel(input),
      resolve: (input) => latest.current.resolve(input),
      held: (input) => latest.current.held(input),
      audio: (input) => latest.current.audio(input),
    }),
    [],
  );
}

export function SurfaceView({ agentId, row: rawRow, theme, layout }: { agentId: string; row: SurfaceRow; theme: Theme; layout: Layout }) {
  // The app's language, for everything the plugin words itself on this form.
  const t = useT();
  const stored = useMemo(() => storedTranslate(t), [t]);
  // Rows written before change tracking existed lack its fields.
  const row = useMemo(() => withRowDefaults(rawRow), [rawRow]);
  const session = useSurfaceSession(agentId, row);
  // DIAG (temporary): this row's instance, and the request the camera's trail is sent with.
  useDiagSender();
  useDiagInstance("form_mount", "form_unmount");
  const uploadTransport = useUploadTransport();
  const voiceTyping = useVoiceTyping(useDictationTransport());
  // Which conflicts show their choices next to their field; the panel lists the others' choices.
  const inlineConflicts = useMemo(createInlineConflictRegistry, []);
  const [localError, setLocalError] = useState<readonly Message[] | null>(null);
  const surfaceKey = `${agentId}\n${row.surfaceId}`;
  // Recordings held for this form's fields (the app was ended meanwhile) are shown again; a
  // `VoiceInput` recording is held on the daemon side also when voice typing is off.
  useRestoreHeld({ agentId, surfaceId: row.surfaceId, surfaceKey, transport: voiceTyping.transport });
  // Before the components below read what they kept for this form: a surface id can be used
  // again after its form was deleted, and texts kept for the old form must not show in the
  // new one (`other-text-memory.ts`). Nothing is drawn from this; it only forgets.
  otherTextMemory.observe(surfaceKey, { generation: row.generation, revision: row.revision, applied: row.clientSeqs[CLIENT_ID] ?? 0 });

  const components = useMemo(() => {
    const map: Record<string, ComponentDef> = {};
    for (const component of row.components) {
      if (typeof component.id === "string") map[component.id] = component as ComponentDef;
    }
    return map;
  }, [row.components]);

  // One large text editor per form; it follows its field through agent updates.
  const editor = useFieldEditor(surfaceKey, {
    components,
    dataModel: session.dataModel,
    functions: FUNCTIONS,
    revision: row.revision,
  });

  const triggerAction = useCallback(
    (component: ComponentDef, scope: FunctionScope) => {
      const action = component.action;
      if (!isJsonObject(action)) return;
      setLocalError(null);
      if (isJsonObject(action.event)) {
        void session.submit({ componentId: component.id, scopePath: scope.scopePath, indexStack: [...scope.indexStack] });
        return;
      }
      if (isJsonObject(action.functionCall)) {
        try {
          callFunction(action.functionCall as never, { ...scope, userActivated: true });
        } catch (error) {
          // The evaluator's own error text (a function that could not run), shown as it is.
          setLocalError([msg("error.actionFailed", { detail: errorMessage(error) })]);
        }
      }
    },
    [session.submit],
  );

  const context: RenderContextValue = {
    theme,
    layout,
    t,
    stored,
    functions: FUNCTIONS,
    surfaceKey,
    agentId,
    surfaceId: row.surfaceId,
    uploadTransport,
    voiceTyping,
    catalogId: row.catalogId,
    revision: row.revision,
    components,
    dataModel: session.dataModel,
    locked: session.locked,
    setValue: session.setValue,
    triggerAction,
    busyComponentId: session.busyComponentId,
    showAllErrors: session.showAllErrors,
    touchedPaths: session.touchedPaths,
    review: session.review,
    unsavedPaths: session.unsavedPaths,
    maskedBases: session.maskedBases,
    resolveConflict: (path, choice) => void session.resolveConflict(path, choice),
    reviewBusy: session.reviewBusy,
    inlineConflicts,
    openEditor: editor.open,
  };
  // Told once per form, before a long note is refused at save time (`too_large`).
  const almostFull = session.locked ? null : capacityNotice(row.formBytes);
  const rootScope = createScope(session.dataModel, FUNCTIONS);
  const problem = session.error ?? localError;
  const error = problem ? problem.map((message) => say(t, message)).join(" ") : null;
  const status = saveLabel(session.saveState, Object.keys(row.drafts).length > 0);
  const submittedAt = formatTime(t, row.submittedAt);
  const small = { fontSize: FONT_SMALL, color: theme.colors.foregroundMuted };

  return (
    <RenderContext.Provider value={context}>
      <View
        style={{
          marginVertical: 6,
          padding: layout.compact ? 4 : 6,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: session.locked
            ? theme.colors.border
            : session.review.required
              ? theme.colors.statusWarning
              : theme.colors.accent,
          backgroundColor: theme.colors.surface1,
        }}
      >
        {components[ROOT_COMPONENT_ID] ? (
          <Node id={ROOT_COMPONENT_ID} scope={rootScope} depth={0} />
        ) : (
          <Text selectable style={[small, { padding: 8 }]}>
            {t("form.waiting")}
          </Text>
        )}
        <ReviewPanel
          review={session.review}
          changeLog={row.changeLog}
          busy={session.reviewBusy}
          locked={session.locked}
          onAcknowledge={() => void session.acknowledge()}
          onResolve={(path, choice) => void session.resolveConflict(path, choice)}
          inlineConflicts={inlineConflicts}
          theme={theme}
          layout={layout}
          t={t}
          stored={stored}
        />
        {almostFull ? (
          <Text selectable accessibilityLiveRegion="polite" style={{ color: theme.colors.statusWarning, fontSize: FONT_SMALL, marginHorizontal: 6, marginTop: 4 }}>
            {say(t, almostFull)}
          </Text>
        ) : null}
        {error ? (
          <Text selectable accessibilityLiveRegion="assertive" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL, margin: 6 }}>
            {error}
          </Text>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", paddingHorizontal: 6 }}>
          {session.locked ? (
            <>
              <Text selectable style={[small, { flexShrink: 1, marginRight: 8 }]}>
                {submittedAt ? t("form.submittedAt", { time: submittedAt }) : t("form.submitted")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("form.editAgain")}
                onPress={() => void session.unlock()}
                hitSlop={6}
                style={({ pressed }) => ({ minHeight: MIN_TOUCH, justifyContent: "center", paddingHorizontal: 8, opacity: pressed ? 0.6 : 1 })}
              >
                <Text style={{ color: theme.colors.accent, fontSize: FONT_SMALL + 1, fontWeight: "600" }}>{t("form.editAgain")}</Text>
              </Pressable>
            </>
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", minHeight: 24 }}>
              {session.saveState === "pending" || session.saveState === "saving" ? (
                <SavingStatus label={t("save.saving")} color={theme.colors.foregroundMuted} />
              ) : (
                <Text selectable accessibilityLiveRegion="polite" style={[small, { flexShrink: 1 }]}>
                  {status ? say(t, status) : ""}
                </Text>
              )}
            </View>
          )}
        </View>
      </View>
      <FieldEditor context={context} editor={editor} />
    </RenderContext.Provider>
  );
}
