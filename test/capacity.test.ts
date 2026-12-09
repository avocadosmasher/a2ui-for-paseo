/**
 * "This form is almost full": the server measures the form itself on every write and stores
 * the size from 80 % of the row limit; devices show one notice from that number.
 */
import { describe, expect, it } from "vitest";
import { capacityNotice } from "../client/state/capacity";
import { saveDraft } from "../server/surfaces/drafts";
import { fitRecord, fromRow, toRow } from "../server/surfaces/record";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { FORM_BYTES_FIELD_BYTES, FORM_NOTICE_BYTES, FORM_NOTICE_RATIO, fitRowToBudget, formBytesOf, formBytesToStore, rowBytes } from "../shared/changes/budget";
import { jsonByteLength } from "../shared/model/json";
import type { DraftOp } from "../shared/protocol/rpc";
import { MAX_ROW_BYTES, surfaceRowSchema, type SurfaceRow } from "../shared/protocol/timeline";
import { msg, say } from "../client/message";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";
import { inEnglish, ko } from "./helpers/translate";

const SURFACE = "notes";

const form = [
  {
    version: "1.0",
    createSurface: {
      surfaceId: SURFACE,
      catalogId: BASIC_CATALOG_ID,
      components: [
        { id: "root", component: "Column", children: ["title", "list", "send"] },
        { id: "title", component: "Text", text: "Review" },
        { id: "list", component: "List", children: { componentId: "item", path: "/items" } },
        { id: "item", component: "Column", children: ["name", "note"] },
        { id: "name", component: "Text", text: { "@path": "name" } },
        { id: "note", component: "TextField", label: "Note", variant: "longText", value: { "@path": "note" } },
        { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit", context: { items: { "@path": "/items" } } } } },
        { id: "send_text", component: "Text", text: "Submit" },
      ],
      dataModel: { items: [{ id: "a", name: "Dark mode", note: "" }, { id: "b", name: "CSV export", note: "" }] },
    },
  },
];

async function shown() {
  const fake = fakePaseo();
  const app = fake.connect();
  expect((await app.render(form)).isError).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  return {
    fake,
    app,
    draft: (ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: SURFACE, clientId: "phone", seq: (seq += 1), ops }),
    row: () => fake.surface(SURFACE),
    stored: () => fake.rows.map((row) => row.data as { type?: string }).filter((data) => data.type === "surface").pop()!,
  };
}

/** Korean text: three bytes per character in a row. */
const korean = (characters: number) => "가".repeat(characters);

function baseRow(overrides: Partial<SurfaceRow> = {}): SurfaceRow {
  return surfaceRowSchema.parse({
    type: "surface",
    surfaceId: "s",
    generation: 0,
    catalogId: null,
    sendDataModel: false,
    components: [],
    dataModel: {},
    revision: 1,
    status: "open",
    submittedAt: null,
    submittedAction: null,
    clientSeqs: {},
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  });
}

