/**
 * The time part drawn as wheels. An hour wheel and a minute wheel (step 1) like the scroll time
 * pickers of iOS and Android: 44 pt rows, five visible, the centre row in a band, outer rows
 * fading and shrinking, endless in both directions (row `i` shows `i mod size`).
 *
 * Built from `PanResponder` + `Animated` (ScrollView `snapToInterval` is unreliable on
 * react-native-web). The strip is virtual: only the rows around the centre are drawn, moved by
 * one Animated offset. A release flings with exponential decay and glides to the nearest row
 * with an ease-out whose starting speed matches the finger (`settleTarget`, `settleDuration`); the new value is reported at release, so "Done" during the glide takes the row it settles on.
 *
 * - Phone: the wheel takes the touch as soon as a finger lands on it and does not give it up
 *   (`wheelClaimsOnTouch`): its responder blocks native gestures, which cancels the bottom
 *   sheet's drag before a fast swipe can start it. A tap is then the wheel's own (`isWheelTap`,
 *   the row from the row's `onTouchStart`). While a finger is on a wheel the picker's own
 *   scroller is locked (`onGrab`). Tap a row to bring it to the centre; tap the centre to type.
 * - Desktop: mouse wheel / trackpad (one row per notch, small deltas accumulate), click a row,
 *   Tab to a wheel and use Up/Down, PageUp/PageDown, Home/End, or type digits.
 * - The keyboard button swaps the wheels for two typed fields (as Material 3's scroll time
 *   picker does); that is also the way for whoever cannot use a wheel.
 * - Screen readers: each wheel is one adjustable element with its value, increment/decrement,
 *   and activate (type).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Platform, Pressable, Text, View } from "react-native";
import { attachWebInput } from "../../web";
import type { Translate } from "../../message";
import type { Theme } from "../../renderer/context";
import { MIN_TOUCH } from "../../renderer/styles";
import { Colon, TimeIconButton, TypedTimeFields, type TimePartProps } from "./parts";
import {
  hourHasAllowed,
  isWheelTap,
  nearestIndexFor,
  settleDuration,
  settleTarget,
  two,
  typeDigit,
  wheelClaimsOnTouch,
  wheelIndexAt,
  wheelKey,
  wheelSteps,
  wheelTapAction,
  wrap,
} from "./time-logic";

const ROW = MIN_TOUCH;
const VISIBLE = 5;
/** Rows drawn on each side of the centre: the visible two plus a margin for fast flings. */
const SPAN = 5;
/** Typed digits on a focused wheel belong together for this long. */
const TYPE_PAUSE_MS = 1000;
/** Phones: the wheel takes a touch when the finger lands (see the file comment). */
const CLAIM_ON_TOUCH = wheelClaimsOnTouch(Platform.OS);

interface WheelProps {
  value: number;
  size: number;
  label: string;
  allowed(value: number): boolean;
  onChange(value: number): void;
  onType(): void;
  onGrab?(grabbed: boolean): void;
  width: number;
  fontSize: number;
  theme: Theme;
  t: Translate;
}

