/**
 * A submit whose answer went out but whose row could not be written: the form counts as
 * answered also after a restart (the daemon or the plugin), so a second answer cannot be sent.
 * The fact is kept in the plugin's data folder until the row could be written, without the
 * passwords the answer carried. And the answer is sent again without images only when the first
 * send was refused before it was queued; when its outcome is unknown (the connection dropped,
 * the request timed out), nothing is sent again and the user is told.
 */
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { submitOutcome } from "../client/state/save-policy";
import { refusalMessage } from "../client/state/rpc-message";
import { AttachmentStore } from "../server/attachments/store";
import { AnsweredJournal } from "../server/surfaces/answered";
import { submitSurface, unlockSurface } from "../server/surfaces/submit";
import { ATTACHMENT_INPUT, PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { CHUNK_BYTES, MAX_SURFACE_BYTES, encodeChunk } from "../shared/attachments";
import type { DraftOp } from "../shared/protocol/rpc";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-answered-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const components = [
  { id: "root", component: "Column", children: ["name", "pin", "pics", "send"] },
  { id: "name", component: "TextField", label: "Name", value: { "@path": "/name" } },
  { id: "pin", component: "TextField", label: "PIN", variant: "obscured", value: { "@path": "/pin" } },
  { id: "pics", component: ATTACHMENT_INPUT, "@catalogId": PASEO_CATALOG_ID, label: "Screenshots", value: { "@path": "/pics" }, accept: "image" },
  { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit" } } },
  { id: "send_text", component: "Text", text: "Submit" },
];

async function setup() {
  const fake = fakePaseo();
  const journal = new AnsweredJournal(root);
  const app = fake.connect({ journal });
  const created = await app.render([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: { name: "", pin: "", pics: [] } } }]);
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  const submit = (store = app.store, ops: DraftOp[] = [], files?: AttachmentStore) =>
    submitSurface(store, fake.paseo, { agentId: AGENT_ID, surfaceId: "s", clientId: "phone", seq: (seq += 1), ops, sourceComponentId: "send", scopePath: "/", indexStack: [], seenRevision: 1 }, files);
  return { fake, journal, app, submit };
}

const journalFiles = async () => {
  try {
    return await readdir(join(root, "answered", AGENT_ID));
  } catch {
    return [];
  }
};

describe("an answer sent but not marked", () => {
  it("stays answered after a restart: a second submit is refused and nothing is sent again", async () => {
    const t = await setup();
    t.fake.control.failAppend = true;
    expect(await t.submit(t.app.store, [{ path: "/name", value: "Kim" }, { path: "/pin", value: "s3cret-pin", masked: true }])).toMatchObject({ ok: true, reason: "not_marked" });
    expect(t.fake.sent).toHaveLength(1);
    // The row still says open.
    expect(t.fake.surface("s").status).toBe("open");

    // The daemon restarts (the row can be written again): the form is answered.
    t.fake.control.failAppend = false;
    const restarted = t.fake.connect({ journal: new AnsweredJournal(root) });
    expect(await t.submit(restarted.store)).toMatchObject({ ok: false, code: "locked" });
    expect(t.fake.sent).toHaveLength(1);
    // The row was written on the way, and the note is gone.
    expect(t.fake.surface("s")).toMatchObject({ status: "submitted" });
    expect(await journalFiles()).toEqual([]);
  });

  it("keeps the note until the row can be written, without the passwords the answer carried", async () => {
    const t = await setup();
    t.fake.control.failAppend = true;
    await t.submit(t.app.store, [{ path: "/name", value: "Kim" }, { path: "/pin", value: "s3cret-pin", masked: true }]);
    const files = await journalFiles();
    expect(files).toHaveLength(1);
    const note = await readFile(join(root, "answered", AGENT_ID, files[0]!), "utf8");
    expect(note).toContain("Kim");
    expect(note).not.toContain("s3cret-pin");

    // Restarted while the rows still cannot be written: answered all the same, the note stays.
    const restarted = t.fake.connect({ journal: new AnsweredJournal(root) });
    expect(await t.submit(restarted.store)).toMatchObject({ ok: false, code: "locked" });
    expect(await journalFiles()).toHaveLength(1);
  });

  it("is open again after 'edit again' was written, also after a restart", async () => {
    const t = await setup();
    t.fake.control.failAppend = true;
    await t.submit();
    t.fake.control.failAppend = false;
    expect(await unlockSurface(t.app.store, t.fake.paseo, { agentId: AGENT_ID, surfaceId: "s" })).toMatchObject({ ok: true });
    const restarted = t.fake.connect({ journal: new AnsweredJournal(root) });
    expect(await t.submit(restarted.store)).toMatchObject({ ok: true });
    expect(t.fake.sent).toHaveLength(2);
    expect(await journalFiles()).toEqual([]);
  });
});

describe("the answer without its images", () => {
  async function withImage(sendError: (options: { images?: unknown }) => Error | null) {
    const t = await setup();
    const files = new AttachmentStore(root);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const id = await files.begin({ agentId: AGENT_ID, surfaceId: "s", name: "shot.png", mimeType: "image/png", size: png.length, kind: "image" }, MAX_SURFACE_BYTES);
    await files.chunk(encodeChunk(id, 0, png.subarray(0, CHUNK_BYTES)));
    const ref = await files.finish(AGENT_ID, "s", id);
    const attempts: unknown[] = [];
    const agents = t.fake.paseo.agents;
    const original = agents.ref.bind(agents);
    (agents as { ref: unknown }).ref = (agentId: string) => {
      const handle = original(agentId);
      return {
        ...handle,
        send: async (text: string, options: { images?: { data: string; mimeType: string }[] }) => {
          attempts.push(options);
          const error = sendError(options);
          if (error) throw error;
          return handle.send(text, options);
        },
      };
    };
    const result = await t.submit(t.app.store, [{ path: "/pics", value: [ref] }], files);
    return { t, result, attempts };
  }

  it("is sent when the host refused the images (the first send was not queued)", async () => {
    const { t, result, attempts } = await withImage((options) => (options.images ? new Error("Request failed: images are not supported") : null));
    expect(result).toMatchObject({ ok: true });
    expect(attempts).toHaveLength(2);
    expect(t.fake.sent).toHaveLength(1);
  });

  it("is not sent when the first send's outcome is unknown: the user is told, the form stays open", async () => {
    const lost = Object.assign(new Error("The connection to the daemon was lost."), { code: "DAEMON_CONNECTION_LOST", outcome: "unknown" });
    const { t, result, attempts } = await withImage(() => lost);
    expect(attempts).toHaveLength(1);
    expect(result).toMatchObject({ ok: false, code: "send_failed", reason: "send_unknown" });
    expect(t.fake.surface("s").status).toBe("open");
    expect(refusalMessage(result, "error.generic" as never)).toEqual({ key: "error.sendUnknown", values: { detail: "The connection to the daemon was lost." } });
    expect(submitOutcome(result, true).sent).toBe(false);

    const timedOut = await withImage(() => Object.assign(new Error("Request timed out"), { code: "DAEMON_REQUEST_TIMEOUT" }));
    expect(timedOut.attempts).toHaveLength(1);
    expect(timedOut.result).toMatchObject({ reason: "send_unknown" });
  });
});
