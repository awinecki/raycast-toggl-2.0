import { getPreferenceValues, LocalStorage } from "@raycast/api";

/**
 * Minimal client for the Toggl 2.0 (Focus) API.
 * Docs: https://engineering.toggl.com/docs/focus/
 *
 * The free plan allows 30 requests an hour, so this module caches everything it can:
 * the organization/workspace pair (forever, per API key + region), projects (1 hour)
 * and the running timer (until the next sync or until this extension changes it).
 */

const BASE_URLS: Record<string, string> = {
  eu: "https://focus.eu.toggl.com/api",
  us: "https://focus.toggl.com/api",
};

export interface TimeEntry {
  id: number;
  description?: string;
  start?: string;
  duration?: number;
  project_id?: number | null;
  workspace_id?: number;
  tags?: { id: number; name: string; color?: string }[];
  tag_ids?: number[] | null;
  deleted_at?: string | null;
}

export interface Project {
  id: number;
  name: string;
  color?: string;
  pinned?: boolean;
  client?: { name?: string } | null;
}

export interface Tag {
  id: number;
  name: string;
  color?: string;
}

const NEW_TAG_COLOR = "#5AA4D8";

interface Workspace {
  id: number;
  organization_id: number;
  name: string;
}

export interface Context {
  organizationId: number;
  workspaceId: number;
  workspaceName: string;
}

export interface RunningState {
  entry: TimeEntry | null;
  projectName?: string;
  projectColor?: string;
  syncedAt: number;
}

export class TogglError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function prefs() {
  return getPreferenceValues<Preferences>();
}

function cacheKey(name: string) {
  const p = prefs();
  // Key cache entries by region + key suffix so switching accounts never shows stale data.
  return `${name}:${p.region ?? "eu"}:${p.apiKey.slice(-6)}`;
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T | null> {
  const p = prefs();
  const base = BASE_URLS[p.region ?? "eu"] ?? BASE_URLS.eu;
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${p.apiKey.trim()}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (res.status === 204) return null;
  const text = await res.text();

  if (!res.ok) {
    let detail = text;
    try {
      const err = JSON.parse(text) as { error?: string; error_description?: string };
      detail = err.error_description || err.error || text;
    } catch {
      // not JSON, keep raw text
    }
    if (res.status === 401) throw new TogglError("Invalid API key. Check the extension preferences.", 401);
    if (res.status === 402) {
      const resetsIn = Number(res.headers.get("X-Toggl-Quota-Resets-In"));
      const when = Number.isFinite(resetsIn) && resetsIn > 0 ? ` Resets in ${Math.ceil(resetsIn / 60)} min.` : "";
      throw new TogglError(`Toggl API hourly quota used up.${when}`, 402);
    }
    throw new TogglError(`Toggl API ${res.status}: ${detail || res.statusText}`, res.status);
  }

  return text ? (JSON.parse(text) as T) : null;
}

/** Organization + workspace to track in. Fetched once, then cached. */
export async function getContext(): Promise<Context> {
  const key = cacheKey("context");
  const cached = await LocalStorage.getItem<string>(key);
  if (cached) return JSON.parse(cached) as Context;

  const workspaces = (await request<Workspace[]>("GET", "/workspaces")) ?? [];
  if (workspaces.length === 0) throw new TogglError("No Toggl workspace found for this API key.", 404);
  const ws = workspaces[0];
  const ctx: Context = { organizationId: ws.organization_id, workspaceId: ws.id, workspaceName: ws.name };
  await LocalStorage.setItem(key, JSON.stringify(ctx));
  return ctx;
}

function trackingPath(ctx: Context, action: "current" | "start" | "stop") {
  return `/organizations/${ctx.organizationId}/workspaces/${ctx.workspaceId}/tracking/${action}`;
}

const PROJECTS_TTL_MS = 60 * 60 * 1000;

/** Active projects, cached for an hour (pass force to refetch). */
export async function getProjects(force = false): Promise<Project[]> {
  const key = cacheKey("projects");
  if (!force) {
    const cached = await LocalStorage.getItem<string>(key);
    if (cached) {
      const { at, projects } = JSON.parse(cached) as { at: number; projects: Project[] };
      if (Date.now() - at < PROJECTS_TTL_MS) return projects;
    }
  }
  const ctx = await getContext();
  const res = await request<{ data: Project[] }>(
    "GET",
    `/organizations/${ctx.organizationId}/workspaces/${ctx.workspaceId}/projects?per_page=100&order_by=name`,
  );
  const projects = (res?.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    pinned: p.pinned,
    client: p.client ? { name: p.client.name } : null,
  }));
  await LocalStorage.setItem(key, JSON.stringify({ at: Date.now(), projects }));
  return projects;
}

