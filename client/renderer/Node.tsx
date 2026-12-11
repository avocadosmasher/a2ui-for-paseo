/**
 * Renders one component by id: looks up its renderer, applies accessibility and weight,
 * and draws what the user has to review around it (see `ReviewFrame`).
 *
 * Review works for every component type from here, with no code in the component files.
 * It relies on three conventions of the basic catalog that component renderers follow:
 * 1. children are drawn through `Node` / `renderChildList` with the scope they were given
 *    (list template items get their item scope), so a drawn component has the same key
 *    (`<id>@<scopePath>`) the server uses;
 * 2. an input writes the user's value to the paths its input properties are bound to
 *    (`value`; `start` and `end` of a DateRangeInput: `inputBindings`);
 * 3. a component with an `action.event` does not fire it while `locked` is true (`Node`
 *    sets `locked` for such a component while changes are waiting for review).
 */
import { Component as ReactComponent, useContext, type ReactNode } from "react";
import { View } from "react-native";
import { ACCESSIBILITY_KEY } from "../../shared/a2ui/spec";
import { inputBindings } from "../../shared/changes/display";
import { nodeKey } from "../../shared/changes/keys";
import { evaluateBoolean, evaluateString } from "../../shared/eval/evaluate";
import { displayErrors } from "../../shared/eval/probe";
import type { FunctionScope } from "../../shared/functions/types";
import { isJsonObject } from "../../shared/model/json";
import { MAX_COMPONENT_DEPTH } from "../../shared/surface/limits";
import { ExpressionErrorMark, Placeholder } from "../components/Placeholder";
import { rendererFor } from "../components/registry";
import type { A11y } from "../components/types";
import type { MessageKey } from "../message";
import type { ReviewInfo } from "../state/review";
import { ContentColorContext, RenderContext, ScreenReaderHiddenContext, useRenderContext } from "./context";
import { isFramed } from "./frame-policy";
import { ReviewFrame } from "./ReviewFrame";


class RenderErrorBoundary extends ReactComponent<{ type: string; children: ReactNode }, { error: string | null }> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  override render() {
    // The error text is the renderer's own; the placeholder words the rest in the app's language.
    if (this.state.error) return <Placeholder type={this.props.type} reason={{ why: "renderFailed", detail: this.state.error }} />;
    return this.props.children;
  }
}

/** Why a button that sends an answer is paused, as the key of the message that says so. */
function blockedHintOf(review: ReviewInfo): MessageKey {
  if (review.needsAcknowledge && review.conflictCount > 0) return "review.pausedBoth";
  if (review.conflictCount > 0) return "review.pausedConflicts";
  return "review.pausedChanges";
}

export interface NodeProps {
  id: string;
  scope: FunctionScope;
  depth: number;
  /** Set by Row/Column for children with `weight` (flex-grow). */
  inFlexContainer?: boolean;
}

export function Node({ id, scope, depth, inFlexContainer }: NodeProps) {
  const context = useRenderContext();
  // Text inside a button takes the button's colour; no change lines are drawn in there.
  const insideButton = useContext(ContentColorContext) !== null;
  const hiddenAbove = useContext(ScreenReaderHiddenContext);
  const def = context.components[id];
  // Missing references are skipped (spec: render the best tree possible).
  if (!def) return null;
  // The server refuses forms nested deeper than this (the spec's global limit); a stored row
  // that is deeper anyway, or a reference cycle, stops here with a visible note, not a blank.
  if (depth > MAX_COMPONENT_DEPTH) return <Placeholder type={def.component} reason={{ why: "tooDeep" }} />;
  const Renderer = rendererFor(def, context.catalogId);
  const accessibility = def[ACCESSIBILITY_KEY];
  const a11y: A11y = {};
  let hidden = false;
  let live: "polite" | "assertive" | null = null;
  if (isJsonObject(accessibility)) {
    if (accessibility.label !== undefined) a11y.label = evaluateString(accessibility.label, scope).value;
    if (accessibility.description !== undefined) a11y.hint = evaluateString(accessibility.description, scope).value;
    if (accessibility.hidden !== undefined) hidden = evaluateBoolean(accessibility.hidden, scope).value;
    if (accessibility.live === "polite" || accessibility.live === "assertive") live = accessibility.live;
  }
  const weight = typeof def.weight === "number" && inFlexContainer ? def.weight : null;
  // A binding or call that fails resolves to nothing; say so instead of drawing blank text.
  const failed = insideButton ? [] : displayErrors(def, scope);
  let content = (
    <RenderErrorBoundary type={def.component}>
      {Renderer ? <Renderer def={def} scope={scope} a11y={a11y} depth={depth} /> : <Placeholder type={def.component} />}
      {failed.length > 0 ? <ExpressionErrorMark messages={failed} /> : null}
    </RenderErrorBoundary>
  );

  const { review } = context;
  // Where the component writes the user's edits: each path is a draft and a conflict of its own.
  const bindings = inputBindings(def, scope.scopePath);
  const valuePath = bindings[0]?.path ?? null;
  const changes = review.required && !insideButton ? review.changesByNode.get(nodeKey(id, scope.scopePath)) : undefined;
  const conflicts = bindings.flatMap(({ prop, path }) => {
    const entry = review.conflicts[path];
    return entry ? [{ prop, path, entry }] : [];
  });
  // Answers are not sent while something waits for review (the server refuses them too).
  const paused = review.required && !context.locked && isJsonObject(def.action) && isJsonObject(def.action.event);
  if (paused) content = <RenderContext.Provider value={{ ...context, locked: true }}>{content}</RenderContext.Provider>;
  // An input, and a container with tracked text of its own, is always framed (an empty frame
  // draws nothing): if the frame appeared only with a change, React would remount it and
  // everything inside, and the user would lose focus mid-typing (`frame-policy.ts`).
  if (isFramed(def.component, valuePath, changes !== undefined, paused)) {
    content = (
      <ReviewFrame
        def={def}
        scope={scope}
        changes={changes}
        conflicts={conflicts}
        severalInputs={bindings.length > 1}
        blockedHint={paused ? context.t(blockedHintOf(review)) : null}
      >
        {content}
      </ReviewFrame>
    );
  }

  if (weight === null && !hidden && live === null) return content;
  return (
    <View
      style={weight !== null ? { flexGrow: weight, flexShrink: 1, flexBasis: 0, minWidth: 0 } : undefined}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      // `@accessibility.live`: screen readers announce changes inside (Android live region,
      // aria-live on the web; iOS has no live regions).
      accessibilityLiveRegion={live ?? undefined}
      aria-live={live ?? undefined}
    >
      {/* A conflict's choices drawn in a hidden part cannot be reached with a screen reader;
          the panel under the form keeps them then (`ScreenReaderHiddenContext`). */}
      <ScreenReaderHiddenContext.Provider value={hidden || hiddenAbove}>{content}</ScreenReaderHiddenContext.Provider>
    </View>
  );
}
