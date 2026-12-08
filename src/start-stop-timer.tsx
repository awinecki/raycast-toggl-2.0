import { Action, ActionPanel, Color, Icon, Keyboard, List, popToRoot, showHUD, showToast, Toast } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createTag,
  elapsedSeconds,
  entryTitle,
  errorMessage,
  fetchEntries,
  formatDuration,
  getCachedRecent,
  getCachedRunning,
  getProjects,
  getTags,
  Project,
  RunningState,
  startTimer,
  stopTimer,
  Tag,
  TimeEntry,
  uniqueEntries,
} from "./api";
import { parseEntry, toQuickText } from "./parse";
import { refreshMenuBar } from "./refresh-menu-bar";
import { StartTimerForm } from "./start-timer-form";

/** Opening the command reuses data synced within this window instead of asking Toggl again. */
const FRESH_MS = 60 * 1000;

async function loadLookups() {
  const [projects, tags] = await Promise.all([getProjects(), getTags()]);
  return { projects, tags };
}

function isToday(iso?: string) {
  return !!iso && new Date(iso).toDateString() === new Date().toDateString();
}

function tagAccessories(entry: TimeEntry): List.Item.Accessory[] {
  return (entry.tags ?? []).map((t) => ({ tag: { value: t.name, color: t.color || Color.SecondaryText } }));
}

