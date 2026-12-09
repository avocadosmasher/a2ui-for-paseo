/**
 * The plugin's translations (`client/locales/`, `client/messages.ts`):
 * - every language file has exactly the keys of the English one, with the same `{{values}}`;
 * - every key is used by the code, and every key the code uses exists;
 * - no user-visible text is written into the client code itself;
 * - the English wording of what rows store (`shared/i18n/stored-en.ts`) and the `stored`
 *   section of `en.json` are the same text.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { fullDateText, formatTime, clockText, mediumDateText, monthYearText, weekdayInitials } from "../client/components/datetime-text";
import { humanizeIconName, ICON_NAMES, iconLabelKey } from "../client/components/icon-map";
import en from "../client/locales/en.json";
import type { MessageKey, Translate } from "../client/message";
import { messages, translator } from "../client/messages";
import { STORED_EN } from "../shared/i18n/stored-en";
import { en as inEn, ko as inKo, translatorFor } from "./helpers/translate";

type Resource = { [key: string]: string | Resource };

/** Every file in `client/locales/`, by its language tag (read from disk, not from the list in `messages.ts`). */
const localeFiles = import.meta.glob(["../client/locales/*.json"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const locales: Record<string, Resource> = Object.fromEntries(
  Object.entries(localeFiles).map(([file, text]) => [/([^/]+)\.json$/.exec(file)![1]!, JSON.parse(text) as Resource]),
);
const sources = import.meta.glob(["../index.client.tsx", "../client/**/*.{ts,tsx}", "../shared/**/*.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const PLURAL = /_(zero|one|two|few|many|other)$/;

function flatten(resource: Resource, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(resource)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const entry of flatten(value, path)) out.set(...entry);
  }
  return out;
}

const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)].map((match) => match[1]!))].sort();
const baseOf = (key: string): string => key.replace(PLURAL, "");

const english = flatten(en);
/** Message keys as the code names them: a plural family is one key. */
const KEYS = new Set([...english.keys()].map(baseOf));
const isPlural = (base: string): boolean => english.has(`${base}_other`);

/** The plural forms a language needs for a count (Korean: only `other`). */
function pluralForms(locale: string): string[] {
  return [...new Intl.PluralRules(locale).resolvedOptions().pluralCategories].sort();
}

describe("locale files", () => {
  it("are all registered, and English and Korean ship", () => {
    expect(Object.keys(locales).sort()).toEqual(Object.keys(messages.resources).sort());
    expect(Object.keys(locales)).toEqual(expect.arrayContaining(["en", "ko"]));
  });

  it("English has both forms of every plural message", () => {
    for (const key of english.keys()) {
      if (!PLURAL.test(key)) continue;
      expect([`${baseOf(key)}_one`, `${baseOf(key)}_other`].filter((form) => !english.has(form)), key).toEqual([]);
    }
  });

  for (const [locale, resource] of Object.entries(locales)) {
    if (locale === "en") continue;
    const translated = flatten(resource);

    it(`${locale}: has every key of the English file and no other`, () => {
      // Every English key, both plural forms included: a language with one form repeats it, so
      // that a device whose engine cannot choose plural forms (no `Intl.PluralRules`, where
      // the runtime asks for `_one` at a count of 1) never falls back to English. A language
      // with more forms (`_few`, `_many`) has those as well.
      const expected = new Set<string>(english.keys());
      for (const base of KEYS) {
        if (isPlural(base)) for (const form of pluralForms(locale)) expected.add(`${base}_${form}`);
      }
      expect([...expected].filter((key) => !translated.has(key)).sort(), "missing: would silently show English").toEqual([]);
      expect([...translated.keys()].filter((key) => !expected.has(key)).sort(), "not a key of en.json (or a plural form this language does not use)").toEqual([]);
    });

    it(`${locale}: uses the same {{values}} as English in every message`, () => {
      const different: string[] = [];
      for (const [key, value] of translated) {
        const source = english.get(key) ?? english.get(`${baseOf(key)}_other`);
        if (source !== undefined && placeholders(value).join(",") !== placeholders(source).join(",")) different.push(key);
      }
      expect(different).toEqual([]);
    });

    it(`${locale}: translates every message that has words`, () => {
      const untranslated: string[] = [];
      for (const [key, value] of translated) {
        const source = english.get(key) ?? english.get(`${baseOf(key)}_other`) ?? "";
        const words = source.replace(/\{\{[^}]*\}\}/g, "");
        if (value.trim() === "" && source.trim() !== "") untranslated.push(key);
        // Only messages with English words can be "left in English"; `{{name}}: {{value}}` cannot.
        else if (/[A-Za-z]{2,}/.test(words) && value === source) untranslated.push(key);
      }
      expect(untranslated).toEqual([]);
    });
  }

  it("ko: every message with words is written in Korean", () => {
    const korean = flatten(locales.ko!);
    const notKorean: string[] = [];
    for (const [key, value] of korean) {
      const source = english.get(key) ?? english.get(`${baseOf(key)}_other`) ?? "";
      if (/[A-Za-z]{2,}/.test(source.replace(/\{\{[^}]*\}\}/g, "")) && !/[가-힣]/.test(value)) notKorean.push(key);
    }
    expect(notKorean).toEqual([]);
  });
});

