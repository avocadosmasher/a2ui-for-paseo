/**
 * DIAG (temporary, remove with `server/diag/`, `client/diag/`, `shared/protocol/diag.ts`): the
 * camera's diagnostics trail. A phone sends small events (no image data, no names, no paths, no
 * personal data: a fixed set of event kinds and short ids, numbers and words) through `diag.camera`;
 * the plugin's server writes them as lines to `$PASEO_HOME/plugin-data/a2ui-for-paseo/diag/camera.log`,
 * at most `DIAG_EVENTS_PER_MINUTE` a minute and `DIAG_MAX_BYTES` a file (one older file kept).
 */
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiagBuffer } from "../client/diag/diag-buffer";
import { CameraDiagLog, DIAG_EVENTS_PER_MINUTE, DiagRate, formatDiagLine } from "../server/diag/camera-log";
import { diagCameraRpc, type DiagEvent } from "../shared/protocol/diag";

let root = "";
let clock = Date.parse("2026-12-12T09:00:00Z");
const now = () => clock;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-diag-"));
  clock = Date.parse("2026-12-12T09:00:00Z");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const event = (ev: DiagEvent["ev"], data: DiagEvent["data"] = {}, t = clock): DiagEvent => ({ t, ctx: "a1b2c3d4", ev, data });

describe("what an event may carry", () => {
  it("a known kind, a short id, small numbers, booleans and plain words; nothing else passes the request", () => {
    expect(diagCameraRpc.input.parse({ events: [event("pick_launch", { pick: "0123456789abcdef", src: "camera", n: 1, ok: true })] }).events).toHaveLength(1);
    expect(() => diagCameraRpc.input.parse({ events: [{ ...event("pick_launch"), ev: "anything" }] })).toThrow();
    // A path or a name (slashes, spaces, dots in a row) is not a value an event can have.
    expect(() => diagCameraRpc.input.parse({ events: [event("pick_resolve", { uri: "file:///data/user/0/IMG_1234.jpg" })] })).toThrow();
    expect(() => diagCameraRpc.input.parse({ events: [event("pick_resolve", { name: "My photo" })] })).toThrow();
    expect(() => diagCameraRpc.input.parse({ events: [event("pick_resolve", { Bad: 1 })] })).toThrow();
    expect(() => diagCameraRpc.input.parse({ events: Array.from({ length: 51 }, () => event("app_state")) })).toThrow();
  });

  it("is one line with the server's time, the device's time, the JavaScript context and the fields", () => {
    const line = formatDiagLine(event("pick_resolve", { pick: "ab12", ms: 5321, result: "asset" }, Date.parse("2026-12-12T08:59:58.500Z")), Date.parse("2026-12-12T09:00:00Z"));
    expect(line).toBe("2026-12-12T09:00:00.000Z dev=2026-12-12T08:59:58.500Z ctx=a1b2c3d4 pick_resolve pick=ab12 ms=5321 result=asset\n");
    // A time that is no time is said, not thrown.
    expect(formatDiagLine({ ...event("app_state"), t: Number.NaN }, 0)).toContain("dev=?");
  });
});

describe("the rate", () => {
  it("takes DIAG_EVENTS_PER_MINUTE a minute, then drops and counts the rest until the minute is over", () => {
    const rate = new DiagRate();
    expect(rate.take(DIAG_EVENTS_PER_MINUTE, 0)).toBe(DIAG_EVENTS_PER_MINUTE);
    expect(rate.take(5, 1000)).toBe(0);
    expect(rate.dropped()).toBe(5);
    expect(rate.take(3, 60_001)).toBe(3);
    expect(rate.dropped()).toBe(0);
  });
});

describe("the log file", () => {
  it("is written under the plugin's data folder, in diag/camera.log", async () => {
    const log = new CameraDiagLog(root, now);
    expect(await log.append([event("bundle_eval", { rt: "ffee", evals: 1 })])).toEqual({ ok: true, written: 1 });
    const text = await readFile(join(root, "diag", "camera.log"), "utf8");
    expect(text).toMatch(/ctx=a1b2c3d4 bundle_eval rt=ffee evals=1\n$/);
  });

  it("says how many events the rate dropped, once it writes again", async () => {
    const log = new CameraDiagLog(root, now, { perMinute: 2 });
    expect(await log.append([event("app_state"), event("app_state"), event("app_state")])).toEqual({ ok: true, written: 2 });
    clock += 61_000;
    await log.append([event("app_state", { state: "active" })]);
    const text = await readFile(join(root, "diag", "camera.log"), "utf8");
    expect(text).toContain("diag_dropped n=1");
  });

  it("never grows beyond its cap: the full file becomes camera.log.1 (the one before goes)", async () => {
    const log = new CameraDiagLog(root, now, { maxBytes: 400, perMinute: 10_000 });
    for (let i = 0; i < 30; i += 1) await log.append([event("app_state", { state: "active", n: i })]);
    const current = await stat(join(root, "diag", "camera.log"));
    const older = await stat(join(root, "diag", "camera.log.1"));
    expect(current.size).toBeLessThanOrEqual(400);
    expect(older.size).toBeLessThanOrEqual(400);
    expect(await readFile(join(root, "diag", "camera.log"), "utf8")).toContain("n=29");
  });
});

describe("the device's buffer", () => {
  it("keeps the newest events up to its cap and counts what it let go of", () => {
    const buffer = new DiagBuffer(3);
    for (let i = 0; i < 5; i += 1) buffer.push(event("app_state", { n: i }));
    const batch = buffer.take(50);
    expect(batch.map((entry) => entry.data?.n)).toEqual([2, 3, 4]);
    expect(buffer.lost()).toBe(2);
  });

  it("puts a batch back in front when it could not be sent", () => {
    const buffer = new DiagBuffer(10);
    buffer.push(event("app_state", { n: 1 }));
    buffer.push(event("app_state", { n: 2 }));
    const batch = buffer.take(1);
    buffer.push(event("app_state", { n: 3 }));
    buffer.putBack(batch);
    expect(buffer.take(50).map((entry) => entry.data?.n)).toEqual([1, 2, 3]);
  });
});
