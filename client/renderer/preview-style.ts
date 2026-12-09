/**
 * The text style a `StylePreview` hands to what is drawn inside it (null outside one). `Text`
 * reads the font size, weight and colour, `Icon` and `Divider` the colour. A context of its
 * own, not `ContentColorContext`: that one means "inside a button" (no margin, bold, not
 * selectable), and a sample keeps the layout the same component has outside the preview.
 * A Modal's sheet resets it: the sheet is not inside the preview's box.
 */
import { createContext } from "react";
import type { PreviewTextStyle } from "../components/style-preview-logic";

export const PreviewStyleContext = createContext<PreviewTextStyle | null>(null);
