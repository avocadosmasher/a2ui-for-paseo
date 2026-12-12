/** The mix-in catalog's `AttachmentInput`: photos or files the user attaches.
 *
 * The buttons are what this device has (`fieldButtons`: the photo library, the camera, any
 * file; found at run time, see `../media/sources.ts`); with none, a hint says where else to
 * attach. A picked file is checked against the field's limits on the device (the daemon checks
 * again), uploaded in chunks with its progress in the list (`../state/uploads.ts`), and its
 * reference is then written into the bound array with `setValue`: one edit of one path, so
 * drafts, conflicts and change tracking are those of any input. Removing a file writes the
 * array without it and asks the daemon to delete it (a file already sent to the agent stays).
 *
 * An image's thumbnail is the preview the device made when it picked it, else the image fetched
 * from the daemon (`../state/previews.ts`): it shows after the field is drawn again, after the
 * app restarted, and on other devices (the bytes live on the daemon, never in the form). */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Text, View } from "react-native";
import { attachRefusal, attachmentLimits, formatBytes, kindOfMime, readAttachmentList } from "../../shared/attachments";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import { mediaCapabilities, pickFiles, pickRecovered, recoverPick, type PickSource } from "../media/sources";
import type { PickedFile } from "../media/types";
import { ORPHANED_PICK_MS } from "../media/pending-pick";
import { say, type Message } from "../message";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, FONT_SMALL, leafMargin } from "../renderer/styles";
import type { UploadTarget } from "../state/uploads";
import { subscribeUploads, uploads, uploadsVersion } from "../state/uploads-instance";
import { previews, previewsVersion, previewsWanted, subscribePreviews } from "../state/previews";
import { ActionButton, Detail, ProgressBar, SquareButton, Thumbnail } from "./attachment-parts";
import { attachmentRows, fieldButtons, mediaErrorMessage, refusalMessage, roomLeft, withAppended, withoutRef } from "./attachment-logic";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";
import { diag, useDiagInstance } from "../diag/camera-diag"; // DIAG

const KIND_ICONS = { image: "Image", file: "File", audio: "FileAudio" } as const;