function Wheel(props: WheelProps) {
  const { value, size, label, width, fontSize, theme, t } = props;
  const live = useRef(props);
  live.current = props;
  const offset = useRef(new Animated.Value(value * ROW)).current;
  const position = useRef(value * ROW);
  /** The row the wheel is going to (or is on); unwrapped. */
  const target = useRef(value);
  const [centre, setCentre] = useState(value);
  const centreRef = useRef(value);
  const dragStart = useRef(0);
  const wheelRest = useRef(0);
  const typed = useRef({ buffer: "", at: 0 });
  const element = useRef<View | null>(null);
  /** The row the finger landed on (a tap on a wheel that took the touch on landing). */
  const touchedRow = useRef<number | null>(null);

  useEffect(() => {
    const id = offset.addListener(({ value: y }) => {
      position.current = y;
      const index = wheelIndexAt(y, ROW);
      if (index !== centreRef.current) {
        centreRef.current = index;
        setCentre(index);
      }
    });
    return () => offset.removeListener(id);
  }, [offset]);

  /** Glides to row `index`. */
  const glide = (index: number, velocity = 0) => {
    target.current = index;
    offset.stopAnimation();
    Animated.timing(offset, {
      toValue: index * ROW,
      duration: settleDuration(index * ROW - position.current, velocity),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  };
  const glideRef = useRef(glide);
  glideRef.current = glide;

  /** A discrete move (key, mouse wheel, tap, screen reader): the value changes at once. */
  const moveBy = (rows: number) => {
    const index = target.current + rows;
    glideRef.current(index);
    const next = wrap(index, live.current.size);
    if (next !== live.current.value) live.current.onChange(next);
  };
  const moveTo = (next: number) => moveBy(nearestIndexFor(next, target.current, live.current.size) - target.current);
  /** A tap on row `index`: the centre row opens typing, another row comes to the centre. */
  const tapRow = (index: number) => {
    const action = wheelTapAction(index, centreRef.current, target.current);
    if (action.type === "type") live.current.onType();
    else moveBy(action.rows);
  };
  const moves = useRef({ moveBy, moveTo, tapRow });
  moves.current = { moveBy, moveTo, tapRow };

  // A value set elsewhere ("Now", the typed fields): glide the short way round to it.
  useEffect(() => {
    if (wrap(target.current, size) !== value) glideRef.current(nearestIndexFor(value, target.current, size));
  }, [value, size]);

  const responder = useMemo(() => {
    const vertical = (_event: unknown, gesture: { dx: number; dy: number }) => Math.abs(gesture.dy) > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx);
    const release = (velocity: number) => {
      live.current.onGrab?.(false);
      // The value is reported now, not when the glide ends: "Done" pressed during the glide takes the row the wheel settles on.
      const settle = settleTarget(position.current, velocity, ROW, live.current.size);
      glideRef.current(settle.index, velocity);
      if (settle.value !== live.current.value) live.current.onChange(settle.value);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => CLAIM_ON_TOUCH,
      onStartShouldSetPanResponderCapture: () => CLAIM_ON_TOUCH,
      onMoveShouldSetPanResponder: vertical,
      onMoveShouldSetPanResponderCapture: vertical,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        offset.stopAnimation();
        dragStart.current = position.current;
        live.current.onGrab?.(true);
      },
      onPanResponderMove: (_event, gesture) => offset.setValue(dragStart.current - gesture.dy),
      onPanResponderRelease: (_event, gesture) => {
        const row = touchedRow.current;
        touchedRow.current = null;
        if (CLAIM_ON_TOUCH && row !== null && isWheelTap(gesture.dx, gesture.dy)) {
          live.current.onGrab?.(false);
          moves.current.tapRow(row);
          return;
        }
        release(-gesture.vy);
      },
      onPanResponderTerminate: () => {
        touchedRow.current = null;
        release(0);
      },
    });
  }, [offset]);

  // Web: mouse wheel and keys on the wheel itself.
  useEffect(
    () =>
      attachWebInput(element.current, {
        wheel: (event) => {
          // Pinch zoom and sideways scrolling are not the wheel's.
          if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
          // The wheel has no ends, so it consumes every vertical wheel event over it.
          event.preventDefault();
          const step = wheelSteps(wheelRest.current, event.deltaY, event.deltaMode);
          wheelRest.current = step.rest;
          if (step.steps !== 0) moves.current.moveBy(step.steps);
        },
        keydown: (event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const { value: current, size: count } = live.current;
          const next = wheelKey(event.key, current, count);
          if (next !== null) {
            event.preventDefault();
            moves.current.moveTo(next);
            return;
          }
          if (/^\d$/.test(event.key)) {
            event.preventDefault();
            const now = Date.now();
            const buffer = now - typed.current.at > TYPE_PAUSE_MS ? "" : typed.current.buffer;
            const entry = typeDigit(buffer, event.key, count);
            typed.current = { buffer: entry.buffer, at: now };
            if (entry.value !== null) moves.current.moveTo(entry.value);
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            live.current.onType();
          }
        },
      }),
    [],
  );

  const stripY = useMemo(() => Animated.add(Animated.multiply(offset, -1), (centre - SPAN + 2) * ROW), [offset, centre]);
  const rows: number[] = [];
  for (let index = centre - SPAN; index <= centre + SPAN; index += 1) rows.push(index);

  return (
    <View
      ref={element}
      focusable
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: two(value) }}
      accessibilityHint={t("picker.wheelHint")}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "activate" }]}
      onAccessibilityAction={(event) => {
        const action = event.nativeEvent.actionName;
        if (action === "activate") live.current.onType();
        else moves.current.moveBy(action === "increment" ? 1 : -1);
      }}
      onTouchStart={() => live.current.onGrab?.(true)}
      onTouchEnd={() => live.current.onGrab?.(false)}
      onTouchCancel={() => live.current.onGrab?.(false)}
      style={{ width, height: ROW * VISIBLE, overflow: "hidden", borderRadius: 12 }}
      {...responder.panHandlers}
    >
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: ROW * 2,
          left: 2,
          right: 2,
          height: ROW,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.accent,
          backgroundColor: theme.colors.surface2,
        }}
      />
      <Animated.View style={{ position: "absolute", top: 0, left: 0, right: 0, height: ROW * (SPAN * 2 + 1), transform: [{ translateY: stripY }] }}>
        {rows.map((index, slot) => {
          const shown = wrap(index, size);
          const isCentre = index === centre;
          const enabled = props.allowed(shown);
          const around = [index - 2, index - 1, index, index + 1, index + 2].map((row) => row * ROW);
          const opacity = offset.interpolate({ inputRange: around, outputRange: [0.3, 0.6, 1, 0.6, 0.3], extrapolate: "clamp" });
          const scale = offset.interpolate({ inputRange: around, outputRange: [0.82, 0.92, 1, 0.92, 0.82], extrapolate: "clamp" });
          return (
            <Pressable
              key={index}
              // Each row is reached through the wheel's own adjustable element.
              accessible={false}
              importantForAccessibility="no"
              // The web's tap; on a phone the wheel holds the touch and taps the row itself.
              onPress={() => moves.current.tapRow(index)}
              onTouchStart={() => {
                touchedRow.current = index;
              }}
              style={{ position: "absolute", top: slot * ROW, left: 0, right: 0, height: ROW, alignItems: "center", justifyContent: "center" }}
            >
              <Animated.View style={{ opacity, transform: [{ scale }] }}>
                <Text
                  style={{
                    color: !enabled ? theme.colors.foregroundMuted : isCentre ? theme.colors.foreground : theme.colors.foregroundMuted,
                    opacity: enabled ? 1 : 0.45,
                    textDecorationLine: enabled ? "none" : "line-through",
                    fontSize,
                    fontWeight: isCentre ? "700" : "500",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {two(shown)}
                </Text>
              </Animated.View>
            </Pressable>
          );
        })}
      </Animated.View>
    </View>
  );
}

