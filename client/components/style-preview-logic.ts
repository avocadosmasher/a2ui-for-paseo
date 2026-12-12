/**
 * The decisions of `StylePreview` (`./StylePreview.tsx`), kept apart from it so that they can
 * be tested without React Native: which colours are drawn, how numbers are clamped, what a
 * missing or invalid value falls back to, and what reaches the text inside.
 *
 * The values arrive evaluated (a literal, or what a binding or call resolved to), so they are
 * data of any type: a user's input, or whatever the agent wrote to the data model. Nothing
 * here throws, and nothing is passed on as it came: a colour is rebuilt from its hex digits,
 * a number is a finite number inside its range, a weight is one of three constants. No value
 * can therefore carry CSS text to the platform's style system.
 */

export interface StyleRange {
  readonly min: number;
  readonly max: number;
}

/**
 * The range of each number. The catalog states the same limits for a literal (a test keeps
 * the two equal); a bound value outside its range is drawn at the nearest limit. The ranges
 * keep a sample inside the chat row: text that stays readable and wraps, a box that keeps
 * room for its content on a narrow phone.
 */
export const STYLE_PREVIEW_RANGES = {
  fontSize: { min: 8, max: 48 },
  opacity: { min: 0, max: 1 },
  padding: { min: 0, max: 32 },
  cornerRadius: { min: 0, max: 32 },
  borderWidth: { min: 0, max: 8 },
} as const satisfies Record<string, StyleRange>;

const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const DECIMAL = /^-?\d+(\.\d+)?$/;

/** `#RGB` or `#RRGGBB` as six lower-case digits; null for anything else. */
export function parseStyleColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = HEX_COLOR.exec(value);
  if (!match) return null;
  const digits = match[1]!.toLowerCase();
  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits}`;
}

/**
 * A finite number, or a plain decimal string (a ChoicePicker writes strings), clamped into
 * `range`; null for anything else.
 */
export function clampStyleNumber(value: unknown, range: StyleRange): number | null {
  let number: number;
  if (typeof value === "number") number = value;
  else if (typeof value === "string" && DECIMAL.test(value.trim())) number = Number(value.trim());
  else return null;
  if (!Number.isFinite(number)) return null;
  return Math.min(range.max, Math.max(range.min, number));
}

export type StyleWeight = "400" | "500" | "700";

const WEIGHTS: Readonly<Record<string, StyleWeight>> = { regular: "400", medium: "500", bold: "700" };

/** The CSS weights the catalog takes as a literal; a bound number outside is drawn at the nearest limit. */
export const STYLE_WEIGHT_RANGE = { min: 100, max: 900 } as const satisfies StyleRange;

/**
 * `regular`, `medium` or `bold`, or a CSS weight (a number, or a decimal string as a
 * ChoicePicker writes it), as one of the three drawn weights; null for anything else. A
 * number is drawn as the nearest of 400, 500 and 700, with 600 (semibold) as medium so that a
 * choice between 600 and 700 still shows a difference: up to 450 regular, up to 650 medium,
 * above that bold.
 */
export function parseStyleWeight(value: unknown): StyleWeight | null {
  if (typeof value === "string" && Object.prototype.hasOwnProperty.call(WEIGHTS, value)) return WEIGHTS[value]!;
  const weight = clampStyleNumber(value, STYLE_WEIGHT_RANGE);
  if (weight === null) return null;
  return weight <= 450 ? "400" : weight <= 650 ? "500" : "700";
}

/** The evaluated style properties of one `StylePreview`. */
export interface PreviewStyleValues {
  fontSize?: unknown;
  fontWeight?: unknown;
  color?: unknown;
  backgroundColor?: unknown;
  borderColor?: unknown;
  borderWidth?: unknown;
  cornerRadius?: unknown;
  padding?: unknown;
  opacity?: unknown;
}

/** The style property names, in catalog order. */
export const STYLE_PREVIEW_PROPERTIES = ["fontSize", "fontWeight", "color", "backgroundColor", "borderColor", "borderWidth", "cornerRadius", "padding", "opacity"] as const satisfies readonly (keyof PreviewStyleValues)[];

/** What `Text`, `Icon` and `Divider` inside a preview draw with; null means the Paseo theme. */
export interface PreviewTextStyle {
  fontSize: number | null;
  fontWeight: StyleWeight | null;
  /** The foreground colour: text, icons and divider lines. */
  color: string | null;
}

export interface PreviewBoxStyle {
  /** null: no fill (the chat's own background shows). */
  backgroundColor: string | null;
  /** null: the theme's border colour, when `borderWidth` is above 0. */
  borderColor: string | null;
  borderWidth: number;
  cornerRadius: number;
  padding: number;
  opacity: number;
}

export interface ResolvedPreviewStyle {
  box: PreviewBoxStyle;
  /** null when neither this preview nor one around it sets a text value. */
  text: PreviewTextStyle | null;
}

/** `own` over `outer`, value by value; null when neither sets anything. */
export function mergeTextStyle(outer: PreviewTextStyle | null, own: PreviewTextStyle | null): PreviewTextStyle | null {
  if (!outer) return own;
  if (!own) return outer;
  return { fontSize: own.fontSize ?? outer.fontSize, fontWeight: own.fontWeight ?? outer.fontWeight, color: own.color ?? outer.color };
}

/**
 * The style a preview draws. Each value stands on its own: an invalid or missing one falls
 * back to the Paseo theme (no fill, no border, no padding, full opacity, the theme's text)
 * and leaves the others as they are. A border colour without a width is drawn one point wide
 * (a colour nobody could see would be a silent failure); a width without a colour uses the
 * theme's border colour. The box values are this preview's only; the text values of a preview
 * around it (`inherited`) are handed on where this one sets none.
 */
export function resolvePreviewStyle(values: PreviewStyleValues, inherited: PreviewTextStyle | null): ResolvedPreviewStyle {
  const borderColor = parseStyleColor(values.borderColor);
  const borderWidth = clampStyleNumber(values.borderWidth, STYLE_PREVIEW_RANGES.borderWidth);
  const own: PreviewTextStyle = {
    fontSize: clampStyleNumber(values.fontSize, STYLE_PREVIEW_RANGES.fontSize),
    fontWeight: parseStyleWeight(values.fontWeight),
    color: parseStyleColor(values.color),
  };
  const hasOwn = own.fontSize !== null || own.fontWeight !== null || own.color !== null;
  return {
    box: {
      backgroundColor: parseStyleColor(values.backgroundColor),
      borderColor,
      borderWidth: borderWidth ?? (borderColor !== null ? 1 : 0),
      cornerRadius: clampStyleNumber(values.cornerRadius, STYLE_PREVIEW_RANGES.cornerRadius) ?? 0,
      padding: clampStyleNumber(values.padding, STYLE_PREVIEW_RANGES.padding) ?? 0,
      opacity: clampStyleNumber(values.opacity, STYLE_PREVIEW_RANGES.opacity) ?? 1,
    },
    text: mergeTextStyle(inherited, hasOwn ? own : null),
  };
}
