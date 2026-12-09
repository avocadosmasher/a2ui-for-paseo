/**
 * The plugin's messages in a given language, worded by the same runtime the Paseo app uses
 * (`PluginTranslationRuntime` over the plugin's own `defineTranslations` resources). Tests
 * use it to read what a `Message` says in English and in Korean.
 */
import { PluginTranslationRuntime } from "@getpaseo/plugin/client/host";
import { say, type Message, type MessageKey, type MessageValues, type Translate } from "../../client/message";
import { messages } from "../../client/messages";

/** A translator for `locale`; like the app, it falls back to English for a missing key. */
export function translatorFor(locale: string): Translate {
  const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => undefined });
  const loose = runtime as unknown as { t(source: typeof messages, key: MessageKey, values?: MessageValues): string };
  return (key, values) => loose.t(messages, key, values);
}

export const en = translatorFor("en");
export const ko = translatorFor("ko");

/** What `message` says in English ("" for none). */
export function inEnglish(message: Message | null | undefined): string {
  return message ? say(en, message) : "";
}

/** Several messages as the form shows them: one sentence after the other. */
export function sentences(list: readonly Message[] | null | undefined, t: Translate = en): string {
  return (list ?? []).map((message) => say(t, message)).join(" ");
}
