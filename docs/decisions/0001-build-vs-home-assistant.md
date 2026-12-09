# 0001: Build the Hub instead of adopting Home Assistant

- **Status:** accepted
- **Recorded:** 2026-12-08, after the Hub shipped (0.19.0 to 0.25.0), to write down the reasoning

## Context
The household wanted one screen on the TV for lights, TVs, the console, cameras, weather and two calendars, usable
by anyone in the house without handing over an admin login. The PC under the TV already ran Burrow Buddy and its
notifier, keys and settings.

## Options considered

| Option | For | Against |
| --- | --- | --- |
| **Home Assistant** | Thousands of integrations; a large community; dashboards out of the box | A second always-on system to run and update; per-person limits are coarse (admin or not), not per action with a PIN; its dashboards don't show the clan and media data the screen also needed |
| **Each vendor's own app** | Nothing to build | The problem as it stood: five apps, one person who knew them all |
| **Build on the existing app** | Reuses the PC, keys, notifier and settings already running; per-action permissions with PIN, an activity log and a proof record designed in from the start; one screen that also shows clan and media data | Fewer integrations; device code to maintain (Blink has no public API and may change) |

## Decision
Build the Hub on the existing app, keep each device in its own module, and put the governance (permissions,
activity log, proof) in small modules with tests.

## Consequences
- Adding a device type means writing a module; Home Assistant would have had it already.
- When Blink changes its sign-in, the Hub shows "needs an update" rather than failing silently.
- The permission model and activity log are the Hub's own, so they can be tested and explained cell by cell (see [permissions.md](../permissions.md)).
- If the device list grows well beyond today's, revisit: run Home Assistant for the devices and keep this screen and its permissions on top.