describe("size of the form itself", () => {
  it("counts the form and the user's text, not the bookkeeping that can be trimmed", () => {
    const entries = Array.from({ length: 30 }, (_, index) => ({
      kind: "value" as const,
      label: `Field ${index}`,
      from: "x".repeat(80),
      to: "y".repeat(80),
      revision: index,
      at: "2026-01-01T00:00:00.000Z",
    }));
    const plain = baseRow({ dataModel: { note: korean(1000) } });
    const withLog = baseRow({
      dataModel: { note: korean(1000) },
      changeLog: { entries, omitted: 0 },
      lastSubmission: { at: "2026-01-01T00:00:00.000Z", action: "submit", revision: 1, generation: 0, answers: Array.from({ length: 40 }, () => "z".repeat(160)), omitted: 0 },
    });
    expect(rowBytes(withLog)).toBeGreaterThan(rowBytes(plain) + 10_000);
    // The same form: the log and the kept answers would be trimmed before any edit is refused.
    expect(formBytesOf(withLog)).toBeLessThan(rowBytes(plain) + 200);
    expect(formBytesOf(plain)).toBe(rowBytes(plain));
    // What is measured is exactly what the trimming of `fitRowToBudget` leaves.
    expect(formBytesOf(withLog)).toBe(rowBytes(fitRowToBudget(withLog, 0)));
    // The field itself is not part of the measure, so the number is stable from write to write.
    expect(formBytesOf({ ...withLog, formBytes: 50_000 })).toBe(formBytesOf(withLog));
  });

  it("is stored only from 80 % of the row limit", () => {
    expect(FORM_NOTICE_RATIO).toBe(0.8);
    expect(FORM_NOTICE_BYTES).toBe(Math.floor(MAX_ROW_BYTES * 0.8));
    expect(formBytesToStore(baseRow())).toBeUndefined();
    const below = baseRow({ dataModel: { note: korean(16_000) } });
    expect(rowBytes(below)).toBeLessThan(FORM_NOTICE_BYTES);
    expect(formBytesToStore(below)).toBeUndefined();
    const above = baseRow({ dataModel: { note: korean(16_500) } });
    expect(formBytesToStore(above)).toBe(rowBytes(above));
    expect(formBytesToStore(above)!).toBeGreaterThanOrEqual(FORM_NOTICE_BYTES);
    // A row that is large only because of its history is not "almost full".
    const history = baseRow({
      dataModel: { note: korean(14_000) },
      lastSubmission: { at: "2026-01-01T00:00:00.000Z", action: "submit", revision: 1, generation: 0, answers: Array.from({ length: 40 }, () => "z".repeat(160)), omitted: 0 },
    });
    expect(rowBytes(history)).toBeGreaterThan(FORM_NOTICE_BYTES - 512);
    expect(formBytesToStore(history)).toBeUndefined();
  });

  it("the stored field has the size the fit reserves for it", () => {
    const row = baseRow({ dataModel: { note: korean(16_500) } });
    const formBytes = formBytesToStore(row)!;
    expect(rowBytes({ ...row, formBytes }) - rowBytes(row)).toBe(FORM_BYTES_FIELD_BYTES);
    expect(rowBytes({ ...row, formBytes: MAX_ROW_BYTES }) - rowBytes(row)).toBe(FORM_BYTES_FIELD_BYTES);
  });
});

