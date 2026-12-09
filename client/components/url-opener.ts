/** Connects the `openUrl` function (and the Video/AudioPlayer cards) to the platform's URL
 * handler. `openUrl` itself only calls this after its scheme and user-gesture checks. */
import { Linking } from "react-native";
import { checkExternalUrl, setUrlOpener } from "../../shared/functions/open-url";

/** Opens a checked http(s) URL in the system handler. Rejects on failure. */
export async function openExternally(url: string): Promise<void> {
  const check = checkExternalUrl(url);
  if (!check.ok) throw new Error(check.message);
  await Linking.openURL(check.url);
}

export function installUrlOpener(): void {
  setUrlOpener((url) => {
    void openExternally(url).catch(() => undefined);
  });
}
