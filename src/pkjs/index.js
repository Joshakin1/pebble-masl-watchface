// MASL Watchface - phone-side component (PebbleKit JS)
// Fetches the MASL score ticker from DigitalShift, picks the one game the face
// should show (the selected team's next or live game, or the league's next
// game when no team is selected), and sends it to the watch in one message.
// Display settings go in a message of their own, only when the face starts
// and when the settings page closes, so game updates stay small. The watch
// keeps the last value of every key it was sent.
// The watch asks for a refresh when the delay sent with each game runs out.
// When weather (or the UV index) is on, it also sends the temperature,
// conditions and UV index where the phone is, from Open-Meteo, at most every
// half hour.

var TEAMS = require('./teams');
var TIME_FONTS = require('./time-fonts');

var TICKER_URL = 'https://web.api.digitalshift.ca/partials/score-ticker';
// One game's page, which has the game clock the ticker leaves out.
var GAME_URL = 'https://web.api.digitalshift.ca/partials/stats/game?game_id=';
// Public site token embedded in maslsoccer.com. If the face starts showing
// "Error 401/403", grab a fresh ticket from DevTools and paste it here.
var TICKET = 'sBo7AT5RH6DLyYeFtGiJvpXa_JsGl9LIj8dSnDZTEwj5gPgukowAIc9Swg-t9T6dgm0IUwtnCacatO0TAb05PNqb';

// Free, no key needed. Coordinates are rounded to about a kilometer.
var WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';

// Game states, as sent to the watch in State.
var NONE = 0, SCHEDULED = 1, LIVE = 2, FINAL = 3;

// Refresh delays in minutes, sent to the watch in Refresh.
var IDLE_REFRESH = 60;       // between games
var LIVE_NO_SCORES = 5;      // live game, scores hidden: just watch for the end
var FINAL_REFRESH = 30;      // showing a final score
var ERROR_REFRESH = 15;
// A scheduled game this long past its start without going live is treated as
// postponed or stale and skipped.
var STALE_MS = 4 * 3600 * 1000;
// With scores on, a final stays up this long after its start time.
var FINAL_SHOW_MS = 6 * 3600 * 1000;
// Minutes between weather updates. While weather is on, the watch asks at
// least this often.
var WEATHER_REFRESH = 30;

// Weather icons, as sent to the watch in WeatherIcon. Keep in sync with the
// WX_* enum in main.c.
var WX_SUN = 1, WX_MOON = 2, WX_PARTLY_SUN = 3, WX_PARTLY_MOON = 4, WX_CLOUD = 5,
    WX_FOG = 6, WX_RAIN = 7, WX_SNOW = 8, WX_STORM = 9;

var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
              'August', 'September', 'October', 'November', 'December'];
var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

var SETTINGS_KEY = 'settings';
var DEFAULTS = {
  team: '', view: 'logo', homeOnly: false, noTeamGame: 'status',
  otherLive: 'off', otherLiveWhen: 'offDay', mode: 'time', timeZone: 'eastern',
  showScores: false, liveOnly: false, liveInterval: 1, barColor: 'primary', customColor: 0x00AAAA,
  battery: 'always', seconds: false, secondsBacklight: false, countdownDetail: 'hours',
  bgColor: 'team', customBg: 0x000000, weather: 'off', tempUnits: 'f',
  zoneLeft: 'weather', zoneMiddle: 'date', zoneRight: 'status', middleAlign: 'balanced',
  bluetooth: 'disconnected', dateFormat: 'dayMonthDate', dateDrop: 'month',
  gameClock: 'watch', liveHeartRate: false, liveHeartRateZone: 'off',
  lowBatteryZone: 'off', disconnectedZone: 'off', quietTimeZone: 'off',
  batteryLow: 40, batteryCritical: 20, batteryText: 'icon',
  uvShow: 'high', uvHigh: 6, uvZone: 'off', streamLead: 30, streamZone: 'off',
  streamAwayOnly: false,
  largeBar: false, largeRow: false, quickView: 'slide',
  timeFont: 'leco', timeSizes: {}
};

// A spot that switches when something matters, as sent to the watch: 0 for
// off, or 1 + the watch's ZONE_* index.
function swapZone(v) {
  return Math.max(0, ['off', 'left', 'middle', 'right'].indexOf(v));
}

// What a top row zone can hold, in the order of the watch's ITEM_* enum.
var ZONE_ITEMS = ['none', 'date', 'weather', 'battery', 'bluetooth', 'status', 'steps',
                  'heartRate', 'quiet', 'uv', 'stream'];
// Date formats, in the order of the watch's DF_* enum.
var DATE_FORMATS = ['dayMonthDate', 'dayDate', 'monthDate', 'dateMonth', 'dayMD', 'dayDM',
                    'md', 'dm', 'iso'];

function loadSettings() {
  var s = {};
  try {
    s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
  } catch (e) { /* use defaults */ }
  // Before the top row had zones, the middle's position was the date's.
  if (!('middleAlign' in s) && 'dateAlign' in s) s.middleAlign = s.dateAlign;
  var out = {};
  for (var k in DEFAULTS) out[k] = k in s ? s[k] : DEFAULTS[k];
  return out;
}

