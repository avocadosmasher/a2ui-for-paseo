/**
 * The notice about a removed edit keeps what the user typed, whole, so a long note can be
 * copied before the notice is acknowledged:
 *
 * - it is the user's exact text (line breaks, spaces, Markdown marks), for every reason an
 *   edit is removed, up to a limit; beyond it the notice says only the beginning is kept;
 * - an `obscured` input and anything that is not typed text store nothing;
 * - `fitRowToBudget` cuts and then drops these texts after the history and before what the
 *   user must look at, and the notice then says so;
 * - rows written before this existed still parse and are worded as before;
 * - the agent reads the same prompt as before: it only ever gets the short quote.
 */
import { describe, expect, it } from "vitest";
import { storedTranslate } from "../client/message";
import { QUOTE_COLLAPSED_LINES, estimateQuoteLines, isLongQuote } from "../client/renderer/notice-quote";
import { reviewInfoOf, withRowDefaults } from "../client/state/review";
import { saveDraft } from "../server/surfaces/drafts";
import { acknowledgeChanges } from "../server/surfaces/review";
import { submitSurface } from "../server/surfaces/submit";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { fitRowToBudget, rowBytes, withDroppedTextsCut } from "../shared/changes/budget";
import { MAX_DROPPED_TEXT_CHARS, REDUCED_DROPPED_TEXT_CHARS } from "../shared/changes/limits";
import { renderLogEntry, renderNotice } from "../shared/i18n/render";
import { HIDDEN, copyableTextOf, cutExact, type Notice } from "../shared/i18n/text";
import type { DraftOp } from "../shared/protocol/rpc";
import { surfaceRowSchema, type SurfaceRow } from "../shared/protocol/timeline";
import flightForm from "./fixtures/flight-booking.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";
import { ko } from "./helpers/translate";

const korean = storedTranslate(ko);
const SURFACE = "flight";
const data = (path: string, value: unknown, surfaceId = SURFACE) => ({ version: "1.0", updateDataModel: { surfaceId, path, value } });
const components = (list: Record<string, unknown>[], surfaceId = SURFACE) => ({ version: "1.0", updateComponents: { surfaceId, components: list } });

/** A long, multi-line note: blank lines, outer and trailing spaces, a tab, Markdown, Korean, an emoji. */
const LONG = [
  "  First line of a long note about the meal on the way back.  ",
  "",
  "Second paragraph, with **bold**, `code`, “quotes” and 한국어 😀 in it.",
  "x".repeat(300),
  "\tIndented line   ",
  "last line\t",
].join("\n");

function harness(fake = fakePaseo()) {
  let app = fake.connect();
  let seq = 0;
  const ref = (surfaceId: string) => ({ agentId: AGENT_ID, surfaceId });
  return {
    fake,
    get app() {
      return app;
    },
    draft: (ops: DraftOp[], surfaceId = SURFACE) => saveDraft(app.store, fake.paseo, { ...ref(surfaceId), clientId: "phone", seq: (seq += 1), ops }),
    submit: (seenRevision: number, sourceComponentId = "book", surfaceId = SURFACE) =>
      submitSurface(app.store, fake.paseo, { ...ref(surfaceId), clientId: "phone", seq: (seq += 1), ops: [], sourceComponentId, scopePath: "/", indexStack: [], seenRevision }),
    ack: (seenRevision: number, surfaceId = SURFACE) => acknowledgeChanges(app.store, fake.paseo, { ...ref(surfaceId), seenRevision }),
    row: (surfaceId = SURFACE) => fake.surface(surfaceId),
  };
}

async function shownForm(form: unknown[] = flightForm) {
  const t = harness();
  expect((await t.app.render(form)).isError).toBeFalsy();
  await t.app.endTurn();
  return t;
}

const LEGS = [
  { id: "out", from: "ICN", to: "NRT", time: "09:10", meal: "" },
  { id: "back", from: "NRT", to: "ICN", time: "18:40", meal: "" },
];

function flightWithIds(): unknown[] {
  const form = JSON.parse(JSON.stringify(flightForm)) as { createSurface: { dataModel: { legs: unknown } } }[];
  form[0]!.createSurface.dataModel.legs = LEGS;
  return form;
}

type Dropped = Extract<Notice, { code: "dropped" }>;
const droppedOf = (row: SurfaceRow): Dropped[] => row.notices.filter((notice): notice is Dropped => typeof notice !== "string" && notice.code === "dropped");

