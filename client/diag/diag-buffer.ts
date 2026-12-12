/** DIAG (temporary, see `./camera-diag.ts`): the device's buffer of events not sent yet. Pure. */
import type { DiagEvent } from "../../shared/protocol/diag";

/** The newest events, up to `cap`; what it let go of is counted. */
export class DiagBuffer {
  private events: DiagEvent[] = [];
  private lostCount = 0;

  constructor(private readonly cap: number = 200) {}

  push(event: DiagEvent): void {
    this.events.push(event);
    const over = this.events.length - this.cap;
    if (over > 0) {
      this.events.splice(0, over);
      this.lostCount += over;
    }
  }

  take(count: number): DiagEvent[] {
    return this.events.splice(0, count);
  }

  /** A batch that could not be sent goes back in front (still within the cap). */
  putBack(batch: readonly DiagEvent[]): void {
    this.events.unshift(...batch);
    const over = this.events.length - this.cap;
    if (over > 0) {
      this.events.splice(0, over);
      this.lostCount += over;
    }
  }

  get size(): number {
    return this.events.length;
  }

  /** Events let go of since this was last asked. */
  lost(): number {
    const count = this.lostCount;
    this.lostCount = 0;
    return count;
  }
}
