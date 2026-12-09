/**
 * The text of a deselected free-text row of an `OpenChoicePicker`, kept on this device
 * outside React (like `./editor-memory.ts`).
 *
 * A user who typed an answer of their own and then picked an option has not asked for the
 * text to be thrown away: it stays in the box, greyed out, and goes back into the answer when
 * the row is selected again. The text is deliberately not in the form's data. Everything
 * bound in the data is sent to the agent with the answer (A2UI: the action `context` is
 * resolved from the data model, and `sendDataModel` sends all of it), and a deselected text
 * is not an answer. So it lives here: never in the row, never in a request, gone when the
 * app restarts.
 *
 * Rows are virtualised and a form moves to a new row when a turn ends, so component state
 * would lose the text; this memory is keyed by the form (agent and surface id) and the data
 * path instead. A kept text is shown only while it still belongs to the same question of the
 * same form:
 *
 * - the same question: `read` compares the question's signature and the revision;
 * - the same form: a surface id can be used again after its form was deleted, and the new
 *   form starts at revision 1 like the old one did, so the revision cannot tell them apart.
 *   Two things can, and each is enough: the "removed" marker of the old form is drawn
 *   (`removed`), or a row of the id is drawn whose revision or whose last edit number of
 *   this device is lower than what an earlier row of the id showed (`observe`). Both only
 *   ever go up while a form lives; a new form starts them over.
 *
 * No React, no platform APIs.
 */

export interface KeptText {
  text: string;
  /** The row revision the text was kept at. */
  revision: number;
  /** What the question was (`choiceSignature` in `../components/open-choice-logic.ts`). */
  signature: string;
  /**
   * The component is drawn inside a list template. Its data path then names a list item by
   * position, and an agent update may have put another item there.
   */
  inList: boolean;
}

/** What a drawn row says about the form it shows. */
export interface FormSeen {
  /** The row's generation: it goes up when the form moves to a new row, and across a deletion. */
  generation: number;
  /** The form's revision: it goes up with every agent update. */
  revision: number;
  /** The last edit number of this device the row reports as applied (0: none). */
  applied: number;
}

interface Entry extends KeptText {
  surfaceKey: string;
  /** The generation of the row the text was kept on. */
  generation: number;
}

/** Texts kept at most; the oldest is dropped beyond that. */
export const MAX_KEPT_TEXTS = 200;

function entryKey(surfaceKey: string, path: string): string {
  return JSON.stringify([surfaceKey, path]);
}

/** Drops the oldest entries of a map whose order is the order of use. */
function trim<T>(map: Map<string, T>, limit: number): void {
  while (map.size > limit) {
    const oldest = map.keys().next();
    if (oldest.done) break;
    map.delete(oldest.value);
  }
}

export class OtherTextMemory {
  private readonly entries = new Map<string, Entry>();
  /** The newest row drawn of each form. */
  private readonly forms = new Map<string, FormSeen>();

  constructor(private readonly limit = MAX_KEPT_TEXTS) {}

  /**
   * A row of the form `surfaceKey` is drawn. Called before the components of the row read
   * their kept texts. A row that shows less than an earlier row of the same id (a lower
   * revision, or a lower applied edit number of this device) is a new form under that id:
   * what was kept for the old one is forgotten. A row older than the newest one drawn (the
   * copy a form left behind when it moved) says nothing.
   */
  observe(surfaceKey: string, seen: FormSeen): void {
    const last = this.forms.get(surfaceKey);
    if (last && seen.generation < last.generation) return;
    if (last && (seen.revision < last.revision || seen.applied < last.applied)) this.forgetSurface(surfaceKey);
    // Re-inserting moves the key to the end: the map's order is the order of use.
    this.forms.delete(surfaceKey);
    this.forms.set(surfaceKey, { ...seen });
    trim(this.forms, this.limit);
  }

  /**
   * The "removed" marker of the form `surfaceKey` is drawn: its row of `generation` is where
   * the form was deleted. Texts kept on that form are forgotten; a form created under the
   * same id afterwards has higher generations and keeps its own.
   */
  removed(surfaceKey: string, generation: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.surfaceKey === surfaceKey && entry.generation <= generation) this.entries.delete(key);
    }
    const last = this.forms.get(surfaceKey);
    if (last && last.generation <= generation) this.forms.delete(surfaceKey);
  }

  keep(surfaceKey: string, path: string, kept: KeptText): void {
    const key = entryKey(surfaceKey, path);
    this.entries.delete(key);
    this.entries.set(key, { ...kept, surfaceKey, generation: this.forms.get(surfaceKey)?.generation ?? 0 });
    trim(this.entries, this.limit);
  }

  forget(surfaceKey: string, path: string): void {
    this.entries.delete(entryKey(surfaceKey, path));
  }

  /**
   * The text kept for the field at `path` of the form `surfaceKey`, if it still belongs to
   * the question drawn now. It does while the question is the same (`signature`) and the
   * form is at the revision the text was kept at. A later revision keeps it too, except
   * inside a list (the item at this position may be another one). An earlier revision is
   * another form under the same id. A text that no longer belongs is forgotten.
   */
  read(surfaceKey: string, path: string, revision: number, signature: string): string | null {
    const key = entryKey(surfaceKey, path);
    const kept = this.entries.get(key);
    if (!kept) return null;
    const sameForm = revision === kept.revision || (revision > kept.revision && !kept.inList);
    if (kept.signature !== signature || !sameForm) {
      this.entries.delete(key);
      return null;
    }
    return kept.text;
  }

  get size(): number {
    return this.entries.size;
  }

  private forgetSurface(surfaceKey: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.surfaceKey === surfaceKey) this.entries.delete(key);
    }
  }
}

export const otherTextMemory = new OtherTextMemory();