/** Active tags, cached for an hour (pass force to refetch). */
export async function getTags(force = false): Promise<Tag[]> {
  const key = cacheKey("tags");
  if (!force) {
    const cached = await LocalStorage.getItem<string>(key);
    if (cached) {
      const { at, tags } = JSON.parse(cached) as { at: number; tags: Tag[] };
      if (Date.now() - at < PROJECTS_TTL_MS) return tags;
    }
  }
  const ctx = await getContext();
  const res = await request<{ data: (Tag & { archived_at?: string | null })[] }>(
    "GET",
    `/workspaces/${ctx.workspaceId}/tags?per_page=100`,
  );
  const tags = (res?.data ?? []).filter((t) => !t.archived_at).map((t) => ({ id: t.id, name: t.name, color: t.color }));
  await LocalStorage.setItem(key, JSON.stringify({ at: Date.now(), tags }));
  return tags;
}

/** Create a tag (1 request) and add it to the tag cache. */
export async function createTag(name: string): Promise<Tag> {
  const ctx = await getContext();
  const created = await request<Tag>("POST", `/workspaces/${ctx.workspaceId}/tags`, { name, color: NEW_TAG_COLOR });
  if (!created) throw new TogglError(`Toggl did not return the new tag "${name}"`, 500);
  const tag = { id: created.id, name: created.name, color: created.color };
  const key = cacheKey("tags");
  const cached = await LocalStorage.getItem<string>(key);
  if (cached) {
    const parsed = JSON.parse(cached) as { at: number; tags: Tag[] };
    await LocalStorage.setItem(key, JSON.stringify({ at: parsed.at, tags: [...parsed.tags, tag] }));
  }
  return tag;
}

/** Projects from cache only (no request). */
export async function getCachedProjects(): Promise<Project[]> {
  const cached = await LocalStorage.getItem<string>(cacheKey("projects"));
  return cached ? (JSON.parse(cached) as { projects: Project[] }).projects : [];
}

async function saveRunning(entry: TimeEntry | null): Promise<RunningState> {
  let projectName: string | undefined;
  let projectColor: string | undefined;
  if (entry?.project_id) {
    const project = (await getCachedProjects()).find((p) => p.id === entry.project_id);
    projectName = project?.name;
    projectColor = project?.color;
  }
  const state: RunningState = { entry, projectName, projectColor, syncedAt: Date.now() };
  await LocalStorage.setItem(cacheKey("running"), JSON.stringify(state));
  return state;
}

/** Last known running state, without a request. */
export async function getCachedRunning(): Promise<RunningState | null> {
  const cached = await LocalStorage.getItem<string>(cacheKey("running"));
  return cached ? (JSON.parse(cached) as RunningState) : null;
}

/** Ask Toggl for the running timer (1 request, plus 1 the very first time for the workspace). */
export async function fetchRunning(): Promise<RunningState> {
  const ctx = await getContext();
  const entry = await request<TimeEntry>("GET", trackingPath(ctx, "current"));
  return saveRunning(entry);
}

/** Start a timer. Toggl stops any running timer automatically. */
export async function startTimer(input: {
  description: string;
  projectId?: number;
  tagIds?: number[];
}): Promise<RunningState> {
  const ctx = await getContext();
  const body: Record<string, unknown> = { description: input.description, type: "activity" };
  if (input.projectId) body.project_id = input.projectId;
  if (input.tagIds?.length) body.tag_ids = input.tagIds;
  const previous = (await getCachedRunning())?.entry;
  const entry = await request<TimeEntry>("POST", trackingPath(ctx, "start"), body);
  // Toggl stopped the previous timer for us; show it in Recent without refetching.
  if (previous && previous.id !== entry?.id) {
    await rememberStopped({ ...previous, duration: elapsedSeconds(previous) });
  }
  return saveRunning(entry);
}

/** Stop the running timer. Returns the stopped entry, or null if nothing was running. */
export async function stopTimer(): Promise<TimeEntry | null> {
  const ctx = await getContext();
  // The API rejects a stop without an explicit end time (400), and also an end that is not
  // after the start, so a timer stopped within a second of starting gets a 1s duration.
  const startedAt = (await getCachedRunning())?.entry?.start;
  const minEnd = startedAt ? new Date(startedAt).getTime() + 1000 : 0;
  const end = new Date(Math.max(Date.now(), minEnd)).toISOString();
  try {
    const entry = await request<TimeEntry>("POST", trackingPath(ctx, "stop"), { end });
    await saveRunning(null);
    if (entry) await rememberStopped(entry);
    return entry;
  } catch (e) {
    if (e instanceof TogglError && e.status === 404) {
      await saveRunning(null);
      return null;
    }
    throw e;
  }
}