/** The four ways an edit is removed, each ending with the note gone from the form. */
const REASONS: { reason: Dropped["reason"]; path: string; run(t: Awaited<ReturnType<typeof shownForm>>): Promise<void> }[] = [
  {
    reason: "item-removed",
    path: "/legs/1/meal",
    async run(t) {
      await t.app.render([data("/legs", [LEGS[0]])]);
    },
  },
  {
    reason: "unmatched",
    path: "/legs/1/meal",
    async run(t) {
      // No ids, and every field of both legs changes: the item cannot be told apart.
      await t.app.render([
        data("/legs", [
          { from: "GMP", to: "HND", time: "08:00", meal: "" },
          { from: "HND", to: "GMP", time: "20:00", meal: "" },
        ]),
      ]);
    },
  },
  {
    reason: "no-input",
    path: "/passenger/name",
    async run(t) {
      await t.app.render([components([{ id: "name", component: "Text", text: { "@path": "/passenger/name" } }])]);
    },
  },
  {
    reason: "field-removed",
    path: "/passenger/name",
    async run(t) {
      // The agent turns the object that held the field into plain text.
      await t.app.render([data("/passenger", "n/a")]);
    },
  },
];

describe("a removed edit keeps what the user typed, exactly", () => {
  for (const scenario of REASONS) {
    it(`${scenario.reason}: the full text is in the notice next to the short quote`, async () => {
      const t = await shownForm(scenario.reason === "item-removed" ? flightWithIds() : flightForm);
      await t.draft([{ path: scenario.path, value: LONG }]);
      await scenario.run(t);
      const row = t.row();
      expect(row.drafts).toEqual({});
      expect(JSON.stringify(row.dataModel)).not.toContain("First line of a long note");
      const [notice, ...others] = droppedOf(row);
      expect(others).toEqual([]);
      expect(notice).toMatchObject({ code: "dropped", reason: scenario.reason });
      // The user's own text, byte for byte: line breaks, outer spaces, the tab, the marks.
      expect(notice!.full).toBe(LONG);
      expect(notice!.part).toBeUndefined();
      // The quote is what it always was: one line, whitespace collapsed, cut.
      expect(typeof notice!.mine).toBe("string");
      expect((notice!.mine as string).length).toBeLessThanOrEqual(120);
      expect(notice!.mine).not.toContain("\n");
      expect(copyableTextOf(notice!)).toBe(LONG);
      // Worded on every device: it says to copy before acknowledging.
      expect(renderNotice(notice!)).toMatch(/ Copy your text below before you acknowledge, which removes this notice\.$/);
      expect(renderNotice(notice!, korean)).toMatch(/ 확인하면 이 안내가 없어지므로, 그 전에 아래 내용을 복사하세요\.$/);
      expect(renderNotice(notice!)).not.toContain("beginning");
    });
  }

  it("acknowledging removes the notice, and the text with it", async () => {
    const t = await shownForm(flightWithIds());
    await t.draft([{ path: "/legs/1/meal", value: LONG }]);
    await t.app.render([data("/legs", [LEGS[0]])]);
    expect(await t.ack(t.row().revision)).toMatchObject({ ok: true });
    expect(t.row().notices).toEqual([]);
    // Only the 80-character line of the change log is left of it.
    expect(JSON.stringify(t.row())).not.toContain("Indented line");
  });

  it("text the quote already shows exactly is not stored twice", async () => {
    const t = await shownForm(flightWithIds());
    await t.draft([{ path: "/legs/1/meal", value: "vegetarian" }]);
    await t.app.render([data("/legs", [LEGS[0]])]);
    const notice = droppedOf(t.row())[0]!;
    expect(notice).toMatchObject({ code: "dropped", reason: "item-removed", mine: "vegetarian" });
    expect("full" in notice).toBe(false);
    expect("part" in notice).toBe(false);
    expect(renderNotice(notice)).toBe("Your edit of “2. NRT - ICN › Meal” (vegetarian) was removed because the agent removed that list item.");
  });

  it("a short note with line breaks is kept as typed, though its quote is one line", async () => {
    const t = await shownForm(flightWithIds());
    await t.draft([{ path: "/legs/1/meal", value: "vegetarian\nno nuts" }]);
    await t.app.render([data("/legs", [LEGS[0]])]);
    const notice = droppedOf(t.row())[0]!;
    expect(notice.mine).toBe("vegetarian no nuts");
    expect(notice.full).toBe("vegetarian\nno nuts");
    expect(notice.part).toBeUndefined();
  });

  it("text beyond the limit keeps its beginning, and the notice says so", async () => {
    const t = await shownForm(flightWithIds());
    // An emoji (two UTF-16 units) sits across the limit: the cut never splits it.
    const huge = `${"a".repeat(MAX_DROPPED_TEXT_CHARS - 1)}😀${"b".repeat(2000)}`;
    await t.draft([{ path: "/legs/1/meal", value: huge }]);
    await t.app.render([data("/legs", [LEGS[0]])]);
    const notice = droppedOf(t.row())[0]!;
    expect(notice.full).toBe("a".repeat(MAX_DROPPED_TEXT_CHARS - 1));
    expect(huge.startsWith(notice.full!)).toBe(true);
    expect(notice.part).toBe(true);
    expect(renderNotice(notice)).toContain(" Only the beginning of your text could be kept. Copy your text below");
    expect(renderNotice(notice, korean)).toContain(" 입력한 내용의 앞부분만 남길 수 있었습니다. 확인하면");
    // A text of exactly the limit is whole.
    const edge = "c".repeat(MAX_DROPPED_TEXT_CHARS);
    expect(cutExact(edge, MAX_DROPPED_TEXT_CHARS)).toBe(edge);
  });

  it("an obscured input stores nothing, whatever the reason", async () => {
    const form = [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "login",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "Column", children: ["items"] },
            { id: "items", component: "List", children: { path: "/items", componentId: "item" } },
            { id: "item", component: "Column", children: ["note", "secret"] },
            { id: "note", component: "TextField", label: "Note", variant: "longText", value: { "@path": "note" } },
            { id: "secret", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "secret" } },
          ],
          dataModel: {
            items: [
              { id: "a", note: "", secret: "" },
              { id: "b", note: "", secret: "" },
            ],
          },
        },
      },
    ];
    const secret = "correct horse battery staple\nsecond line of the secret that is rather long ".repeat(4);
    const t = await shownForm(form);
    await t.draft([{ path: "/items/1/secret", value: secret }, { path: "/items/1/note", value: LONG }], "login");
    await t.app.render([data("/items", [{ id: "a", note: "", secret: "" }], "login")]);
    const row = t.row("login");
    const notices = droppedOf(row);
    expect(notices).toHaveLength(2);
    const password = notices.find((notice) => renderNotice(notice).includes("Password"))!;
    expect(password.mine).toEqual(HIDDEN);
    expect(password.full).toBeUndefined();
    expect(password.part).toBeUndefined();
    expect(renderNotice(password)).toContain("(hidden)");
    expect(renderNotice(password)).not.toContain("Copy your text");
    // The note next to it is kept as usual, and nothing of the password is anywhere in the row.
    expect(notices.find((notice) => renderNotice(notice).includes("“Item 2 › Note”"))?.full).toBe(LONG);
    const stored = JSON.stringify(row);
    expect(stored).not.toContain("correct horse");
    expect(stored).not.toContain("second line of the secret");
  });

  it("is not kept for a value that is not typed text", async () => {
    const t = await shownForm(flightWithIds());
    // A choice (an array) and a checkbox (a boolean) have no text to copy.
    await t.draft([{ path: "/seat", value: ["aisle"] }, { path: "/agree", value: true }]);
    await t.app.render([components([{ id: "seat", component: "Text", text: "Seat" }, { id: "agree", component: "Text", text: "Agree" }])]);
    const notices = droppedOf(t.row());
    expect(notices.length).toBeGreaterThan(0);
    for (const notice of notices) expect(notice.full).toBeUndefined();
  });
});

