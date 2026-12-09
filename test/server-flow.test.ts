import { describe, expect, it } from "vitest";
import type { AgentToolDefinition } from "@getpaseo/plugin/server";
import { SURFACE_ROW_KIND, surfaceRowDataSchema, type SurfaceRow } from "../shared/protocol/timeline";
import { saveDraft } from "../server/surfaces/drafts";
import type { PaseoApi } from "../server/surfaces/record";
import { STALE_VALUES_INSTRUCTION } from "../server/prompt/submit-prompt";
import { SurfaceStore } from "../server/surfaces/store";
import { submitSurface, unlockSurface } from "../server/surfaces/submit";
import { moveBelowReply } from "../server/surfaces/timeline-sync";
import { createRenderTool } from "../server/tool/render-tool";
import reviewForm from "./fixtures/decision-review.json";

/** Minimal in-memory stand-in for the parts of the Paseo SDK the server uses. */
function fakePaseo() {
  const rows: { id: string; kind: string; data: unknown; seq: number }[] = [];
  const sent: { text: string; options: unknown }[] = [];
  let seq = 0;
  const api = {
    agents: {
      ref: () => ({
        timeline: {
          async append(item: { id: string; kind: string; data: unknown }) {
            seq += 1;
            const existing = rows.find((row) => row.id === item.id);
            if (existing) existing.data = item.data;
            else rows.push({ id: item.id, kind: item.kind, data: item.data, seq });
            return { seq, epoch: "e" };
          },
          async refetch() {
            return {
              entries: rows.map((row) => ({ item: { type: "plugin", id: row.id, kind: row.kind, data: row.data } })),
              hasOlder: false,
              startCursor: null,
            };
          },
        },
        async send(text: string, options: unknown) {
          sent.push({ text, options });
        },
      }),
    },
  };
  return { paseo: api as unknown as PaseoApi, rows, sent };
}

function surfaceRows(rows: { data: unknown }[]): SurfaceRow[] {
  return rows
    .map((row) => surfaceRowDataSchema.parse(row.data))
    .filter((data): data is SurfaceRow => data.type === "surface");
}

const agent = { id: "agent-1", workspaceId: null, parentAgentId: null, provider: "x", cwd: "/", title: null, background: false, metadata: {} };

async function callTool(tool: AgentToolDefinition, paseo: PaseoApi, messages: unknown[]) {
  return tool.execute({ messages }, { agent, paseo, signal: new AbortController().signal } as never);
}