describe("the runtime words every message", () => {
  const sample = (key: string): Record<string, string | number> => {
    const text = english.get(key) ?? english.get(`${key}_other`)!;
    const values: Record<string, string | number> = {};
    for (const name of placeholders(text)) values[name] = name === "count" ? 2 : `<${name}>`;
    return values;
  };

  it("in English exactly as the file says, and in Korean without falling back", () => {
    const korean = flatten(locales.ko!);
    for (const key of KEYS) {
      const values = sample(key);
      const said = inEn(key as MessageKey, values);
      const template = english.get(key) ?? english.get(`${key}_other`)!;
      expect(said, key).toBe(template.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_whole, name: string) => String(values[name])));
      const koTemplate = korean.get(key) ?? korean.get(`${key}_other`)!;
      expect(inKo(key as MessageKey, values), key).toBe(koTemplate.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_whole, name: string) => String(values[name])));
    }
  });

  it("stays in the language on an engine that cannot choose plural forms", () => {
    // Hermes builds without `Intl.PluralRules`: i18next then asks for `_one` at a count of 1.
    const korean = flatten(locales.ko!);
    for (const key of english.keys()) {
      if (key.endsWith("_one")) expect(korean.get(key), key).toMatch(/[가-힣]/);
    }
  });

  it("chooses the plural form by the count", () => {
    expect(inEn("review.valuesChanged", { count: 1 })).toBe("1 value changed; marked in the form above:");
    expect(inEn("review.valuesChanged", { count: 3 })).toBe("3 values changed; marked in the form above:");
    expect(inKo("review.valuesChanged", { count: 1 })).toBe("값 1개가 바뀌었습니다. 위 양식에 표시되어 있습니다:");
    expect(inEn("list.truncated", { count: 1, limit: 2000 })).toBe("1 more item is not shown: this form is larger than 2000 components.");
  });

  it("falls back to English in a language without a file, and never breaks a form on a bad key", () => {
    const french = translatorFor("fr");
    expect(french("review.acknowledge")).toBe("Acknowledge changes");
    // The form's translator: a key that cannot be worded is drawn as the key.
    const failing = translator("test-failing", () => {
      throw new Error("no such message");
    });
    expect(failing("review.acknowledge")).toBe("review.acknowledge");
    const counted = { calls: 0 };
    const cached = translator("test-cached", (key) => {
      counted.calls += 1;
      return `[${key}]`;
    });
    expect([cached("common.done"), cached("common.done"), cached("tabs.fallback", { n: 1 }), cached("tabs.fallback", { n: 2 })]).toEqual([
      "[common.done]",
      "[common.done]",
      "[tabs.fallback]",
      "[tabs.fallback]",
    ]);
    expect(counted.calls).toBe(3);
  });
});

