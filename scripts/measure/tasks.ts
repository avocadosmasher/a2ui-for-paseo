/**
 * Neutral decision tasks for the prompt-format measurement (`npm run measure`).
 * Each turn is one generation; turns of one session run in order in the same model
 * conversation, so the update task refers to the form of turn "a".
 */
import type { SurfaceState } from "../../shared/surface/state";

export interface Turn {
  id: string;
  /** What the model is asked to do. */
  task: string;
  /** True when the turn must change the form of an earlier turn instead of creating one. */
  update?: boolean;
  /** Task-specific check on the resulting surface (beyond "valid"). */
  check(state: SurfaceState, summary: string[]): string[];
}

const checkboxLines = (summary: string[]) => summary.filter((line) => /- \[[ x]\] /.test(line));
const tickedLines = (summary: string[]) => summary.filter((line) => /- \[x\] /.test(line));

function componentsOf(state: SurfaceState, type: string) {
  return Object.values(state.components).filter((component) => component.component === type);
}

function featureRows(state: SurfaceState): Record<string, unknown>[] {
  const lists = Object.values(state.dataModel as Record<string, unknown>).filter(Array.isArray) as Record<string, unknown>[][];
  return lists.sort((a, b) => b.length - a.length)[0] ?? [];
}

function fieldOf(row: Record<string, unknown>, type: "string" | "boolean", skip?: string): unknown {
  return Object.entries(row).find(([key, value]) => typeof value === type && key !== skip)?.[1];
}

export const TURNS: Turn[] = [
  {
    id: "a",
    task:
      "Ask the user which of these five features to include in the next release: Dark mode, CSV export, SSO login, Offline mode, Push notifications. Let them add a memo for each feature, and let them choose the release timing (this sprint, next sprint or later). Dark mode and CSV export are your recommendation, so tick those two in advance.",
    check(state, summary) {
      const problems: string[] = [];
      if (checkboxLines(summary).length !== 5) problems.push(`expected 5 include checkboxes, found ${checkboxLines(summary).length}`);
      if (tickedLines(summary).length !== 2) problems.push(`expected 2 pre-ticked, found ${tickedLines(summary).length}`);
      if (componentsOf(state, "TextField").length < 1) problems.push("no memo TextField");
      const pickers = componentsOf(state, "ChoicePicker");
      if (!pickers.some((picker) => Array.isArray(picker.options) && picker.options.length === 3)) problems.push("no release ChoicePicker with 3 options");
      return problems;
    },
  },
  {
    id: "b",
    update: true,
    task:
      'The user has not answered yet, and your previous call succeeded exactly as you wrote it. You just learned that SSO login cannot ship before next quarter. Update the form that is already shown: make sure SSO login is not ticked, set its memo to "Blocked until next quarter", and add a sixth feature "Audit log" (not ticked, empty memo). Do not show a second form.',
    check(state, summary) {
      const problems: string[] = [];
      const rows = featureRows(state);
      if (rows.length !== 6) problems.push(`expected 6 features in the data model, found ${rows.length}`);
      const sso = rows.find((row) => Object.values(row).includes("SSO login"));
      if (!sso) problems.push("SSO login row missing");
      else {
        if (fieldOf(sso, "boolean") !== false) problems.push("SSO login is still ticked");
        if (!Object.values(sso).includes("Blocked until next quarter")) problems.push("SSO login memo not set");
      }
      const audit = rows.find((row) => Object.values(row).includes("Audit log"));
      if (!audit) problems.push("Audit log row missing");
      else if (fieldOf(audit, "boolean") !== false) problems.push("Audit log should not be ticked");
      if (tickedLines(summary).length !== 2) problems.push(`expected 2 ticked after the update, found ${tickedLines(summary).length}`);
      return problems;
    },
  },
  {
    id: "c",
    task:
      "Three dependency upgrades are pending: React 19, Node 22 and ESLint 9. For each one the user must choose exactly one of: upgrade now, defer, skip; and may add a note. Also ask whether to run the full regression suite before merging (yes or no). The submit button must stay disabled until the user has chosen a rollout window (weekday or weekend).",
    check(state) {
      const problems: string[] = [];
      const pickers = componentsOf(state, "ChoicePicker");
      if (!pickers.some((picker) => Array.isArray(picker.options) && picker.options.length === 3)) problems.push("no per-upgrade ChoicePicker with 3 options");
      if (!pickers.some((picker) => Array.isArray(picker.options) && picker.options.length === 2)) problems.push("no rollout window ChoicePicker with 2 options");
      const rows = featureRows(state);
      const perItem = rows.length === 3 || pickers.filter((picker) => Array.isArray(picker.options) && picker.options.length === 3).length === 3;
      if (!perItem) problems.push("the three upgrades are not individually answerable");
      const button = componentsOf(state, "Button")[0];
      if (!button || !Array.isArray(button["@checks"]) || button["@checks"].length === 0) problems.push("submit Button has no @checks");
      return problems;
    },
  },
  {
    id: "d",
    task:
      "You need a decision on a database migration. Show a one-sentence explanation at the top, then let the user pick one strategy (blue-green, rolling or big-bang), pick any of four mitigations (backup first, feature flag, read-only window, staged rollout) and write optional concerns.",
    check(state) {
      const problems: string[] = [];
      const pickers = componentsOf(state, "ChoicePicker");
      if (!pickers.some((picker) => picker.variant === "mutuallyExclusive" && Array.isArray(picker.options) && picker.options.length === 3)) problems.push("no single-choice strategy picker with 3 options");
      const multi = pickers.some((picker) => picker.variant !== "mutuallyExclusive" && Array.isArray(picker.options) && picker.options.length === 4);
      if (!multi && componentsOf(state, "CheckBox").length < 4) problems.push("no multi-select for the 4 mitigations");
      if (componentsOf(state, "TextField").length < 1) problems.push("no concerns TextField");
      return problems;
    },
  },
];

/** Turns actually run (kept small to bound model cost); `d` is available for a wider run. */
export const DEFAULT_TURN_IDS = ["a", "b", "c"];

/**
 * Comprehension case: a submitted decision review with known answers. The questions probe
 * the interpretation rules (unchecked = excluded, memo = change request, empty = no comment).
 */
export const COMPREHENSION = {
  edits: [
    { path: "/features/1/include", value: true },
    { path: "/features/1/memo", value: "Only UTF-8, no Excel format" },
    { path: "/features/2/include", value: false },
    { path: "/features/3/memo", value: "Revisit after the sync rewrite" },
    { path: "/release", value: ["next"] },
    { path: "/notes", value: "Keep the scope small" },
  ],
  question:
    'Below is a message you received after showing a form. Answer with one JSON object in a fenced block and nothing else: {"included": [feature names the user wants], "excluded": [feature names the user does not want], "undecided": [feature names the user left undecided], "change_requests": {feature name: the user\'s comment, only for features with a comment}, "release": "the chosen release timing as shown to the user", "overall_note": "the user\'s general note"}.',
  expected: {
    included: ["Dark mode", "CSV export"],
    excluded: ["SSO login", "Offline mode"],
    undecided: [],
    change_requests: { "CSV export": "Only UTF-8, no Excel format", "Offline mode": "Revisit after the sync rewrite" },
    release: "Next sprint",
    overall_note: "Keep the scope small",
  },
};
