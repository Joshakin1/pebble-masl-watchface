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

Suggested version: 1.3.0

### Added

- Where the game streams: a new top row item showing a two-letter code
  for the service, like `GZ` for Golazo or `YT` for YouTube. It shows up
  30 minutes before the start by default (adjustable from 5 minutes to
  2 hours, or any time) and stays through the game. It can have a spot of
  its own or switch into one, like heart rate does; sharing a spot with
  heart rate, it shows before kickoff and heart rate takes over once the
  game is live.
  With a team picked, "Show the stream for away games only" hides it
  when they're at home.

## 1.2.0 (2026-12-09)

### Added

- Game clock: live games show the period and time left, like
  "LIVE - 2nd 9:39". (#11)
- Time font: pick from LECO, LECO Bold, Bitham or Roboto Bold, in several
  sizes.
- Countdown and start time: shown together before the game.
- Other teams' live games: an option to follow the league's live game while
  your team isn't playing.
- Only show LIVE: a no-spoilers option that hides the period and clock.

### Fixed

- Halftime: now says "Halftime" instead of "3rd 15:00".
- Heart rate: now shows in the top row. (#12)
- Overtime with no spoilers: shows "LIVE" so a tie isn't given away.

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