describe("message keys and the code", () => {
  /** Key families the code builds from a list instead of writing each key out. */
  const families: { prefix: string; members: string[]; where: string }[] = [
    { prefix: "icon.name.", members: Object.keys(ICON_NAMES), where: "client/components/icon-map.ts (`iconLabelKey` over `ICON_NAMES`)" },
  ];
  const inFamily = (key: string): boolean => families.some((family) => key.startsWith(family.prefix));

  const literals = new Map<string, string[]>();
  for (const [file, text] of Object.entries(sources)) {
    for (const match of text.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
      const list = literals.get(match[1]!);
      if (list) list.push(file);
      else literals.set(match[1]!, [file]);
    }
  }

  it("every key of en.json is used by the code", () => {
    expect([...KEYS].filter((key) => !inFamily(key) && !literals.has(key)).sort()).toEqual([]);
  });

  it("a key family has exactly the members its list has", () => {
    for (const family of families) {
      const inFile = [...KEYS].filter((key) => key.startsWith(family.prefix)).map((key) => key.slice(family.prefix.length));
      expect(inFile.sort(), family.where).toEqual([...family.members].sort());
    }
    // The catalog's icon names read in English as they always did.
    for (const name of Object.keys(ICON_NAMES)) {
      expect(inEn(iconLabelKey(name)!), name).toBe(humanizeIconName(name));
    }
    expect(iconLabelKey("notACatalogIcon")).toBeNull();
    expect(inKo(iconLabelKey("shoppingCart")!)).toBe("장바구니");
  });

  it("every key the code names exists", () => {
    const namespaces = Object.keys(en).join("|");
    const looksLikeKey = new RegExp(`^(?:${namespaces})(?:\\.[A-Za-z0-9_]+)+$`);
    const unknown: string[] = [];
    for (const [literal, files] of literals) {
      if (looksLikeKey.test(literal) && !KEYS.has(literal)) unknown.push(`${literal} (${files[0]})`);
    }
    // The first argument of a translator call is a key, whatever it looks like.
    for (const [file, text] of Object.entries(sources)) {
      for (const match of text.matchAll(/\b(?:t|msg|stored|message)\(\s*"([^"]+)"/g)) {
        if (!KEYS.has(match[1]!)) unknown.push(`${match[1]} (${file})`);
      }
    }
    expect([...new Set(unknown)].sort()).toEqual([]);
  });
});

describe("stored wording has one English source", () => {
  it("`shared/i18n/stored-en.ts` and the `stored` section of en.json are the same text", () => {
    expect(en.stored).toEqual(STORED_EN);
  });
});

