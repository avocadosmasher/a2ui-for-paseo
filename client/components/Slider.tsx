/** Basic catalog `Slider`, built from primitives (no slider package can be imported).
 *
 * - Dragging claims the gesture only when the finger moves mostly sideways, so the chat can
 *   still be scrolled by touching a slider; a plain tap on the rail sets the value.
 * - Two-way binding while dragging (A2UI v1.0: the renderer "immediately updates the value at
 *   the bound path"): every change of the snapped value is written to the bound path at once,
 *   so a component bound to the same path follows the drag. Moves inside one step write
 *   nothing (`dragTo`). These writes are `transient`: the outbox draws them but keeps the drag
 *   as one entry and starts no save; the release writes the last value as a normal edit
 *   (`endDrag`), which saves it. So a drag is still one edit in the draft, one request and at
 *   most one conflict, against the value the form showed before the drag.
 * - The thumb and the number follow the finger from local state while dragging, so an agent
 *   update that arrives mid-drag cannot move them; the user's value stays on top of it.
 * - The - / + buttons (44 pt) are the reliable way to adjust it; screen readers get
 *   increment/decrement actions.
 * - The pointer position is `pageX` minus the rail's measured page offset (`pointerX`): on the
 *   web a press event has no `locationX`, and a responder event's is relative to the element
 *   under the pointer (the thumb). Only finite numbers are ever written. */
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import { evaluate, evaluateString } from "../../shared/eval/evaluate";
import { toNumber } from "../../shared/eval/coerce";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, MIN_TOUCH, leafMargin } from "../renderer/styles";
import {
  displayValue,
  dragTo,
  endDrag,
  nudge,
  pointerX,
  ratioOf,
  sliderReadout,
  snap,
  startDrag,
  valueAt,
  type SliderDrag,
  type SliderRange,
} from "./slider-math";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";

const THUMB = 24;
const INSET = THUMB / 2 + 4;

