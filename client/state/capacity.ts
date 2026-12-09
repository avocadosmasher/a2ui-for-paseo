/**
 * "This form is almost full": shown once under a form (not per field) before a long note is
 * refused at save time. The number comes from the row: the server measures the form with
 * the functions that decide `too_large` and stores the size from 80 % of the row limit
 * (`formBytes`, see `shared/changes/budget.ts`). Rows without the field (smaller forms, and
 * rows written before it existed) show nothing.
 */
import { FORM_NOTICE_BYTES } from "../../shared/changes/budget";
import { MAX_ROW_BYTES } from "../../shared/protocol/timeline";
import { msg, type Message } from "../message";

export function capacityNotice(formBytes: number | undefined | null): Message | null {
  if (typeof formBytes !== "number" || !(formBytes >= FORM_NOTICE_BYTES)) return null;
  const percent = Math.min(100, Math.floor((formBytes / MAX_ROW_BYTES) * 100));
  return msg("form.almostFull", { percent });
}
