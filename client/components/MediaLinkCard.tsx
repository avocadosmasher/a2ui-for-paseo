/** Shared card for `Video` and `AudioPlayer`. A plugin cannot import a media player, so the
 * card shows what the media is and opens it in the system player or browser when tapped. */
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Image as RNImage, Pressable, Text, View } from "react-native";
import { msg, say, type Message } from "../message";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_SMALL, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { hostOf, type MediaUrlCheck } from "./media-url";
import { openExternally } from "./url-opener";

export interface MediaLinkCardProps {
  kind: "video" | "audio";
  url: MediaUrlCheck;
  title: string;
  posterUrl?: string | null;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

export function MediaLinkCard({ kind, url, title, posterUrl, accessibilityLabel, accessibilityHint }: MediaLinkCardProps) {
  const { theme, layout, t } = useRenderContext();
  const selectable = useSelectableText();
  const [problem, setProblem] = useState<Message | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const video = kind === "video";
  const noun = video ? t("media.video") : t("media.audio");
  const usable = url.ok;
  const showPoster = Boolean(posterUrl) && !posterFailed;
  // What kind of media, where it comes from and what a tap does; or why it cannot be opened.
  const line = url.ok
    ? t(video ? "media.videoLine" : "media.audioLine", { host: hostOf(url.url) || t("media.link") })
    : t(video ? "media.videoUnavailable" : "media.audioUnavailable", { reason: say(t, url.reason) });

  const open = () => {
    if (!url.ok) return;
    setProblem(null);
    // The error text is the system's or the URL check's and is shown as it is.
    openExternally(url.url).catch((error: unknown) =>
      setProblem(error instanceof Error && error.message ? msg("media.openFailedDetail", { detail: error.message }) : msg("media.openFailed")),
    );
  };

  return (
    <View style={{ margin: leafMargin(layout), borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, overflow: "hidden", backgroundColor: theme.colors.surface2 }}>
      {kind === "video" && showPoster ? (
        <RNImage
          source={{ uri: posterUrl! }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          onError={() => setPosterFailed(true)}
          style={{ width: "100%", aspectRatio: 16 / 9, backgroundColor: theme.colors.surface1 }}
        />
      ) : null}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={accessibilityLabel ?? t(video ? "media.opensVideo" : "media.opensAudio", { name: title || noun })}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: !usable }}
        disabled={!usable}
        onPress={open}
        style={({ pressed }) => ({
          minHeight: MIN_TOUCH + 12,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 12,
          paddingVertical: 8,
          opacity: !usable ? 0.6 : pressed ? 0.7 : 1,
        })}
      >
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent, marginRight: 12 }}>
          <Icon name={kind === "video" ? "Play" : "Volume2"} size={18} color={theme.colors.accentForeground} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: theme.colors.foreground, fontSize: FONT_BODY, fontWeight: "600" }}>
            {title || noun}
          </Text>
          <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL, marginTop: 2 }}>
            {line}
          </Text>
        </View>
        {usable ? <Icon name="ExternalLink" size={18} color={theme.colors.foregroundMuted} /> : null}
      </Pressable>
      {problem ? (
        <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL, paddingHorizontal: 12, paddingBottom: 8 }}>
          {say(t, problem)}
        </Text>
      ) : null}
    </View>
  );
}
