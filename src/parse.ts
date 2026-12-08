/**
 * Parses quick-entry text like "Write report @project #research #deep-work".
 *
 * - "@name" picks a project. Matching ignores case, spaces and punctuation, so "@BigClient"
 *   or "@big-client" both match the project "Big Client". An exact match wins; otherwise a
 *   unique prefix ("@fit" → "Fitness") is accepted.
 * - "#name" adds a tag. Existing tags match the same way (exact only); anything else is
 *   reported as a new tag to create.
 * - Tokens are removed from the description; the rest is collapsed into single spaces.
 */

export interface Named {
  id: number;
  name: string;
}

export interface ParsedEntry<P extends Named, T extends Named> {
  description: string;
  projectToken?: string;
  project?: P;
  /** Set when "@token" matched no project, or matched several. */
  projectError?: string;
  tags: T[];
  newTags: string[];
}

const TOKEN = /(^|\s)([@#])([^\s@#]+)/g;

export function normalize(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function matchProject<P extends Named>(token: string, projects: P[]): { project?: P; error?: string } {
  const key = normalize(token);
  if (!key) return { error: `Empty project name "@${token}"` };
  const exact = projects.filter((p) => normalize(p.name) === key);
  if (exact.length === 1) return { project: exact[0] };
  const candidates = exact.length > 1 ? exact : projects.filter((p) => normalize(p.name).startsWith(key));
  if (candidates.length === 1) return { project: candidates[0] };
  if (candidates.length === 0) return { error: `No project matches "@${token}"` };
  return { error: `"@${token}" matches ${candidates.map((p) => p.name).join(", ")}` };
}

export function parseEntry<P extends Named, T extends Named>(
  text: string,
  projects: P[],
  tags: T[],
): ParsedEntry<P, T> {
  let projectToken: string | undefined;
  const tagTokens: string[] = [];

  const description = text
    .replace(TOKEN, (_m, lead: string, sigil: string, name: string) => {
      if (sigil === "@")
        projectToken = name; // last one wins
      else tagTokens.push(name);
      return lead;
    })
    .replace(/\s+/g, " ")
    .trim();

  const result: ParsedEntry<P, T> = { description, projectToken, tags: [], newTags: [] };

  if (projectToken !== undefined) {
    const { project, error } = matchProject(projectToken, projects);
    result.project = project;
    result.projectError = error;
  }

  const seen = new Set<string>();
  for (const token of tagTokens) {
    const key = normalize(token);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const existing = tags.find((t) => normalize(t.name) === key);
    if (existing) result.tags.push(existing);
    else result.newTags.push(token);
  }

  return result;
}

/** Build quick-entry text ("desc @Project #tag") that parses back to the same entry. */
export function toQuickText(description: string, projectName?: string, tagNames: string[] = []): string {
  const squash = (s: string) => s.replace(/[\s@#]+/g, "");
  return [description.trim(), projectName ? `@${squash(projectName)}` : "", ...tagNames.map((t) => `#${squash(t)}`)]
    .filter(Boolean)
    .join(" ");
}
