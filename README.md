# Burrow Hub

A smart home screen for a TV or second monitor. One full-screen window shows every room's lights, the TVs and
game console, the cameras, the weather and both households' calendars, with one-tap scenes. Anyone in the house
can use it, and **each person, phone and the shared screen can do only what its role allows**. Every action,
allowed or blocked, goes in a 90-day activity log.

![The Hub screen](docs/screenshots/hub.png)

| | |
| --- | --- |
| **Built** | Dec 5 to Dec 8, 2026, as part of Burrow Buddy (0.19.0 Hub mode; 0.25.0 permissions, activity log and proof) |
| **Stack** | Electron 33, plain JavaScript, [burrow-core](https://github.com/vanir-hiem/burrow-core) for settings, encrypted keys and notifications, [burrow-ui](https://github.com/vanir-hiem/burrow-ui) for the look |
| **Devices** | Philips Hue, Sony Bravia TVs (IP control), PS4 (Second Screen protocol), Blink cameras, Jellyfin, National Weather Service, Google Calendar (iCal) |
| **My role** | Product owner: requirements, every design decision, review and acceptance of every change. Built by directing Claude Code (see [How this was built](#how-this-was-built)). |

## The problem
Lights, TVs, the console, cameras, weather alerts and two people's calendars each lived in their own app. Only
one person knew how to drive them all, and handing someone your phone or an admin login isn't a security model.

## What it does
- **Rooms**: every Hue light per room (tap to switch, drag for brightness, colour crystals), the TVs and console in that room, and whether the camera there is armed.
- **Scenes**: Movie night (with a three-film picker), Raid night, Bedtime and Leaving.
- **Screens**: TV power, input and volume, what the PS4 is playing and for how long today, and what Jellyfin is playing.
- **Cameras**: last picture and today's motion. A fresh snapshot only on tap, to save camera battery.
- **Day view**: weather with National Weather Service warnings, and both calendars on one timeline.
- **Home life**: a shared list, chores and timers, who's home, and a few automations (patio light follows the sun, lights dim with the movie, a 1 AM "still on" check, TV burn-in care).
- **It stays out of the way**: the window sits under everything else on that screen but still takes clicks, and puts itself back after Win+D.

## Governance
The part of the Hub that matters most for a shared device.

### Who can do what
Each cell is **allowed**, **needs the PIN**, or **not allowed**, and the main process enforces it for every action
from phones and the shared screen, not just the buttons the UI shows. The full table and the rules behind it are
in [docs/permissions.md](docs/permissions.md).

| Action | Owner | Household member | Shared TV screen |
| --- | --- | --- | --- |
| Lights, scenes, TVs, lists | allowed | allowed | allowed |
| Leaving scene | PIN | PIN | not allowed |
| Arm or disarm cameras | PIN | PIN | not allowed |
| Camera snapshot | allowed | allowed | not allowed |
| Server details | always | not allowed | not allowed |
| Hub settings and pairing | this PC only | not allowed | not allowed |

Wrong PINs count toward a lock (5 tries, 15 minutes).

### Activity log
Every Hub action from the screen, phones, settings and automations, blocked ones included: who, from where, what
and the result. Kept 90 days on the PC, with CSV export. It never stores camera images, PINs or IP addresses
(addresses are blanked before a row is written).

### Proof on real hardware
While the Hub is on, it notes once a minute that it's running and whether each set-up device answered a
**read-only** check (Hue light list, TV power status, PS4 on the LAN, Blink sign-in). It counts every automation and
scene run, and estimates minutes saved from the owner's own minutes per item. *Copy summary* gives numbers only:
no names, rooms, devices or addresses.

![Settings: Proof](docs/screenshots/settings.png)

*A 14-day run on the real devices started Dec 8, 2026; its uptime and minutes-saved results go here when it ends.*

## Security
- Device keys (Hue, Sony, PS4, Blink) are encrypted with the OS keychain through burrow-core and never written to settings, logs or exports. The Blink password is sent to Blink once and never saved; only its sign-in token is kept, encrypted.
- Device checks only read.
- The Hub window and the settings window each get a narrow bridge (Electron context isolation, no Node in the page, navigation and new windows blocked).

## Architecture

```mermaid
flowchart LR
  subgraph PC["This PC (Electron main process)"]
    H[src/home<br/>devices, scenes,<br/>automations] --> P{perms.cell}
    P -->|allowed| D[Hue · Sony · PS4 · Blink]
    P -->|every action| A[(Activity log<br/>90 days)]
    H --> PR[(Proof<br/>per-minute checks)]
    C[burrow-core<br/>settings · encrypted keys] --> H
  end
  S[Hub screen] -->|hub:invoke| P
  ST[Settings window] -->|settings:invoke| H
```

- `src/main.js`: the Hub window, the settings window, the tray and the two IPC bridges.
- `src/home/`: one module per device plus `perms.js` (who can do what), `audit.js` (activity log) and `proof.js` (reliability record).
- `src/hub/`: the Hub screen. `src/settings/`: pairing, people, permissions, proof and activity.

## Run it
Windows 10 or 11 and Node 20+.

```
npm install
npm start
```

The settings window opens on first run. Turn the Hub on, pick the screen, and pair each device. To try it
without touching real settings: `set BURROW_USER_DATA=%TEMP%\hub-demo` before `npm start`.

## Tests

```
npm test
```

11 tests cover the permission rules (roles, least-privilege defaults, locked cells, no PIN on the shared
screen, refusing unknown people and actions), the activity log (blocked actions recorded, addresses blanked,
90-day trim, CSV) and the proof numbers (uptime, runs, the owner's minutes, a names-free summary).

## Why build it
Home Assistant was the obvious alternative. Why this exists anyway is in
[docs/decisions/0001-build-vs-home-assistant.md](docs/decisions/0001-build-vs-home-assistant.md).

## How this was built
I directed [Claude Code](https://claude.com/claude-code), an AI coding agent, through a gated process: a clickable
mock-up with numbered design decisions, my approval of each, then a draft pull request listing what was and wasn't
tested, which I reviewed before it merged. Claude is credited as co-author on the commits it wrote.

## Family of apps
[burrow-buddy](https://github.com/vanir-hiem/burrow-buddy) (clan companion) ·
[burrow-server](https://github.com/vanir-hiem/burrow-server) (video archive) ·
[burrow-core](https://github.com/vanir-hiem/burrow-core) (shared foundation). When burrow-buddy runs alongside,
the Hub's calendar also shows clan events and its Server tile shows server health.

## License
MIT
