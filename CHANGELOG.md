# Toggl 2.0 Changelog

## [1.1.0 - Hide the Idle Menu Bar Icon] - 2026-12-08

- Added the **Show menu bar icon when idle** setting (on by default). Turn it off to show the menu bar icon only while a timer is running.

## [1.0.0 - Initial Version] - 2026-12-08

- **Start/Stop Timer** command with the running timer, quick start and recent entries in one list.
  - Start a timer from the search bar with `Description @project #tag`. Project names match fuzzily, and new tags are created on the fly.
  - Resume any recent entry (last 14 days) with its project and tags, or open it pre-filled in a form.
  - Full start form (⌘N), stop from any row (⌘⇧S), and today's tracked total in the window title.
- **Quick Stop Timer** command that stops the running timer without opening a window.
- **Menu Bar Timer** command with the running timer's title and elapsed time, Stop, a Resume list of recent entries, and "Sync with Toggl Now".
- Monochrome hourglass menu bar icon for light and dark menu bars.
- Support for the EU and US data regions.
- Caching that keeps the extension within the free plan's limit of 30 API requests an hour, with a configurable **Menu Bar Sync** interval.
