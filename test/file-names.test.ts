/**
 * File names in attachment rows and on the daemon.
 *
 * - A long name shows on one line, cut in the middle, with its extension kept
 *   (`very-long-na…me.jpg`); the full name is the row's accessibility label and shows on a long
 *   press. Wide characters (Hangul, Han, kana, full-width forms) take two columns.
 * - A camera photo is named after the device's local time, `photo-YYYY-MM-DD-HHmmss.jpg`, not
 *   the picker's UUID.
 * - The daemon keeps names unique within a form: a second `photo.jpg` becomes `photo-2.jpg`.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { displayColumns, fitNameColumns, middleEllipsis } from "../client/components/attachment-logic";
import { AttachmentStore } from "../server/attachments/store";
import { cameraPhotoName, encodeChunk, fileStamp, uniqueName } from "../shared/attachments";

describe("a long name on one line, cut in the middle, the extension kept", () => {
  it("a name that fits is left as it is", () => {
    expect(middleEllipsis("photo.jpg", 20)).toBe("photo.jpg");
    expect(middleEllipsis("photo.jpg", 9)).toBe("photo.jpg");
  });

  it("a longer one keeps its start, its end and its extension", () => {
    const cut = middleEllipsis("very-long-name-of-a-file.jpg", 20);
    expect(displayColumns(cut)).toBeLessThanOrEqual(20);
    expect(cut.startsWith("very-long-")).toBe(true);
    expect(cut.endsWith(".jpg")).toBe(true);
    expect(cut).toContain("…");
    expect(middleEllipsis("very-long-name-of-a-file.jpg", 20)).toBe("very-long-na…ile.jpg");
  });

  it("a name without an extension is cut in the middle too", () => {
    const cut = middleEllipsis("README-OF-A-VERY-LONG-PROJECT", 12);
    expect(displayColumns(cut)).toBeLessThanOrEqual(12);
    expect(cut).toMatch(/^README.*….*PROJECT$|^README.*…/);
  });

  it("wide characters count two columns, and are never split", () => {
    expect(displayColumns("사진.jpg")).toBe(8);
    expect(displayColumns("写真ファイル.png")).toBe(16);
    const cut = middleEllipsis("아주아주긴한국어파일이름입니다.pdf", 16);
    expect(displayColumns(cut)).toBeLessThanOrEqual(16);
    expect(cut.endsWith(".pdf")).toBe(true);
    expect(cut.startsWith("아주")).toBe(true);
  });

  it("an emoji (two UTF-16 units) is not cut in half", () => {
    const cut = middleEllipsis("🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉party.png", 12);
    expect(cut).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(cut.endsWith(".png")).toBe(true);
  });

  it("an extension too long for the room is cut like the rest", () => {
    const cut = middleEllipsis("a.verylongextension", 8);
    expect(displayColumns(cut)).toBeLessThanOrEqual(8);
    expect(cut).toContain("…");
  });

  it("the columns that fit a width (a conservative estimate; the text is still cut natively if it is wrong)", () => {
    expect(fitNameColumns(0, 15)).toBe(24);
    expect(fitNameColumns(180, 15)).toBe(20);
    expect(fitNameColumns(30, 15)).toBe(8);
  });
});

describe("a camera photo's name", () => {
  it("is the device's local time, to the second", () => {
    const at = new Date(2026, 11, 13, 9, 5, 7);
    expect(fileStamp(at)).toBe("2026-12-13-090507");
    expect(cameraPhotoName(at)).toBe("photo-2026-12-13-090507.jpg");
  });
});

describe("names are unique within a form on the daemon", () => {
  it("a taken name gets -2, -3, before its extension; any case", () => {
    expect(uniqueName("photo.jpg", new Set())).toBe("photo.jpg");
    expect(uniqueName("photo.jpg", new Set(["photo.jpg"]))).toBe("photo-2.jpg");
    expect(uniqueName("photo.jpg", new Set(["photo.jpg", "photo-2.jpg"]))).toBe("photo-3.jpg");
    expect(uniqueName("Photo.JPG", new Set(["photo.jpg"]))).toBe("Photo-2.JPG");
    expect(uniqueName("notes", new Set(["notes"]))).toBe("notes-2");
    expect(uniqueName(".env", new Set([".env"]))).toBe(".env-2");
  });

  let root = "";
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "a2ui-names-"));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("the store names a second photo of the same second photo-2.jpg; another form may use the name", async () => {
    const files = new AttachmentStore(root);
    const input = { agentId: "agent", surfaceId: "form", name: "photo-2026-12-13-090507.jpg", mimeType: "image/jpeg", size: 4, kind: "image" as const };
    const first = await files.saveFile(input, new Uint8Array(4), 1e9);
    const second = await files.saveFile(input, new Uint8Array(4), 1e9);
    const other = await files.saveFile({ ...input, surfaceId: "other" }, new Uint8Array(4), 1e9);
    expect([first.name, second.name, other.name]).toEqual(["photo-2026-12-13-090507.jpg", "photo-2026-12-13-090507-2.jpg", "photo-2026-12-13-090507.jpg"]);
    // An upload too, also two finishing at once.
    const ids = await Promise.all([files.begin(input, 1e9), files.begin(input, 1e9)]);
    for (const id of ids) await files.chunk(encodeChunk(id, 0, new Uint8Array(4)));
    const refs = await Promise.all(ids.map((id) => files.finish("agent", "form", id)));
    expect(refs.map((ref) => ref.name).sort()).toEqual(["photo-2026-12-13-090507-3.jpg", "photo-2026-12-13-090507-4.jpg"]);
  });
});