describe("the agent reads what it read before", () => {
  async function promptAfterDropping(note: string): Promise<{ prompt: string; log: string[] }> {
    const t = await shownForm(flightWithIds());
    await t.draft([{ path: "/legs/1/meal", value: note }]);
    // The agent also changes a visible value, so the answer lists an acknowledged change.
    await t.app.render([data("/price/amount", "345,000"), data("/legs", [LEGS[0]])]);
    const row = t.row();
    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    expect(await t.submit(row.revision)).toMatchObject({ ok: true });
    // The action message carries the time of the press; everything else is compared as sent.
    const prompt = t.fake.sent[0]!.text.replace(/"timestamp":"[^"]*"/, '"timestamp":"<time>"');
    return { prompt, log: t.row().changeLog.entries.map((entry) => renderLogEntry(entry)) };
  }

  it("the prompt for a dropped long note is the text of a short one, and has no trace of the long one", async () => {
    const long = await promptAfterDropping(LONG);
    const short = await promptAfterDropping("vegetarian");
    expect(long.prompt).toBe(short.prompt);
    // The whole text, written down from the version before the full text existed.
    expect(long.prompt).toBe(
      [
        '[A2UI form submitted] Submitted form "flight" (book).',
        "",
        "The user submitted the answers below. The form already holds them: do not write the user's answers back into the form and do not re-render it to confirm them. Only if something you presented in the form (a price, an option, a fact) is no longer true, do not proceed; update that value in the form, explain why, and ask again.",
        "",
        'How to read the answers: [x] = included / yes, [ ] = excluded / no (a decision, not "undecided"). Text after a field label is the user\'s comment or change request for that item; (empty) = no comment. Lines starting with "| " under a label are the user\'s multi-line text, line by line, exactly as typed. Choices show the option labels; the JSON below holds the same answers with option ids.',
        "",
        "Answers:",
        "- 1. ICN - NRT",
        "    - Meal: (empty)",
        "- Seat: Window",
        "- Passenger name: (empty)",
        "- [ ] I accept the fare rules",
        "",
        "A2UI action message:",
        "```json",
        '{"version":"1.0","action":{"name":"book","surfaceId":"flight","sourceComponentId":"book","timestamp":"<time>","context":{"price":"345,000","seat":["window"],"name":""}}}',
        "```",
        "Changes you made to this form since it was first shown or last answered (the user acknowledged all of them before submitting; the answers above were given on the latest values). These lines are shortened display text, with whitespace collapsed and long text cut; they are for orientation only, the exact values are in the answers and JSON above:",
        "- Legs: 2 items → 1 item",
        "- Price: 320,000원 → 345,000원",
      ].join("\n"),
    );
    expect(long.prompt).not.toContain("First line of a long note");
    expect(long.prompt).not.toContain("last line");
    // The change log keeps the shortened quote of the note (80 characters, one line).
    const line = long.log.find((entry) => entry.includes("your edit"))!;
    expect(line).toBe("2. NRT - ICN › Meal: your edit (First line of a long note about the meal on the way back. Second paragraph, wit…) was removed with the field");
  });

  it("a dropped line of the change log is the same as before, with the short quote", async () => {
    const t = await shownForm(flightWithIds());
    await t.draft([{ path: "/legs/1/meal", value: LONG }]);
    await t.app.render([data("/legs", [LEGS[0]])]);
    const entry = t.row().changeLog.entries.find((candidate) => candidate.kind === "dropped")!;
    expect(Object.keys(entry).sort()).toEqual(["at", "from", "kind", "label", "revision", "to"]);
    expect(typeof entry.from).toBe("string");
    expect((entry.from as string).length).toBeLessThanOrEqual(80);
    expect(entry.from).toMatch(/^First line of a long note about the meal.*…$/);
    expect(entry.to).toBe("");
  });
});

