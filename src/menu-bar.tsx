import { Color, getPreferenceValues, Icon, launchCommand, LaunchType, MenuBarExtra, open, showHUD } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import {
  elapsedSeconds,
  entryTitle,
  errorMessage,
  fetchRunning,
  formatDuration,
  getCachedProjects,
  getCachedRecent,
  getCachedRunning,
  Project,
  resumeEntry,
  RunningState,
  stopTimer,
  TimeEntry,
  uniqueEntries,
} from "./api";

const MAX_TITLE = 24;
const MAX_RECENT = 6;

/**
 * Runs every minute (to tick the elapsed time), but only asks Toggl when the cache is
 * older than the "Menu Bar Sync" preference. Start/stop from this extension update the
 * cache directly, so they show up immediately without an extra request.
 */
interface MenuData {
  state: RunningState | null;
  recent: TimeEntry[];
  projects: Project[];
  error?: string;
}

async function load(): Promise<MenuData> {
  // Recent entries and projects come from cache only; the Start/Stop Timer command fills it.
  const [cached, recent, projects] = await Promise.all([getCachedRunning(), getCachedRecent(), getCachedProjects()]);
  const base = { recent: recent?.entries ?? [], projects };
  const syncMinutes = Math.max(5, Number(getPreferenceValues<Preferences>().syncMinutes) || 10);
  if (cached && Date.now() - cached.syncedAt < syncMinutes * 60 * 1000) return { ...base, state: cached };
  try {
    return { ...base, state: await fetchRunning() };
  } catch (e) {
    return { ...base, state: cached, error: errorMessage(e) };
  }
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

export default function Command() {
  const { data, isLoading, revalidate } = usePromise(load);
  const entry = data?.state?.entry ?? null;
  const toggleUrl =
    getPreferenceValues<Preferences>().region === "us" ? "https://focus.toggl.com" : "https://focus.eu.toggl.com";

  const title = entry
    ? `${truncate(entryTitle(entry), MAX_TITLE)} ${formatDuration(elapsedSeconds(entry))}`
    : undefined;
  const syncedAt = data?.state?.syncedAt;
  const recent = uniqueEntries(data?.recent ?? [], entry).slice(0, MAX_RECENT);
  const projectById = new Map((data?.projects ?? []).map((p) => [p.id, p]));

  // Idle and the user hid the idle icon: remove the item from the menu bar. Keep rendering
  // while loading so Raycast keeps the command alive until we know the state.
  if (!entry && !isLoading && !getPreferenceValues<Preferences>().showWhenIdle) return null;

  return (
    <MenuBarExtra
      isLoading={isLoading}
      // Monochrome hourglass: sand on top while running, settled at the bottom when idle.
      icon={
        entry
          ? { source: { light: "hourglass-running.png", dark: "hourglass-running@dark.png" } }
          : { source: { light: "hourglass-idle.png", dark: "hourglass-idle@dark.png" } }
      }
      title={title}
      tooltip={entry ? `Toggl: ${entryTitle(entry)}` : "Toggl: no timer running"}
    >
      {entry ? (
        <MenuBarExtra.Section title="Running">
          <MenuBarExtra.Item
            title={entryTitle(entry)}
            subtitle={data?.state?.projectName}
            icon={{ source: Icon.CircleFilled, tintColor: data?.state?.projectColor || Color.Red }}
            onAction={() => launchCommand({ name: "start-stop-timer", type: LaunchType.UserInitiated })}
          />
          <MenuBarExtra.Item
            title="Stop Timer"
            icon={Icon.Stop}
            onAction={async () => {
              try {
                const stopped = await stopTimer();
                await showHUD(stopped ? `⏹ Stopped: ${entryTitle(stopped)}` : "No Toggl timer running");
              } catch (e) {
                await showHUD(`Could not stop timer: ${errorMessage(e)}`);
              }
              revalidate();
            }}
          />
        </MenuBarExtra.Section>
      ) : (
        <MenuBarExtra.Item title="No timer running" icon={Icon.Pause} />
      )}
      {recent.length > 0 && (
        <MenuBarExtra.Section title="Resume">
          {recent.map((e) => {
            const project = e.project_id ? projectById.get(e.project_id) : undefined;
            return (
              <MenuBarExtra.Item
                key={e.id}
                title={truncate(entryTitle(e), 40)}
                subtitle={project?.name}
                icon={{ source: Icon.CircleFilled, tintColor: project?.color || Color.SecondaryText }}
                onAction={async () => {
                  try {
                    await resumeEntry(e);
                    await showHUD(`▶ Started: ${entryTitle(e)}`);
                  } catch (err) {
                    await showHUD(`Could not start timer: ${errorMessage(err)}`);
                  }
                  revalidate();
                }}
              />
            );
          })}
        </MenuBarExtra.Section>
      )}
      <MenuBarExtra.Section>
        <MenuBarExtra.Item
          title="Start Timer…"
          icon={Icon.Play}
          onAction={() => launchCommand({ name: "start-stop-timer", type: LaunchType.UserInitiated })}
        />
        <MenuBarExtra.Item
          title="Sync with Toggl Now"
          icon={Icon.ArrowClockwise}
          subtitle={
            syncedAt
              ? `last ${new Date(syncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : undefined
          }
          onAction={async () => {
            try {
              await fetchRunning();
            } catch (e) {
              await showHUD(errorMessage(e));
            }
            revalidate();
          }}
        />
        <MenuBarExtra.Item title="Open Toggl" icon={Icon.Globe} onAction={() => open(toggleUrl)} />
      </MenuBarExtra.Section>
      {data?.error && (
        <MenuBarExtra.Section>
          <MenuBarExtra.Item
            title={truncate(data.error, 60)}
            icon={{ source: Icon.Warning, tintColor: Color.Orange }}
          />
        </MenuBarExtra.Section>
      )}
    </MenuBarExtra>
  );
}
