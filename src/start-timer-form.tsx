import { Action, ActionPanel, Color, Form, Icon, Keyboard, popToRoot, showToast, Toast } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useMemo, useState } from "react";
import { createTag, errorMessage, getProjects, getTags, startTimer, Tag } from "./api";
import { parseEntry } from "./parse";
import { refreshMenuBar } from "./refresh-menu-bar";

async function loadLookups(force: boolean) {
  const [projects, tags] = await Promise.all([getProjects(force), getTags(force)]);
  return { projects, tags };
}

export function StartTimerForm(props: { initialText?: string; onStarted?: () => void }) {
  const [forceReload, setForceReload] = useState(false);
  const { data, isLoading } = useCachedPromise(loadLookups, [forceReload], {
    onError: (e) => {
      showToast({ style: Toast.Style.Failure, title: "Could not load projects and tags", message: errorMessage(e) });
    },
  });
  const projects = data?.projects ?? [];
  const tags = data?.tags ?? [];

  const [text, setText] = useState(props.initialText ?? "");
  const [projectId, setProjectId] = useState("");
  const [tagIds, setTagIds] = useState<string[]>([]);

  const parsed = useMemo(() => parseEntry(text, projects, tags), [text, projects, tags]);

  // "@project" in the text wins over the dropdown; "#tags" are added to the picked tags.
  const effectiveProject =
    parsed.projectToken !== undefined ? parsed.project : projects.find((p) => String(p.id) === projectId);
  const pickedTags = tags.filter((t) => tagIds.includes(String(t.id)));
  const allTags = [...new Map([...pickedTags, ...parsed.tags].map((t) => [t.id, t])).values()];

  const projectLine = parsed.projectError
    ? `⚠️ ${parsed.projectError}`
    : effectiveProject
      ? `${effectiveProject.name}${parsed.project ? " (from @)" : ""}`
      : "none";
  const tagLine = [...allTags.map((t) => t.name), ...parsed.newTags.map((n) => `${n} (new)`)].join(", ") || "none";
  const preview = `Description: ${parsed.description || "(none)"}\nProject: ${projectLine}\nTags: ${tagLine}`;

  async function handleSubmit() {
    if (parsed.projectError) {
      await showToast({ style: Toast.Style.Failure, title: "Fix the project", message: parsed.projectError });
      return;
    }
    const toast = await showToast({ style: Toast.Style.Animated, title: "Starting timer…" });
    try {
      const created: Tag[] = [];
      for (const name of parsed.newTags) {
        toast.message = `Creating tag "${name}"`;
        created.push(await createTag(name));
      }
      const state = await startTimer({
        description: parsed.description,
        projectId: effectiveProject?.id,
        tagIds: [...allTags, ...created].map((t) => t.id),
      });
      toast.style = Toast.Style.Success;
      toast.title = `Started: ${state.entry?.description || "(no description)"}`;
      toast.message = created.length ? `New tags: ${created.map((t) => t.name).join(", ")}` : undefined;
      await refreshMenuBar();
      if (props.onStarted) props.onStarted();
      else await popToRoot();
    } catch (e) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not start timer";
      toast.message = errorMessage(e);
    }
  }

  return (
    <Form
      isLoading={isLoading}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Start Timer" icon={Icon.Play} onSubmit={handleSubmit} />
          <Action
            title="Reload Projects and Tags"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={() => setForceReload(true)}
          />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="description"
        title="Description"
        placeholder="Write report @project #tag"
        info="@project picks a project (case and spaces ignored, a unique prefix is enough). #tag adds a tag; tags that don't exist yet are created."
        value={text}
        onChange={setText}
        error={parsed.projectError}
        autoFocus
      />
      <Form.Description title="Preview" text={preview} />
      <Form.Separator />
      <Form.Dropdown
        id="projectId"
        title="Project"
        info="Ignored when the description contains @project."
        value={projectId}
        onChange={setProjectId}
      >
        <Form.Dropdown.Item value="" title="No project" icon={Icon.Circle} />
        {projects.map((p) => (
          <Form.Dropdown.Item
            key={p.id}
            value={String(p.id)}
            title={p.client?.name ? `${p.name} · ${p.client.name}` : p.name}
            icon={{ source: Icon.CircleFilled, tintColor: p.color || Color.SecondaryText }}
          />
        ))}
      </Form.Dropdown>
      <Form.TagPicker id="tagIds" title="Tags" value={tagIds} onChange={setTagIds}>
        {tags.map((t) => (
          <Form.TagPicker.Item
            key={t.id}
            value={String(t.id)}
            title={t.name}
            icon={{ source: Icon.Tag, tintColor: t.color || Color.SecondaryText }}
          />
        ))}
      </Form.TagPicker>
      <Form.Description text="Starting a timer stops the one already running." />
    </Form>
  );
}