describe("the row tells devices when the form is almost full", () => {
  it("appears when the user's notes pass 80 %, updates, and goes away when they are shortened", async () => {
    const t = await shown();
    expect(t.row().formBytes).toBeUndefined();
    expect("formBytes" in t.stored()).toBe(false);

    expect(await t.draft([{ path: "/items/0/note", value: korean(8_000), base: { value: "" } }])).toMatchObject({ ok: true });
    expect(t.row().formBytes).toBeUndefined();

    expect(await t.draft([{ path: "/items/1/note", value: korean(8_500), base: { value: "" } }])).toMatchObject({ ok: true });
    const first = t.row().formBytes!;
    expect(first).toBeGreaterThanOrEqual(FORM_NOTICE_BYTES);
    expect(first).toBeLessThanOrEqual(MAX_ROW_BYTES);
    // The number is the server's own measure of the row that is stored.
    const { formBytes: _field, ...rest } = t.row();
    expect(first).toBe(formBytesOf(rest));
    expect(inEnglish(capacityNotice(first))).toMatch(/^This form is almost full \(8\d%\); long notes may not be saved\.$/);

    expect(await t.draft([{ path: "/items/1/note", value: korean(9_500) }])).toMatchObject({ ok: true });
    expect(t.row().formBytes!).toBeGreaterThan(first + 2_900);

    expect(await t.draft([{ path: "/items/1/note", value: "short" }])).toMatchObject({ ok: true });
    expect(t.row().formBytes).toBeUndefined();
    expect("formBytes" in t.stored()).toBe(false);
  });

  it("is there before a note is refused, and a refused note changes nothing", async () => {
    const t = await shown();
    expect(await t.draft([{ path: "/items/0/note", value: korean(19_000), base: { value: "" } }])).toMatchObject({ ok: true });
    const before = t.row();
    expect(capacityNotice(before.formBytes)).not.toBeNull();
    expect(jsonByteLength(t.stored())).toBeLessThanOrEqual(MAX_ROW_BYTES);

    const refused = await t.draft([{ path: "/items/1/note", value: korean(2_000), base: { value: "" } }]);
    expect(refused).toMatchObject({ ok: false, code: "too_large" });
    expect(t.row()).toEqual(before);
  });

  it("is written by an agent update too, and survives a restart", async () => {
    const t = await shown();
    const update = await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/items/0/name", value: korean(17_000) } }]);
    expect(update.isError).toBeFalsy();
    const formBytes = t.row().formBytes!;
    expect(formBytes).toBeGreaterThanOrEqual(FORM_NOTICE_BYTES);

    const restarted = t.fake.connect();
    await restarted.endTurn();
    expect(t.fake.surface(SURFACE).formBytes).toBeGreaterThanOrEqual(FORM_NOTICE_BYTES);
    expect(fromRow(AGENT_ID, t.fake.surface(SURFACE)).formBytes).toBe(t.fake.surface(SURFACE).formBytes);
  });

  it("never lets the size field push a row over the limit", () => {
    // A form a few bytes under the limit, with a log that can be trimmed to make room.
    const entry = { kind: "value" as const, label: "L", from: "a", to: "b", revision: 1, at: "2026-01-01T00:00:00.000Z" };
    const filler = (characters: number) => baseRow({ dataModel: { note: "x".repeat(characters) }, changeLog: { entries: [entry, entry], omitted: 0 } });
    const overhead = rowBytes(filler(0));
    for (let spare = 0; spare <= FORM_BYTES_FIELD_BYTES + 2; spare += 1) {
      const row = filler(MAX_ROW_BYTES - overhead - spare);
      expect(rowBytes(row)).toBe(MAX_ROW_BYTES - spare);
      const fitted = fitRecord(fromRow(AGENT_ID, row));
      const written = toRow(fitted);
      expect(rowBytes(written), `spare ${spare}`).toBeLessThanOrEqual(MAX_ROW_BYTES);
      expect(written.formBytes, `spare ${spare}`).toBeGreaterThanOrEqual(FORM_NOTICE_BYTES);
    }
  });
});

describe("capacity notice on the device", () => {
  it("shows from the threshold, with the share of the limit that is used", () => {
    expect(capacityNotice(FORM_NOTICE_BYTES - 1)).toBeNull();
    // A message with the share as its value; the form words it in the app's language.
    expect(capacityNotice(FORM_NOTICE_BYTES)).toEqual(msg("form.almostFull", { percent: 80 }));
    expect(inEnglish(capacityNotice(FORM_NOTICE_BYTES))).toBe("This form is almost full (80%); long notes may not be saved.");
    expect(inEnglish(capacityNotice(Math.ceil(MAX_ROW_BYTES * 0.931)))).toBe("This form is almost full (93%); long notes may not be saved.");
    expect(inEnglish(capacityNotice(MAX_ROW_BYTES))).toBe("This form is almost full (100%); long notes may not be saved.");
    expect(inEnglish(capacityNotice(MAX_ROW_BYTES * 2))).toBe("This form is almost full (100%); long notes may not be saved.");
    expect(say(ko, capacityNotice(FORM_NOTICE_BYTES)!)).toBe("양식이 거의 찼습니다(80%). 긴 메모는 저장되지 않을 수 있습니다.");
  });

  it("shows nothing for rows without the field", () => {
    expect(capacityNotice(undefined)).toBeNull();
    expect(capacityNotice(null)).toBeNull();
    expect(capacityNotice(Number.NaN)).toBeNull();
    expect(capacityNotice(0)).toBeNull();
    // Rows written before the field existed still parse, and parse without it.
    const old = baseRow();
    expect("formBytes" in old).toBe(false);
    expect(capacityNotice(old.formBytes)).toBeNull();
    expect(surfaceRowSchema.parse({ ...old, formBytes: 50_000 }).formBytes).toBe(50_000);
  });
});
