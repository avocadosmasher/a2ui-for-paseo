import type { PluginClientContext } from "@getpaseo/plugin/client";
import { messages } from "./client/messages";
import { PendingRowRenderer, SurfaceRowRenderer } from "./client/renderer/SurfaceRow";
import { PromptSettings } from "./client/settings/PromptSettings";
import { renderToolCallTransformer } from "./client/transform";
import {
  PENDING_ROW_KIND,
  ROW_VERSION,
  SURFACE_ROW_KIND,
  pendingRowSchema,
  surfaceRowDataSchema,
} from "./shared/protocol/timeline";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addTimelineRenderer({
      kind: SURFACE_ROW_KIND,
      version: ROW_VERSION,
      schema: surfaceRowDataSchema,
      Component: SurfaceRowRenderer,
    }),
    client.addTimelineRenderer({
      kind: PENDING_ROW_KIND,
      version: ROW_VERSION,
      schema: pendingRowSchema,
      Component: PendingRowRenderer,
    }),
    client.addTimelineTransformer(renderToolCallTransformer),
    // A label the host draws itself: a message reference, so it follows the app's language.
    client.addSettingsScreen({ id: "prompt", title: messages.message("settings.title"), icon: "SlidersHorizontal", Component: PromptSettings }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