export function WheelTime({ time, onChange, allowed, onSubmit, onGrab, theme, layout, t }: TimePartProps) {
  const [typing, setTyping] = useState(false);
  const latest = useRef(time);
  latest.current = time;
  if (typing) {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <TypedTimeFields time={time} onChange={onChange} onSubmit={onSubmit} theme={theme} layout={layout} t={t} autoFocus />
        <TimeIconButton icon="ChevronsUpDown" label={t("picker.showWheels")} onPress={() => setTyping(false)} theme={theme} />
      </View>
    );
  }
  const width = layout.compact ? 68 : 76;
  const fontSize = layout.compact ? 22 : 24;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 }}>
      <Wheel
        value={time.hour}
        size={24}
        label={t("picker.hour")}
        allowed={(hour) => hourHasAllowed(hour, allowed)}
        onChange={(hour) => onChange({ ...latest.current, hour })}
        onType={() => setTyping(true)}
        onGrab={onGrab}
        width={width}
        fontSize={fontSize}
        theme={theme}
        t={t}
      />
      <Colon theme={theme} />
      <Wheel
        value={time.minute}
        size={60}
        label={t("picker.minute")}
        allowed={(minute) => allowed({ ...latest.current, minute })}
        onChange={(minute) => onChange({ ...latest.current, minute })}
        onType={() => setTyping(true)}
        onGrab={onGrab}
        width={width}
        fontSize={fontSize}
        theme={theme}
        t={t}
      />
      <TimeIconButton icon="Keyboard" label={t("picker.typeTime")} onPress={() => setTyping(true)} theme={theme} />
    </View>
  );
}
