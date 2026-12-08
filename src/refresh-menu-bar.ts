import { launchCommand, LaunchType } from "@raycast/api";

/** Re-render the menu bar from cache (it makes no request when its cache is fresh). */
export async function refreshMenuBar() {
  try {
    await launchCommand({ name: "menu-bar", type: LaunchType.Background });
  } catch {
    // Menu bar command not enabled; nothing to refresh.
  }
}