function teamInfo(name) {
  for (var i = 0; i < TEAMS.length; i++) {
    if (TEAMS[i].name === name) return TEAMS[i];
  }
  return null;
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
          .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}

function stripTags(s) {
  return decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseTeam(chunk) {
  var nameMatch = chunk.match(/<img[^>]*>([^<]*)/);
  var name = nameMatch ? decodeEntities(nameMatch[1]).trim() : '';
  if (!name) name = stripTags(chunk).split(' ')[0] || '?';
  // Scores aren't in the feed yet (preseason). Look for any element whose
  // class contains "score" followed by a number inside this team's block.
  var scoreMatch = chunk.match(/class="[^"]*score[^"]*"[^>]*>\s*(?:<[^>]*>\s*)*(\d+)/);
  return { name: name, score: scoreMatch ? +scoreMatch[1] : -1 };
}

// Whether US daylight saving time is in effect on the given date: it runs
// from the second Sunday in March to the first Sunday in November. The site
// labels every time "EST", but games after the March change are assumed to
// be EDT.
function isDst(year, month, day) {
  var sunday = function (m, n) {
    var first = new Date(Date.UTC(year, m, 1)).getUTCDay();
    return 1 + (7 - first) % 7 + 7 * (n - 1);
  };
  return (month > 2 || (month === 2 && day >= sunday(2, 2))) &&
         (month < 10 || (month === 10 && day < sunday(10, 1)));
}

// "6:05pm" style, matching the site.
function formatTime(h, m) {
  return ((h + 11) % 12 + 1) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? 'am' : 'pm');
}

// The phone's short zone name ("CST"), or '' if the JS engine can't say.
function zoneName(d) {
  try {
    var m = d.toLocaleTimeString('en-US', { timeZoneName: 'short' }).match(/ ([A-Z]{2,5})$/);
    return m ? m[1] : '';
  } catch (e) {
    return '';
  }
}

// Turn an aria-label start ("November 27, 2026 at 6:05pm") from Eastern into
// a Date, or null if it doesn't parse.
function startTime(label) {
  var m = label.match(/^(\w+) (\d+), (\d{4}) at (\d{1,2}):(\d{2})\s*([ap]m)/i);
  var month = m ? MONTHS.indexOf(m[1]) : -1;
  if (month === -1) return null;
  var year = +m[3], day = +m[2];
  var hour = +m[4] % 12 + (/pm/i.test(m[6]) ? 12 : 0);
  var offset = isDst(year, month, day) ? 4 : 5;
  return new Date(Date.UTC(year, month, day, hour + offset, +m[5]));
}

// "Sat 11/28": short enough to share the bar's top line with the opponent.
function dayText(weekday, month, date) {
  return DAYS[weekday] + ' ' + (month + 1) + '/' + date;
}

