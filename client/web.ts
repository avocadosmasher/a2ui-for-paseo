import { Linking, Platform } from "react-native";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: { open(url: string, target: string, features: string): unknown };

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === "web") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await Linking.openURL(url);
}

/** What the trial time wheel reads of a browser `wheel` event. */
export interface WebWheelEvent {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  preventDefault(): void;
}
/** What the trial time pickers read of a browser `keydown` event. */
export interface WebKeyEvent {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  preventDefault(): void;
}
type Listener = (event: never) => void;
interface WebElement {
  addEventListener(type: string, listener: Listener, options?: { passive?: boolean }): void;
  removeEventListener(type: string, listener: Listener): void;
  style: Record<string, string>;
}
function isWebElement(node: unknown): node is WebElement {
  return typeof node === "object" && node !== null && typeof (node as WebElement).addEventListener === "function" && typeof (node as WebElement).style === "object";
}

/**
 * Web only (a no-op elsewhere): mouse wheel and keys on the element a React Native view ref
 * holds (react-native-web hands back the DOM node). The wheel listener sits on the element
 * itself and is not passive, so `preventDefault` stops the sheet or page behind it from
 * scrolling while the element consumes the wheel (listeners on window or document are
 * passive in Chrome). `overscroll-behavior: contain` keeps a scroll from chaining to the page,
 * and `touch-action: none` leaves vertical touch drags to the element's own responder.
 * TRIAL: used by the time picker candidates (`components/time-picker/`).
 */
export function attachWebInput(node: unknown, handlers: { wheel?(event: WebWheelEvent): void; keydown?(event: WebKeyEvent): void }): () => void {
  if (Platform.OS !== "web" || !isWebElement(node)) return () => {};
  const element = node;
  const wheel = handlers.wheel as Listener | undefined;
  const keydown = handlers.keydown as Listener | undefined;
  if (wheel) {
    element.addEventListener("wheel", wheel, { passive: false });
    element.style.overscrollBehavior = "contain";
    element.style.touchAction = "none";
  }
  if (keydown) element.addEventListener("keydown", keydown);
  return () => {
    if (wheel) element.removeEventListener("wheel", wheel);
    if (keydown) element.removeEventListener("keydown", keydown);
  };
}

/** Web only: moves keyboard focus to the element a view ref holds. */
export function focusWebElement(node: unknown): void {
  if (Platform.OS !== "web" || typeof node !== "object" || node === null) return;
  const focus = (node as { focus?: () => void }).focus;
  if (typeof focus === "function") focus.call(node);
}
