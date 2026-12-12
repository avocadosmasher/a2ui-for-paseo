/**
 * A photo taken or picked on a phone survives the app being ended while the camera or the photo
 * library is in front (`client/media/pending-pick.ts`, the pure parts):
 * - before the camera opens, the field it is for is written to a small file on the device
 *   (`encodeIntent` / `decodeIntent`), so the photo finds its field after the app started again;
 * - the result Android kept for the ended app (`getPendingResultAsync`) is read
 *   (`assetOfPendingResult`), and when Android kept none, the photo the camera wrote into the
 *   picker's own cache folder is found (`leftoverCapture`);
 * - a recovery never runs while this app session's own pick is still waiting, unless that pick
 *   was orphaned (the app came back and the answer never came, `shouldRecover`);
 * - the recovered file waits for its field to be drawn (`UploadRegistry.offer` / `takeOffered`).
 */
import { describe, expect, it } from "vitest";
import { ORPHANED_PICK_MS, PICK_INTENT_MAX_AGE_MS, assetOfPendingResult, decodeIntent, encodeIntent, leftoverCapture, activeFor, shouldRecover, type PickIntent } from "../client/media/pending-pick";
import type { PickedFile } from "../client/media/types";
import { UploadRegistry } from "../client/state/uploads";

const AT = Date.parse("2026-12-12T09:00:00Z");
const INTENT: PickIntent = {
  version: 1,
  id: "f00d",
  fieldKey: "agent\nform\n/pics",
  agentId: "agent",
  surfaceId: "form",
  componentId: "pics",
  source: "camera",
  at: AT,
};

describe("the field a pick is for, written before the camera opens", () => {
  it("reads back what was written", () => {
    expect(decodeIntent(encodeIntent(INTENT), AT + 1000)).toEqual(INTENT);
    const recovered = { ...INTENT, uri: "file:///cache/ImagePicker/a.jpeg" };
    expect(decodeIntent(encodeIntent(recovered), AT)).toEqual(recovered);
  });

  it("ignores anything else: no file, other text, another version, a missing field, one too old", () => {
    expect(decodeIntent(null, AT)).toBeNull();
    expect(decodeIntent("", AT)).toBeNull();
    expect(decodeIntent("{nope", AT)).toBeNull();
    expect(decodeIntent(JSON.stringify({ ...INTENT, version: 2 }), AT)).toBeNull();
    expect(decodeIntent(JSON.stringify({ ...INTENT, fieldKey: 3 }), AT)).toBeNull();
    expect(decodeIntent(JSON.stringify({ ...INTENT, source: "files" }), AT)).toBeNull();
    expect(decodeIntent(encodeIntent(INTENT), AT + PICK_INTENT_MAX_AGE_MS + 1)).toBeNull();
  });
});

describe("the result Android kept for an app it ended", () => {
  it("is the first asset of a pick that was not cancelled", () => {
    const result = { canceled: false, assets: [{ uri: "file:///cache/ImagePicker/b.jpeg", width: 4000, height: 3000, fileName: "IMG_1.jpg", mimeType: "image/jpeg" }] };
    expect(assetOfPendingResult(result)).toEqual({ uri: "file:///cache/ImagePicker/b.jpeg", width: 4000, height: 3000, fileName: "IMG_1.jpg", mimeType: "image/jpeg" });
    expect(assetOfPendingResult({ canceled: false, assets: [{ uri: "file:///x.jpeg" }] })).toEqual({ uri: "file:///x.jpeg", width: 0, height: 0 });
  });

  it("is nothing for no result, a cancelled pick, an error result or an asset without a URI", () => {
    expect(assetOfPendingResult(null)).toBeNull();
    expect(assetOfPendingResult(undefined)).toBeNull();
    expect(assetOfPendingResult({ canceled: true, assets: null })).toBeNull();
    expect(assetOfPendingResult({ code: "ERR_FAILED", message: "no" })).toBeNull();
    expect(assetOfPendingResult({ canceled: false, assets: [{ width: 1 }] })).toBeNull();
    expect(assetOfPendingResult({ canceled: false, assets: [] })).toBeNull();
  });
});