// Start day and time in a fixed US zone `hoursBehind` UTC in standard time,
// e.g. { day: 'Sat 11/28', time: '6:05pm CST' }.
function zonedText(start, hoursBehind, letter) {
  var dst = isDst(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  var d = new Date(start.getTime() - (hoursBehind - (dst ? 1 : 0)) * 3600 * 1000);
  return {
    day: dayText(d.getUTCDay(), d.getUTCMonth(), d.getUTCDate()),
    time: formatTime(d.getUTCHours(), d.getUTCMinutes()) + ' ' + letter + (dst ? 'DT' : 'ST')
  };
}

// timeZone: 'eastern' (as listed), 'local' (the phone's zone) or 'home' (the
// home arena's zone; unknown teams fall back to Eastern).
function startText(start, home, timeZone) {
  if (timeZone === 'local') {
    var zone = zoneName(start);
    return {
      day: dayText(start.getDay(), start.getMonth(), start.getDate()),
      time: formatTime(start.getHours(), start.getMinutes()) + (zone ? ' ' + zone : '')
    };
  }
  var info = timeZone === 'home' ? teamInfo(home) : null;
  return info ? zonedText(start, info.zone[0], info.zone[1]) : zonedText(start, 5, 'E');
}

// Where a game streams, from its "Watch Live" link, as the two-letter code
// the top row's Stream item shows. Finished games drop the link.
var STREAMS = [
  [/golazo/i, 'GZ'],
  [/yahoo\.com/i, 'Y!'],
  [/(^|\.)si\.com/i, 'SI'],
  [/youtube\.com|youtu\.be/i, 'YT'],
  [/maslplus/i, 'M+'],
  [/nationalsoccernetwork|national-soccer-network/i, 'NS'],
  [/paramountplus/i, 'P+'],
  [/fubo/i, 'FB']
];

// A service that isn't listed gets the first two letters of its domain,
// "espn.com" -> "ES".
function guessStream(url) {
  var host = (url.match(/^https?:\/\/([^\/?#]+)/i) || [])[1] || '';
  var parts = host.toLowerCase().replace(/^www\./, '').split('.');
  var name = (parts.length > 1 ? parts[parts.length - 2] : parts[0]).replace(/[^a-z0-9]/g, '');
  return name.slice(0, 2).toUpperCase();
}

// The stream code for one game's HTML, or '' if it has no Watch Live link.
function streamCode(chunk) {
  var links = chunk.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
  for (var i = 0; i < links.length; i++) {
    if (!/watch\s*live/i.test(stripTags(links[i]))) continue;
    var href = decodeEntities((links[i].match(/href="([^"]*)"/i) || [])[1] || '');
    if (!href) return '';
    var host = (href.match(/^https?:\/\/([^\/?#]+)/i) || [])[1] || '';
    for (var j = 0; j < STREAMS.length; j++) {
      // The host for most; Golazo is a path on cbs.com.
      if (STREAMS[j][0].test(j === 0 ? href : host)) return STREAMS[j][1];
    }
    return guessStream(href);
  }
  return '';
}

function parseTicker(html) {
  var games = [];
  var items = html.split('<li class="item"');
  for (var i = 1; i < items.length; i++) {
    var c = items[i];
    var label = (c.match(/aria-label="([^"]*)"/) || [])[1] || '';

    // Split on the exact class "team" (not "team-area" / "teams").
    var teamChunks = c.split('<div class="team"').slice(1, 3);
    if (teamChunks.length < 2) continue;
    // Each chunk should stop before the status block.
    teamChunks[1] = teamChunks[1].split('<div class="status')[0];
    var away = parseTeam(teamChunks[0]);
    var home = parseTeam(teamChunks[1]);

    var idMatch = c.match(/data-game-id="(\d+)"/);
    var statusMatch = c.match(/<div class="status[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    var status = statusMatch ? stripTags(statusMatch[1]) : '';
    var scheduled = /^\d{1,2}:\d{2}\s*[ap]m/i.test(status);
    var isFinal = /final/i.test(status);

    games.push({
      away: away.name, awayScore: away.score,
      home: home.name, homeScore: home.score,
      id: idMatch ? idMatch[1] : '',
      status: status,
      state: scheduled ? SCHEDULED : isFinal ? FINAL : status ? LIVE : NONE,
      start: startTime(label),
      stream: isFinal ? '' : streamCode(c)
    });
  }
  return games;
}

// The games the settings cover: the team's, or every game with no team.
function teamGames(games, s) {
  return games.filter(function (g) {
    if (!s.team) return true;
    return g.home === s.team || (!s.homeOnly && g.away === s.team);
  });
}

// How far along a live game is, from the ticker's status: the period
// number, plus half for a break after it ("Halftime" comes after the 2nd).
// Overtime and shootouts come after everything, since how long they run
// can't be known. 0 for anything else.
function liveProgress(status) {
  var t = (status || '').toLowerCase();
  if (extraTime(t)) return 100;
  if (/half/.test(t)) return 2.5;
  var m = t.match(/(\d)(st|nd|rd|th)/);
  if (m) return +m[1] + (/end|break|int/.test(t) ? 0.5 : 0);
  return 0;
}

// Whether a live game's status is overtime or a shootout ("OT1", "SO").
function extraTime(status) {
  return /(^|[^a-z])(ot\d*|so)([^a-z]|$)|overtime|shootout/i.test(status || '');
}

// The live games furthest along, all in the same period: the earliest
// start first, then the ticker's order. With two games in the same period,
// only the game clocks can tell which has less time left.
function liveLeaders(games) {
  var live = games.filter(function (g) { return g.state === LIVE; }).map(function (g, i) {
    return { game: g, progress: liveProgress(g.status), i: i };
  }).sort(function (a, b) {
    var as = a.game.start ? a.game.start.getTime() : Infinity;
    var bs = b.game.start ? b.game.start.getTime() : Infinity;
    return b.progress - a.progress || as - bs || a.i - b.i;
  });
  return live.filter(function (l) { return l.progress === live[0].progress; })
             .map(function (l) { return l.game; });
}

// The game to show: the live one furthest along first, then (with scores
// on) a final from earlier today if the next game isn't also today, then
// the next scheduled.
function pickGame(games, s, now) {
  var mine = teamGames(games, s);
  var live = liveLeaders(mine)[0];
  if (live) return live;

  var next = mine.filter(function (g) {
    return g.state === SCHEDULED && (!g.start || now - g.start.getTime() < STALE_MS);
  }).sort(function (a, b) {
    return (a.start ? a.start.getTime() : Infinity) - (b.start ? b.start.getTime() : Infinity);
  })[0];

  if (s.showScores) {
    var recent = mine.filter(function (g) {
      return g.state === FINAL && g.start && now - g.start.getTime() < FINAL_SHOW_MS;
    }).pop();
    if (recent && (!next || !next.start || next.start.getTime() - now > FINAL_SHOW_MS)) {
      return recent;
    }
  }
  return next || null;
}

// The team's game, or with none and the setting on, the league's game
// instead. `league` says which: 0 for the team's own game (or no team
// picked), 1 for the league's game with the team's look kept, 2 for the
// league's game in full league mode. `ties` lists the live games in the
// same period as a live game picked (itself included), for the game clocks
// to decide between. Another team's live game can take over (otherLive).
function pickShown(games, s, now) {
  var game = pickGame(games, s, now), shown;
  if (game || !s.team || s.noTeamGame === 'status') {
    shown = { game: game, league: 0, ties: liveTies(game, games, s) };
  } else {
    var leagueOnly = {};
    for (var k in s) leagueOnly[k] = s[k];
    leagueOnly.team = '';
    game = pickGame(games, leagueOnly, now);
    shown = { game: game, league: game ? (s.noTeamGame === 'league' ? 2 : 1) : 0,
              ties: liveTies(game, games, leagueOnly) };
  }
  return otherLive(games, s, now, shown);
}

// With the setting on, other teams' live games while the team's own game
// isn't live: on any day ('notLive'), or only on days the team doesn't play
// at all ('offDay', counting away games even with home games only on). The
// one closest to the end shows, in the team's look ('teamLook') or with both
// teams' logos ('league'). With none live, `wake` is the next game that
// could take over, so the watch asks again when it starts.
function otherLive(games, s, now, shown) {
  if (!s.team || !s.otherLive || s.otherLive === 'off') return shown;
  if (shown.game && shown.game.state === LIVE && shown.league === 0) return shown;
  var mine = function (g) { return g.home === s.team || g.away === s.team; };
  var plays = function (day) {
    return games.some(function (g) {
      return mine(g) && g.start && g.start.toDateString() === day.toDateString();
    });
  };
  var allowed = function (g) {
    return !mine(g) && (s.otherLiveWhen === 'notLive' || !plays(g.start || new Date(now)));
  };
  var leaders = liveLeaders(games.filter(allowed));
  if (leaders.length) {
    return { game: leaders[0], league: s.otherLive === 'league' ? 2 : 1, ties: leaders };
  }
  shown.wake = games.filter(function (g) {
    return g.state === SCHEDULED && g.start && now - g.start.getTime() < STALE_MS && allowed(g);
  }).sort(function (a, b) { return a.start.getTime() - b.start.getTime(); })[0] || null;
  return shown;
}

function liveTies(game, games, s) {
  return game && game.state === LIVE ? liveLeaders(teamGames(games, s)) : [];
}

// Whether the UV index can show: it has a spot, or switches into one.
function uvOn(s) {
  return [s.zoneLeft, s.zoneMiddle, s.zoneRight].indexOf('uv') !== -1 || s.uvZone !== 'off';
}

// Whether the weather needs fetching: it's on and has a spot in the top row,
// or the UV index (which comes with it) can show.
function weatherOn(s) {
  return (s.weather !== 'off' &&
          [s.zoneLeft, s.zoneMiddle, s.zoneRight].indexOf('weather') !== -1) || uvOn(s);
}

// Minutes until the watch should ask again: for the game shown, or sooner
// for `wake`, another game that will take over when it starts.
function refreshDelay(game, s, now, wake) {
  var delay = gameDelay(game, s, now);
  if (wake) delay = Math.min(delay, gameDelay(wake, s, now));
  return weatherOn(s) ? Math.min(delay, WEATHER_REFRESH) : delay;
}

function gameDelay(game, s, now) {
  if (!game) return IDLE_REFRESH;
  if (game.state === LIVE) return s.showScores ? +s.liveInterval || 1 : LIVE_NO_SCORES;
  if (game.state === FINAL) return FINAL_REFRESH;
  if (!game.start) return IDLE_REFRESH;
  // Wake up right at the start time to catch the game going live, then keep
  // checking every few minutes until it does.
  var mins = Math.ceil((game.start.getTime() - now) / 60000);
  return mins <= 0 ? LIVE_NO_SCORES : Math.min(IDLE_REFRESH, mins);
}

function timeFontIndex(value) {
  for (var i = 0; i < TIME_FONTS.length; i++) {
    if (TIME_FONTS[i].value === value) return i;
  }
  return -1;
}

// The time's size for the chosen font, or 0 for its largest (all a style
// with one size has).
function timeSize(s) {
  var f = TIME_FONTS[timeFontIndex(s.timeFont)];
  if (!f || !f.sizeKey) return 0;
  var size = +(s.timeSizes || {})[f.sizeKey];
  return f.sizes.indexOf(size) !== -1 ? size : 0;
}

// The settings that only change how the watch draws. The watch numbers its
// options in the order they're listed here.
function displayMessage(s) {
  return { Team: s.team, View: s.view === 'split' ? 1 : 0,
           Mode: Math.max(0, ['time', 'countdown', 'both'].indexOf(s.mode)),
           BarColor: Math.max(0, ['primary', 'secondary', 'custom'].indexOf(s.barColor)),
           CustomColor: s.customColor,
           Battery: Math.max(0, ['always', 'low', 'never'].indexOf(s.battery)),
           // SECONDS_* in main.c: off, always, after a wrist flick
           Seconds: !s.seconds ? 0 : s.secondsBacklight ? 2 : 1,
           CountdownDetail:
             Math.max(0, ['hours', 'minutes', 'seconds'].indexOf(s.countdownDetail)),
           BgColor: s.bgColor === 'custom' ? 1 : 0,
           CustomBg: s.customBg,
           Weather: Math.max(0, ['off', 'temp', 'icon', 'iconOnly'].indexOf(s.weather)),
           ZoneLeft: Math.max(0, ZONE_ITEMS.indexOf(s.zoneLeft)),
           ZoneMiddle: Math.max(0, ZONE_ITEMS.indexOf(s.zoneMiddle)),
           ZoneRight: Math.max(0, ZONE_ITEMS.indexOf(s.zoneRight)),
           MiddleAlign: s.middleAlign === 'center' ? 1 : 0,
           Bluetooth: Math.max(0, ['disconnected', 'always', 'never'].indexOf(s.bluetooth)),
           DateFormat: Math.max(0, DATE_FORMATS.indexOf(s.dateFormat)),
           DateDrop: s.dateDrop === 'weekday' ? 1 : 0,
           GameClock: Math.max(0, ['watch', '12', '24'].indexOf(s.gameClock)),
           LiveHeartRate: s.liveHeartRate ? 1 : 0,
           LiveHeartRateZone: swapZone(s.liveHeartRateZone),
           LowBatteryZone: swapZone(s.lowBatteryZone),
           DisconnectedZone: swapZone(s.disconnectedZone),
           QuietTimeZone: swapZone(s.quietTimeZone),
           BatteryLow: s.batteryLow,
           // Critical has to sit below low, or yellow would never show.
           BatteryCritical: Math.min(s.batteryCritical, s.batteryLow - 10),
           BatteryText: Math.max(0, ['icon', 'percent', 'both'].indexOf(s.batteryText)),
           UVShow: s.uvShow === 'always' ? 1 : 0,
           UVHigh: s.uvHigh,
           UVZone: swapZone(s.uvZone),
           LargeBar: s.largeBar ? 1 : 0,
           LargeRow: s.largeRow ? 1 : 0,
           QuickView: s.quickView === 'logo' ? 1 : 0,
           TimeFont: Math.max(0, timeFontIndex(s.timeFont)),
           TimeSize: timeSize(s),
           // Minutes before the start that the stream shows, 0 for any time.
           StreamZone: swapZone(s.streamZone),
           StreamLead: Math.max(0, Math.min(240, +s.streamLead || 0)) };
}

// Clay hands back colors as a number, but accept "#00AAAA" or "0x00AAAA" too.
function colorValue(v) {
  return typeof v === 'string' ? parseInt(v.replace(/^#|^0x/i, ''), 16) || 0 : +v || 0;
}

// Everything the watch needs for one game, ready for sendAppMessage. Scores
// are -1 unless the user turned scores on. Display settings are left out:
// displayMessage sends those.
function gameMessage(game, s, now, league, wake) {
  var msg = { Refresh: refreshDelay(game, s, now, wake), Status: '', League: league || 0 };
  if (!game) {
    msg.State = NONE;
    msg.Away = msg.Home = msg.Day = msg.Time = msg.Detail = msg.Stream = '';
    msg.Start = 0;
    msg.AwayScore = msg.HomeScore = -1;
    msg.Status = s.team && s.homeOnly ? 'No home games listed' : 'No games listed';
    return msg;
  }
  var when = game.start ? startText(game.start, game.home, s.timeZone)
                        : { day: '', time: game.state === SCHEDULED ? game.status : '' };
  // Keep the site's own text when it's Eastern and parsed fine.
  if (game.state === SCHEDULED && s.timeZone === 'eastern') when.time = game.status;
  msg.State = game.state;
  msg.Away = game.away;
  msg.Home = game.home;
  msg.Start = game.start ? Math.floor(game.start.getTime() / 1000) : 0;
  msg.Day = when.day;
  msg.Time = when.time;
  // With no spoilers, overtime or a shootout would give away that the game
  // was tied, so the watch shows just "LIVE" then, or the whole game with
  // "Only show LIVE" on.
  msg.Detail = game.state === LIVE &&
    (s.showScores || (!s.liveOnly && !extraTime(game.status))) ? game.status : '';
  // Where it streams, until it's over. It doesn't give the score away. The
  // watch holds it back until StreamLead minutes before the start, so it
  // shows on time even between hourly refreshes. With "Only for away games"
  // on, it's left out when the chosen team is at home.
  var homeGame = s.team && s.streamAwayOnly && game.home === s.team;
  msg.Stream = game.state === FINAL || homeGame ? '' : game.stream || '';
  msg.AwayScore = s.showScores ? game.awayScore : -1;
  msg.HomeScore = s.showScores ? game.homeScore : -1;
  return msg;
}

// The game clock from a game's page, as "10:12" left in the period (the way
// the arena's clock counts down), "End" once the period's time has run out,
// or '' if the page has none. The page gives the seconds gone in the period
// when the clock last started or stopped, and whether it's running; a
// running clock is carried forward to `now`. It's only right as of the last
// refresh: stoppages after that aren't seen.
function parseClock(html, now) {
  return clockText(readClock(html, now));
}

function clockText(c) {
  if (!c) return '';
  if (c.left <= 0) return 'End';
  return Math.floor(c.left / 60) + ':' + (c.left % 60 < 10 ? '0' : '') + c.left % 60;
}

// The clock on a game's page as seconds left: `left` in the period and
// `total` in the game (the rest of the period plus the regulation periods
// after it), or null if the page has none.
function readClock(html, now) {
  var m = html.match(/data-game-clock="([^"]*)"[^>]*?data-period-lengths="([^"]*)"(?:[^>]*?data-overtime-length="(\d+)")?/);
  if (!m) return null;
  var clock;
  try {
    clock = JSON.parse(decodeEntities(m[1]));
  } catch (e) {
    return null;
  }
  var lengths = m[2].split(',');
  // Regulation periods come as numbers, overtime as "OT1", "OT2"...: those
  // are counted on after the regulation periods.
  var ot = String(clock.period).match(/^OT(\d*)$/i);
  var period = ot ? lengths.length + (+ot[1] || 1) : +clock.period || 0;
  var gone = parseFloat(clock.time);
  if (!period || isNaN(gone)) return null;
  if (clock.running && clock.started_at) {
    // "2026-11-27 23:38:15 +0000"
    var t = clock.started_at.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d) ([+-])(\d\d)(\d\d)/);
    if (t) {
      var offset = (t[7] === '-' ? -1 : 1) * (+t[8] * 60 + +t[9]) * 60000;
      var started = Date.UTC(+t[1], +t[2] - 1, +t[3], +t[4], +t[5], +t[6]) - offset;
      gone += Math.max(0, (now - started) / 1000);
    }
  }
  var mins = period <= lengths.length ? +lengths[period - 1] : +m[3];
  if (!mins) return null;
  var left = Math.max(0, Math.ceil(mins * 60 - gone)), after = 0;
  for (var p = period; p < lengths.length; p++) after += (+lengths[p] || 0) * 60;
  return { left: left, total: left + after, period: period, full: mins * 60,
           running: !!clock.running };
}

// The bar's text for a live game: the ticker's status with the clock added.
// At halftime the ticker already says "3rd", so a 3rd with its clock stopped
// at the full period (none of it played yet) is shown as "Halftime".
function liveText(status, c) {
  if (c && /^3rd$/i.test(status) && c.period === 3 && !c.running && c.left >= c.full) {
    return 'Halftime';
  }
  return liveDetail(status, clockText(c));
}

// Of live games in the same period, the index of the one with the least
// time left by its clock, or 0 if no clock could be read. The game already
// showing (lastId) stays unless another is ahead of it by more than
// SWITCH_MARGIN_S, so two close games don't swap places every refresh.
var SWITCH_MARGIN_S = 60;
function closestGame(ties, clocks, lastId) {
  var best = 0, i;
  for (i = 1; i < ties.length; i++) {
    if (clocks[i] && (!clocks[best] || clocks[i].total < clocks[best].total)) best = i;
  }
  for (i = 0; i < ties.length; i++) {
    if (lastId && ties[i].id === lastId && clocks[i] && clocks[best] &&
        clocks[i].total - clocks[best].total <= SWITCH_MARGIN_S) {
      return i;
    }
  }
  return best;
}

// "2nd" from the ticker plus the clock: "2nd 10:12", or "End 2nd". Anything
// that isn't a plain period (halftime, a shootout) stays as the ticker has it.
function liveDetail(status, clock) {
  if (!clock || !/^(\d(st|nd|rd|th)|OT\d*)$/i.test(status)) return status;
  return clock === 'End' ? 'End ' + status : status + ' ' + clock;
}

// GET the ticker and pass its HTML content to onContent, or a short error
// message for the watch to onError.
function getTicker(onContent, onError) {
  getPartial(TICKER_URL, onContent, onError);
}

// GET one of the site's partials (JSON wrapping HTML).
function getPartial(url, onContent, onError) {
  var xhr = new XMLHttpRequest();
  xhr.open('GET', url, true);
  xhr.setRequestHeader('Accept', 'application/json, text/plain, */*');
  xhr.setRequestHeader('Authorization', 'ticket="' + TICKET + '"');
  // Some environments ignore these; harmless if so.
  try {
    xhr.setRequestHeader('Origin', 'https://www.maslsoccer.com');
    xhr.setRequestHeader('Referer', 'https://www.maslsoccer.com/');
  } catch (e) { /* ignored */ }
  xhr.timeout = 15000;

  xhr.onload = function () {
    if (xhr.status !== 200) {
      onError('Error ' + xhr.status);
      return;
    }
    var content;
    try {
      content = JSON.parse(xhr.responseText).content || '';
    } catch (e) {
      console.log('Bad response from ' + url + ': ' + e);
      onError('Could not read data');
      return;
    }
    onContent(content);
  };
  xhr.onerror = function () { onError('No connection'); };
  xhr.ontimeout = function () { onError('Timed out'); };
  xhr.send();
}

// Messages go one at a time, since the weather and the game can come back
// from the network together. A message that fails (often just the watch
// being busy) is tried once more after a short wait, ahead of the rest so
// they still arrive in order. Settings only go out now and then, so losing
// one would leave the face behind until it next starts.
var RETRY_DELAY_MS = 3000;
var outbox = [], sending = false;

function send(data) {
  outbox.push({ data: data, retried: false });
  if (!sending) sendNext();
}

function sendNext() {
  var msg = outbox.shift();
  sending = !!msg;
  if (!msg) return;
  Pebble.sendAppMessage(msg.data, sendNext, function () {
    if (!msg.retried) {
      msg.retried = true;
      outbox.unshift(msg);
      setTimeout(sendNext, RETRY_DELAY_MS);
      return;
    }
    console.log('Failed to send ' + Object.keys(msg.data).join(','));
    sendNext();
  });
}

// Open-Meteo's WMO weather code as one of the watch's icons.
function weatherIcon(code, isDay) {
  if (code <= 1) return isDay ? WX_SUN : WX_MOON;
  if (code === 2) return isDay ? WX_PARTLY_SUN : WX_PARTLY_MOON;
  if (code === 3) return WX_CLOUD;
  if (code === 45 || code === 48) return WX_FOG;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return WX_SNOW;
  if (code >= 95) return WX_STORM;
  return WX_RAIN;  // drizzle, rain, freezing rain and showers
}

// When weather was last asked for, in ms. Reset on failure so the next
// refresh tries again.
var weatherAsked = 0;

// Send the weather where the phone is, unless it was fetched recently or
// weather is off. `force` skips the wait, for a settings change.
function fetchWeather(s, force) {
  var now = Date.now();
  if (!weatherOn(s)) return;
  if (!force && now - weatherAsked < (WEATHER_REFRESH - 5) * 60000) return;
  weatherAsked = now;
  var failed = function (why) {
    console.log('Weather failed: ' + why);
    weatherAsked = 0;
  };
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    failed('no location service');
    return;
  }
  navigator.geolocation.getCurrentPosition(function (pos) {
    var url = WEATHER_URL + '?latitude=' + pos.coords.latitude.toFixed(2) +
              '&longitude=' + pos.coords.longitude.toFixed(2) +
              '&current=temperature_2m,weather_code,is_day,uv_index' +
              '&temperature_unit=' + (s.tempUnits === 'c' ? 'celsius' : 'fahrenheit');
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = 15000;
    xhr.onload = function () {
      var c;
      try {
        c = JSON.parse(xhr.responseText).current;
      } catch (e) { /* handled below */ }
      if (xhr.status !== 200 || !c || typeof c.temperature_2m !== 'number') {
        failed('status ' + xhr.status);
        return;
      }
      send({ Temp: Math.round(c.temperature_2m),
             WeatherIcon: weatherIcon(c.weather_code, c.is_day),
             UV: typeof c.uv_index === 'number' ? Math.round(c.uv_index) : -1 });
    };
    xhr.onerror = function () { failed('no connection'); };
    xhr.ontimeout = function () { failed('timed out'); };
    xhr.send();
  }, function (err) {
    // Some phones (and CloudPebble's emulator) report a failure with no error.
    failed('no location (' + (err && err.message ? err.message : 'no details') + ')');
  }, { timeout: 15000, maximumAge: WEATHER_REFRESH * 60000 });
}

// The live game last shown, so a close call between two games sticks.
var lastLiveId = '';

function fetchGame() {
  fetchWeather(loadSettings(), false);
  getTicker(function (html) {
    var s = loadSettings(), now = Date.now(), game;
    try {
      game = pickShown(parseTicker(html), s, now);
    } catch (e) {
      console.log('Parse error: ' + e);
      send({ Status: 'Could not read scores', Refresh: ERROR_REFRESH });
      return;
    }
    var g = game.game;
    if (!g || g.state !== LIVE || !g.id) {
      send(gameMessage(g, s, now, game.league, game.wake));
      return;
    }
    // Live: add the game clock from the game's own page, or go without it.
    // With other live games in the same period, read their clocks too and
    // show the one with the least time left.
    var ties = game.ties.filter(function (t) { return t.id; });
    if (ties.indexOf(g) < 0) ties = [g];
    var clocks = [], waiting = ties.length;
    var done = function () {
      var i = closestGame(ties, clocks, lastLiveId), t = ties[i];
      lastLiveId = t.id;
      t.status = liveText(t.status, clocks[i]);
      send(gameMessage(t, s, Date.now(), game.league));
    };
    ties.forEach(function (t, i) {
      getPartial(GAME_URL + t.id, function (page) {
        try {
          clocks[i] = readClock(page, Date.now());
        } catch (e) {
          console.log('Clock parse error: ' + e);
        }
        if (--waiting === 0) done();
      }, function (message) {
        console.log('No game clock: ' + message);
        if (--waiting === 0) done();
      });
    });
  }, function (message) {
    // Keep whatever game the watch already has; the status only shows when
    // it has none.
    send({ Status: message, Refresh: ERROR_REFRESH });
  });
}

if (typeof Pebble !== 'undefined') {
  var Clay = require('@rebble/clay');
  // Events are handled here so settings that only shape the request stay on
  // the phone.
  var clay = new Clay(require('./config'), require('./config-custom'),
                       { autoHandleEvents: false });

  // The watch may have lost its saved settings (a reinstall or a new
  // PERSIST_VERSION), so send them each time the face starts.
  Pebble.addEventListener('ready', function () {
    send(displayMessage(loadSettings()));
    fetchGame();
  });
  Pebble.addEventListener('appmessage', function (e) {
    if (e.payload && 'Refresh' in e.payload) fetchGame();
  });

  Pebble.addEventListener('showConfiguration', function () {
    // Clay only fills this in when it handles the events itself. Without the
    // watch's details it can't tell which settings this watch can use (like
    // colors), and the page fails to load.
    clay.meta = {
      activeWatchInfo: Pebble.getActiveWatchInfo && Pebble.getActiveWatchInfo(),
      accountToken: Pebble.getAccountToken(),
      watchToken: Pebble.getWatchToken(),
      userData: {}
    };
    Pebble.openURL(clay.generateUrl());
  });

  Pebble.addEventListener('webviewclosed', function (e) {
    if (!e || !e.response) return;
    var c = clay.getSettings(e.response, false);
    var v = function (key, fallback) { return c[key] ? c[key].value : fallback; };
    var s = {
      team: v('Team', DEFAULTS.team),
      view: v('View', DEFAULTS.view),
      homeOnly: !!v('HomeOnly', DEFAULTS.homeOnly),
      noTeamGame: v('NoTeamGame', DEFAULTS.noTeamGame),
      otherLive: v('OtherLive', DEFAULTS.otherLive),
      otherLiveWhen: v('OtherLiveWhen', DEFAULTS.otherLiveWhen),
      mode: v('Mode', DEFAULTS.mode),
      timeZone: v('TimeZone', DEFAULTS.timeZone),
      showScores: !!v('ShowScores', DEFAULTS.showScores),
      liveOnly: !!v('LiveOnly', DEFAULTS.liveOnly),
      liveInterval: +v('LiveInterval', DEFAULTS.liveInterval),
      barColor: v('BarColor', DEFAULTS.barColor),
      customColor: colorValue(v('CustomColor', DEFAULTS.customColor)),
      battery: v('Battery', DEFAULTS.battery),
      seconds: !!v('Seconds', DEFAULTS.seconds),
      secondsBacklight: !!v('SecondsBacklight', DEFAULTS.secondsBacklight),
      countdownDetail: v('CountdownDetail', DEFAULTS.countdownDetail),
      bgColor: v('BgColor', DEFAULTS.bgColor),
      customBg: colorValue(v('CustomBg', DEFAULTS.customBg)),
      weather: v('Weather', DEFAULTS.weather),
      tempUnits: v('TempUnits', DEFAULTS.tempUnits),
      zoneLeft: v('ZoneLeft', DEFAULTS.zoneLeft),
      zoneMiddle: v('ZoneMiddle', DEFAULTS.zoneMiddle),
      zoneRight: v('ZoneRight', DEFAULTS.zoneRight),
      middleAlign: v('MiddleAlign', DEFAULTS.middleAlign),
      bluetooth: v('Bluetooth', DEFAULTS.bluetooth),
      dateFormat: v('DateFormat', DEFAULTS.dateFormat),
      dateDrop: v('DateDrop', DEFAULTS.dateDrop),
      gameClock: v('GameClock', DEFAULTS.gameClock),
      liveHeartRate: !!v('LiveHeartRate', DEFAULTS.liveHeartRate),
      liveHeartRateZone: v('LiveHeartRateZone', DEFAULTS.liveHeartRateZone),
      lowBatteryZone: v('LowBatteryZone', DEFAULTS.lowBatteryZone),
      disconnectedZone: v('DisconnectedZone', DEFAULTS.disconnectedZone),
      quietTimeZone: v('QuietTimeZone', DEFAULTS.quietTimeZone),
      batteryLow: +v('BatteryLow', DEFAULTS.batteryLow),
      batteryCritical: +v('BatteryCritical', DEFAULTS.batteryCritical),
      batteryText: v('BatteryText', DEFAULTS.batteryText),
      uvShow: v('UVShow', DEFAULTS.uvShow),
      uvHigh: +v('UVHigh', DEFAULTS.uvHigh),
      uvZone: v('UVZone', DEFAULTS.uvZone),
      streamLead: +v('StreamLead', DEFAULTS.streamLead),
      streamZone: v('StreamZone', DEFAULTS.streamZone),
      streamAwayOnly: !!v('StreamAwayOnly', DEFAULTS.streamAwayOnly),
      largeBar: !!v('LargeBar', DEFAULTS.largeBar),
      largeRow: !!v('LargeRow', DEFAULTS.largeRow),
      quickView: v('QuickView', DEFAULTS.quickView),
      timeFont: v('TimeFont', DEFAULTS.timeFont),
      timeSizes: {}
    };
    TIME_FONTS.forEach(function (f) {
      if (f.sizeKey) s.timeSizes[f.sizeKey] = +v(f.sizeKey, f.sizes[0]);
    });
    var old = loadSettings();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    // Switch the theme right away; the game follows once the fetch is back.
    send(displayMessage(s));
    if (weatherOn(s) !== weatherOn(old) || s.weather !== old.weather ||
        s.tempUnits !== old.tempUnits) {
      fetchWeather(s, true);
    }
    fetchGame();
  });
}

// Exported only so the parser can be tested outside the watch environment.
if (typeof module !== 'undefined' && typeof Pebble === 'undefined') {
  module.exports = { parseTicker: parseTicker, pickGame: pickGame, pickShown: pickShown,
                     gameMessage: gameMessage, refreshDelay: refreshDelay,
                     weatherIcon: weatherIcon, parseClock: parseClock,
                     liveDetail: liveDetail, streamCode: streamCode, liveText: liveText, liveProgress: liveProgress,
                     readClock: readClock, closestGame: closestGame, DEFAULTS: DEFAULTS };
}
