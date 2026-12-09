/**
 * Review: A2UI Express input across the whole basic catalog (the project's tests cover the
 * form subset), the update-in-place forms, and where errors are reported.
 */
import { describe, expect, it } from "vitest";
import { compileExpress } from "../../server/formats/express";
import { BASIC_COMPONENTS, BASIC_FUNCTIONS } from "../../shared/a2ui/spec";
import { validateBatch } from "../../server/validation/validate";
import { AGENT_ID, fakePaseo } from "../helpers/fake-paseo";

const ALL = `surface("all")
$/n = 5
$/d = "2026-01-16"
$/t = ""
$/b = false
$/c = []
$/items = [{name: "a"}, {name: "b"}]
root = Column([txt, img, ico, ico2, vid, aud, row, lst, card, tabs, modal, div, btn, btn2, cb, tf, dt, cp, sl, fn], "center", "start")
txt = Text("hello", "caption")
img = Image("https://example.com/a.png", "desc", "cover", "avatar")
ico = Icon("check")
ico2 = Icon({svgPath: "M0 0L10 10"})
vid = Video("https://example.com/v.mp4", "https://example.com/p.png")
aud = AudioPlayer("https://example.com/a.mp3", "A song")
row = Row([Text("a"), Text("b")], "spaceBetween", "center")
lst = List(_template($/items, item), "horizontal", "center")
item = Text(formatString("%{@index(offset: 1)}. %{name}"))
card = Card(Text("in card"))
tabs = Tabs([{title: "One", child: tab1}, {title: "Two", child: tab2}])
tab1 = Text("tab one")
tab2 = Text("tab two")
modal = Modal(Button(Text("open"), _, Event("noop")), Text("modal content"))
div = Divider("vertical")
btn = Button(Text("Go"), "primary", Event("go", {n: $/n, lit: "x"}, userMessage=formatString("n=%{/n}")), ?and([required($/t), not($/b)], "need t and not b"), ?or([required($/t), required($/c)], "one of"))
btn2 = Button(Text("Open"), "borderless", openUrl("https://example.com"))
cb = CheckBox("Check", $/b)
tf = TextField("Text", $/t, "ph", "number", ?regex("^[0-9]+$", "digits"), ?length(1, 5, "1-5"), ?numeric(0, 10, "0-10"), ?email("mail"))
dt = DateTimeInput($/d, true, true, "2026-01-01", "2026-12-31", "When")
cp = ChoicePicker("Pick", "multipleSelection", [{label: "A", value: "a"}, {label: "B", value: "b"}], $/c, "chips", true)
sl = Slider("Level", 0, 10, $/n, 5, weight=2)
fn = Column([Text(formatNumber($/n, 1, false)), Text(formatCurrency($/n, "KRW")), Text(formatDate($/d, "yyyy-MM-dd")), Text(pluralize($/n, _, "one", _, _, _, "other"))])
`.replace(/%{/g, "$" + "{");

describe("Express: whole catalog (checked, no finding)", () => {
  it("compiles every component and function of the basic catalog to messages that validate", async () => {
    const outcome = await compileExpress(ALL);
    expect(outcome.ok, JSON.stringify(outcome)).toBe(true);
    if (!outcome.ok) return;
    expect(validateBatch(outcome.messages, {}, "/compiled").issues).toEqual([]);
    const text = JSON.stringify(outcome.messages);
    for (const component of BASIC_COMPONENTS) expect(text, component).toContain(`"component":"${component}"`);
    for (const fn of [...BASIC_FUNCTIONS, "@index"]) expect(text, fn).toMatch(new RegExp(`"@call":"${fn}"|${fn}\\(`));
    // Check arguments land on the right parameters.
    expect(text).toContain('{"@call":"length","args":{"value":{"@path":"/t"},"min":1,"max":5}}');
  });

  it("update forms: no root -> updateComponents + updateDataModel (null deletes); update=true replaces root", async () => {
    const partial = await compileExpress('surface("all")\ntxt = Text("changed")\n$/n = 6\n$/t = null\n');
    expect(partial).toMatchObject({
      ok: true,
      messages: [
        { updateComponents: { surfaceId: "all", components: [{ id: "txt", text: "changed" }] } },
        { updateDataModel: { surfaceId: "all", path: "/n", value: 6 } },
        { updateDataModel: { surfaceId: "all", path: "/t", value: null } },
      ],
    });
    const full = await compileExpress('surface("all", update=true)\nroot = Column([txt])\ntxt = Text("only")\n');
    expect(full).toMatchObject({ ok: true, messages: [{ updateComponents: { surfaceId: "all" } }] });
  });

  it("an Express update goes through the same change tracking as a JSON update", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    expect((await app.renderExpress(ALL)).isError).toBeFalsy();
    await app.endTurn();
    expect((await app.renderExpress('surface("all")\n$/n = 6\n')).isError).toBeFalsy();
    expect(Object.keys(fake.surface("all").pending).length).toBeGreaterThan(0);
    expect(AGENT_ID).toBeTruthy();
  });
});

describe("Express: error reporting", () => {
  it("points at the statement that has the error, not at the first line that mentions the variable", async () => {
    const outcome = await compileExpress('surface("s")\nroot = Column([memo])\nmemo = TextField("T", $/t, "ph", "longText", 1, "one too many")\n');
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    // Wanted: line 3 (the TextField). Actual: "/express line 2 ... - in: root = Column([memo])".
    expect(outcome.issues[0]!.path).toMatch(/line 3/);
  });
});
