# Changelog

Each release's notes. The release workflow publishes the section that matches the version.

## New in 0.4.1: Share what's on is gone

- **Share what's on is removed.** It was built for one website and doesn't belong in the Hub everyone gets. If you turned it on in 0.4.0, nothing more is posted; you can delete the GitHub token you made for it.

## New in 0.4.0: Share what's on

- **Share what's on** (Settings › Hub › Share what's on, off until you turn it on): tell your own website what one live channel on your Jellyfin server is showing. Every 5 minutes, and when the show changes, the Hub posts the show's name and a still from the channel to a branch of a GitHub repo you choose. Your Jellyfin address and key never leave this PC; only the title, times and the picture are posted. Needs a GitHub token that can write to that one repo, and ffmpeg for a live still (without it, the guide picture is used).

## New in 0.3.0: The shared Burrow look

- **Nine looks for the Hub and its settings** instead of two: Classic, Dark, Sunrise, Lilac, Dusk, Midnight, Glass, Paper and Notebook, in Settings › Hub › Look. They come from [burrow-ui](https://github.com/vanir-hiem/burrow-ui), the look all the Burrow apps are moving to.
- **Plain lettering**: the yellow game-style titles are gone.
- **Glass is redrawn**: clear buttons, with an amber tint on the main one. "Glass, clear" is gone; if you had it, you get Glass. The backdrop no longer drifts, and TV care still shifts the picture every 10 minutes.
- **A wave outline and a magnetic pull in the settings window**, each with a switch. The TV screen stays still.
- The night screen is nearly black in every look.

## New in 0.2.0: Glass look and a Windows installer

- **A Glass look for the Hub screen and its settings**: Settings › Hub › Look › Glass (or Glass, clear). Frosted panels and pill scenes over a slow-drifting light of the Burrow colours.
- **A Windows installer**, `Burrow-Hub-Setup-<version>.exe`: no admin rights, a Start menu and desktop shortcut, and your settings in `%APPDATA%\burrow-hub` are kept when you uninstall or update.

## New in 0.1.0: First release

The Hub screen, per-person permissions, the 90-day activity log and the real-hardware proof, moved here from Burrow Buddy.
