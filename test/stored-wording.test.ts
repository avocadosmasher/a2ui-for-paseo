/**
 * What a row stores about changes carries no language (`shared/i18n/`): notices are codes,
 * and names, values and log lines hold tokens wherever the plugin supplies the words.
 *
 * - every device words the codes in its own language, the agent is told in English, and
 *   the English is word for word what rows used to store as sentences;
 * - text a user typed or an agent wrote is never translated, whatever it says;
 * - rows written before the codes existed are still read, drawn and worked on.
 */
import { describe, expect, it } from "vitest";
import { checkText, shownChecks } from "../client/components/check-text";
import { storedTranslate } from "../client/message";
import { reviewInfoOf, withRowDefaults } from "../client/state/review";
import { saveDraft } from "../server/surfaces/drafts";
import { fromRow, toRow } from "../server/surfaces/record";
import { acknowledgeChanges, resolveFieldConflict } from "../server/surfaces/review";
import { submitSurface } from "../server/surfaces/submit";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import type { ComponentDef } from "../shared/a2ui/types";
import type { JsonValue } from "../shared/model/json";
import { collapsedCount, fitRowToBudget, rowBytes } from "../shared/changes/budget";
import { formatLogEntry } from "../shared/changes/diff";
import { digestText, hashJson } from "../shared/changes/hash";
import { createScope } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import { upgradeLegacyLogEntry, upgradeLegacyNotice } from "../shared/i18n/legacy";
import { renderLabel, renderLogEntry, renderNotice, renderShown, shortenLabel } from "../shared/i18n/render";
import { english } from "../shared/i18n/stored-en";
import { EMPTY, HIDDEN, NO, YES, makeLabel, type Label, type Notice, type Shown } from "../shared/i18n/text";
import type { DraftOp } from "../shared/protocol/rpc";
import { surfaceRowDataSchema, surfaceRowSchema, type SurfaceRow } from "../shared/protocol/timeline";
import flightForm from "./fixtures/flight-booking.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";
import { en, ko } from "./helpers/translate";

const SURFACE = "flight";
const korean = storedTranslate(ko);
const data = (path: string, value: unknown, surfaceId = SURFACE) => ({ version: "1.0", updateDataModel: { surfaceId, path, value } });
const components = (list: Record<string, unknown>[], surfaceId = SURFACE) => ({ version: "1.0", updateComponents: { surfaceId, components: list } });

function harness(fake = fakePaseo()) {
  let app = fake.connect();
  let seq = 0;
  const ref = (surfaceId: string) => ({ agentId: AGENT_ID, surfaceId });
  return {
    fake,
    get app() {
      return app;
    },
    restart() {
      app = fake.connect();
    },
    draft: (ops: DraftOp[], surfaceId = SURFACE) => saveDraft(app.store, fake.paseo, { ...ref(surfaceId), clientId: "phone", seq: (seq += 1), ops }),
    submit: (seenRevision: number, sourceComponentId = "book", surfaceId = SURFACE) =>
      submitSurface(app.store, fake.paseo, { ...ref(surfaceId), clientId: "phone", seq: (seq += 1), ops: [], sourceComponentId, scopePath: "/", indexStack: [], seenRevision }),
    ack: (seenRevision: number, surfaceId = SURFACE) => acknowledgeChanges(app.store, fake.paseo, { ...ref(surfaceId), seenRevision }),
    resolve: (path: string, choice: "mine" | "theirs", theirs: unknown, surfaceId = SURFACE) =>
      resolveFieldConflict(app.store, fake.paseo, { ...ref(surfaceId), path, choice, theirsHash: hashJson(theirs) }),
    row: (surfaceId = SURFACE) => fake.surface(surfaceId),
  };
}

async function shownForm(form: unknown[] = flightForm) {
  const t = harness();
  expect((await t.app.render(form)).isError).toBeFalsy();
  await t.app.endTurn();
  return t;
}

/**
 * The row as the version before the codes wrote it: every code as its English sentence or
 * phrase, every token as its English string. (The English wording is unchanged, so wording
 * a current row in English gives exactly what that version stored.)
 */
