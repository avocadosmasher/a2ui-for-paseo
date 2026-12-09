/**
 * Hides the raw tool-call row of the render tool (its input is a wall of JSON; the form
 * itself arrives as its own row). While running it shows a small "Preparing a form" row;
 * a failed call stays visible so validation errors are not hidden.
 */
import type { PluginTimelineTransformerContribution } from "@getpaseo/plugin/client";
import { PENDING_ROW_KIND, ROW_VERSION } from "../shared/protocol/timeline";

/** Tool name without and with a provider prefix (e.g. `mcp__paseo__a2ui_render`). */
const RENDER_TOOL = /(^|[^a-z0-9_])a2ui_render$|^a2ui_render$|__a2ui_render$/;

export function isRenderToolName(name: string): boolean {
  return RENDER_TOOL.test(name);
}

export const renderToolCallTransformer: PluginTimelineTransformerContribution<"tool_call"> = {
  id: "a2ui-for-paseo-hide-render-call",
  query: { itemType: "tool_call" },
  transform({ item }) {
    if (!isRenderToolName(item.name)) return undefined;
    if (item.status === "running") {
      return { items: [{ type: "plugin", kind: PENDING_ROW_KIND, version: ROW_VERSION, data: { status: "running" } }] };
    }
    if (item.status === "completed") return { items: [] };
    return undefined;
  },
};
