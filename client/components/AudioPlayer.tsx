/** Basic catalog `AudioPlayer`. No audio player can be imported into a plugin, so this draws a
 * card with the description that opens the audio externally. */
import { evaluateString } from "../../shared/eval/evaluate";
import { MediaLinkCard } from "./MediaLinkCard";
import { checkMediaUrl } from "./media-url";
import type { ComponentProps } from "./types";

export function AudioPlayerComponent({ def, scope, a11y }: ComponentProps) {
  const url = checkMediaUrl(evaluateString(def.url, scope).value);
  const description = def.description !== undefined ? evaluateString(def.description, scope).value : "";
  return <MediaLinkCard kind="audio" url={url} title={description} accessibilityLabel={a11y.label} accessibilityHint={a11y.hint} />;
}