/** A row that has just had a long note removed, as the server wrote it, with room to squeeze. */
async function rowWithDroppedNote(note = LONG): Promise<SurfaceRow> {
  const t = await shownForm(flightWithIds());
  await t.draft([{ path: "/legs/1/meal", value: note }]);
  await t.app.render([data("/legs", [LEGS[0]])]);
  return t.row();
}

describe("fitRowToBudget keeps the texts after the history and before what the user must look at", () => {
  const noLog = (row: SurfaceRow): SurfaceRow => ({ ...row, changeLog: { entries: [], omitted: 0 } });

  function withPending(row: SurfaceRow, count: number): SurfaceRow {
    const pending: SurfaceRow["pending"] = {};
    for (let i = 0; i < count; i += 1) pending[`v${i}@/#text`] = { label: `Value ${i}`, from: "y".repeat(100), fromHash: "h".repeat(32) };
    return { ...row, pending };
  }

  const bare = (row: SurfaceRow): SurfaceRow => ({ ...row, notices: withDroppedTextsCut(row.notices, 0) });

  it("old history goes first: the text is untouched while trimming the log is enough", async () => {
    const base = await rowWithDroppedNote();
    const entry = base.changeLog.entries[0]!;
    const fat: SurfaceRow = { ...base, changeLog: { entries: Array.from({ length: 30 }, () => ({ ...entry })), omitted: 0 } };
    const limit = rowBytes(noLog(base)) + 200;
    const fitted = fitRowToBudget(fat, limit);
    expect(rowBytes(fitted)).toBeLessThanOrEqual(limit);
    expect(droppedOf(fitted)[0]!.full).toBe(LONG);
    expect(fitted.changeLog.omitted).toBeGreaterThan(0);
  });

  it("a text is cut to its beginning before anything the user must look at is touched", async () => {
    const row = withPending(noLog(await rowWithDroppedNote(`${"w".repeat(3000)}\n${"v".repeat(900)}`)), 12);
    const lean = bare(row);
    // Room for everything but the cut text.
    const limit = rowBytes(lean) + 700;
    expect(rowBytes(row)).toBeGreaterThan(limit);
    const fitted = fitRowToBudget(row, limit);
    expect(rowBytes(fitted)).toBeLessThanOrEqual(limit);
    const notice = droppedOf(fitted)[0]!;
    expect(notice.full).toBe(`${"w".repeat(3000)}\n${"v".repeat(900)}`.slice(0, REDUCED_DROPPED_TEXT_CHARS));
    expect(notice.part).toBe(true);
    expect(renderNotice(notice)).toContain("Only the beginning of your text could be kept.");
    expect(renderNotice(notice)).toContain("Copy your text below");
    // Every changed value is still marked one by one, with its previous text as it was.
    expect(fitted.pending).toEqual(row.pending);
    expect(fitted.notices.some((candidate) => typeof candidate !== "string" && candidate.code === "collapsed")).toBe(false);
  });

  it("then the text is dropped and the short quote stays; the notice says only the beginning is shown", async () => {
    const row = withPending(noLog(await rowWithDroppedNote()), 12);
    const lean = bare(row);
    const limit = rowBytes(lean) + 20;
    const fitted = fitRowToBudget(row, limit);
    expect(rowBytes(fitted)).toBeLessThanOrEqual(limit);
    const notice = droppedOf(fitted)[0]!;
    expect(notice.full).toBeUndefined();
    expect(notice.part).toBe(true);
    expect(notice.mine).toBe(droppedOf(row)[0]!.mine);
    expect(copyableTextOf(notice)).toBeNull();
    const english = renderNotice(notice);
    expect(english).toContain("Only the beginning of your text could be kept.");
    expect(english).not.toContain("Copy your text below");
    expect(renderNotice(notice, korean)).toContain("입력한 내용의 앞부분만 남길 수 있었습니다.");
    expect(fitted.pending).toEqual(row.pending);
  });

  it("what is squeezed later keeps the cut: a collapse does not bring the text back", async () => {
    const row = withPending(noLog(await rowWithDroppedNote()), 300);
    const fitted = fitRowToBudget(row, 12_000);
    expect(rowBytes(fitted)).toBeLessThanOrEqual(12_000);
    expect(Object.keys(fitted.pending).length).toBeLessThan(300);
    expect(fitted.notices.some((candidate) => typeof candidate !== "string" && candidate.code === "collapsed")).toBe(true);
    const notice = droppedOf(fitted)[0]!;
    expect(notice.full).toBeUndefined();
    expect(notice.part).toBe(true);
  });

  it("no claim that text is missing when the short quote holds all of it", async () => {
    const row = noLog(await rowWithDroppedNote("vegetarian\nno nuts"));
    expect(droppedOf(row)[0]!.full).toBe("vegetarian\nno nuts");
    const fitted = fitRowToBudget(row, rowBytes(bare(row)) + 5);
    const notice = droppedOf(fitted)[0]!;
    expect(notice.full).toBeUndefined();
    expect(notice.part).toBeUndefined();
    expect(notice.mine).toBe("vegetarian no nuts");
    expect(renderNotice(notice)).not.toContain("beginning");
  });

  it("a row that fits is returned as it is, and notices of other kinds are never touched", async () => {
    const row = await rowWithDroppedNote();
    expect(fitRowToBudget(row)).toBe(row);
    const others: Notice[] = [{ code: "order", label: "Legs" }, "An English sentence of an old row.", { code: "dropped", reason: "no-input", label: "Name", mine: "Kim" }];
    expect(withDroppedTextsCut(others, 0)).toBe(others);
  });
});