describe("the photo the camera wrote when Android kept no result", () => {
  const entry = (name: string, modified: number | null, size: number | null) => ({ uri: `file:///cache/ImagePicker/${name}`, modified, size });

  it("is the newest non-empty image written since the camera opened", () => {
    const entries = [entry("old.jpeg", AT - 60_000, 900_000), entry("taken.jpeg", AT + 20_000, 3_000_000), entry("earlier.jpeg", AT + 5_000, 2_000_000), entry("empty.jpeg", AT + 30_000, 0)];
    expect(leftoverCapture(entries, AT)).toBe("file:///cache/ImagePicker/taken.jpeg");
  });

  it("is nothing when only older, empty, unreadable or non-image files are there", () => {
    expect(leftoverCapture([entry("old.jpeg", AT - 60_000, 900_000)], AT)).toBeNull();
    expect(leftoverCapture([entry("new.mp4", AT + 1_000, 900_000)], AT)).toBeNull();
    expect(leftoverCapture([entry("new.jpeg", null, 900_000), entry("x.jpg", AT + 1, null)], AT)).toBeNull();
    expect(leftoverCapture([], AT)).toBeNull();
  });

  it("a file written within the clock's slack before the camera opened still counts", () => {
    expect(leftoverCapture([entry("same.jpg", AT - 1_000, 10)], AT)).toBe("file:///cache/ImagePicker/same.jpg");
  });
});

describe("when a recovery may run", () => {
  it("only with a written intent; never while this session's own pick is waiting, unless it was orphaned", () => {
    expect(shouldRecover({ intent: null, waiting: false, activeForMs: 10_000 })).toBe(false);
    expect(shouldRecover({ intent: INTENT, waiting: false, activeForMs: 0 })).toBe(true);
    // The camera is in front, or the app just came back and its answer is on the way.
    expect(shouldRecover({ intent: INTENT, waiting: true, activeForMs: 500 })).toBe(false);
    // Back for a while and still no answer: Android dropped it (the activity was made again).
    expect(shouldRecover({ intent: INTENT, waiting: true, activeForMs: 5_000 })).toBe(false);
    expect(shouldRecover({ intent: INTENT, waiting: true, activeForMs: ORPHANED_PICK_MS })).toBe(true);
  });

  it("the app back in front counts only while it is still in front: a look a flap scheduled finds it in the background again", () => {
    // Around the camera the app's state flips background, active, background, active (seen on the
    // owner's phone). A look scheduled by the short "active" must not take the camera's file while
    // the camera is in front again and the pick still waits.
    expect(activeFor(null, 50_000)).toBe(0);
    expect(activeFor(40_000, 50_000)).toBe(10_000);
    expect(shouldRecover({ intent: INTENT, waiting: true, activeForMs: activeFor(null, 50_000) })).toBe(false);
  });
});

describe("a recovered file waits for its field", () => {
  const file = (name: string): PickedFile => ({ name, mimeType: "image/jpeg", size: 3, previewUri: `file:///${name}`, read: async () => new Uint8Array(3) });

  it("is handed to the field once, also when the field is drawn later; other fields get nothing", () => {
    const registry = new UploadRegistry();
    let told = 0;
    registry.subscribe(() => (told += 1));
    registry.offer("agent\nform\n/pics", file("a.jpg"));
    expect(told).toBe(1);
    expect(registry.hasOffered("agent\nform\n/other")).toBe(false);
    expect(registry.hasOffered("agent\nform\n/pics")).toBe(true);
    expect(registry.takeOffered("agent\nform\n/pics").map((picked) => picked.name)).toEqual(["a.jpg"]);
    expect(registry.takeOffered("agent\nform\n/pics")).toEqual([]);
    expect(registry.hasOffered("agent\nform\n/pics")).toBe(false);
  });
});
