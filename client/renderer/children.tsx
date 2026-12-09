/** Renders a `ChildList`: a static id array, or a template repeated for each data item. */
import { Fragment, type ReactNode } from "react";
import { isChildTemplate } from "../../shared/a2ui/dynamic";
import type { FunctionScope } from "../../shared/functions/types";
import { MAX_RENDERED_NODES } from "../../shared/surface/limits";
import { instancesToDraw, renderPlan, templateInstances, templateList } from "../../shared/surface/walk";
import { TruncationNotice } from "../components/Placeholder";
import { useRenderContext } from "./context";
import { Node } from "./Node";
import { QuestionGap } from "./QuestionGap";
import { gapsBetween, questionGapKey, staticQuestionFlags, templateQuestionFlags } from "./question-gaps";

/**
 * Call once per render of the owning component (it reads the render context).
 * `ownerId` is the component whose `children` this is. A template list draws at most what
 * `renderPlan` allows (the limit shared with the server) and then a notice, never more.
 */
export function renderChildList(
  children: unknown,
  scope: FunctionScope,
  depth: number,
  options: {
    ownerId?: string;
    inFlexContainer?: boolean;
    /** A vertical container (Column, vertical List): draws a faint line between two adjacent `Question`s. */
    questionGaps?: boolean;
    wrap?: (node: ReactNode, key: string, id: string) => ReactNode;
  } = {},
): ReactNode[] {
  const context = useRenderContext();
  const wrap = options.wrap ?? ((node: ReactNode, key: string, _id: string) => <Fragment key={key}>{node}</Fragment>);
  /** The wrapped children with the lines between them; the lines are siblings with keys of their own. */
  const withGaps = (entries: { key: string; node: ReactNode }[], flags: boolean[]): ReactNode[] => {
    const gaps = gapsBetween(flags, options.questionGaps === true);
    return entries.flatMap((entry, index) => (gaps[index] ? [<QuestionGap key={questionGapKey(entry.key)} />, entry.node] : [entry.node]));
  };
  if (Array.isArray(children)) {
    const ids = children.filter((id): id is string => typeof id === "string");
    return withGaps(
      ids.map((id, index) => {
        const key = `${id}:${index}`;
        return { key, node: wrap(<Node id={id} scope={scope} depth={depth + 1} inFlexContainer={options.inFlexContainer} />, key, id) };
      }),
      staticQuestionFlags(ids, context.components, context.catalogId),
    );
  }
  if (isChildTemplate(children)) {
    const total = templateList(children, scope).length;
    const plan = renderPlan(context.components, scope.dataModel, context.functions);
    const shown = instancesToDraw(plan, options.ownerId ?? "", scope.scopePath, total);
    const instances = templateInstances(children, scope, shown);
    const nodes = withGaps(
      instances.map((instance) => ({
        key: instance.path,
        node: wrap(
          <Node id={children.componentId} scope={instance.scope} depth={depth + 1} inFlexContainer={options.inFlexContainer} />,
          instance.path,
          children.componentId,
        ),
      })),
      templateQuestionFlags(children.componentId, instances.length, context.components, context.catalogId),
    );
    if (shown < total) {
      nodes.push(<TruncationNotice key="a2ui-for-paseo-truncated" hidden={total - shown} limit={MAX_RENDERED_NODES} />);
    }
    return nodes;
  }
  return [];
}
