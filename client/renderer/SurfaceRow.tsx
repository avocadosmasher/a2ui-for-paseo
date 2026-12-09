/** Timeline renderers for surface rows, "moved" markers and the pending tool call. */
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import type { MovedRow, pendingRowSchema, SurfaceRowData } from "../../shared/protocol/timeline";
import { formatTime } from "../components/datetime-text";
import { useT } from "../messages";
import { otherTextMemory } from "../state/other-text-memory";
import type { Layout, Theme } from "./context";
import { FONT_SMALL, MIN_TOUCH } from "./styles";
import { SurfaceView } from "./SurfaceView";

/** Answer lines shown before "Show all". */
const MARKER_LINES = 3;

/**
 * Left at the position a form was shown before it moved below a newer reply (or was
 * removed). If the user answered on that copy, the answer given then stays readable here.
 *
 * The answer lines are the exact text that was sent to the agent (English punctuation such
 * as `[x]` and `(empty)` included) and are shown as they are; only the words around them
 * follow the app's language.
 */
function MovedMarker({ data, theme, layout }: { data: MovedRow; theme: Theme; layout: Layout }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const muted = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };
  const submission = data.submission ?? null;
  const answers = submission?.answers ?? [];
  const shown = expanded ? answers : answers.slice(0, MARKER_LINES);
  const more = answers.length - shown.length;
  const time = submission ? formatTime(t, submission.at) : "";
  return (
    <View style={{ paddingVertical: 4 }}>
      <Text selectable style={[muted, { fontStyle: "italic" }]}>
        {data.reason === "deleted" ? t("marker.deleted", { name: data.surfaceId }) : t("marker.moved", { name: data.surfaceId })}
      </Text>
      {submission ? (
        <View
          style={{
            marginTop: 4,
            paddingVertical: 4,
            paddingHorizontal: layout.compact ? 8 : 10,
            borderLeftWidth: 2,
            borderLeftColor: theme.colors.border,
          }}
        >
          <Text selectable style={[muted, { fontWeight: "600" }]}>
            {time ? t("marker.answerAt", { time, action: submission.action }) : t("marker.answer", { action: submission.action })}
          </Text>
          {answers.length === 0 ? (
            <Text selectable style={muted}>
              {submission.omitted > 0 ? t("marker.notKept") : t("marker.noInputs")}
            </Text>
          ) : null}
          {shown.map((line, index) => (
            <Text key={index} selectable style={muted} numberOfLines={expanded ? undefined : 2}>
              {line}
            </Text>
          ))}
          {expanded && answers.length > 0 && submission.omitted > 0 ? (
            <Text selectable style={muted}>
              {t("marker.moreNotKept", { count: submission.omitted })}
            </Text>
          ) : null}
          {more > 0 || expanded ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={expanded ? t("marker.showLessSpoken") : t("marker.showAllSpoken", { count: answers.length })}
              onPress={() => setExpanded((value) => !value)}
              hitSlop={4}
              style={({ pressed }) => ({ minHeight: MIN_TOUCH, justifyContent: "center", alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}
            >
              <Text style={{ color: theme.colors.accent, fontSize: FONT_SMALL, fontWeight: "600" }}>
                {expanded ? t("marker.showLess") : t("marker.showAll", { count: answers.length })}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function SurfaceRowRenderer({ agentId, item, theme, layout }: PluginTimelineItemProps<SurfaceRowData>) {
  const data = item.data;
  // The form is gone: what its free-text rows kept on this device must not show in a form
  // that is created under the same id later (`other-text-memory.ts`).
  if (data.type === "moved" && data.reason === "deleted") otherTextMemory.removed(`${agentId}\n${data.surfaceId}`, data.generation);
  if (data.type === "moved") return <MovedMarker data={data} theme={theme} layout={layout} />;
  return <SurfaceView agentId={agentId} row={data} theme={theme} layout={layout} />;
}

export function PendingRowRenderer({ theme }: PluginTimelineItemProps<z.output<typeof pendingRowSchema>>) {
  const t = useT();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 6 }}>
      <ActivityIndicator size="small" color={theme.colors.foregroundMuted} />
      <Text selectable style={{ flexShrink: 1, marginLeft: 8, color: theme.colors.foregroundMuted, fontSize: FONT_SMALL }}>
        {t("form.preparing")}
      </Text>
    </View>
  );
}
