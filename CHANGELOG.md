# Changelog

Each release's notes. The release workflow publishes the section that matches the version.

## New in 0.14.0: Dark colours, slowly moving

- **Six dark gradients for Glass:** Noir is black with smoky grey light. Ember glows red from below, and Amber, Jade, Cobalt and Amethyst are the same in gold, green, blue and violet.
- **The colours drift slowly** in every look that has a gradient. "No movement" in Settings holds them still, and so does the computer's own setting for less movement.
- **Sunrise is easy to read.** Words, buttons and marks are deep plum on a paler sky, in place of orange on orange.
- **Looks are one drop-down list** again.

## New in 0.13.2: Your desktop stays yours

- **Fixed:** updating from inside the app no longer puts a new icon on your desktop. Only a first install adds one, so an icon you moved or deleted stays that way.

## New in 0.13.1: A newer engine

- **Burrow Hub runs on Electron 45**, which still gets security fixes. The old one no longer did.
- Nothing looks or works differently, and your settings and saved keys stay as they are.

## New in 0.13.0: Colour behind Glass

- **Glass has colour.** It lies over a gradient you pick: Aurora, Sunset or Tide, in Settings under Look. The TV screen follows.
- **Clear glass** lets more of that colour through.
- Small print and marks in Glass are lighter, so they read easier.

## New in 0.12.0: A calmer Hub

- **The Hub has a new look.** Lines instead of boxes, and one glowing thread under the scene, the input and the alarm mode you are on. Lights have sliders you can drag, and every state has a mark with a word beside it.
- **Settings are sections that open.** A sentence at the top says whether the Hub is showing and how many devices answered. Each section shows how it stands before you open it.
- **Look has three simple choices.** The thread's colour, No movement, and Magnetic pull. The outline and its wave are gone.
- **A full panel says so.** Its heading shows how much is still below, for example "4 more", and it stays where you scrolled it.
- **Two new looks**, Burrow and Daylight. A new install opens in Burrow. Already have it? Your look, colour and pull stay as they are. Cyan and Black now follow the look.
- **PlayStations and Xboxes always show both buttons**, Wake and Rest mode, with the one that can't be used dimmed.
- **Fixed:** Settings said the Hub was hidden while it was showing, and now keeps itself up to date while it's open.
- **What nobody knows is not "all good".** A server that was not checked, a person not seen yet and a TV that does not answer now say so.
- **Leaving and Disarm open on Cancel**, like the Ring alarm, so pressing Enter once too often does nothing.
- Your layout, rooms, devices, automations and who can do what are unchanged, and so is how the Ring alarm works.

## New in 0.11.0: Make it yours

- **A Look card in Settings.** Skin, outline, wave animation, magnetic pull and, new here, the outline's colour, all in one place.
- **The outline and its wave are separate now.** Turn off Wave animation to keep a still outline.
- **A new install opens in Glass.** Already have it? Your look stays as it is.

## New in 0.10.0: Arrange your Hub

- **Move and resize the panels.** Press Arrange at the top right of the Hub, drag a panel to its new place and drag an edge to resize it. The others make room.
- **Take panels off.** × removes one, and its button at the top brings it back.
- **Undo and Usual layout** put things right. Done saves the layout, and so does leaving it alone for three minutes.
- **Panels fit their size.** Low camera panels show up to three pictures in a row, narrow lists use one column, and a panel with more than fits scrolls.
- The clock, weather, people and scenes stay at the top, and the night screen stays as it is.
- Anyone at the Hub screen can arrange it. To stop that, change "Arrange the panels" under Who can do what.

## New in 0.9.0: More game consoles

