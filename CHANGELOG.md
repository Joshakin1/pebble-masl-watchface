# Changelog

Changes to the MASL Watchface, newest first. Anything merged that isn't in
the Pebble appstore yet goes under **Unpublished**. When you publish, rename
that heading to the new version and date, set the same version in
`package.json`, and start a fresh **Unpublished** section above it.

## Picking the version number

Count from the last published version, using the biggest kind of change
listed under Unpublished:

- **Major** (1.x.x → 2.0.0): users lose something or have to set things up
  again, e.g. a setting removed or the saved settings reset.
- **Minor** (1.1.x → 1.2.0): anything new users can see or turn on.
- **Patch** (1.1.0 → 1.1.1): only fixes, with no new features.

## Unpublished

Suggested version: **1.2.0** (it has a new feature).

### Added

- The game bar shows the game clock during live games, as time left in the
  period like the arena clock: "LIVE - 2nd 9:39". It's as of the last score
  update, so it doesn't tick between updates. Where the line is too wide for
  the screen, "LIVE - " is dropped. (#11)
- A font and size for the time, under Look in settings: LECO (42 or 28),
  LECO Bold (38, 36 or 32), Bitham (42 or 34) or Roboto Bold (49), all built
  into the watch. The default stays LECO 42. If the time is too wide for the
  screen in the chosen size, the next size down is used.
- With two league games live at once, the face shows the one closest to
  the end: the one in the later period, or with both in the same period,
  the one with less time left on the game clock. To keep two close games
  from swapping back and forth, the game showing stays unless the other is
  more than a minute closer to the end.
- Other teams' live games, under Team and game in settings: while other
  teams are playing and yours isn't, show their game in your team's look or
  with both teams' logos. It can be only on days your team doesn't play (the
  default once it's turned on) or whenever your team's game isn't live. Your
  own live game always comes first. Off by default.
- A countdown with the start time: "Countdown and start time" under "Before
  the game, show". The start time moves up next to the opponent, "@ Wave -
  Sat 7:05pm" over "in 3d 4h", or "@ Wave - 7:05pm" on game day. Where
  that's too wide for the screen, the weekday is dropped.
- "Only show LIVE during games", under Live games in settings while Show
  scores is off: the game bar says just "LIVE" for the whole game, with no
  period or clock. Off by default.

### Fixed

- At halftime the game bar showed "3rd 15:00", since the ticker lists the
  3rd during the break. It now says "Halftime".
- Heart rate never showed, either in its own top row spot or when it was set
  to take over a spot during your team's live games. (#12)
- In overtime the game bar showed only "OT1", with no clock, since the
  game page names the period "OT1" rather than a number. It now shows the
  overtime clock, "OT1 9:54".
- With no spoilers, the game bar still said "OT1" (or the shootout) during
  extra time, which gave away that the game was tied. It now says just
  "LIVE" then. With scores on, overtime shows as before.

## 1.1.0 (2026-11-19)

### Added

- Larger text: available for the top row, the game bar, or both.
- Battery percentage: shown on its own or alongside the battery icon.
- UV index: a new top-row option that can be set to appear only when UV
  levels are high.
- Quick View: an option to keep the team's logo visible on screen. (#9)

## 1.0.0 (2026-11-17)

First appstore release. The listing's description:

A watchface for Major Arena Soccer League fans. Pick your team and its logo
fills the face, with the next game underneath. Don't pick a team to get the
league's next game, with both logos on a split background.

### Game bar

- Before the game: opponent, date and start time, or a countdown ("in 2h
  05m"). Shows "Today" on game day.
- During the game: period and clock, plus the live score. (not tested yet)
- No-spoilers mode (the default) shows the period and clock but not the
  score.
- After the game: the final score for a few hours (when scores are on).
- Start times in Eastern, your time zone, or the home team's.

### Your face, your way

- Split view: both teams' logos and colors.
- Team or custom colors for the background and the game bar.
- A top row with three spots for the date, weather, battery, Bluetooth,
  steps, heart rate or Quiet Time.
- Spots can switch on their own: the battery when it's low, Bluetooth when
  your phone disconnects, heart rate while your team is playing.
- Nine date formats, 12/24 hour time, and optional seconds (always on, or
  only while the backlight is on).
- Optional weather where you are (temperature, icon or both), from
  Open-Meteo.
- Home games only, if that's all you want to see.

### Battery-friendly

Your phone does the fetching. The watch checks about once an hour between
games and more often during live games. Seconds and the seconds countdown
are off by default.

Works on Pebble Time, Time Steel, Time Round, Pebble 2, Pebble 2 Duo, Pebble
Time 2 and Pebble Round 2 (color, black-and-white and round). Only tested on
Pebble Time 2 hardware.

Built with AI assistance (Claude) and reviewed and tested by me.

Unofficial fan project. Not affiliated with or endorsed by the MASL, its
teams or DigitalShift. Team logos belong to their owners.
