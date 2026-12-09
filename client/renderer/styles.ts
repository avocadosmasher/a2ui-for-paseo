/** Shared spacing and sizing. Follows the basic catalog guide's leaf-margin strategy:
 * invisible containers (Row, Column, List) add no spacing; leaves and outlined
 * components carry a small uniform margin. */
import type { Layout } from "./context";

export const MIN_TOUCH = 44;

export function leafMargin(layout: Layout): number {
  return layout.compact ? 4 : 6;
}

export function cardPadding(layout: Layout): number {
  return layout.compact ? 10 : 14;
}

export const FONT_BODY = 15;
export const FONT_CAPTION = 13;
export const FONT_SMALL = 12;
