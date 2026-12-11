/**
 * Catalog and component type -> renderer. One file per component in this folder; add a basic
 * catalog component to `RENDERERS` and to `RENDERED_COMPONENTS` in
 * `shared/protocol/capabilities.ts`, a component of the plugin's mix-in catalog to
 * `PASEO_RENDERERS` and to `PASEO_COMPONENTS` in `shared/a2ui/catalogs.ts`. Types without an
 * entry render a visible placeholder.
 */
import { ATTACHMENT_INPUT, DATE_RANGE_INPUT, OPEN_CHOICE_PICKER, PASEO_CATALOG_ID, QUESTION, STYLE_PREVIEW, VOICE_INPUT } from "../../shared/a2ui/catalogs";
import { AttachmentInputComponent } from "./AttachmentInput";
import { BASIC_CATALOG_ID } from "../../shared/a2ui/spec";
import { AudioPlayerComponent } from "./AudioPlayer";
import { ButtonComponent } from "./Button";
import { CardComponent } from "./Card";
import { dispatchTarget } from "./catalog-dispatch";
import { CheckBoxComponent } from "./CheckBox";
import { ChoicePickerComponent } from "./ChoicePicker";
import { ColumnComponent } from "./Column";
import { DateRangeInputComponent } from "./DateRangeInput";
import { DateTimeInputComponent } from "./DateTimeInput";
import { DividerComponent } from "./Divider";
import { IconComponent } from "./Icon";
import { ImageComponent } from "./Image";
import { ListComponent } from "./List";
import { ModalComponent } from "./Modal";
import { OpenChoicePickerComponent } from "./OpenChoicePicker";
import { QuestionComponent } from "./Question";
import { RowComponent } from "./Row";
import { SliderComponent } from "./Slider";
import { StylePreviewComponent } from "./StylePreview";
import { TabsComponent } from "./Tabs";
import { TextComponent } from "./Text";
import { TextFieldComponent } from "./TextField";
import type { ComponentRenderer } from "./types";
import { installUrlOpener } from "./url-opener";
import { VideoComponent } from "./Video";
import { VoiceInputComponent } from "./VoiceInput";

// `openUrl` (shared function) opens links through the platform handler installed here.
installUrlOpener();

const RENDERERS: Record<string, ComponentRenderer> = {
  Text: TextComponent,
  Column: ColumnComponent,
  Row: RowComponent,
  List: ListComponent,
  Card: CardComponent,
  Divider: DividerComponent,
  Button: ButtonComponent,
  CheckBox: CheckBoxComponent,
  ChoicePicker: ChoicePickerComponent,
  TextField: TextFieldComponent,
  Image: ImageComponent,
  Icon: IconComponent,
  Video: VideoComponent,
  AudioPlayer: AudioPlayerComponent,
  Tabs: TabsComponent,
  Modal: ModalComponent,
  Slider: SliderComponent,
  DateTimeInput: DateTimeInputComponent,
};

/** The mix-in catalog (`shared/a2ui/schemas/paseo_catalog.json`). */
const PASEO_RENDERERS: Record<string, ComponentRenderer> = {
  [OPEN_CHOICE_PICKER]: OpenChoicePickerComponent,
  [QUESTION]: QuestionComponent,
  [STYLE_PREVIEW]: StylePreviewComponent,
  [DATE_RANGE_INPUT]: DateRangeInputComponent,
  [ATTACHMENT_INPUT]: AttachmentInputComponent,
  [VOICE_INPUT]: VoiceInputComponent,
};

const RENDERERS_BY_CATALOG: Record<string, Record<string, ComponentRenderer>> = {
  [BASIC_CATALOG_ID]: RENDERERS,
  [PASEO_CATALOG_ID]: PASEO_RENDERERS,
};

function own<T>(table: Record<string, T>, key: string): T | null {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key]! : null;
}

/**
 * The renderer of a component: found in the catalog the component resolves to (its own
 * `@catalogId`, else the default of its surface; see `./catalog-dispatch.ts`), not by its
 * name alone. A component of a catalog this renderer does not have, or of a type that
 * catalog does not have, gets none and is drawn as a placeholder.
 */
export function rendererFor(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null): ComponentRenderer | null {
  const target = dispatchTarget(component, surfaceCatalogId);
  const renderers = target ? own(RENDERERS_BY_CATALOG, target.catalogId) : null;
  return renderers ? own(renderers, target!.type) : null;
}

export const RENDERED_TYPES = Object.keys(RENDERERS);
