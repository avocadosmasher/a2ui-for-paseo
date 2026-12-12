/** Minimal in-memory stand-in for the parts of the Paseo SDK the server uses. */
import type { AgentToolDefinition, PluginServerContext } from "@getpaseo/plugin/server";
import { registerHooks } from "../../server/hooks";
import { fixedPromptSettings } from "../../server/settings";
import type { PaseoApi } from "../../server/surfaces/record";
import type { AnsweredJournal } from "../../server/surfaces/answered";
import { SurfaceStore } from "../../server/surfaces/store";
import { createRenderTool } from "../../server/tool/render-tool";
import { surfaceRowDataSchema, type MovedRow, type SurfaceRow } from "../../shared/protocol/timeline";

export const AGENT_ID = "agent-1";
const agent = { id: AGENT_ID, workspaceId: null, parentAgentId: null, provider: "x", cwd: "/", title: null, background: false, metadata: {} };

export interface StoredRow {
  id: string;
  kind: string;
  data: unknown;
}

/** The timeline and outbox outlive a "restart" (a new `connect()` on the same instance). */
export function fakePaseo() {
  const rows: StoredRow[] = [];
  const sent: { text: string; options: unknown }[] = [];
  /**
   * - `failSend`: sending a prompt fails (the agent cannot be reached);
   * - `asleep`: the daemon has collected the agent's idle runtime: rows cannot be written
   *   (the daemon answers "Unknown agent") until a prompt is sent, which loads it again;
   * - `failAppend`: every row write fails, also after a send.
   */
  const control = { failSend: false, asleep: false, failAppend: false };
  /** Writes and sends in the order they happened ("append:<row id>", "send"). */
  const calls: string[] = [];
  const api = {
    agents: {
      ref: () => ({
        timeline: {
          async append(item: StoredRow) {
            if (control.asleep) {
              throw new Error(`Request failed: Unknown agent '${AGENT_ID}' requestType=agent.timeline.append.request code=handler_error`);
            }
            if (control.failAppend) throw new Error("timeline is gone");
            calls.push(`append:${item.id}`);
            // Rows cross a JSON boundary in the real daemon.
            const data = JSON.parse(JSON.stringify(item.data)) as unknown;
            const existing = rows.find((row) => row.id === item.id);
            if (existing) existing.data = data;
            else rows.push({ id: item.id, kind: item.kind, data });
            return { seq: rows.length, epoch: "e" };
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
          if (control.failSend) throw new Error("agent is gone");
          // The daemon loads a collected agent before it queues a prompt.
          control.asleep = false;
          calls.push("send");
          sent.push({ text, options });
        },
      }),
    },
  };
  const paseo = api as unknown as PaseoApi;

  /** A fresh plugin process: empty store, state comes back from the timeline (and `journal`, when given). */
  function connect(options: { journal?: AnsweredJournal } = {}) {
    const store = new SurfaceStore(options.journal);
    const tool: AgentToolDefinition = createRenderTool(store);
    const hooks = new Map<string, (payload: unknown, context: unknown) => Promise<unknown>>();
    registerHooks({ addHook: (name: string, handler: never) => hooks.set(name, handler) } as unknown as PluginServerContext, store, { json: tool, express: tool }, fixedPromptSettings({ format: "json" }));
    return {
      store,
      render: (messages: unknown[]) => tool.execute({ messages }, { agent, paseo, signal: new AbortController().signal } as never),
      /** The same tool call written in A2UI Express. */
      renderExpress: (express: string) => tool.execute({ express }, { agent, paseo, signal: new AbortController().signal } as never),
      /** The tool call that brings a shown form back without sending any value. */
      reopen: (surfaceId: string, extra: Record<string, unknown> = {}) =>
        tool.execute({ reopen: surfaceId, ...extra }, { agent, paseo, signal: new AbortController().signal } as never),
      /** The agent's turn ended: surfaces changed in it move below the reply. */
      endTurn: () => hooks.get("agent.turn.after")!({ agent }, { paseo }),
    };
  }

  const parsed = () => rows.map((row) => ({ id: row.id, data: surfaceRowDataSchema.parse(row.data) }));
  return {
    paseo,
    rows,
    sent,
    control,
    calls,
    connect,
    /** The current (newest generation) row of a surface. */
    surface(surfaceId: string): SurfaceRow {
      const found = parsed()
        .map((row) => row.data)
        .filter((data): data is SurfaceRow => data.type === "surface" && data.surfaceId === surfaceId)
        .sort((a, b) => b.generation - a.generation)[0];
      if (!found) throw new Error(`no surface row for ${surfaceId}`);
      return found;
    },
    markers(surfaceId: string): MovedRow[] {
      return parsed()
        .map((row) => row.data)
        .filter((data): data is MovedRow => data.type === "moved" && data.surfaceId === surfaceId);
    },
    rowIds: () => rows.map((row) => row.id),
  };
}
