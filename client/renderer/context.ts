/** What every component renderer can read while drawing one surface. */
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { createContext, useContext } from "react";
import type { ComponentDef } from "../../shared/a2ui/types";
import type { FunctionRegistry, FunctionScope } from "../../shared/functions/types";
import type { StoredTranslate } from "../../shared/i18n/stored-en";
import type { JsonValue } from "../../shared/model/json";
import type { EditorTarget } from "../components/text-field-logic";
import type { Translate } from "../message";
import type { InlineConflictRegistry } from "../state/inline-conflicts";
import type { MaskedBases, ReviewInfo } from "../state/review";
import type { UploadTransport } from "../state/uploads";
import type { VoiceTyping } from "../state/voice-typing";

export type Theme = PluginTimelineItemProps["theme"];
export type Layout = PluginTimelineItemProps["layout"];

export interface RenderContextValue {
  theme: Theme;
  layout: Layout;
  /**
   * Words the plugin's own texts in the app's language (`../messages.ts`). Taken once per
   * form and handed down here, so that it also reaches content the host draws elsewhere (a
   * modal or sheet), together with the rest of the form context.
   */
  t: Translate;
  /** The same translator for the wording a row stores as codes (`shared/i18n/render.ts`). */
  stored: StoredTranslate;
  functions: FunctionRegistry;
  /**
   * Identifies the form on this device (agent and surface id), the same for every row that
   * shows it. Key of what a component keeps outside React (`../state/other-text-memory.ts`).
   */
  surfaceKey: string;
  /** The agent and the surface id of the form (what the upload requests name). */
  agentId: string;
  surfaceId: string;
  /** The upload requests of attachment fields (`../state/uploads.ts`); null where none can be sent. */
  uploadTransport: UploadTransport | null;
  /** Voice typing: the requests, and whether the microphone buttons are drawn (`../state/voice-typing.ts`). */
  voiceTyping: VoiceTyping | null;
  /** The default catalog of the surface (`createSurface.catalogId`); null when it named none. */
  catalogId: string | null;
  /** The row's revision: it increments on every agent update. */
  revision: number;
  components: Record<string, ComponentDef>;
  /** Effective data model: the saved row plus this device's unsaved edits. */
  dataModel: JsonValue;
  /** Inputs are read-only (form submitted). */
  locked: boolean;
  /**
   * Writes a user edit at an absolute JSON Pointer. `options.masked` marks an edit typed into
   * an `obscured` input: the server then never words the value as text (`DraftOp.masked`).
   * `options.transient` marks a value written while a drag is still going on: every component
   * bound to the path shows it at once, and the whole drag is saved as one edit by the write
   * that ends it (`LocalEdit.transient` in `../state/outbox.ts`).
   */
  setValue(path: string, value: JsonValue, options?: { masked?: boolean; transient?: boolean }): void;
  /** Runs a component's `action` (agent event or local function). */
  triggerAction(component: ComponentDef, scope: FunctionScope): void;
  /** Id of the component whose action is being sent. */
  busyComponentId: string | null;
  /** Show check messages on fields that were not edited (after a submit attempt). */
  showAllErrors: boolean;
  /** Absolute paths edited on this device. */
  touchedPaths: ReadonlySet<string>;
  /**
   * Agent changes the user has not acknowledged and conflicts with the user's edits (from
   * the row). `Node` draws them around any component; renderers need not read this.
   */
  review: ReviewInfo;
  /** Paths with edits of this device that are not saved yet. */
  unsavedPaths: ReadonlySet<string>;
  /**
   * What each path holding a typed password reads as in change lines (`withMaskedBases` in
   * `../state/review.ts`), so a component that reads it never shows the password there.
   */
  maskedBases: MaskedBases;
  /** Settles a conflict on the field bound to `path`: keep the user's value or take the agent's. */
  resolveConflict(path: string, choice: "mine" | "theirs"): void;
  /** An acknowledgement or conflict choice is being sent. */
  reviewBusy: boolean;
  /**
   * The conflicts whose two choices are drawn next to their field (one registry per form):
   * `ReviewFrame` registers, `ReviewPanel` lists those as guidance only
   * (`../state/inline-conflicts.ts`).
   */
  inlineConflicts: InlineConflictRegistry;
  /**
   * Opens the form's large text editor on one drawn `shortText`/`longText` field, or, with
   * `kind: "other"`, on the free-text row of an `OpenChoicePicker` (also on a locked form, read-only). The form's row owns the editor; see `../state/useFieldEditor.ts`.
   */
  openEditor(target: EditorTarget): void;
}

export const RenderContext = createContext<RenderContextValue | null>(null);

export function useRenderContext(): RenderContextValue {
  const value = useContext(RenderContext);
  if (!value) throw new Error("A2UI component rendered outside a surface");
  return value;
}

/** Text colour that nested Text inherits (e.g. inside a primary Button). */
export const ContentColorContext = createContext<string | null>(null);

/**
 * True inside a pressable that draws form components (a Button, the trigger of a Modal).
 * Text there is not selectable: a long press or a drag would compete with the press,
 * especially on Android. Everywhere else the text the plugin draws is selectable.
 */
export const InsidePressableContext = createContext(false);

/**
 * True inside a component the agent hid from screen readers (`@accessibility.hidden`). The
 * conflict choices of a field drawn there cannot be reached with a screen reader, so the
 * field does not count as drawn and the panel under the form keeps its choices.
 */
export const ScreenReaderHiddenContext = createContext(false);

/** Whether text drawn here may be selected and copied (not inside a pressable). */
export function useSelectableText(): boolean {
  return !useContext(InsidePressableContext);
}

/**
 * The title of the `Question` a component is drawn in (null outside one; the innermost one
 * when questions nest). An input whose label only repeats it draws the label for screen
 * readers only (`shownLabel` in `../components/question-logic.ts`).
 */
export const QuestionTitleContext = createContext<string | null>(null);