function asWrittenBefore(row: SurfaceRow): Record<string, unknown> {
  const text = (value: Shown) => renderShown(value);
  const name = (label: Label) => renderLabel(label);
  return {
    ...row,
    notices: row.notices.map((notice) => renderNotice(notice)),
    pending: Object.fromEntries(Object.entries(row.pending).map(([key, entry]) => [key, { ...entry, label: name(entry.label), from: text(entry.from) }])),
    conflictInfo: Object.fromEntries(
      Object.entries(row.conflictInfo ?? {}).map(([path, info]) => [path, { ...info, label: name(info.label), mine: text(info.mine), theirs: text(info.theirs) }]),
    ),
    changeLog: {
      ...row.changeLog,
      entries: row.changeLog.entries.map((entry) => ({ ...entry, label: name(entry.label), from: text(entry.from), to: text(entry.to) })),
    },
  };
}

describe("the English of every code is the sentence it replaced", () => {
  const sentences: [Notice, string][] = [
    [{ code: "more" }, "More changes were made; check the whole form."],
    [{ code: "unseen" }, "The agent changed this form after a device had started to show it. Check the whole form before you answer."],
    [{ code: "collapsed", count: 1, some: false }, "1 value changed and is not marked one by one. Check the whole form before you acknowledge."],
    [{ code: "collapsed", count: 7, some: false }, "7 values changed and are not marked one by one. Check the whole form before you acknowledge."],
    [{ code: "collapsed", count: 1, some: true }, "1 more value changed and is not marked one by one. Check the whole form before you acknowledge."],
    [{ code: "collapsed", count: 7, some: true }, "7 more values changed and are not marked one by one. Check the whole form before you acknowledge."],
    [{ code: "list", label: "Legs", from: 2, to: 1 }, "Legs: 2 items → 1 item."],
    [{ code: "layout", added: 2, removed: 0, changed: 1 }, "The agent changed the form layout: 2 added, 1 changed."],
    [{ code: "layout", added: 0, removed: 3, changed: 0 }, "The agent changed the form layout: 3 removed."],
    [{ code: "action", label: "Book" }, "The agent changed what “Book” sends or does when pressed."],
    [{ code: "checks", label: "Book" }, "The agent changed the checks on “Book”."],
    [{ code: "order", label: "Legs" }, "Legs: the agent changed the order of the items."],
    [
      { code: "dropped", reason: "item-removed", label: "2. NRT - ICN › Meal", mine: "vegetarian" },
      "Your edit of “2. NRT - ICN › Meal” (vegetarian) was removed because the agent removed that list item.",
    ],
    [
      { code: "dropped", reason: "unmatched", label: "Meal", mine: "vegetarian" },
      "Your edit of “Meal” (vegetarian) was removed: the agent changed the list and the item it belonged to cannot be told apart. Enter it again where it belongs.",
    ],
    [{ code: "dropped", reason: "no-input", label: "Passenger name", mine: "Kim" }, "Your edit of “Passenger name” (Kim) was removed because the agent removed its input field."],
    [{ code: "dropped", reason: "field-removed", label: "Passenger name", mine: EMPTY }, "Your edit of “Passenger name” ((empty)) was removed because the agent removed that field."],
    [
      { code: "orphan", path: "/passenger/name", label: "Passenger name", mine: "Kim", theirs: "LEE/MINSU" },
      "“Passenger name” can no longer be edited in this form. Acknowledging takes the agent's value (LEE/MINSU) instead of yours (Kim); choose “Keep mine” below to keep yours.",
    ],
  ];

  it("for notices", () => {
    for (const [notice, sentence] of sentences) expect(renderNotice(notice), JSON.stringify(notice)).toBe(sentence);
  });

  it("for the lines of the change log", () => {
    const line = (kind: string, label: Label, from: Shown, to: Shown) => renderLogEntry({ kind, label, from, to });
    expect(line("value", "Price", "320,000원", "345,000원")).toBe("Price: 320,000원 → 345,000원");
    expect(line("value", "Seat", "Window", EMPTY)).toBe("Seat: Window → (empty)");
    expect(line("value", "I accept the fare rules", NO, YES)).toBe("I accept the fare rules: No → Yes");
    expect(line("value", "Password", HIDDEN, HIDDEN)).toBe("Password: (hidden) → (hidden)");
    expect(line("list", "Legs", { t: "items", n: 1 }, { t: "items", n: 3 })).toBe("Legs: 1 item → 3 items");
    expect(line("layout", [{ t: "form" }], "", { t: "layout", added: 1, removed: 0, changed: 0 })).toBe("Form layout: 1 part of the form changed (1 added)");
    expect(line("layout", "Legs", "", { t: "order" })).toBe("Legs: the order of the items changed");
    expect(line("action", "Book", "", { t: "sends" })).toBe("Book: what it sends or does when pressed was changed");
    expect(line("action", "Book", "", { t: "sendsNow" })).toBe("Book: it now sends or does something when pressed");
    expect(line("action", "Book", "", { t: "checks" })).toBe("Book: its checks were changed");
    expect(line("conflict", "Passenger name", "Kim", "KIM HANA")).toBe("Passenger name: yours Kim ↔ agent's KIM HANA");
    expect(line("dropped", "Meal", "vegetarian", "")).toBe("Meal: your edit (vegetarian) was removed with the field");
  });

  it("for names with a part the plugin words", () => {
    expect(renderLabel(makeLabel(["2. CSV export", "Note"]))).toBe("2. CSV export › Note");
    expect(makeLabel(["2. CSV export", "Note"])).toBe("2. CSV export › Note");
    expect(renderLabel([{ t: "item", n: 2 }, "Row note"])).toBe("Item 2 › Row note");
    expect(renderLabel([{ t: "part", name: "Seat", part: "option" }])).toBe("Seat (option)");
    expect(renderLabel([{ t: "part", name: "Price", part: "label" }])).toBe("Price (label)");
    // A property the locale files do not name keeps its catalog name.
    expect(renderLabel([{ t: "part", name: "Photo", part: "altText" }])).toBe("Photo (altText)");
    expect(renderLabel(shortenLabel([{ t: "item", n: 2 }, "x".repeat(200)], 80), korean).length).toBeLessThan(100);
  });

  it("cuts a long name where the plain string was cut before names had parts", () => {
    // What the server did before: join the English wording, then cut it.
    const before = (label: Label, max: number) => {
      const text = renderLabel(label);
      return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
    };
    const long = "Which of the following seat arrangements would you prefer for the outbound leg of this journey, given the price difference shown above";
    const labels: Label[] = [
      long,
      [{ t: "part", name: long, part: "option" }],
      [{ t: "part", name: "L".repeat(300), part: "label" }],
      [{ t: "item", n: 2 }, long],
      [{ t: "item", n: 12 }, { t: "part", name: long, part: "option" }],
      ["2. CSV export", long],
      // Short ones are left alone, parts and all.
      [{ t: "part", name: "Seat", part: "option" }],
      [{ t: "item", n: 2 }, "Row note"],
    ];
    for (const label of labels) {
      for (const max of [80, 24]) {
        const cut = shortenLabel(label, max);
        expect(renderLabel(cut).length, JSON.stringify(label)).toBeLessThanOrEqual(max);
        expect(renderLabel(cut), JSON.stringify(label)).toBe(before(label, max));
      }
    }
    expect(shortenLabel([{ t: "part", name: "Seat", part: "option" }], 80)).toEqual([{ t: "part", name: "Seat", part: "option" }]);
    // The item heading stays a token, so it is still worded in the reader's language.
    expect(renderLabel(shortenLabel([{ t: "item", n: 2 }, long], 80), korean).startsWith("항목 2 › Which of")).toBe(true);
  });

  it("the server's English and the app's English are the same words", () => {
    const viaApp = storedTranslate(en);
    for (const [notice] of sentences) expect(renderNotice(notice, viaApp)).toBe(renderNotice(notice, english));
  });
});

