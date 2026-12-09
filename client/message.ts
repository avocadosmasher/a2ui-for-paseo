/**
 * A text of the plugin's own UI before it has a language: the key of a message in
 * `client/locales/en.json` and the values to put into it.
 *
 * Modules that only decide things (no React: `components/text-field-logic.ts`,
 * `state/save-policy.ts`, `state/capacity.ts`, ...) return a `Message` where they used to
 * return an English sentence. The component that draws it translates it with the app's
 * translator (`./messages.ts`). Such modules stay testable without the translation runtime,
 * and nothing in them depends on the language.
 *
 * Types and small helpers only; no runtime import.
 */
import type { StoredKey, StoredTranslate } from "../shared/i18n/stored-en";
import type en from "./locales/en.json";

type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
type KeysOf<Resource, Prefix extends string = ""> = {
  [Key in keyof Resource & string]: Resource[Key] extends string
    ? `${Prefix}${Key extends `${infer Base}_${PluralSuffix}` ? Base : Key}`
    : KeysOf<Resource[Key], `${Prefix}${Key}.`>;
}[keyof Resource & string];

/** Every message key of the English locale file; a plural family (`x_one`, `x_other`) is `x`. */
export type MessageKey = KeysOf<typeof en>;
/** Values for the `{{name}}` places of a message; `count` chooses the plural form. */
export type MessageValues = Readonly<Record<string, string | number>>;

export interface Message {
  key: MessageKey;
  values?: MessageValues;
}

/** Turns a key and its values into the app's language. */
export type Translate = (key: MessageKey, values?: MessageValues) => string;

export function msg(key: MessageKey, values?: MessageValues): Message {
  return values === undefined ? { key } : { key, values };
}

export function say(t: Translate, message: Message): string {
  return t(message.key, message.values);
}

/**
 * The translator for the wording a row stores as codes (`shared/i18n/render.ts`): the same
 * `t`, because the keys of that wording (`stored.*`) are message keys of the locale files.
 * The assignment stops compiling when `stored-en.ts` names a key that `en.json` lacks.
 */
export function storedTranslate(t: Translate): StoredTranslate {
  return (key: StoredKey, values) => {
    const messageKey: MessageKey = key;
    return t(messageKey, values);
  };
}
