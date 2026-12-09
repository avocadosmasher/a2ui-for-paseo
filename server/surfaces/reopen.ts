/**
 * "Show me that form again": the agent names a form that is already in the chat and the
 * form opens for input at the end of the conversation, with every value as it is.
 *
 * Without this the only way an agent had to bring a form back was to send its data again,
 * which means typing the user's answers back in. Models get long or repetitive text
 * slightly wrong when they retype it, and the form then showed that as a change of the
 * agent's to acknowledge. Reopening sends no values, so nothing can change:
 * - a submitted form is unlocked (like "Edit again"),
 * - the form is marked as changed in this turn, so it moves below the reply when the turn
 *   ends (`moveBelowReply`), and its old position keeps the usual marker with the answer
 *   that was submitted there,
 * - the revision, the data, the drafts and whatever still waits for acknowledgement stay
 *   exactly as they are, except passwords the user submitted, which go back to the agent's
 *   values (`passwords.ts`).
 */
import { clearSubmittedPasswords } from "./changes";
import type { PaseoApi } from "./record";
import type { AgentSurfaces } from "./store";
import { commitRecord } from "./timeline-sync";

export type ReopenResult =
  | { ok: true; surfaceId: string; revision: number; wasSubmitted: boolean }
  | { ok: false; surfaceId: string; known: string[] };

export async function reopenSurface(paseo: PaseoApi, agent: AgentSurfaces, surfaceId: string): Promise<ReopenResult> {
  const record = agent.surfaces.get(surfaceId);
  if (!record) return { ok: false, surfaceId, known: [...agent.surfaces.keys()] };
  const wasSubmitted = record.status !== "open";
  // Passwords the user submitted go back to the agent's values (`passwords.ts`); the user types
  // them again. Nothing else changes.
  const base = clearSubmittedPasswords(record) ?? record;
  await commitRecord(paseo, record, { ...base, clearAtUpdate: undefined, status: "open", changedInTurn: true, updatedAt: new Date().toISOString() });
  return { ok: true, surfaceId, revision: record.revision, wasSubmitted };
}