describe("each device words the codes in its own language", () => {
  it("notices, names and values in Korean", () => {
    expect(renderNotice({ code: "list", label: "Legs", from: 2, to: 3 }, korean)).toBe("Legs: 항목 2개 → 항목 3개.");
    expect(renderNotice({ code: "layout", added: 1, removed: 0, changed: 2 }, korean)).toBe("에이전트가 양식 구성을 바꿨습니다: 추가 1, 변경 2.");
    expect(renderNotice({ code: "collapsed", count: 7, some: true }, korean)).toBe(
      "이 밖에도 값 7개가 바뀌었지만 하나씩 표시되지는 않습니다. 확인하기 전에 양식 전체를 살펴보세요.",
    );
    expect(renderNotice({ code: "dropped", reason: "no-input", label: "Passenger name", mine: EMPTY }, korean)).toBe(
      "에이전트가 입력란을 없애서 “Passenger name”에 입력한 내용((비어 있음))이 지워졌습니다.",
    );
    expect(renderShown(YES, korean)).toBe("예");
    expect(renderShown(HIDDEN, korean)).toBe("(숨김)");
    expect(renderLabel([{ t: "item", n: 2 }, "Row note"], korean)).toBe("항목 2 › Row note");
    expect(renderLabel([{ t: "part", name: "Seat", part: "option" }], korean)).toBe("Seat (선택지)");
    expect(renderLogEntry({ kind: "layout", label: [{ t: "form" }], from: "", to: { t: "layout", added: 1, removed: 1, changed: 0 } }, korean)).toBe(
      "양식 구성: 양식의 2곳이 바뀜 (추가 1, 삭제 1)",
    );
  });

  it("a code or token of a newer version is worded in general terms, not refused", () => {
    const future = { code: "something-new", label: "X" } as unknown as Notice;
    expect(renderNotice(future)).toBe("The agent changed this form. Check the whole form.");
    expect(renderNotice(future, korean)).toBe("에이전트가 이 양식을 바꿨습니다. 양식 전체를 살펴보세요.");
    expect(renderShown({ t: "something-new" })).toBe("(changed)");
    const row = { ...baseRow(), notices: [future], pending: { "a@/#text": { label: [{ t: "new" }], from: { t: "new" }, fromHash: "x" } } };
    expect(surfaceRowSchema.safeParse(row).success).toBe(true);
    // What is not a code at all is refused as before.
    expect(surfaceRowSchema.safeParse({ ...baseRow(), notices: [42] }).success).toBe(false);
    expect(surfaceRowSchema.safeParse({ ...baseRow(), notices: [{ text: "no code" }] }).success).toBe(false);
  });
});

