/**
 * The large text editor of one surface: which field it is open on and what it shows.
 *
 * One editor per form, owned by the form's row (not by the TextField that opened it), so it
 * stays up and can say why when the agent removes that field while the user is in it.
 * The editor holds no text of its own: it shows the field's value from the data model and
 * writes through the same `setValue` as the inline field (outbox, debounced save), so
 * closing it, the app going to the background or the row unmounting loses nothing.
 *
 * Every decision is a pure function in `../components/text-field-logic.ts`; this hook only
 * keeps the state and hands the editor over when the form moves to a new row
 * (`./editor-memory.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentDef } from "../../shared/a2ui/types";
import type { FunctionRegistry } from "../../shared/functions/types";
import type { JsonValue } from "../../shared/model/json";
import {
  advanceEditorSession,
  fieldInfoOf,
  openEditorSession,
  type EditorSession,
  type EditorTarget,
  type FieldInfo,
} from "../components/text-field-logic";
import { editorMemory, type HeldEditor } from "./editor-memory";

export interface FieldEditorState {
  /** The open editor; null when none is open. */
  session: EditorSession | null;
  /** The field the editor follows, while the form still draws it. */
  field: FieldInfo | null;
  /** Opened by the field's expand button (`EditorTarget.large`): the full-screen page on a phone. */
  large: boolean;
  open(target: EditorTarget): void;
  close(): void;
}

interface Owned {
  /** The surface the editor belongs to (a row component may be reused for another form). */
  key: string;
  held: HeldEditor | null;
}

export function useFieldEditor(
  surfaceKey: string,
  form: { components: Record<string, ComponentDef>; dataModel: JsonValue; functions: FunctionRegistry; revision: number },
): FieldEditorState {
  const [owned, setOwned] = useState<Owned>({ key: surfaceKey, held: null });
  const held = owned.key === surfaceKey ? owned.held : null;
  const heldRef = useRef(held);
  heldRef.current = held;

  useEffect(() => {
    const takeOver = () => {
      if (heldRef.current) return;
      const claimed = editorMemory.claim(surfaceKey, Date.now());
      if (claimed) setOwned({ key: surfaceKey, held: claimed });
    };
    // An editor this row shows stays this row's (also when effects run twice in development);
    // otherwise take over the one a row of this form released a moment ago, if any.
    if (heldRef.current) editorMemory.hold(surfaceKey, heldRef.current);
    else takeOver();
    const unsubscribe = editorMemory.subscribe(surfaceKey, takeOver);
    return () => {
      unsubscribe();
      // The row unmounts with the editor open: another row of the form may take it over.
      if (heldRef.current) editorMemory.release(surfaceKey, Date.now());
    };
  }, [surfaceKey]);

  const { components, dataModel, functions, revision } = form;
  const target = held?.target ?? null;
  const field = useMemo(
    () => (target ? fieldInfoOf(components, dataModel, functions, target, revision) : null),
    [target, components, dataModel, functions, revision],
  );

  // The session follows the form. It is derived while rendering (React renders again at
  // once when it changed), so a field that disappears never shows another field's text.
  let session: EditorSession | null = null;
  if (held) {
    session = held.session ? advanceEditorSession(held.session, field?.snapshot ?? null) : openEditorSession(field?.snapshot ?? null);
    if (session !== held.session) setOwned({ key: surfaceKey, held: { target: held.target, session } });
  }
  useEffect(() => {
    if (held) editorMemory.hold(surfaceKey, held);
  }, [surfaceKey, held]);

  const open = useCallback((next: EditorTarget) => setOwned({ key: surfaceKey, held: { target: next, session: null } }), [surfaceKey]);
  const close = useCallback(() => {
    editorMemory.drop(surfaceKey);
    setOwned({ key: surfaceKey, held: null });
  }, [surfaceKey]);

  return { session, field: session && session.detached === null ? field : null, large: held?.target.large === true, open, close };
}
