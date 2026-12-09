/** Basic catalog `Modal`: a modal entry point. Only the `trigger` is drawn in the form; tapping
 * it opens Paseo's modal (a bottom sheet on phones) with the `content` inside.
 *
 * The trigger is usually a Button whose own action must not run, so a transparent layer on top
 * of it takes the tap and the trigger underneath is hidden from assistive technology. */
import { Modal as PluginModal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { evaluateString } from "../../shared/eval/evaluate";
import { InsidePressableContext, QuestionTitleContext, RenderContext, useRenderContext } from "../renderer/context";
import { Node } from "../renderer/Node";
import { PreviewStyleContext } from "../renderer/preview-style";
import type { ComponentProps } from "./types";

/** Visible words of the trigger (a Button's Text child), used to name the dialog. */
function triggerLabel(def: ComponentProps["def"], scope: ComponentProps["scope"], components: ReturnType<typeof useRenderContext>["components"]): string {
  const trigger = typeof def.trigger === "string" ? components[def.trigger] : undefined;
  const child = trigger && typeof trigger.child === "string" ? components[trigger.child] : trigger;
  if (child && child.component === "Text") return evaluateString(child.text, scope).value.replace(/[*_`#>]/g, "").trim();
  if (child && typeof child.label !== "undefined") return evaluateString(child.label, scope).value.trim();
  return "";
}

export function ModalComponent({ def, scope, depth, a11y }: ComponentProps) {
  const context = useRenderContext();
  const [open, setOpen] = useState(false);
  const { t } = context;
  const label = a11y.label ?? (triggerLabel(def, scope, context.components) || t("modal.open"));

  return (
    <>
      <View>
        {typeof def.trigger === "string" ? (
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {/* The trigger is pressed, not read: its text is not selectable. */}
            <InsidePressableContext.Provider value={true}>
              <Node id={def.trigger} scope={scope} depth={depth + 1} />
            </InsidePressableContext.Provider>
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={a11y.hint ?? t("modal.hint")}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(true)}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />
      </View>
      <PluginModal title={triggerLabel(def, scope, context.components) || t("modal.title")} open={open} onOpenChange={setOpen}>
        <PluginModal.Content>
          {/* The host may draw the modal outside this React subtree; hand the form context over explicitly. */}
          <RenderContext.Provider value={context}>
            {/* The sheet is read on its own: its text is selectable, and a Question around the
                Modal is not on screen there, so labels that repeat its title are drawn. */}
            <InsidePressableContext.Provider value={false}>
              <QuestionTitleContext.Provider value={null}>
                {/* Nor is the sheet inside the box of a StylePreview around the Modal. */}
                <PreviewStyleContext.Provider value={null}>
                  {typeof def.content === "string" && open ? <Node id={def.content} scope={scope} depth={depth + 1} /> : null}
                </PreviewStyleContext.Provider>
              </QuestionTitleContext.Provider>
            </InsidePressableContext.Provider>
          </RenderContext.Provider>
        </PluginModal.Content>
      </PluginModal>
    </>
  );
}
