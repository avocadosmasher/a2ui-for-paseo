/**
 * The English wording of everything a row stores as a code (`./text.ts`).
 *
 * This is the one source of that wording. The server words the codes with it for the agent
 * (the list of acknowledged changes in the submit prompt), and `client/locales/en.json`
 * carries the same texts under `stored` for the app: `test/i18n.test.ts` fails when the two
 * differ. Other languages translate the `stored` section of their locale file.
 *
 * `{{name}}` is a value; `key_one` / `key_other` are chosen by `count` (i18next's rules).
 */
export const STORED_EN = {
  token: {
    empty: "(empty)",
    hidden: "(hidden)",
    yes: "Yes",
    no: "No",
    items_one: "{{count}} item",
    items_other: "{{count}} items",
    layout_one: "{{count}} part of the form changed ({{parts}})",
    layout_other: "{{count}} parts of the form changed ({{parts}})",
    order: "the order of the items changed",
    sends: "what it sends or does when pressed was changed",
    sendsNow: "it now sends or does something when pressed",
    checks: "its checks were changed",
    unknown: "(changed)",
  },
  parts: {
    added: "{{n}} added",
    removed: "{{n}} removed",
    changed: "{{n}} changed",
    separator: ", ",
  },
  label: {
    form: "Form layout",
    item: "Item {{n}}",
    part: "{{name}} ({{part}})",
  },
  part: {
    label: "label",
    option: "option",
    title: "title",
    description: "description",
    placeholder: "placeholder",
    url: "url",
    posterUrl: "posterUrl",
    name: "name",
    min: "min",
    max: "max",
    otherLabel: "otherLabel",
    summary: "summary",
    details: "details",
    fontSize: "fontSize",
    fontWeight: "fontWeight",
    color: "color",
    backgroundColor: "backgroundColor",
    borderColor: "borderColor",
    borderWidth: "borderWidth",
    cornerRadius: "cornerRadius",
    padding: "padding",
    opacity: "opacity",
    start: "start",
    end: "end",
  },
  notice: {
    more: "More changes were made; check the whole form.",
    unseen: "The agent changed this form after a device had started to show it. Check the whole form before you answer.",
    collapsed_one: "{{count}} value changed and is not marked one by one. Check the whole form before you acknowledge.",
    collapsed_other: "{{count}} values changed and are not marked one by one. Check the whole form before you acknowledge.",
    collapsedMore_one: "{{count}} more value changed and is not marked one by one. Check the whole form before you acknowledge.",
    collapsedMore_other: "{{count}} more values changed and are not marked one by one. Check the whole form before you acknowledge.",
    list: "{{name}}: {{from}} → {{to}}.",
    layout: "The agent changed the form layout: {{parts}}.",
    action: "The agent changed what “{{name}}” sends or does when pressed.",
    checks: "The agent changed the checks on “{{name}}”.",
    order: "{{name}}: the agent changed the order of the items.",
    droppedItem: "Your edit of “{{name}}” ({{value}}) was removed because the agent removed that list item.",
    droppedUnmatched:
      "Your edit of “{{name}}” ({{value}}) was removed: the agent changed the list and the item it belonged to cannot be told apart. Enter it again where it belongs.",
    droppedInput: "Your edit of “{{name}}” ({{value}}) was removed because the agent removed its input field.",
    droppedField: "Your edit of “{{name}}” ({{value}}) was removed because the agent removed that field.",
    // Added to a dropped-edit sentence: the text could not be kept whole / is shown below.
    droppedBeginning: "Only the beginning of your text could be kept.",
    droppedCopy: "Copy your text below before you acknowledge, which removes this notice.",
    orphan:
      "“{{name}}” can no longer be edited in this form. Acknowledging takes the agent's value ({{theirs}}) instead of yours ({{mine}}); choose “Keep mine” below to keep yours.",
    unknown: "The agent changed this form. Check the whole form.",
  },
  log: {
    value: "{{name}}: {{from}} → {{to}}",
    plain: "{{name}}: {{to}}",
    dropped: "{{name}}: your edit ({{from}}) was removed with the field",
    conflict: "{{name}}: yours {{from}} ↔ agent's {{to}}",
  },
} as const;

type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
type KeysOf<Resource, Prefix extends string> = {
  [Key in keyof Resource & string]: Resource[Key] extends string
    ? `${Prefix}${Key extends `${infer Base}_${PluralSuffix}` ? Base : Key}`
    : KeysOf<Resource[Key], `${Prefix}${Key}.`>;
}[keyof Resource & string];

/** Message keys of the stored wording, as the locale files name them (`stored.token.empty`). */
export type StoredKey = KeysOf<typeof STORED_EN, "stored.">;
export type StoredValues = Readonly<Record<string, string | number>>;
/** Words a stored code: the app's translator on a device, `english` on the server. */
export type StoredTranslate = (key: StoredKey, values?: StoredValues) => string;

function lookup(path: string): string | undefined {
  let current: unknown = STORED_EN;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null || !Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === "string" ? current : undefined;
}

/** The English wording of `key` (the plural form by `count`, as i18next chooses it for English). */
export const english: StoredTranslate = (key, values = {}) => {
  const path = key.slice("stored.".length);
  const count = values.count;
  const template = (typeof count === "number" ? lookup(`${path}_${count === 1 ? "one" : "other"}`) : undefined) ?? lookup(path) ?? key;
  return template.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : whole,
  );
};