export function AttachmentInputComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths, surfaceKey, agentId, surfaceId, uploadTransport } = useRenderContext();
  const selectable = useSelectableText();
  const label = def.label !== undefined ? evaluateString(def.label, scope).value : "";
  const shownName = useShownLabel(label);
  const name = useInputName(label);
  const path = boundPath(def.value, scope);
  const value = evaluateSafe(def.value, scope).value;
  const limits = attachmentLimits(def);
  const failures = useFailingChecks(def, scope);
  const fieldKey = `${surfaceKey}\n${path ?? def.id}`;
  useSyncExternalStore(subscribeUploads, uploadsVersion);
  const pending = uploads.uploadsOf(fieldKey);
  const caps = useMemo(mediaCapabilities, []);
  const buttons = fieldButtons(limits.accept, caps);
  const [notice, setNotice] = useState<Message | null>(null);
  const latest = useRef(value);
  latest.current = value;
  // DIAG (temporary): this field's instance (a new one means it was drawn again).
  useDiagInstance("attach_mount", "attach_unmount");

  const target: UploadTarget | null = uploadTransport && path ? { transport: uploadTransport, agentId, surfaceId, componentId: def.id, fieldKey } : null;
  const disabled = locked || target === null;
  const room = roomLeft(value, pending, limits.maxCount);

  // A finished upload's reference enters the value once, here, also when the field was not drawn as it finished.
  const finished = uploads.hasFinished(fieldKey);
  useEffect(() => {
    if (!finished || !path || locked) return;
    const refs = uploads.take(fieldKey);
    const next = withAppended(latest.current, refs, limits.maxCount);
    const kept = new Set(readAttachmentList(next).map((ref) => ref.id));
    // What did not fit any more goes from the daemon too.
    for (const ref of refs) if (!kept.has(ref.id) && target) uploads.forget(target, ref.id);
    setValue(path, next);
  });

  /** Checks picked files against the field's limits and uploads those that fit (the upload lives outside React). */
  const upload = (files: readonly PickedFile[], destination: UploadTarget, space: number) => {
    if (files.length > 0 && space <= 0) setNotice(refusalMessage({ why: "count", maxCount: limits.maxCount }, ""));
    for (const file of files.slice(0, Math.max(space, 0))) {
      const kind = kindOfMime(file.mimeType);
      const refused = attachRefusal({ mimeType: file.mimeType, size: file.size, kind }, limits, 0);
      if (refused) {
        setNotice(refusalMessage(refused, file.name));
        continue;
      }
      void uploads.start(destination, file, kind);
    }
  };

  const add = async (source: PickSource) => {
    if (!target) return;
    setNotice(null);
    if (room <= 0) {
      setNotice(refusalMessage({ why: "count", maxCount: limits.maxCount }, ""));
      return;
    }
    let files;
    try {
      // The field is written down first: a photo the camera took finds it after the app was ended meanwhile.
      files = await pickFiles(source, limits.accept === "image", room, { fieldKey, agentId, surfaceId, componentId: def.id });
    } catch (error) {
      setNotice(mediaErrorMessage(error));
      return;
    }
    upload(files, target, room);
  };

  // A photo picked for this field while the app was ended (Android, the camera in front): looked
  // for when the field is drawn and when the app comes back, and offered to the field it was for.
  useEffect(() => {
    const look = () =>
      void recoverPick((intent, file) => {
        diag("recover_offered", { pick: intent.id }); // DIAG
        uploads.offer(intent.fieldKey, file, () => pickRecovered(intent));
      });
    look();
    const subscription = AppState.addEventListener("change", (state) => {
      // After the pick's own answer had its time (`ORPHANED_PICK_MS`).
      if (state === "active") setTimeout(look, ORPHANED_PICK_MS + 500);
    });
    return () => subscription.remove();
  }, []);
  const offered = uploads.hasOffered(fieldKey);
  useEffect(() => {
    if (!offered || !target || locked) return;
    upload(uploads.takeOffered(fieldKey), target, room);
  });

  // Thumbnails: this device's own preview, else the image the daemon hands back (asked once).
  useSyncExternalStore(subscribePreviews, previewsVersion);
  const thumbnailOf = (id: string) => uploads.previewOf(id) ?? previews.get(id);
  const wanted = previewsWanted(value, thumbnailOf).join(",");
  useEffect(() => {
    if (!uploadTransport || wanted === "") return;
    for (const id of wanted.split(",")) previews.request(uploadTransport.preview, { agentId, surfaceId, id });
  }, [wanted, uploadTransport, agentId, surfaceId]);
  const rows = attachmentRows(value, pending, { get: thumbnailOf });
  const showErrors = showAllErrors || (path !== null && touchedPaths.has(path));
  const muted = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };

  return (
    <View style={{ margin: leafMargin(layout), gap: 8 }}>
      {shownName ? (
        <Text selectable={selectable} accessibilityRole="header" accessibilityLabel={a11y.label ?? name} accessibilityHint={a11y.hint} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION }}>
          {shownName}
        </Text>
      ) : null}
      {rows.length > 0 ? (
        <View style={{ gap: 6 }}>
          {rows.map((row) => (
            <View key={row.key} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 }}>
              <Thumbnail uri={row.previewUri} icon={KIND_ICONS[row.kind]} theme={theme} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text selectable={selectable} numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: FONT_BODY }}>
                  {row.name}
                </Text>
                <Detail text={say(t, row.error ?? row.detail)} danger={row.state === "failed"} theme={theme} selectable={selectable} />
                {row.state === "uploading" ? <ProgressBar progress={row.progress} theme={theme} /> : null}
              </View>
              {row.state === "failed" ? <SquareButton icon="RefreshCw" label={t("attach.retry", { name: row.name })} onPress={() => void uploads.retry(fieldKey, row.key)} theme={theme} disabled={locked} /> : null}
              {row.ref ? (
                <SquareButton
                  icon="X"
                  label={t("attach.remove", { name: row.name })}
                  disabled={disabled}
                  theme={theme}
                  onPress={() => {
                    if (!path || !target) return;
                    setValue(path, withoutRef(latest.current, row.ref!.id));
                    uploads.forget(target, row.ref!.id);
                  }}
                />
              ) : (
                <SquareButton icon="X" label={t("attach.stop", { name: row.name })} onPress={() => uploads.cancel(fieldKey, row.key)} theme={theme} />
              )}
            </View>
          ))}
        </View>
      ) : null}
      {locked ? null : buttons.noneHint ? (
        <Text selectable={selectable} style={muted}>
          {t("attach.noneHere")}
        </Text>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {buttons.gallery ? <ActionButton icon="Image" label={t("attach.gallery")} onPress={() => void add("gallery")} theme={theme} disabled={disabled || room <= 0} /> : null}
          {buttons.camera ? <ActionButton icon="Camera" label={t("attach.camera")} onPress={() => void add("camera")} theme={theme} disabled={disabled || room <= 0} /> : null}
          {buttons.files ? <ActionButton icon="Paperclip" label={t("attach.file")} onPress={() => void add("files")} theme={theme} disabled={disabled || room <= 0} /> : null}
        </View>
      )}
      {locked ? null : (
        <Text selectable={selectable} style={muted}>
          {t(limits.accept === "image" ? "attach.limitsImages" : "attach.limitsFiles", { count: limits.maxCount, size: formatBytes(limits.maxBytes) })}
        </Text>
      )}
      {notice ? (
        <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
          {say(t, notice)}
        </Text>
      ) : null}
      <CheckMessages failures={failures} visible={showErrors} />
    </View>
  );
}