describe("rows written before the full text existed", () => {
  const legacy = "Your edit of “2. NRT - ICN › Meal” (vegetarian) was removed because the agent removed that list item.";
  const codeOnly: Notice = { code: "dropped", reason: "unmatched", label: "Meal", mine: "vegetarian, no nuts, and a rather long explanation that was cut…" };

  function oldRow(): SurfaceRow {
    return surfaceRowSchema.parse(
      JSON.parse(
        JSON.stringify({
          type: "surface",
          surfaceId: "s",
          generation: 0,
          catalogId: BASIC_CATALOG_ID,
          sendDataModel: false,
          components: [],
          dataModel: {},
          revision: 2,
          status: "open",
          submittedAt: null,
          submittedAction: null,
          clientSeqs: {},
          updatedAt: "2026-01-01T00:00:00.000Z",
          notices: [legacy, codeOnly, { code: "dropped", reason: "no-input", label: "Name", mine: "Kim", full: "Kim\nHana", part: true }],
        }),
      ),
    );
  }

  it("still parse, with English sentences, codes without the text, and codes with it", () => {
    const row = oldRow();
    expect(row.notices).toHaveLength(3);
    expect(row.notices[0]).toBe(legacy);
  });

  it("are worded exactly as before, and carry nothing to copy", () => {
    const review = reviewInfoOf(withRowDefaults(oldRow()));
    const [sentence, bare, withText] = review.notices;
    expect(renderNotice(sentence!)).toBe(legacy);
    expect(copyableTextOf(sentence!)).toBeNull();
    expect(renderNotice(bare!)).toBe(
      "Your edit of “Meal” (vegetarian, no nuts, and a rather long explanation that was cut…) was removed: the agent changed the list and the item it belonged to cannot be told apart. Enter it again where it belongs.",
    );
    expect(copyableTextOf(bare!)).toBeNull();
    // A new notice reads as the same sentence plus the added clauses.
    expect(renderNotice(withText!)).toBe(
      "Your edit of “Name” (Kim) was removed because the agent removed its input field. Only the beginning of your text could be kept. Copy your text below before you acknowledge, which removes this notice.",
    );
    expect(copyableTextOf(withText!)).toBe("Kim\nHana");
    expect(renderNotice(bare!, korean)).not.toContain("복사하세요");
  });

  it("a notice from a newer version with odd fields is read without failing", () => {
    const odd = { code: "dropped", reason: "something-new", label: "X", mine: "y", full: 5, part: "yes" } as unknown as Notice;
    expect(copyableTextOf(odd)).toBeNull();
    expect(renderNotice(odd)).toBe("Your edit of “X” (y) was removed because the agent removed that field.");
    expect(copyableTextOf({ code: "dropped", reason: "no-input", label: "X", mine: "y", full: "" })).toBeNull();
  });
});