export default function Command() {
  const [searchText, setSearchText] = useState("");
  const [running, setRunning] = useState<RunningState | null>(null);
  const [recent, setRecent] = useState<TimeEntry[]>([]);
  const [isSyncing, setIsSyncing] = useState(true);

  const { data: lookups, isLoading: isLoadingLookups } = useCachedPromise(loadLookups, [], {
    onError: (e) => {
      showToast({ style: Toast.Style.Failure, title: "Could not load projects and tags", message: errorMessage(e) });
    },
  });
  const projects = lookups?.projects ?? [];
  const tags = lookups?.tags ?? [];
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const sync = useCallback(async (force: boolean) => {
    setIsSyncing(true);
    const [cachedRunning, cachedRecent] = await Promise.all([getCachedRunning(), getCachedRecent()]);
    setRunning(cachedRunning);
    setRecent(cachedRecent?.entries ?? []);
    const fresh = cachedRecent && cachedRunning && Date.now() - cachedRecent.syncedAt < FRESH_MS;
    if (force || !fresh) {
      try {
        const res = await fetchEntries();
        setRunning(res.running);
        setRecent(res.recent.entries);
        await refreshMenuBar();
      } catch (e) {
        await showToast({ style: Toast.Style.Failure, title: "Could not sync with Toggl", message: errorMessage(e) });
      }
    }
    setIsSyncing(false);
  }, []);

  useEffect(() => {
    sync(false);
  }, [sync]);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const runningEntry = running?.entry ?? null;
  const parsed = useMemo(() => parseEntry(searchText, projects, tags), [searchText, projects, tags]);

  const uniqueRecent = useMemo(() => uniqueEntries(recent, runningEntry), [recent, runningEntry]);

  const filteredRecent = useMemo(() => {
    const words = parsed.description.toLowerCase().split(/\s+/).filter(Boolean);
    return uniqueRecent.filter((e) => {
      if (parsed.project && e.project_id !== parsed.project.id) return false;
      const project = e.project_id ? projectById.get(e.project_id) : undefined;
      const hay = [e.description, project?.name, project?.client?.name, ...(e.tags ?? []).map((t) => t.name)]
        .join(" ")
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [uniqueRecent, parsed, projectById]);

  const todaySeconds =
    recent.filter((e) => isToday(e.start)).reduce((sum, e) => sum + (e.duration ?? 0), 0) +
    (runningEntry && isToday(runningEntry.start) ? elapsedSeconds(runningEntry, now) : 0);

  async function start(input: { description: string; projectId?: number; tagIds?: number[]; newTags?: string[] }) {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Starting timer…" });
    try {
      const tagIds = [...(input.tagIds ?? [])];
      for (const name of input.newTags ?? []) {
        toast.message = `Creating tag "${name}"`;
        tagIds.push((await createTag(name)).id);
      }
      const state = await startTimer({ description: input.description, projectId: input.projectId, tagIds });
      await refreshMenuBar();
      await showHUD(`▶ Started: ${entryTitle(state.entry ?? { id: 0, description: input.description })}`, {
        clearRootSearch: true,
      });
      await popToRoot();
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not start timer";
      toast.message = errorMessage(e);
    }
  }

  async function stop() {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Stopping timer…" });
    try {
      const stopped = await stopTimer();
      await refreshMenuBar();
      const took = stopped?.duration ? ` (${formatDuration(stopped.duration, true)})` : "";
      await showHUD(stopped ? `⏹ Stopped: ${entryTitle(stopped)}${took}` : "No Toggl timer running", {
        clearRootSearch: true,
      });
      await popToRoot();
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not stop timer";
      toast.message = errorMessage(e);
    }
  }

  function projectLabel(id?: number | null) {
    const p: Project | undefined = id ? projectById.get(id) : undefined;
    if (!p) return undefined;
    return p.client?.name ? `${p.name} · ${p.client.name}` : p.name;
  }

  const startedFromForm = async () => {
    await showHUD("▶ Timer started", { clearRootSearch: true });
    await popToRoot();
  };

  const syncAction = (
    <Action
      title="Sync with Toggl"
      icon={Icon.ArrowClockwise}
      shortcut={Keyboard.Shortcut.Common.Refresh}
      onAction={() => sync(true)}
    />
  );
  const stopAction = runningEntry ? (
    <Action title="Stop Running Timer" icon={Icon.Stop} shortcut={Keyboard.Shortcut.Common.Duplicate} onAction={stop} />
  ) : null;
  const formAction = (
    <Action.Push
      title="Start Timer with Form…"
      icon={Icon.Pencil}
      shortcut={Keyboard.Shortcut.Common.New}
      target={<StartTimerForm initialText={searchText} onStarted={startedFromForm} />}
    />
  );

  const quickTags: Tag[] = parsed.tags;
  const hasQuickStart = searchText.trim().length > 0;

  // While typing a new timer, the New row must come first and be selected: otherwise the
  // Running row stays on top and ⏎ would stop the timer instead of starting the typed one.
  const runningSection = runningEntry ? (
    <List.Section title="Running">
      <List.Item
        icon={{ source: Icon.Stopwatch, tintColor: Color.Red }}
        title={entryTitle(runningEntry)}
        subtitle={projectLabel(runningEntry.project_id) ?? running?.projectName}
        accessories={[
          ...tagAccessories(runningEntry),
          { text: formatDuration(elapsedSeconds(runningEntry, now), true) },
        ]}
        actions={
          <ActionPanel>
            <Action title="Stop Timer" icon={Icon.Stop} onAction={stop} />
            {formAction}
            {syncAction}
          </ActionPanel>
        }
      />
    </List.Section>
  ) : null;

  return (
    <List
      selectedItemId={hasQuickStart ? "quick-start" : undefined}
      isLoading={isSyncing || isLoadingLookups}
      filtering={false}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Search recent, or type a new timer: Write report @project #tag"
      navigationTitle={`Toggl · Today ${formatDuration(todaySeconds)}`}
    >
      {!hasQuickStart && runningSection}

      <List.Section title="New">
        {hasQuickStart ? (
          <List.Item
            id="quick-start"
            icon={
              parsed.projectError
                ? { source: Icon.Warning, tintColor: Color.Orange }
                : { source: Icon.Play, tintColor: Color.Green }
            }
            title={`Start “${parsed.description || "(no description)"}”`}
            subtitle={parsed.projectError ?? (parsed.project ? projectLabel(parsed.project.id) : undefined)}
            accessories={[
              ...quickTags.map((t) => ({ tag: { value: t.name, color: t.color || Color.SecondaryText } })),
              ...parsed.newTags.map((n) => ({ tag: { value: `${n} (new)`, color: Color.SecondaryText } })),
            ]}
            actions={
              <ActionPanel>
                <Action
                  title="Start Timer"
                  icon={Icon.Play}
                  onAction={() =>
                    parsed.projectError
                      ? showToast({
                          style: Toast.Style.Failure,
                          title: "Fix the project",
                          message: parsed.projectError,
                        })
                      : start({
                          description: parsed.description,
                          projectId: parsed.project?.id,
                          tagIds: quickTags.map((t) => t.id),
                          newTags: parsed.newTags,
                        })
                  }
                />
                {formAction}
                {stopAction}
                {syncAction}
              </ActionPanel>
            }
          />
        ) : (
          <List.Item
            icon={Icon.Plus}
            title="Start a new timer…"
            subtitle="or type it above: Write report @project #tag"
            actions={
              <ActionPanel>
                <Action.Push
                  title="Start Timer with Form…"
                  icon={Icon.Pencil}
                  target={<StartTimerForm onStarted={startedFromForm} />}
                />
                {stopAction}
                {syncAction}
              </ActionPanel>
            }
          />
        )}
      </List.Section>

      {hasQuickStart && runningSection}

      <List.Section title="Recent" subtitle={filteredRecent.length ? String(filteredRecent.length) : undefined}>
        {filteredRecent.map((e) => {
          const project = e.project_id ? projectById.get(e.project_id) : undefined;
          return (
            <List.Item
              key={e.id}
              icon={{ source: Icon.CircleFilled, tintColor: project?.color || Color.SecondaryText }}
              title={entryTitle(e)}
              subtitle={projectLabel(e.project_id)}
              accessories={[
                ...tagAccessories(e),
                { text: formatDuration(e.duration ?? 0) },
                ...(e.start ? [{ date: new Date(e.start), tooltip: new Date(e.start).toLocaleString() }] : []),
              ]}
              actions={
                <ActionPanel>
                  <Action
                    title="Resume Timer"
                    icon={Icon.Play}
                    onAction={() =>
                      start({
                        description: e.description ?? "",
                        projectId: e.project_id ?? undefined,
                        tagIds: e.tag_ids ?? (e.tags ?? []).map((t) => t.id),
                      })
                    }
                  />
                  <Action.Push
                    title="Start Similar…"
                    icon={Icon.Pencil}
                    shortcut={Keyboard.Shortcut.Common.Duplicate}
                    target={
                      <StartTimerForm
                        initialText={toQuickText(
                          e.description ?? "",
                          project?.name,
                          (e.tags ?? []).map((t) => t.name),
                        )}
                        onStarted={startedFromForm}
                      />
                    }
                  />
                  <Action.CopyToClipboard
                    title="Copy Description"
                    content={e.description ?? ""}
                    shortcut={Keyboard.Shortcut.Common.Copy}
                  />
                  {stopAction}
                  {syncAction}
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}
