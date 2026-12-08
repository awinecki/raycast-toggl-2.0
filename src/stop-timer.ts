import { showHUD, showToast, Toast } from "@raycast/api";
import { entryTitle, errorMessage, formatDuration, stopTimer } from "./api";
import { refreshMenuBar } from "./refresh-menu-bar";

export default async function Command() {
  try {
    const stopped = await stopTimer();
    await refreshMenuBar();
    if (!stopped) {
      await showHUD("No Toggl timer running");
      return;
    }
    const took = stopped.duration ? ` (${formatDuration(stopped.duration, true)})` : "";
    await showHUD(`⏹ Stopped: ${entryTitle(stopped)}${took}`);
  } catch (e) {
    await showToast({ style: Toast.Style.Failure, title: "Could not stop timer", message: errorMessage(e) });
  }
}