function number(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : toNumber(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function SliderComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths } = useRenderContext();
  const label = def.label !== undefined ? evaluateString(def.label, scope).value : "";
  const shownName = useShownLabel(label);
  const name = useInputName(label);
  const selectable = useSelectableText();
  const path = boundPath(def.value, scope);
  const failures = useFailingChecks(def, scope);
  const min = number(def.min, 0);
  const max = number(def.max, min + 100);
  const steps = typeof def.steps === "number" && def.steps >= 1 ? Math.floor(def.steps) : undefined;
  const range: SliderRange = { min, max, steps };
  const valid = max > min;
  // What is displayed is what is sent: the model's own value, not a snapped copy of it.
  const stored = sliderReadout(safeEvaluate(def.value, scope), range);
  const current = stored.value;
  const enabled = !locked && path !== null && valid;

  const [dragValue, setDragValue] = useState<number | null>(null);
  // While dragging, the value under the finger (already written to the model as a transient edit).
  const shown = dragValue ?? current ?? min;
  const shownText = dragValue !== null ? String(dragValue) : stored.text;

  // Gesture handlers must see fresh values; keep them in a ref the (stable) responder reads.
  const live = useRef({
    range,
    width: 0,
    left: null as number | null,
    enabled,
    path,
    current,
    commit: (_value: number) => {},
    write: (_value: number, _transient: boolean) => {},
  });
  const rail = useRef<View>(null);
  /** Measures the rail's page offset and width, then calls `then` (at once where measuring is not possible). */
  const measureRail = (then?: () => void) => {
    const view = rail.current;
    if (!view || typeof view.measure !== "function") {
      then?.();
      return;
    }
    view.measure((_x, _y, width, _height, pageX) => {
      if (Number.isFinite(pageX)) live.current.left = pageX;
      if (Number.isFinite(width) && width > 0) live.current.width = width;
      then?.();
    });
  };
  live.current.range = range;
  live.current.enabled = enabled;
  live.current.path = path;
  live.current.current = current;
  /** A tap, a button, a screen reader action: one edit, skipped when it changes nothing. */
  live.current.commit = (value: number) => {
    if (!Number.isFinite(value)) return;
    if (live.current.path && value !== current) setValue(live.current.path, value);
  };
  /** A drag: `transient` for a value passed on the way, a normal edit for the one it ends on. */
  live.current.write = (value: number, transient: boolean) => {
    if (!Number.isFinite(value) || !live.current.path) return;
    setValue(live.current.path, value, transient ? { transient: true } : undefined);
  };
  const dragging = useRef<{ startX: number; last: number | null; drag: SliderDrag } | null>(null);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          live.current.enabled && Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          live.current.enabled && Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event, gesture) => {
          // The responder starts after a few pixels of movement; back up to where the finger went down.
          const point = { pageX: event.nativeEvent.pageX, locationX: event.nativeEvent.locationX };
          const start = () => {
            const x = pointerX(point, live.current.left);
            return x === null ? null : x - gesture.dx;
          };
          const startX = start();
          dragging.current =
            startX === null
              ? null
              : { startX, last: valueAt(startX, live.current.width, INSET, live.current.range), drag: startDrag(live.current.current) };
          // The rail may have moved since it was last measured (a side panel opened): measure again.
          measureRail(() => {
            const state = dragging.current;
            const again = start();
            if (state && again !== null) state.startX = again;
          });
        },
        onPanResponderMove: (_event, gesture) => {
          const state = dragging.current;
          if (!state) return;
          const next = valueAt(state.startX + gesture.dx, live.current.width, INSET, live.current.range);
          if (next === null) return;
          state.last = next;
          setDragValue(next);
          // Only a change of the snapped value is written, not every pixel.
          const write = live.current.enabled ? dragTo(state.drag, next) : null;
          if (write !== null) live.current.write(write, true);
        },
        onPanResponderRelease: () => finish(),
        onPanResponderTerminate: () => finish(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  function finish() {
    const state = dragging.current;
    dragging.current = null;
    setDragValue(null);
    if (!state || !live.current.enabled) return;
    // The drag's one edit: it takes the place of the transient values and starts the save.
    const value = endDrag(state.drag, state.last);
    if (value !== null) live.current.write(value, false);
  }

  const onLayout = (event: LayoutChangeEvent) => {
    live.current.width = event.nativeEvent.layout.width;
    measureRail();
  };

  const ratio = dragValue !== null ? ratioOf(dragValue, range) : stored.position;
  const set = (value: number) => {
    if (enabled) live.current.commit(snap(value, range));
  };
  const step = (direction: 1 | -1) => set(nudge(shown, direction, range));
  const showErrors = showAllErrors || (path !== null && touchedPaths.has(path));

  const stepButton = (direction: 1 | -1) => {
    const atEnd = direction === 1 ? shown >= max : shown <= min;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(direction === 1 ? "slider.increase" : "slider.decrease", { name: name || t("slider.value") })}
        accessibilityState={{ disabled: !enabled || atEnd }}
        disabled={!enabled || atEnd}
        hitSlop={4}
        onPress={() => step(direction)}
        style={({ pressed }) => ({
          width: MIN_TOUCH,
          height: MIN_TOUCH,
          borderRadius: MIN_TOUCH / 2,
          alignItems: "center",
          justifyContent: "center",
          opacity: !enabled || atEnd ? 0.4 : pressed ? 0.6 : 1,
        })}
      >
        <Icon name={direction === 1 ? "Plus" : "Minus"} size={20} color={theme.colors.foreground} />
      </Pressable>
    );
  };

  return (
    <View style={{ margin: leafMargin(layout) }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
        {shownName ? (
          <Text selectable={selectable} style={{ flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION }}>
            {shownName}
          </Text>
        ) : (
          <View />
        )}
        <Text selectable={selectable} style={{ marginLeft: 8, color: theme.colors.foreground, fontSize: FONT_BODY, fontWeight: "600" }}>
          {shownText}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {stepButton(-1)}
        <View
          ref={rail}
          {...responder.panHandlers}
          onLayout={onLayout}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={a11y.label ?? (name || t("slider.name"))}
          accessibilityHint={a11y.hint}
          accessibilityValue={{ min, max, now: shown, text: shownText }}
          accessibilityState={{ disabled: !enabled }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "increment") step(1);
            if (event.nativeEvent.actionName === "decrement") step(-1);
          }}
          style={{ flex: 1, minWidth: 0, height: MIN_TOUCH, justifyContent: "center", opacity: enabled || locked ? 1 : 0.6 }}
        >
          {/* Taps on the rail set the value; the pan responder takes over for horizontal drags. */}
          <Pressable
            disabled={!enabled}
            accessible={false}
            onPress={(event) => {
              const point = { pageX: event.nativeEvent.pageX, locationX: event.nativeEvent.locationX };
              measureRail(() => {
                const x = pointerX(point, live.current.left);
                const value = x === null ? null : valueAt(x, live.current.width, INSET, live.current.range);
                if (value !== null) set(value);
              });
            }}
            style={{ height: MIN_TOUCH, justifyContent: "center" }}
          >
            <View pointerEvents="none" style={{ marginHorizontal: INSET, height: 4, borderRadius: 2, backgroundColor: theme.colors.border }}>
              <View style={{ width: `${ratio * 100}%`, height: 4, borderRadius: 2, backgroundColor: enabled || locked ? theme.colors.accent : theme.colors.foregroundMuted }} />
              <View
                style={{
                  position: "absolute",
                  left: `${ratio * 100}%`,
                  top: -(THUMB - 4) / 2,
                  marginLeft: -THUMB / 2,
                  width: THUMB,
                  height: THUMB,
                  borderRadius: THUMB / 2,
                  backgroundColor: theme.colors.accent,
                  borderWidth: 3,
                  borderColor: theme.colors.surface1,
                }}
              />
            </View>
          </Pressable>
        </View>
        {stepButton(1)}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: MIN_TOUCH }}>
        <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION - 1 }}>
          {displayValue(min)}
        </Text>
        <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION - 1 }}>
          {displayValue(max)}
        </Text>
      </View>
      <CheckMessages failures={failures} visible={showErrors} />
    </View>
  );
}

function safeEvaluate(value: unknown, scope: ComponentProps["scope"]): unknown {
  try {
    return evaluate(value, scope);
  } catch {
    return null;
  }
}
