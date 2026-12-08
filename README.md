# Toggl 2.0 for Raycast

> [!NOTE]
> I've tried to use Toggl via Raycast, but the [official extension](https://www.raycast.com/franzwilhelm/toggl-track) was developed for Toggl Track, now legacy-ish version of Toggl. This extension is built for the Toggl 2.0 (aka Toggl Focus). It includes data region selection (US|EU). I've built it because the Toggl UX can be cumbersome at times — and a lot of the time, I just want to quickly start/stop some timer via keyboard shortcuts and continue my work. Hope this helps anyone looking for this as well. (Disclaimer: vibe coded with claude).

Start, view and stop timers in Toggl 2.0 (Focus), with the running timer in the macOS menu bar. Works with both EU and US data regions.

## Commands

- **Start/Stop Timer**: the main command, one list with three parts:
  - **Running**: the current timer with a live clock. ⏎ stops it.
  - **New**: type `Write report @ecotest #research` in the search bar and press ⏎ to start it. Projects match while ignoring case, spaces and punctuation, and a unique prefix is enough (`@fit` matches Fitness). Tags that don't exist yet are created. ⌘N opens a full form instead.
  - **Recent**: one row per distinct description + project + tags from the last 14 days. ⏎ resumes it with the same project and tags, and ⌘D opens the form pre-filled. The search bar filters this list, and `@project` narrows it to that project.

  The window title shows today's tracked total. ⌘⇧S stops the running timer from any row, and ⌘R syncs.
- **Quick Stop Timer**: stops the running timer, with no window.
- **Menu Bar Timer**: shows elapsed time and the timer's title, plus Stop and a Resume list of recent entries.

## Setup

1. Create an API key in Toggl 2.0 under Profile → API key (`toggl_sk_...`).
2. Paste it into the extension's preferences and choose a data region (the default is EU).
3. Enable **Menu Bar Timer**.

To show the menu bar icon only while a timer runs, turn off **Show menu bar icon when idle** in the extension settings.

## API quota

The free plan allows 30 requests an hour, and running out returns HTTP 402. To stay under it:

- The organization and workspace are fetched once and cached.
- Projects and tags are cached for an hour. In Start Timer, ⌘R reloads them.
- The menu bar refreshes every minute to update the clock, but asks Toggl only every **Menu Bar Sync** minutes (default 10, minimum 5). That's about 6 requests an hour.
- Opening Start/Stop Timer makes one request, which returns both recent entries and the running timer. If you reopen it within a minute, it uses the cached data.
- Start and stop each use one request and update the menu bar from that response, without asking again. The menu bar's Resume list comes from the cache.
- Timers started or stopped somewhere else show up at the next sync, or right away if you click "Sync with Toggl Now".

API docs: https://engineering.toggl.com/docs/focus/

## Releasing

Versions follow [Semantic Versioning](https://semver.org) and are listed in [CHANGELOG.md](CHANGELOG.md), in the format the Raycast Store expects: newest first, one `## [Title] - date` heading per release, with the version at the start of the title.

1. Add a heading at the top of `CHANGELOG.md`, such as `## [1.2.0 - Short Summary] - {PR_MERGE_DATE}`, with the changes below it. When the release goes to the Raycast Store, `{PR_MERGE_DATE}` is replaced by the date the Store merges it. For a GitHub-only release, write today's date instead.
2. Commit, then run `npm version <patch|minor|major>`. It bumps `package.json`, commits, and tags `vX.Y.Z`.
3. Push with tags: `git push --follow-tags`.
