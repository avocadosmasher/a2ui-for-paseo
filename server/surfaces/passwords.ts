/**
 * Submitted passwords are set back before the agent touches the form again.
 *
 * After a submit the form keeps every value as sent (the official conformance case
 * `e2e/login_form_action` checks the data model right after the action), and the row records
 * where a password the user typed into an obscured input is (`clearAtUpdate`: paths and the
 * agent's own values there, never the user's). Before an agent update of that form (JSON or
 * Express; also a delete and re-create) is validated or applied, and before a reopen, each is
 * set back to the agent's value and the row is written (`clearSubmittedPasswords`). So no
 * validation message, media URL check, expression probe, change comparison or stored text sees
 * it. It is not a change: no pending entry, notice or log line. The user's own "Edit again"
 * does not clear: the value is theirs and stays masked on their screen.
 */
import { clearSubmittedPasswords } from "./changes";
import type { PaseoApi } from "./record";
import type { AgentSurfaces } from "./store";
import { commitRecord } from "./timeline-sync";

/** The surface ids a batch of messages addresses. */
export function surfaceIdsOf(messages: readonly unknown[]): string[] {
  const out = new Set<string>();
  for (const message of messages) {
    if (typeof message !== "object" || message === null) continue;
    for (const body of Object.values(message as Record<string, unknown>)) {
      if (typeof body === "object" && body !== null && typeof (body as { surfaceId?: unknown }).surfaceId === "string") {
        out.add((body as { surfaceId: string }).surfaceId);
      }
    }
  }
  return [...out];
}

/** Sets back the submitted passwords of these surfaces, writing each changed row first. */
export async function clearPasswordsBeforeAgent(paseo: PaseoApi, agent: AgentSurfaces, surfaceIds: readonly string[]): Promise<void> {
  for (const surfaceId of surfaceIds) {
    const record = agent.surfaces.get(surfaceId);
    if (!record) continue;
    const cleared = clearSubmittedPasswords(record);
    if (cleared) await commitRecord(paseo, record, { ...cleared, updatedAt: new Date().toISOString() });
  }
}
