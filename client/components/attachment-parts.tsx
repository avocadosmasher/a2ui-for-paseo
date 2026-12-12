/** Controls both attachment fields draw (`AttachmentInput.tsx`, `VoiceInput.tsx`): a labelled 44 pt button, a file row, a progress bar. */
import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import type { Theme } from "../renderer/context";
import { FONT_BODY, FONT_SMALL, MIN_TOUCH } from "../renderer/styles";
import { SafeIcon } from "./shared";
import { fitNameColumns, middleEllipsis } from "./attachment-logic";

export function ActionButton({ icon, label, hint, onPress, theme, disabled, primary }: { icon: string; label: string; hint?: string; onPress(): void; theme: Theme; disabled?: boolean; primary?: boolean }) {
  const color = primary ? theme.colors.accentForeground : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: MIN_TOUCH,
        paddingHorizontal: 14,
        borderRadius: 8,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        flexShrink: 1,
        backgroundColor: primary ? theme.colors.accent : theme.colors.surface2,
        borderWidth: primary ? 0 : 1,
        borderColor: theme.colors.border,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      <SafeIcon name={icon} size={18} color={color} />
      <Text style={{ flexShrink: 1, color, fontSize: FONT_BODY, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/** A 44 pt icon-only button (remove, retry, play). */
export function SquareButton({ icon, label, onPress, theme, disabled }: { icon: string; label: string; onPress(): void; theme: Theme; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center", borderRadius: MIN_TOUCH / 2, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 })}
    >
      <SafeIcon name={icon} size={20} color={theme.colors.foreground} />
    </Pressable>
  );
}

/** The 48 pt square in front of a file: the image itself when this device has it, else an icon for its kind. */
export function Thumbnail({ uri, icon, theme }: { uri: string | null; icon: string; theme: Theme }) {
  return (
    <View style={{ width: 48, height: 48, borderRadius: 6, overflow: "hidden", backgroundColor: theme.colors.surface2, alignItems: "center", justifyContent: "center" }}>
      {uri ? <Image source={{ uri }} style={{ width: 48, height: 48 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <SafeIcon name={icon} size={22} color={theme.colors.foregroundMuted} />}
    </View>
  );
}

/** A thin bar for an upload's progress (0 to 1). */
export function ProgressBar({ progress, theme }: { progress: number; theme: Theme }) {
  const share = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  return (
    <View style={{ height: 3, borderRadius: 2, backgroundColor: theme.colors.surface2, overflow: "hidden", marginTop: 4 }}>
      <View style={{ width: `${share}%`, height: 3, backgroundColor: theme.colors.accent }} />
    </View>
  );
}

/** Small muted text under a file's name. */
export function Detail({ text, theme, danger, selectable }: { text: string; theme: Theme; danger?: boolean; selectable: boolean }) {
  return (
    <Text selectable={selectable} style={{ color: danger ? theme.colors.statusDanger : theme.colors.foregroundMuted, fontSize: FONT_SMALL, marginTop: 2 }}>
      {text}
    </Text>
  );
}

/**
 * A file's name on one line, cut in the middle with its extension kept (`very-long-na…ile.jpg`,
 * `middleEllipsis`, fitted to the row's width). The whole name is the accessibility label, and a
 * long press shows it whole (wrapped) until the next long press. The native middle ellipsis is the
 * safety net when the estimate is too long.
 */
export function FileName({ name, label, theme, hint }: { name: string; label?: string; theme: Theme; hint?: string }) {
  const [width, setWidth] = useState(0);
  const [whole, setWhole] = useState(false);
  const shown = whole ? name : middleEllipsis(name, fitNameColumns(width, FONT_BODY));
  return (
    <Pressable
      accessibilityRole="text"
      accessibilityLabel={label ?? name}
      accessibilityHint={hint}
      onLongPress={() => setWhole((current) => !current)}
      onLayout={(event) => {
        const next = Math.round(event.nativeEvent.layout.width);
        setWidth((previous) => (previous === next ? previous : next));
      }}
      style={{ alignSelf: "stretch" }}
    >
      <Text numberOfLines={whole ? undefined : 1} ellipsizeMode="middle" style={{ color: theme.colors.foreground, fontSize: FONT_BODY }}>
        {shown}
      </Text>
    </Pressable>
  );
}