describe("how much of the text a device collapses", () => {
  it("counts line breaks and the width of the script, never fewer than one line", () => {
    expect(estimateQuoteLines("", 36)).toBe(1);
    expect(estimateQuoteLines("short", 36)).toBe(1);
    expect(estimateQuoteLines("a\nb\nc", 36)).toBe(3);
    expect(estimateQuoteLines("a\r\nb", 36)).toBe(2);
    expect(estimateQuoteLines("a".repeat(36), 36)).toBe(1);
    expect(estimateQuoteLines("a".repeat(37), 36)).toBe(2);
    // A Korean syllable is about twice as wide.
    expect(estimateQuoteLines("가".repeat(18), 36)).toBe(1);
    expect(estimateQuoteLines("가".repeat(19), 36)).toBe(2);
    // An emoji (a surrogate pair) is one character, not two.
    expect(estimateQuoteLines("😀".repeat(18), 36)).toBe(1);
  });

  it("collapses long text and leaves short text open", () => {
    expect(isLongQuote("a short note", true)).toBe(false);
    expect(isLongQuote("one\ntwo\nthree\nfour", true)).toBe(false);
    expect(isLongQuote("one\ntwo\nthree\nfour\nfive", false)).toBe(true);
    expect(QUOTE_COLLAPSED_LINES).toBe(4);
    expect(isLongQuote(LONG, true)).toBe(true);
    // The same text needs fewer lines in a wide window.
    expect(isLongQuote("a".repeat(150), true)).toBe(true);
    expect(isLongQuote("a".repeat(150), false)).toBe(false);
  });
});

describe("cutExact", () => {
  it("cuts without an ellipsis or trimming, and never inside a surrogate pair", () => {
    expect(cutExact("abc  ", 4)).toBe("abc ");
    expect(cutExact("abc", 10)).toBe("abc");
    expect(cutExact("ab😀cd", 3)).toBe("ab");
    expect(cutExact("ab😀cd", 4)).toBe("ab😀");
    expect(cutExact("abc", 0)).toBe("");
  });
});
