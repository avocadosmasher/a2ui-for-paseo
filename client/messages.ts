/**
 * The plugin's translations. Every text the plugin itself shows is a key of
 * `./locales/en.json`; each other file in `./locales/` translates those keys. Paseo's
 * runtime chooses the app's language, falls back to English for a missing key and
 * re-renders mounted UI when the language changes.
 *
 * Adding a language: copy `locales/en.json` to `locales/<tag>.json` (a canonical tag such as
 * `ja` or `pt-BR`), translate the values, and add the file to `resources` below. Tests check
 * that the file is registered, has exactly the keys of the English file and the same
 * `{{values}}`.
 *
 * What is NOT translated: text the agent wrote (labels, options, check messages, Markdown),
 * text the user typed, and the output of the A2UI catalog functions.
 */
import { defineTranslations, useTranslation } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import en from "./locales/en.json";
import ko from "./locales/ko.json";
import type { MessageValues, Translate } from "./message";

export const messages = defineTranslations({ resources: { en, ko } });

type RuntimeTranslate = (key: string, values?: MessageValues) => string;

const MAX_CACHED = 2000;
const caches = new Map<string, Map<string, string>>();

function cacheKey(key: string, values: MessageValues | undefined): string {
  if (values === undefined) return key;
  let out = key;
  for (const name of Object.keys(values)) out += `\u0000${name}\u0001${String(values[name])}`;
  return out;
}

/**
 * A translator over the runtime's `t` for one language. The same texts are asked for on
 * every render of a form (once per field and keystroke), so answers are remembered. A key
 * that cannot be worded (a missing value) is drawn as the key instead of breaking the form.
 */
export function translator(locale: string, runtime: RuntimeTranslate): Translate {
  let cache = caches.get(locale);
  if (!cache) {
    cache = new Map();
    caches.set(locale, cache);
  }
  const known = cache;
  return (key, values) => {
    const id = cacheKey(key, values);
    const hit = known.get(id);
    if (hit !== undefined) return hit;
    let text: string;
    try {
      text = runtime(key, values);
    } catch (error) {
      console.error(`[a2ui-for-paseo] could not word "${key}":`, error);
      return key;
    }
    if (known.size >= MAX_CACHED) known.clear();
    known.set(id, text);
    return text;
  };
}

/** The app's translator for the plugin's messages; changes when the app language does. */
export function useT(): Translate {
  const { t, locale } = useTranslation(messages);
  return useMemo(() => translator(locale, t as unknown as RuntimeTranslate), [t, locale]);
}
