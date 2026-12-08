# Toggl 2.0 for Raycast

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

## API quota

The free plan allows 30 requests an hour, and running out returns HTTP 402. To stay under it:

- The organization and workspace are fetched once and cached.
- Projects and tags are cached for an hour. In Start Timer, ⌘R reloads them.
- The menu bar refreshes every minute to update the clock, but asks Toggl only every **Menu Bar Sync** minutes (default 10, minimum 5). That's about 6 requests an hour.
- Opening Start/Stop Timer makes one request, which returns both recent entries and the running timer. If you reopen it within a minute, it uses the cached data.
- Start and stop each use one request and update the menu bar from that response, without asking again. The menu bar's Resume list comes from the cache.
- Timers started or stopped somewhere else show up at the next sync, or right away if you click "Sync with Toggl Now".

API docs: https://engineering.toggl.com/docs/focus/
