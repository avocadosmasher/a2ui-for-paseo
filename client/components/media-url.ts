/**
 * Media URL checks (Image, Video, AudioPlayer). The URLs come from the agent, so they are
 * validated the way the basic catalog guide requires: trim first; allow only `http:`/`https:`
 * written as `scheme://host`, and `data:` for images; anything else draws nothing.
 * Relative paths are not accepted: there is no base URL to resolve them against on a phone.
 */
import { hasDynamicPart } from "../../shared/a2ui/dynamic";
import { msg, type Message } from "../message";

/** `reason`: why the URL is not used, as a message the component words in the app's language. */
export type MediaUrlCheck = { ok: true; url: string } | { ok: false; reason: Message };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;

export function checkMediaUrl(input: unknown, options: { allowData?: boolean } = {}): MediaUrlCheck {
  if (typeof input !== "string") return { ok: false, reason: msg("media.reason.noUrl") };
  // Browsers drop tabs and newlines inside a URL; reject anything that hides a scheme that way.
  const url = input.replace(/^[\s\u0000-\u001f]+|[\s\u0000-\u001f]+$/g, "");
  if (!url) return { ok: false, reason: msg("media.reason.emptyUrl") };
  const stripped = url.replace(CONTROL, "");
  if (stripped !== url) return { ok: false, reason: msg("media.reason.controlCharacters") };
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(url)?.[1]?.toLowerCase();
  if (scheme === "data") {
    // Only the prefix is inspected; data URLs can be megabytes long.
    return options.allowData && /^data:image\/(png|jpe?g|gif|webp|bmp);/i.test(url.slice(0, 40))
      ? { ok: true, url }
      : { ok: false, reason: msg("media.reason.dataNotImage") };
  }
  if (scheme === "http" || scheme === "https") {
    const host = /^https?:\/\/([^/?#\\]*)/i.exec(url)?.[1];
    return host ? { ok: true, url } : { ok: false, reason: msg("media.reason.needsHost", { scheme }) };
  }
  return { ok: false, reason: scheme ? msg("media.reason.scheme", { scheme }) : msg("media.reason.relative") };
}

/**
 * Whether a media URL may be fetched without asking. A literal URL is the agent's own
 * choice and loads as before. A URL that is computed from the data model (any `@path` or
 * `@call` in the property) can contain what the user has typed, so the device must not
 * request it on its own: the component shows where it would load from and waits for a tap.
 * `data:` images contain their bytes and are never fetched.
 */
export function needsLoadConsent(property: unknown, check: MediaUrlCheck): boolean {
  return check.ok && /^https?:/i.test(check.url) && hasDynamicPart(property);
}

/** URLs the user agreed to load in this app session (rows are virtualised and remount). */
const allowedUrls = new Set<string>();
const MAX_ALLOWED_URLS = 200;

export function isLoadAllowed(url: string): boolean {
  return allowedUrls.has(url);
}

export function allowLoad(url: string): void {
  if (allowedUrls.size >= MAX_ALLOWED_URLS) allowedUrls.delete(allowedUrls.values().next().value as string);
  allowedUrls.add(url);
}

/** `example.com` from `https://example.com/a/b`, for captions. */
export function hostOf(url: string): string {
  return /^https?:\/\/([^/?#]*)/i.exec(url)?.[1] ?? "";
}
