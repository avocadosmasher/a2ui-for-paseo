/** Basic catalog `Video`. No video player can be imported into a plugin, so this draws a card
 * (with the poster image when given) that opens the video externally. A poster whose URL is
 * computed from the data model is not fetched (see `needsLoadConsent`); the card is drawn
 * without it. */
import { evaluateString } from "../../shared/eval/evaluate";
import { MediaLinkCard } from "./MediaLinkCard";
import { checkMediaUrl, needsLoadConsent } from "./media-url";
import type { ComponentProps } from "./types";

export function VideoComponent({ def, scope, a11y }: ComponentProps) {
  const url = checkMediaUrl(evaluateString(def.url, scope).value);
  const poster = def.posterUrl !== undefined ? checkMediaUrl(evaluateString(def.posterUrl, scope).value, { allowData: true }) : null;
  return (
    <MediaLinkCard
      kind="video"
      url={url}
      title=""
      posterUrl={poster?.ok && !needsLoadConsent(def.posterUrl, poster) ? poster.url : null}
      accessibilityLabel={a11y.label}
      accessibilityHint={a11y.hint}
    />
  );
}