- **PS5, Xbox and Switch join the PS4.** Add and remove up to six consoles in Settings › Hub › Game consoles, each with its own name and room. Find consoles looks for PlayStations and Xboxes that are on.
- **PS5.** Shows whether it's on, wakes it and puts it to rest mode. Pair it once: sign in on Sony's own page, paste the address you end on, then type the code from the PS5. The Hub never sees your password.
- **Xbox One and Series X/S.** Turns on and off over your own network, without a Microsoft account. To turn it off, the Xbox has to allow connections from any device; the page says where. It doesn't show which game is running.
- **Switch and Switch 2.** Shows whether it's on the Wi-Fi. Nintendo doesn't let other apps control it.
- **Scenes and reminders cover every console.** Movie night rests the ones in the movie room, Bedtime and Leaving rest them all, and "still on" names each one. A Switch is left alone.
- Your PS4 keeps its address, room and pairing.

## New in 0.8.0: More cameras

- **Ring.** Cameras and doorbells with their last picture, motion and rings at the door, in Settings › Hub › Ring. Sign in once with the code Ring sends.
- **The Ring alarm.** See whether it's off, on Home or on Away, which doors and windows are open, and change it. Phones ask for the PIN, the TV screen can't change it unless you allow that under Who can do what, and Bedtime and Leaving never touch it. The Hub never skips an open door, and can't sound the siren.
- **Reolink.** Cameras, recorders and Home Hubs straight over your own network, with motion. No Reolink account needed. Battery cameras need a Home Hub or recorder.
- **Google Nest.** Tap for a picture. Google charges each household US$5 once and has a long setup, which the page walks through. Google doesn't let other apps arm these cameras, and the Hub doesn't show their motion.
- **All brands together** on the Hub screen, up to six at a time with the latest motion first. Cameras on batteries only take a picture when you tap.
- Your Blink cameras and their rooms stay as they are.
- The new brands were tested against stand-ins, not real cameras yet.

## New in 0.7.0: More TVs

- **Add and remove TVs.** The Hub has room for four, in Settings › Hub › TVs. **Find TVs** looks for them on your network, so you don't have to hunt for an address.
- **Samsung, LG and Roku next to Sony.** Turn them on and off, switch inputs, open Jellyfin or YouTube, and change the volume. Samsung (2016 on) and LG (2014 on) pair by picking Allow on the TV. A Roku needs one setting, which the page names. Your Sony TVs and their keys carry over as they are.
- **Samsung and Roku only turn the volume up and down.** They don't tell the Hub how loud they are.
- **Turning a TV on now waits until it's really on**, and says which TV setting to check when it doesn't wake.
- **The TV screen fits up to four TVs**, and long input names no longer push the volume buttons off the card.
- The new brands were tested against stand-ins, not real TVs yet.

## New in 0.6.0: People and calendars

- **Add and remove people.** The Hub has room for six. Each new person gets their own colour. Removing someone takes their calendars off the Hub and leaves shared calendars, chores and list items alone. The first person runs the Hub, so they stay, but can be renamed.
- **Shared and personal calendars.** A person can have several calendars, and a shared one belongs to everyone. You can move a calendar to someone else, rename it or remove it. The link you already saved keeps working.
- **iCloud, Outlook and Proton too, not only Google.** Paste the calendar's link. The page shows where to find it for each service, checks it before saving, and says what to copy if it was the wrong one.
- **Overlapping events get their own rows** on the TV's timeline, up to eight rows, each in its person's colour.
- **Outlook times are right in more time zones.**

## New in 0.5.0: Updates inside the app

- **Updates install from inside the Hub.** Settings › Updates shows your version. When a new one is out, press **Update and restart**: it downloads, is checked against its published SHA-256, installs, and the Hub opens again. The old installer is deleted. This is the last version you need to download yourself.
- **Weather works again.** Picking your town now saves, and the Hub screen shows the new weather straight away.
- **Blink sign-in is clearer.** It says whether the code went by email, text or another way, lets you **send the code again**, choose another way Blink offers, or go back and **use a different account**.
- **Settings reach the Hub screen at once**, and a setting that fails says so instead of looking saved.
- **Check every device** now has its own small card. The proof record around it (uptime, runs and minutes saved) is gone from this app.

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
