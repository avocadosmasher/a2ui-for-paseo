/**
 * Basic catalog `openUrl`. Security rules:
 * - only `http` and `https` URLs open. The basic catalog guide makes this mandatory
 *   ("Strictly validate that the resolved URL protocol/scheme is either `https:` or
 *   `http:`"); the reference renderer also lets `mailto:` and `tel:` through, this one does not;
 * - it runs only from a user gesture (`requiresUserActivation`: the evaluator refuses it while a
 *   form is drawn or a binding is resolved; a Button `action.functionCall` passes
 *   `userActivated`), and `execute` checks the flag again;
 * - this module never opens anything itself. The app installs the opener (`setUrlOpener`);
 *   on the daemon none is installed, so a call there is a no-op.
 */
import { isDataBinding, isFunctionCall } from "../a2ui/dynamic";
import { ExpressionError } from "../eval/errors";
import type { A2uiFunction } from "./types";

export const ALLOWED_URL_SCHEMES = ["http", "https"] as const;
const MAX_URL_LENGTH = 2048;

export type UrlCheck = { ok: true; url: string } | { ok: false; message: string };

/** Checks a URL string against the allow-list. Relative URLs are rejected (nothing to resolve against). */
export function checkExternalUrl(input: unknown): UrlCheck {
  if (typeof input !== "string") return { ok: false, message: "url must be a string" };
  const url = input.trim();
  if (!url) return { ok: false, message: "url is empty" };
  if (url.length > MAX_URL_LENGTH) return { ok: false, message: `url is longer than ${MAX_URL_LENGTH} characters` };
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return { ok: false, message: "url must not contain spaces or control characters (percent-encode them)" };
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(url)?.[1]?.toLowerCase();
  if (!scheme) return { ok: false, message: "url needs a scheme: use https:// or http://" };
  if (!(ALLOWED_URL_SCHEMES as readonly string[]).includes(scheme)) {
    return { ok: false, message: `the "${scheme}:" scheme is not allowed; only ${ALLOWED_URL_SCHEMES.join(" and ")} URLs can be opened` };
  }
  const authority = /^https?:\/\/([^/?#]*)/i.exec(url)?.[1];
  if (!authority) return { ok: false, message: `write ${scheme} URLs as ${scheme}://host/path` };
  if (/[@\\]/.test(authority)) return { ok: false, message: "url must not contain credentials or backslashes in the host part" };
  return { ok: true, url };
}

type UrlOpener = (url: string) => void;
let opener: UrlOpener | null = null;

/** Installs what actually opens a checked URL (the app uses `Linking.openURL`). */
export function setUrlOpener(next: UrlOpener | null): void {
  opener = next;
}

export const openUrl: A2uiFunction = {
  name: "openUrl",
  returnType: "void",
  requiresUserActivation: true,
  checkArgs({ url }) {
    if (typeof url !== "string" || isDataBinding(url) || isFunctionCall(url)) return null;
    const check = checkExternalUrl(url);
    return check.ok ? null : `openUrl: ${check.message}`;
  },
  execute({ url }, scope) {
    if (!scope.userActivated) throw new ExpressionError('Function "openUrl" can only run from a user action');
    const check = checkExternalUrl(url);
    if (!check.ok) throw new ExpressionError(`openUrl: ${check.message}`);
    opener?.(check.url);
    return null;
  },
};
