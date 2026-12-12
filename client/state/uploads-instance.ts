/**
 * The one upload registry of this app session (`./uploads.ts`), with the device's way of letting
 * go of a preview (a browser's object URL is revoked).
 */
import { releasePreview } from "../media/sources";
import { UploadRegistry } from "./uploads";

export const uploads = new UploadRegistry({ releasePreview });

/** For `useSyncExternalStore`: stable functions, so a field does not subscribe again on every render. */
export const subscribeUploads = (listener: () => void): (() => void) => uploads.subscribe(listener);
export const uploadsVersion = (): number => uploads.getVersion();
