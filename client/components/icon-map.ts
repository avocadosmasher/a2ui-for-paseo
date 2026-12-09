/** Catalog icon names (the `Icon.name` enum of the basic catalog) -> Lucide icon names, and a
 * safe builder for the `svgPath` form. Pure functions, no React. */

import type { MessageKey } from "../message";

export const FALLBACK_ICON = "Circle";

export const ICON_NAMES: Readonly<Record<string, string>> = {
  accountCircle: "CircleUser",
  add: "Plus",
  arrowBack: "ArrowLeft",
  arrowForward: "ArrowRight",
  attachFile: "Paperclip",
  calendarToday: "Calendar",
  call: "Phone",
  camera: "Camera",
  check: "Check",
  close: "X",
  delete: "Trash2",
  download: "Download",
  edit: "Pencil",
  event: "CalendarDays",
  error: "CircleAlert",
  fastForward: "FastForward",
  favorite: "Heart",
  favoriteOff: "HeartOff",
  folder: "Folder",
  help: "LifeBuoy",
  home: "House",
  info: "Info",
  locationOn: "MapPin",
  lock: "Lock",
  lockOpen: "LockOpen",
  mail: "Mail",
  menu: "Menu",
  moreVert: "EllipsisVertical",
  moreHoriz: "Ellipsis",
  notificationsOff: "BellOff",
  notifications: "Bell",
  pause: "Pause",
  payment: "CreditCard",
  person: "User",
  phone: "Phone",
  photo: "Image",
  play: "Play",
  print: "Printer",
  refresh: "RefreshCw",
  rewind: "Rewind",
  search: "Search",
  send: "Send",
  settings: "Settings",
  share: "Share2",
  shoppingCart: "ShoppingCart",
  skipNext: "SkipForward",
  skipPrevious: "SkipBack",
  star: "Star",
  starHalf: "StarHalf",
  starOff: "StarOff",
  stop: "Square",
  upload: "Upload",
  visibility: "Eye",
  visibilityOff: "EyeOff",
  volumeDown: "Volume1",
  volumeMute: "Volume",
  volumeOff: "VolumeX",
  volumeUp: "Volume2",
  warning: "TriangleAlert",
};

/** Lucide name for a catalog icon name; unknown names get the fallback (never throws). */
export function lucideNameFor(name: unknown): string {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(ICON_NAMES, name) ? ICON_NAMES[name]! : FALLBACK_ICON;
}

/** `accountCircle` -> `account circle`, for screen readers. */
export function humanizeIconName(name: unknown): string {
  return typeof name === "string" ? name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase() : "icon";
}

/**
 * The message that names a catalog icon for screen readers (`icon.name.<catalog name>` in
 * the locale files, one per entry of `ICON_NAMES`; a test keeps the two lists equal). Null
 * for any other name.
 */
export function iconLabelKey(name: unknown): MessageKey | null {
  if (typeof name !== "string" || !Object.prototype.hasOwnProperty.call(ICON_NAMES, name)) return null;
  return `icon.name.${name}` as MessageKey;
}

const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-.,\s]+$/;
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s%]+\))$/;
const MAX_PATH_LENGTH = 4000;

/**
 * Inline SVG for a catalog `svgPath` (a 24x24 Material-style path), or null when the path
 * data holds anything but path commands and numbers. The agent's text never reaches the
 * markup in any other form.
 */
export function svgFromPath(path: unknown, color: string): string | null {
  if (typeof path !== "string") return null;
  const data = path.trim();
  if (!data || data.length > MAX_PATH_LENGTH || !PATH_DATA.test(data)) return null;
  const fill = SAFE_COLOR.test(color) ? color : "currentColor";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${fill}" d="${data}"/></svg>`;
}