describe("no user-visible text is written into the client code", () => {
  /** Props whose value is shown or spoken to the user. */
  const TEXT_PROPS = new Set(["title", "label", "placeholder", "accessibilityLabel", "accessibilityHint", "actionLabel", "hint"]);
  /**
   * Literals that are shown but are not wording: names that are the same in every language.
   * Keep this list short; anything else belongs in `client/locales/en.json`.
   */
  const ALLOWED = new Set(["A2UI JSON", "A2UI Express"]);
  const hasWords = (text: string): boolean => /\p{L}{2,}/u.test(text);
  /** Calls whose string arguments are message keys, not text. */
  const KEY_CALLS = new Set(["t", "msg", "stored", "message", "say"]);

  function hardCoded(file: string, text: string): string[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    const report = (node: ts.Node, value: string) => {
      const trimmed = value.replace(/\s+/g, " ").trim();
      if (!hasWords(trimmed) || ALLOWED.has(trimmed)) return;
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      found.push(`${file}:${line + 1} ${JSON.stringify(trimmed)}`);
    };

    /** Reports every text literal inside an expression that is shown to the user. */
    const check = (node: ts.Node): void => {
      // Nested elements are visited on their own; a type is not a value.
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node) || ts.isTypeNode(node)) return;
      // Of a callback with statements (`items.map((item) => { ...; return <Row /> })`) only what it returns is shown.
      if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isBlock(node.body)) {
        const returned = (statement: ts.Node): void => {
          if (ts.isReturnStatement(statement)) {
            if (statement.expression) check(statement.expression);
          } else if (ts.isBlock(statement) || ts.isIfStatement(statement)) ts.forEachChild(statement, returned);
        };
        ts.forEachChild(node.body, returned);
        return;
      }
      if (ts.isCallExpression(node)) {
        const callee = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
        if (KEY_CALLS.has(callee)) {
          // The key itself is not text; its values (the second argument) may hold text.
          node.arguments.slice(1).forEach(check);
          return;
        }
      }
      // A literal that is only compared (`variant === "icon"`) or names a property is not shown.
      if (ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(node.operatorToken.kind)) {
        return;
      }
      if (ts.isElementAccessExpression(node)) {
        check(node.expression);
        return;
      }
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        report(node, node.text);
        return;
      }
      if (ts.isTemplateExpression(node)) {
        report(node, [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" "));
        node.templateSpans.forEach((span) => check(span.expression));
        return;
      }
      ts.forEachChild(node, check);
    };

    const visit = (node: ts.Node): void => {
      if (ts.isJsxText(node)) report(node, node.text);
      else if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) check(node.expression);
      else if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && TEXT_PROPS.has(node.name.text) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) report(node.initializer, node.initializer.text);
        else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) check(node.initializer.expression);
      } else if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && TEXT_PROPS.has(node.name.text)) {
        check(node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  }

  it("JSX text and the text props of every component come from the locale files", () => {
    const found: string[] = [];
    for (const [file, text] of Object.entries(sources)) {
      if (file.endsWith(".tsx")) found.push(...hardCoded(file, text));
    }
    expect(found).toEqual([]);
  });

  it("the scan itself finds what it is meant to find", () => {
    const sample = [
      "const a = <Text>Hello there</Text>;",
      "const b = <Pressable accessibilityLabel=\"Close this\" />;",
      "const c = <Pressable accessibilityHint={open ? `Opens ${name}` : t(\"common.close\")} />;",
      "const d = <Text>{busy ? \"Saving now\" : t(\"save.saving\")}</Text>;",
      "const e = <Text>{kind === \"video\" ? t(\"media.video\") : t(\"media.audio\", { name: \"plain text\" })}</Text>;",
      "const f = { accessibilityLabel: \"Pick one\", style: { alignSelf: \"flex-start\" } };",
      "const g = <View style={{ alignItems: \"center\" }} accessibilityRole=\"button\"><Text>{count} / {max}</Text></View>;",
      "const h = <SettingsSelect options={[{ label: \"A2UI JSON\", value: \"json\" }]} />;",
    ].join("\n");
    expect(hardCoded("sample.tsx", sample).map((entry) => entry.replace(/^sample\.tsx:\d+ /, ""))).toEqual([
      '"Hello there"',
      '"Close this"',
      '"Opens"',
      '"Saving now"',
      '"plain text"',
      '"Pick one"',
    ]);
  });

  it("no client module asks `Intl` or the device locale for wording", () => {
    const offenders = Object.entries(sources)
      .filter(([file]) => file.startsWith("../client/") || file.startsWith("../shared/"))
      .filter(([, text]) => /\bIntl\.|\.toLocale(?:Date|Time)?String\(/.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});

describe("dates and times of the plugin's own UI", () => {
  const day = { year: 2026, month: 5, day: 1 };

  it("are worded from the locale files, in the order each language uses", () => {
    expect(monthYearText(inEn, 2026, 5)).toBe("May 2026");
    expect(monthYearText(inKo, 2026, 5)).toBe("2026년 5월");
    expect(mediumDateText(inEn, day)).toBe("May 1, 2026");
    expect(mediumDateText(inKo, day)).toBe("2026년 5월 1일");
    expect(fullDateText(inEn, day)).toBe("Friday, May 1, 2026");
    expect(fullDateText(inKo, day)).toBe("2026년 5월 1일 금요일");
    expect(mediumDateText(inEn, { year: 2026, month: 9, day: 30 })).toBe("Sep 30, 2026");
    expect(weekdayInitials(inEn)).toEqual(["S", "M", "T", "W", "T", "F", "S"]);
    expect(weekdayInitials(inKo)).toEqual(["일", "월", "화", "수", "목", "금", "토"]);
  });

  it("write a clock time with the language's own day halves, or on 24 hours when it says so", () => {
    expect([clockText(inEn, 0, 5), clockText(inEn, 9, 30), clockText(inEn, 12, 0), clockText(inEn, 15, 5)]).toEqual(["12:05 AM", "9:30 AM", "12:00 PM", "3:05 PM"]);
    expect([clockText(inKo, 0, 5), clockText(inKo, 15, 5)]).toEqual(["오전 12:05", "오후 3:05"]);
    const twentyFour: Translate = (key, values) => (key === "time.hourCycle" ? "24" : inEn(key, values));
    expect(clockText(twentyFour, 15, 5)).toBe("15:05");
    expect(formatTime(inEn, null)).toBe("");
    expect(formatTime(inEn, "not a date")).toBe("");
    // A time stamp is read in the device's time zone.
    const local = new Date(2026, 4, 1, 15, 5);
    expect(formatTime(inKo, local.toISOString())).toBe("오후 3:05");
  });
});