describe("server flow", () => {
  it("renders, saves drafts, submits with a queued send, locks and unlocks", async () => {
    const { paseo, rows, sent } = fakePaseo();
    const store = new SurfaceStore();
    const tool = createRenderTool(store);

    const result = await callTool(tool, paseo, reviewForm);
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain('Rendered surface "feature_review"');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe(SURFACE_ROW_KIND);

    const draft = await saveDraft(store, paseo, {
      agentId: "agent-1",
      surfaceId: "feature_review",
      clientId: "phone",
      seq: 3,
      ops: [
        { path: "/features/1/include", value: true },
        { path: "/features/1/memo", value: "needed by sales" },
      ],
    });
    expect(draft.ok).toBe(true);
    let row = surfaceRows(rows)[0]!;
    expect(row.clientSeqs.phone).toBe(3);
    expect((row.dataModel as any).features[1]).toEqual({ name: "CSV export", include: true, memo: "needed by sales" });

    const blocked = await submitSurface(store, paseo, {
      agentId: "agent-1",
      surfaceId: "feature_review",
      clientId: "desktop",
      seq: 1,
      ops: [],
      sourceComponentId: "submit",
      scopePath: "/",
      indexStack: [],
      seenRevision: 1,
    });
    expect(blocked).toMatchObject({ ok: false, code: "checks" });

    const submitted = await submitSurface(store, paseo, {
      agentId: "agent-1",
      surfaceId: "feature_review",
      clientId: "desktop",
      seq: 2,
      ops: [{ path: "/release", value: ["next"] }],
      sourceComponentId: "submit",
      scopePath: "/",
      indexStack: [],
      seenRevision: 1,
    });
    expect(submitted).toMatchObject({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.options).toEqual({ activeTurnBehavior: "queue" });
    const text = sent[0]!.text;
    expect(text).toContain(STALE_VALUES_INSTRUCTION);
    expect(STALE_VALUES_INSTRUCTION).toContain("do not write the user's answers back into the form");
    expect(STALE_VALUES_INSTRUCTION).toContain("Only if something you presented in the form");
    expect(text).toContain("- 2. CSV export");
    expect(text).toContain("[x] Include");
    expect(text).toContain("Memo: needed by sales");
    expect(text).toContain("Release timing: Next sprint");
    expect(text).toContain('"sourceComponentId":"submit"');
    expect(text).toContain('"release":["next"]');
    row = surfaceRows(rows)[0]!;
    expect(row.status).toBe("submitted");

    const lockedDraft = await saveDraft(store, paseo, {
      agentId: "agent-1",
      surfaceId: "feature_review",
      clientId: "phone",
      seq: 4,
      ops: [{ path: "/notes", value: "late" }],
    });
    expect(lockedDraft).toMatchObject({ ok: false, code: "locked" });

    expect(await unlockSurface(store, paseo, { agentId: "agent-1", surfaceId: "feature_review" })).toMatchObject({ ok: true });
    expect(surfaceRows(rows)[0]!.status).toBe("open");
  });

  it("rejects a submit when the agent changed the form in between, and an agent update unlocks", async () => {
    const { paseo, rows } = fakePaseo();
    const store = new SurfaceStore();
    const tool = createRenderTool(store);
    await callTool(tool, paseo, reviewForm);
    const update = await callTool(tool, paseo, [
      { version: "1.0", updateDataModel: { surfaceId: "feature_review", path: "/release", value: ["now"] } },
    ]);
    expect(update.text).toContain("revision 2");
    const stale = await submitSurface(store, paseo, {
      agentId: "agent-1",
      surfaceId: "feature_review",
      clientId: "c",
      seq: 1,
      ops: [],
      sourceComponentId: "submit",
      scopePath: "/",
      indexStack: [],
      seenRevision: 1,
    });
    expect(stale).toMatchObject({ ok: false, code: "stale", revision: 2 });
    expect(surfaceRows(rows)[0]!.revision).toBe(2);
  });

  it("returns path-specific errors and renders nothing for invalid input", async () => {
    const { paseo, rows } = fakePaseo();
    const tool = createRenderTool(new SurfaceStore());
    const result = await callTool(tool, paseo, [
      { version: "1.0", createSurface: { surfaceId: "s", catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json", components: [{ id: "root", component: "CheckBox", label: "x", value: "yes" }] } },
    ]);
    expect(result.isError).toBe(true);
    expect(result.text).toContain("/messages/0/createSurface/components/0/value: expected a boolean");
    expect(rows).toHaveLength(0);
  });

  it("moves a changed surface below the reply and rebuilds state after a restart", async () => {
    const { paseo, rows } = fakePaseo();
    const store = new SurfaceStore();
    await callTool(createRenderTool(store), paseo, reviewForm);
    const record = store.peek("agent-1")!.surfaces.get("feature_review")!;
    await moveBelowReply(paseo, record);
    expect(rows.map((row) => row.id)).toEqual(["feature_review~0", "feature_review~1"]);
    expect(surfaceRowDataSchema.parse(rows[0]!.data)).toMatchObject({ type: "moved", reason: "updated-below" });

    // A new store (plugin restart) loads the surface back from the timeline.
    const restarted = new SurfaceStore();
    const tool = createRenderTool(restarted);
    const result = await callTool(tool, paseo, [
      { version: "1.0", updateDataModel: { surfaceId: "feature_review", path: "/notes", value: "after restart" } },
    ]);
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("revision 2");
    const latest = surfaceRows(rows).find((row) => row.generation === 1)!;
    expect((latest.dataModel as any).notes).toBe("after restart");
  });
});