function baseRow(): SurfaceRow {
  return surfaceRowSchema.parse({
    type: "surface",
    surfaceId: "s",
    generation: 0,
    catalogId: BASIC_CATALOG_ID,
    sendDataModel: false,
    components: [],
    dataModel: {},
    revision: 1,
    status: "open",
    submittedAt: null,
    submittedAction: null,
    clientSeqs: {},
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
}

describe("text of the user and of the agent is never translated", () => {
  it("a typed “Yes” or “(empty)” stays text; only the plugin's own words are tokens", async () => {
    const t = await shownForm();
    // The user types text that reads like the plugin's tokens; the agent then changes the same field.
    await t.draft([{ path: "/passenger/name", value: "Yes" }]);
    await t.app.render([data("/passenger/name", "(empty)"), data("/agree", true), data("/seat", [])]);
    const row = t.row();
    const info = row.conflictInfo!["/passenger/name"]!;
    expect(info).toEqual({ label: "Passenger name", mine: "Yes", theirs: "(empty)" });
    expect([renderShown(info.mine, korean), renderShown(info.theirs, korean)]).toEqual(["Yes", "(empty)"]);

    // A checkbox and an emptied choice are the plugin's words: tokens, worded per language.
    expect(row.pending["agree@/#value"]!.from).toEqual(NO);
    expect(renderShown(row.pending["agree@/#value"]!.from, korean)).toBe("아니요");
    const seat = row.changeLog.entries.find((entry) => renderLabel(entry.label) === "Seat")!;
    expect(seat).toMatchObject({ from: "Window", to: EMPTY });
    expect([renderLogEntry(seat), renderLogEntry(seat, korean)]).toEqual(["Seat: Window → (empty)", "Seat: Window → (비어 있음)"]);
    // The agent's own texts (labels, option labels, values) are in no locale file.
    expect(JSON.stringify(row.pending)).not.toMatch(/[가-힣]/);
  });

  it("what is compared is one canonical text, the same in every language", async () => {
    const t = await shownForm();
    await t.app.render([data("/agree", true)]);
    const first = t.row().pending["agree@/#value"]!;
    // A revert to the acknowledged value is found by the hash of the canonical text ("No").
    await t.app.render([data("/agree", false)]);
    expect(t.row().pending).toEqual({});
    expect(first.fromHash).toBe(digestText("No"));
  });

  it("the default message of a validator is worded per language, the agent's own message is not", () => {
    const rules: JsonValue[] = [
      { condition: { "@call": "required", args: { value: { "@path": "/v" } } } },
      { condition: { "@call": "length", args: { value: { "@path": "/v" }, min: 3 } } },
      { condition: { "@call": "required", args: { value: { "@path": "/v" } } }, message: "This field is required." },
      { condition: { "@call": "not", args: { value: true } } },
    ];
    const def: ComponentDef = { id: "f", component: "TextField", value: { "@path": "/v" }, "@checks": rules };
    const checks = shownChecks(def, createScope({ v: "" }, FUNCTIONS));
    // The function's result is unchanged (fixed English, the same on the daemon).
    expect(checks.map((check) => check.message)).toEqual(["This field is required.", "Minimum length is 3.", "This field is required.", undefined]);
    expect(checks.map((check) => check.failure)).toEqual([{ check: "required" }, { check: "minLength", n: 3 }, null, null]);
    expect(checks.map((check) => checkText(check, en))).toEqual(["This field is required.", "Minimum length is 3.", "This field is required.", null]);
    // In Korean: the defaults are translated; the agent's sentence, though the same words, is not.
    expect(checks.map((check) => checkText(check, ko))).toEqual(["필수 입력란입니다.", "최소 길이는 3입니다.", "This field is required.", null]);
    const email = shownChecks({ id: "e", component: "TextField", "@checks": [{ condition: { "@call": "email", args: { value: "nope" } } }] }, createScope({}, FUNCTIONS));
    expect(email[0]).toMatchObject({ code: "INVALID_EMAIL", failure: { check: "email" } });
    expect(checkText(email[0]!, ko)).toBe("올바른 이메일 주소를 입력하세요(예: user@example.com).");
    const numeric = shownChecks({ id: "n", component: "TextField", "@checks": [{ condition: { "@call": "numeric", args: { value: "12", max: 10 } } }] }, createScope({}, FUNCTIONS));
    expect([checkText(numeric[0]!, en), checkText(numeric[0]!, ko)]).toEqual(["Maximum value is 10.", "10 이하여야 합니다."]);
  });
});

describe("the agent is told in English whatever the app shows", () => {
  it("the acknowledged changes of a submit are the English lines they always were, built from the codes", async () => {
    const t = await shownForm();
    await t.app.render([
      data("/price/amount", "345,000"),
      data("/seat", []),
      data("/agree", true),
      data("/legs", [
        { from: "PUS", to: "ICN", time: "06:30", meal: "" },
        { from: "ICN", to: "NRT", time: "09:10", meal: "" },
        { from: "NRT", to: "ICN", time: "18:40", meal: "" },
      ]),
      components([
        { id: "body", component: "Column", children: ["title", "price_row", "summary", "legs", "seat", "name", "agree", "note", "book"] },
        { id: "note", component: "Text", text: "Prices include tax" },
      ]),
    ]);
    const row = t.row();
    // Nothing the row stores about the change is a sentence.
    expect(row.notices.every((notice) => typeof notice !== "string")).toBe(true);
    expect(JSON.stringify([row.notices, row.changeLog])).not.toMatch(/agent changed|\d+ items?|parts? of the form|\(empty\)|"Yes"|"No"/);

    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    await t.draft([{ path: "/seat", value: ["aisle"] }]);
    expect(await t.submit(row.revision)).toMatchObject({ ok: true });
    const prompt = t.fake.sent[0]!.text;
    for (const line of [
      "- Legs: 2 items → 3 items",
      "- Form layout: 2 parts of the form changed (1 added, 1 changed)",
      "- Price: 320,000원 → 345,000원",
      "- Seat: Window → (empty)",
      "- I accept the fare rules: No → Yes",
    ]) {
      expect(prompt).toContain(line);
    }
    expect(prompt).toContain("Changes you made to this form since it was first shown or last answered");
    // (The form's own content, such as "원", is the agent's; none of the app's Korean wording is in the prompt.)
    expect(prompt).not.toMatch(/항목|변경|양식|비어 있음|아니요/);
    // The answers kept for the "moved" marker are the exact lines the agent was sent.
    const answers = t.row().lastSubmission!.answers;
    expect(answers.every((answer) => prompt.includes(answer))).toBe(true);
  });
});

describe("rows written before the codes existed", () => {
  async function changedForm() {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim" }, { path: "/legs/1/meal", value: "vegetarian" }]);
    await t.app.render([
      data("/price/amount", "345,000"),
      data("/seat", []),
      data("/passenger/name", "KIM HANA"),
      data("/legs", [{ from: "ICN", to: "NRT", time: "09:10", meal: "" }]),
      components([
        { id: "body", component: "Column", children: ["title", "price_row", "summary", "legs", "seat", "name", "agree", "note", "book"] },
        { id: "note", component: "Text", text: "Prices include tax" },
      ]),
    ]);
    return t;
  }

  it("still parse, with every sentence and token as the plain text it was", async () => {
    const t = await changedForm();
    const old = asWrittenBefore(t.row());
    const notices = old.notices as string[];
    expect(notices).toEqual([
      "Legs: 2 items → 1 item.",
      "The agent changed the form layout: 1 added, 1 changed.",
      "Your edit of “2. NRT - ICN › Meal” (vegetarian) was removed because the agent removed that list item.",
    ]);
    const parsed = surfaceRowDataSchema.parse(JSON.parse(JSON.stringify(old)));
    expect(parsed).toEqual(old);
  });

  it("are drawn: the plugin's own sentences in the app's language, quoted ones and old tokens as they are", async () => {
    const t = await changedForm();
    const old = surfaceRowSchema.parse(JSON.parse(JSON.stringify(asWrittenBefore(t.row()))));
    const row = withRowDefaults(old);
    const review = reviewInfoOf(row);
    expect(review.notices.map((notice) => renderNotice(notice, korean))).toEqual([
      "Legs: 항목 2개 → 항목 1개.",
      "에이전트가 양식 구성을 바꿨습니다: 추가 1, 변경 1.",
      // Quotes a name and a value: where one ends cannot be told, so it stays the sentence it was.
      "Your edit of “2. NRT - ICN › Meal” (vegetarian) was removed because the agent removed that list item.",
    ]);
    // In English an old row reads exactly as before.
    expect(review.notices.map((notice) => renderNotice(notice))).toEqual(old.notices);
    expect(row.changeLog.entries.map((entry) => renderLogEntry(entry))).toEqual(old.changeLog.entries.map(formatLogEntry));
    expect(row.changeLog.entries.map((entry) => renderLogEntry(entry, korean))).toEqual(
      expect.arrayContaining(["Legs: 항목 2개 → 항목 1개", "양식 구성: 양식의 2곳이 바뀜 (추가 1, 변경 1)", "Price: 320,000원 → 345,000원"]),
    );
    // "(empty)" in an old row cannot be told from typed text: it is shown as it is.
    expect(old.pending["seat@/#value"]!.from).toBe("Window");
    const seat = row.changeLog.entries.find((entry) => entry.label === "Seat")!;
    expect(seat.to).toBe("(empty)");
    expect(renderLogEntry(seat, korean)).toBe("Seat: Window → (empty)");
    expect(review.conflictItems).toEqual([{ path: "/passenger/name", label: "Passenger name", mine: "Kim", theirs: "KIM HANA", orphan: false }]);
    // Nothing to upgrade: the same row object (no re-render for nothing).
    expect(withRowDefaults(row)).toBe(row);
    expect(withRowDefaults(t.row())).toEqual(t.row());
  });

  it("are worked on by the server after an upgrade: acknowledge, resolve, submit, and the agent's English", async () => {
    const t = await changedForm();
    // The stored row is replaced by what the earlier version would have written, then the daemon restarts.
    const stored = t.fake.rows.find((row) => (row.data as { type?: string }).type === "surface")!;
    stored.data = JSON.parse(JSON.stringify(asWrittenBefore(t.row())));
    t.restart();
    const revision = t.row().revision;
    expect(await t.submit(revision)).toMatchObject({ ok: false, code: "review" });
    expect(await t.resolve("/passenger/name", "mine", "KIM HANA")).toMatchObject({ ok: true });
    expect(await t.ack(revision)).toMatchObject({ ok: true });
    expect(t.row()).toMatchObject({ notices: [], pending: {}, conflictInfo: {} });
    expect(await t.submit(revision)).toMatchObject({ ok: true });
    const prompt = t.fake.sent[0]!.text;
    expect(prompt).toContain("- Legs: 2 items → 1 item");
    expect(prompt).toContain("- Form layout: 2 parts of the form changed (1 added, 1 changed)");
    expect(prompt).toContain("- Seat: Window → (empty)");
  });

  it("the sentences of the earlier version become the same codes the current one writes", () => {
    const codes: Notice[] = [
      { code: "more" },
      { code: "unseen" },
      { code: "collapsed", count: 1, some: false },
      { code: "collapsed", count: 12, some: true },
      { code: "list", label: "Legs: outbound", from: 1, to: 2 },
      { code: "layout", added: 1, removed: 2, changed: 3 },
      { code: "action", label: "Book “now”" },
      { code: "checks", label: "Book" },
      { code: "order", label: "Legs" },
    ];
    for (const code of codes) expect(upgradeLegacyNotice(renderNotice(code)), JSON.stringify(code)).toEqual(code);
    // Anything else, also text that only resembles a sentence, is left alone.
    for (const text of ["", "Legs: 2 items", "3 values changed", "Your edit of “A” (b) was removed because the agent removed that field."]) {
      expect(upgradeLegacyNotice(text)).toBe(text);
    }
    const entry = { kind: "layout" as const, label: "Form layout", from: "", to: "3 parts of the form changed (1 added, 2 removed)", revision: 2, at: "t" };
    expect(upgradeLegacyLogEntry(entry)).toEqual({ ...entry, label: [{ t: "form" }], to: { t: "layout", added: 1, removed: 2, changed: 0 } });
    // The sides of a value, conflict or dropped line are somebody's text: never looked at.
    const value = { kind: "value" as const, label: "Form layout", from: "3 items", to: "the order of the items changed", revision: 2, at: "t" };
    expect(upgradeLegacyLogEntry(value)).toBe(value);
  });
});

describe("the row size budget counts collapsed values by code", () => {
  function fatRow(notices: Notice[]): SurfaceRow {
    const pending: SurfaceRow["pending"] = {};
    for (let i = 0; i < 400; i += 1) pending[`v${i}@/#text`] = { label: `Value ${i} `.repeat(6), from: "x".repeat(200), fromHash: "h".repeat(32) };
    return { ...baseRow(), pending, notices };
  }

  it("replaces values that do not fit by one notice code and adds to an earlier one", () => {
    const row = fatRow([{ code: "order", label: "Legs" }]);
    const fitted = fitRowToBudget(row, 20_000);
    expect(rowBytes(fitted)).toBeLessThanOrEqual(20_000);
    const kept = Object.keys(fitted.pending).length;
    expect(kept).toBeLessThan(400);
    expect(fitted.notices).toEqual([{ code: "order", label: "Legs" }, { code: "collapsed", count: 400 - kept, some: kept > 0 }]);
    expect(collapsedCount(fitted.notices)).toBe(400 - kept);
    // A second squeeze keeps one notice and counts every value that is no longer marked.
    const again = fitRowToBudget(fitted, 6_000);
    const keptAgain = Object.keys(again.pending).length;
    expect(again.notices.filter((notice) => typeof notice !== "string" && notice.code === "collapsed")).toEqual([
      { code: "collapsed", count: 400 - keptAgain, some: keptAgain > 0 },
    ]);
  });

  it("continues the count of a row the earlier version collapsed", () => {
    const sentence = "12 more values changed and are not marked one by one. Check the whole form before you acknowledge.";
    const old = surfaceRowSchema.parse(JSON.parse(JSON.stringify(fatRow([sentence]))));
    // Read by the server: the sentence is a code from then on.
    const record = fromRow(AGENT_ID, old);
    expect(record.notices).toEqual([{ code: "collapsed", count: 12, some: true }]);
    const fitted = fitRowToBudget(toRow(record), 20_000);
    const kept = Object.keys(fitted.pending).length;
    expect(fitted.notices).toEqual([{ code: "collapsed", count: 12 + 400 - kept, some: kept > 0 }]);
    expect(JSON.stringify(fitted.notices)).not.toContain("values changed");
  });
});
