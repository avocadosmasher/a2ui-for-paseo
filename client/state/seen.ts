/**
 * Telling the server that this device has drawn a form (`surface.seen`).
 *
 * Until some device reports a new form as drawn, the agent is still building its first
 * version and its updates are not changes. The report is needed once per form: the row
 * carries `seenRevision`, and as soon as it is not 0 no device sends anything. Because the
 * agent may update the form before the first report arrives, a device reports each
 * revision it draws while the row still says 0, once per revision (not per render, and
 * not again when a virtualised row mounts again).
 */
import type { SurfaceRow } from "../../shared/protocol/timeline";

/** Rows written before `seenRevision` existed have no such field and count as shown. */
export function needsSeenReport(row: Pick<SurfaceRow, "seenRevision">): boolean {
  return row.seenRevision === 0;
}

export function seenKey(agentId: string, surfaceId: string, revision: number): string {
  return `${agentId}\n${surfaceId}\n${revision}`;
}

/** Which reports this app instance has already made or is making. */
export class SeenRegistry {
  private readonly keys = new Set<string>();

  constructor(private readonly capacity = 500) {}

  /** True when the caller should send the report; false when it was already claimed. */
  claim(key: string): boolean {
    if (this.keys.has(key)) return false;
    // Oldest first: a Set iterates in insertion order.
    if (this.keys.size >= this.capacity) this.keys.delete(this.keys.values().next().value!);
    this.keys.add(key);
    return true;
  }

  /** The report could not be delivered; let a later draw try again. */
  release(key: string): void {
    this.keys.delete(key);
  }
}

export const seenRegistry = new SeenRegistry();

/**
 * Sends one report, trying again a few times when the request does not get through.
 * Resolves true once the server answered (whatever it answered: a form that is gone needs
 * no report), false when every attempt failed.
 */
export async function reportSeen(
  send: () => Promise<unknown>,
  wait: (ms: number) => Promise<void>,
  delaysMs: readonly number[] = [1000, 4000],
): Promise<boolean> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await send();
      return true;
    } catch {
      const delay = delaysMs[attempt];
      if (delay === undefined) return false;
      await wait(delay);
    }
  }
}
