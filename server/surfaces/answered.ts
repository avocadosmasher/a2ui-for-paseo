/**
 * Answers that went to the agent but whose row could not be written (`not_marked`). The form
 * counts as answered in memory at once; this note keeps it answered across a restart of the
 * daemon or the plugin, when the forms are rebuilt from the rows (which still say "open"), so a
 * second answer can never be sent. The rows are where a form's state lives; this is only the
 * fallback while the row cannot be written.
 *
 * One file per form, `<data folder>/answered/<agent>/<surface>.json`: the row as it should
 * have been written, with the passwords the answer carried set back (`clearSubmittedPasswords`)
 * so no password is written to the plugin's folder. When the forms are rebuilt, a note whose
 * row does not know the submission yet replaces it and the row is written again; once a row
 * knows it (written then, or by any later change in the same process), the note is removed.
 * An archived agent's notes go with it.
 */
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { surfaceRowSchema, type SurfaceRow } from "../../shared/protocol/timeline";
import { folderName, inside } from "../attachments/store";
import { clearSubmittedPasswords } from "./changes";
import { fromRow, toRow, type PaseoApi, type SurfaceRecord } from "./record";
import { writeSurfaceRow } from "./timeline-sync";

export class AnsweredJournal {
  constructor(readonly root: string) {}

  private get base(): string {
    return join(this.root, "answered");
  }

  private agentDir(agentId: string): string {
    return inside(this.base, join(this.base, folderName(agentId)));
  }

  private file(agentId: string, surfaceId: string): string {
    const dir = this.agentDir(agentId);
    return inside(dir, join(dir, `${folderName(surfaceId)}.json`));
  }

  /** Notes `record` (as marked answered) for the next rebuild. */
  async write(record: SurfaceRecord): Promise<void> {
    const row = toRow(clearSubmittedPasswords(record) ?? record);
    const path = this.file(record.agentId, record.state.surfaceId);
    await mkdir(this.agentDir(record.agentId), { recursive: true });
    await writeFile(`${path}.tmp`, JSON.stringify(row));
    await rename(`${path}.tmp`, path);
  }

  async clear(agentId: string, surfaceId: string): Promise<void> {
    await rm(this.file(agentId, surfaceId), { force: true });
  }

  async removeAgent(agentId: string): Promise<void> {
    await rm(this.agentDir(agentId), { recursive: true, force: true });
  }

  /** The notes of an agent, by surface id. */
  async read(agentId: string): Promise<SurfaceRow[]> {
    let names: string[] = [];
    try {
      names = await readdir(this.agentDir(agentId));
    } catch {
      return [];
    }
    const rows: SurfaceRow[] = [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const parsed = surfaceRowSchema.safeParse(JSON.parse(await readFile(inside(this.agentDir(agentId), join(this.agentDir(agentId), name)), "utf8")));
        if (parsed.success) rows.push(parsed.data);
      } catch {
        // A note that cannot be read is no note.
      }
    }
    return rows;
  }

  /**
   * Applies the notes to the forms rebuilt from the rows: a form whose row does not know the
   * noted submission (same copy, still open, another or no last submission) is answered, and its
   * row is written again; the note goes once a row knows it.
   */
  async apply(paseo: PaseoApi, agentId: string, surfaces: Map<string, SurfaceRecord>): Promise<void> {
    for (const row of await this.read(agentId)) {
      const live = surfaces.get(row.surfaceId);
      const noted = row.lastSubmission?.at ?? null;
      const unknown = live !== undefined && live.status === "open" && live.generation === row.generation && (live.lastSubmission?.at ?? null) !== noted;
      if (!unknown) {
        await this.clear(agentId, row.surfaceId).catch(() => undefined);
        continue;
      }
      const record = fromRow(agentId, row);
      surfaces.set(row.surfaceId, record);
      console.log(`[a2ui-for-paseo] agent ${agentId}: ${row.surfaceId} was answered but its row still said open; it counts as answered`);
      try {
        await writeSurfaceRow(paseo, record);
        await this.clear(agentId, row.surfaceId);
      } catch (error) {
        console.error(`[a2ui-for-paseo] agent ${agentId}: could not mark ${row.surfaceId} as answered yet (kept as a note):`, error);
      }
    }
  }
}