export interface RecentState {
  /** Finished tracked entries, newest first. */
  entries: TimeEntry[];
  syncedAt: number;
}

const RECENT_DAYS = 14;
const PAGE_SIZE = 100;
const MAX_PAGES = 2;

function slim(e: TimeEntry): TimeEntry {
  return {
    id: e.id,
    description: e.description,
    start: e.start,
    duration: e.duration,
    project_id: e.project_id ?? null,
    tag_ids: e.tag_ids ?? (e.tags ?? []).map((t) => t.id),
    tags: (e.tags ?? []).map((t) => ({ id: t.id, name: t.name, color: t.color })),
  };
}

function isRunning(e: TimeEntry) {
  return e.duration === undefined || e.duration === null || e.duration < 0;
}

export async function getCachedRecent(): Promise<RecentState | null> {
  const cached = await LocalStorage.getItem<string>(cacheKey("recent"));
  return cached ? (JSON.parse(cached) as RecentState) : null;
}

async function saveRecent(entries: TimeEntry[]): Promise<RecentState> {
  const state: RecentState = { entries, syncedAt: Date.now() };
  await LocalStorage.setItem(cacheKey("recent"), JSON.stringify(state));
  return state;
}

/**
 * Recent entries and the running timer in one request: the time-entries list includes a
 * running timer if it started within the range. Planned-only entries (no start) are dropped.
 */
export async function fetchEntries(): Promise<{ running: RunningState; recent: RecentState }> {
  const ctx = await getContext();
  const from = new Date(Date.now() - RECENT_DAYS * 24 * 3600 * 1000);
  from.setHours(0, 0, 0, 0);
  const to = new Date(Date.now() + 3600 * 1000);

  const all: TimeEntry[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const qs = new URLSearchParams({
      date_from: from.toISOString(),
      date_to: to.toISOString(),
      per_page: String(PAGE_SIZE),
      page: String(page),
      order_by: "-start",
      include_taskless: "true",
    });
    const res = await request<{ data: TimeEntry[] }>(
      "GET",
      `/organizations/${ctx.organizationId}/workspaces/${ctx.workspaceId}/time-entries?${qs}`,
    );
    const data = res?.data ?? [];
    all.push(...data);
    if (data.length < PAGE_SIZE) break;
  }

  const tracked = all
    .filter((e) => e.start && !e.deleted_at)
    .sort((a, b) => new Date(b.start!).getTime() - new Date(a.start!).getTime());
  const runningEntry = tracked.find(isRunning) ?? null;
  const recent = await saveRecent(tracked.filter((e) => !isRunning(e)).map(slim));
  const running = await saveRunning(runningEntry ? slim(runningEntry) : null);
  return { running, recent };
}

/** Put a just-stopped entry at the top of the recent cache, without a request. */
async function rememberStopped(entry: TimeEntry) {
  const cached = await getCachedRecent();
  if (!cached) return;
  const entries = [slim(entry), ...cached.entries.filter((e) => e.id !== entry.id)];
  await LocalStorage.setItem(cacheKey("recent"), JSON.stringify({ ...cached, entries }));
}

/** Seconds elapsed since the entry started. */
export function elapsedSeconds(entry: TimeEntry, now = Date.now()): number {
  if (!entry.start) return 0;
  return Math.max(0, Math.floor((now - new Date(entry.start).getTime()) / 1000));
}

export function formatDuration(totalSeconds: number, withSeconds = false): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, "0");
  if (withSeconds) return `${h}:${mm}:${String(s).padStart(2, "0")}`;
  return `${h}:${mm}`;
}

export function entryTitle(entry: TimeEntry): string {
  return entry.description?.trim() || "(no description)";
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function entryKey(e: TimeEntry) {
  const tags = [...(e.tag_ids ?? (e.tags ?? []).map((t) => t.id))].sort((a, b) => a - b).join(",");
  return `${(e.description ?? "").trim().toLowerCase()}|${e.project_id ?? ""}|${tags}`;
}

/** One entry per distinct description + project + tags (newest kept), minus the running one. */
export function uniqueEntries(entries: TimeEntry[], running?: TimeEntry | null): TimeEntry[] {
  const seen = new Set<string>(running ? [entryKey(running)] : []);
  return entries.filter((e) => {
    const key = entryKey(e);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Restart a past entry: same description, project and tags. */
export function resumeEntry(e: TimeEntry): Promise<RunningState> {
  return startTimer({
    description: e.description ?? "",
    projectId: e.project_id ?? undefined,
    tagIds: e.tag_ids ?? (e.tags ?? []).map((t) => t.id),
  });
}
