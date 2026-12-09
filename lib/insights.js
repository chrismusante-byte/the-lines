// Deep insights: where each player's picks win and lose. Finished games only,
// so nothing here can give away a line that hasn't been revealed.
import { SEASON, atsLean, ouLean } from './nfl';
import { team, isDivisional, isConference } from './teams';
import { STADIUM_COORDS } from './stadiums';
import { analyzeRow } from './stats';
import { findEspnGame } from './scouting';

const DAY = 24 * 3600 * 1000;

export const MIN_PICKS = 20; // fewer graded picks than this = "early"
export const TRACK_FROM_WEEK = 14; // "Is it working?" compares before / since this week
export const BIG_LINE = 7;
export const WIND_MPH = 15;
export const COLD_F = 35;
export const WET_PCT = 50;
export const BLOWOUT = 17;
export const MIN_TEAM_GAMES = 3;

// Hours behind Eastern, by home team (everyone not listed is Eastern).
const ZONE = {
  CHI: 1, DAL: 1, GB: 1, HOU: 1, KC: 1, MIN: 1, NO: 1, TEN: 1,
  ARI: 2, DEN: 2,
  LV: 3, LAC: 3, LAR: 3, SF: 3, SEA: 3,
};

function easternParts(iso) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { day: get('weekday'), hour: Number(get('hour')) };
}

function miles(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b[0] - a[0]) / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * 3959 * Math.asin(Math.sqrt(h));
}

// ---------- Facts about one game, known before kickoff ----------
function prevGame(results, name, beforeMs) {
  let best = null;
  for (const r of results) {
    if (r.season !== SEASON || r.season_type > 3 || r.season_type < 2) continue;
    if (!r.completed || (r.home_team !== name && r.away_team !== name)) continue;
    const t = new Date(r.game_date).getTime();
    if (t >= beforeMs - DAY) continue;
    if (!best || t > best.t) {
      const us = r.home_team === name ? r.home_score : r.away_score;
      const them = r.home_team === name ? r.away_score : r.home_score;
      best = { t, margin: us - them };
    }
  }
  return best;
}

export function gameFacts(row, ctx) {
  const { home_team: home, away_team: away, commence_time } = row;
  const t = new Date(commence_time).getTime();
  const et = easternParts(commence_time);
  const f = { div: isDivisional(home, away), conf: isConference(home, away) };

  f.slot = et.hour < 19 ? 'day' : { Thu: 'thu', Sun: 'sun', Mon: 'mon' }[et.day] || 'other';

  if (!ctx) return f;
  const espn = findEspnGame(ctx, row);

  // Weather: forecast saved closest to kickoff.
  if (espn?.indoor) f.weather = ['dome'];
  else if (espn?.forecast) {
    const { wind, temp, precip } = espn.forecast;
    const w = [];
    if (wind !== null && wind >= WIND_MPH) w.push('wind');
    if (temp !== null && temp <= COLD_F) w.push('cold');
    if (precip !== null && precip >= WET_PCT) w.push('wet');
    f.weather = w.length ? w : ['mild'];
  } else f.weather = [];

  // Travel
  f.neutral = !!espn?.neutral;
  const ha = team(home).abbr;
  const aa = team(away).abbr;
  if (!f.neutral && STADIUM_COORDS[ha] && STADIUM_COORDS[aa]) {
    f.miles = miles(STADIUM_COORDS[aa], STADIUM_COORDS[ha]);
    const hz = ZONE[ha] || 0;
    const az = ZONE[aa] || 0;
    f.zones = Math.abs(hz - az);
    f.westEarly = az >= 2 && hz <= 1 && et.hour <= 13;
  }

  // Rest and last week's result
  const hp = prevGame(ctx.results, home, t);
  const ap = prevGame(ctx.results, away, t);
  if (hp && ap) {
    const hr = Math.round((t - hp.t) / DAY);
    const ar = Math.round((t - ap.t) / DAY);
    f.short = Math.min(hr, ar) <= 5;
    f.bye = Math.max(hr, ar) >= 13;
    f.hasRest = true;
  }
  f.homeLast = hp ? hp.margin : null;
  f.awayLast = ap ? ap.margin : null;

  // Earlier meeting this season
  const first = ctx.results.find(
    (r) =>
      r.season === SEASON &&
      r.completed &&
      new Date(r.game_date).getTime() < t - DAY &&
      ((r.home_team === home && r.away_team === away) || (r.home_team === away && r.away_team === home))
  );
  f.rematch = !!first;
  if (first && first.home_score !== first.away_score) {
    f.firstWinner = first.home_score > first.away_score ? first.home_team : first.away_team;
  }
  return f;
}

// ---------- Records ----------
const newRec = () => ({ w: 0, l: 0, p: 0 });
function add(rec, graded) {
  if (!graded) return;
  if (graded.res === 'W') rec.w++;
  else if (graded.res === 'L') rec.l++;
  else rec.p++;
}
export const picksIn = (r) => r.w + r.l;

// kind: 'both' | 'ats' | 'ou'
export function summarize(rows, kind = 'both') {
  const ats = newRec();
  const ou = newRec();
  let off = 0;
  let n = 0;
  for (const r of rows) {
    if (kind !== 'ou') add(ats, r.atsLock);
    if (kind !== 'ats') add(ou, r.ouLock);
    if (kind !== 'ou') { off += r.offFinalSpread; n++; }
    if (kind !== 'ats') { off += r.offFinalTotal; n++; }
  }
  return {
    games: rows.length,
    ats,
    ou,
    rec: { w: ats.w + ou.w, l: ats.l + ou.l, p: ats.p + ou.p },
    off: n ? off / n : null,
  };
}

// Vegas's average miss, counting each game once.
function vegasMiss(rows, kind = 'both') {
  const seen = new Set();
  let off = 0;
  let n = 0;
  for (const r of rows) {
    if (seen.has(r.game_id)) continue;
    seen.add(r.game_id);
    if (kind !== 'ou' && r.vegasOffFinalSpread !== undefined) { off += r.vegasOffFinalSpread; n++; }
    if (kind !== 'ats' && r.vegasOffFinalTotal !== undefined) { off += r.vegasOffFinalTotal; n++; }
  }
  return { games: seen.size, off: n ? off / n : null };
}

// ---------- The situations ----------
const has = (k) => (r) => (r.facts.weather || []).includes(k);
const leanTeam = (r) => (r.lean === 'home' ? r.home_team : r.lean === 'away' ? r.away_team : null);
const lastOf = (r, side) => (side === 'home' ? r.facts.homeLast : r.facts.awayLast);
const other = (side) => (side === 'home' ? 'away' : 'home');
const backed = (r) => r.lean === 'home' || r.lean === 'away';

export const SITUATIONS = [
  {
    key: 'weather',
    title: 'Weather',
    note: `Saved kickoff forecast. Wind ${WIND_MPH}+ mph, cold ${COLD_F}° or below, rain/snow ${WET_PCT}%+ chance. A game can land in more than one.`,
    buckets: [
      { label: 'Dome / roof', test: has('dome') },
      { label: 'Outdoors, mild', test: has('mild') },
      { label: 'Windy', test: has('wind') },
      { label: 'Cold', test: has('cold') },
      { label: 'Rain or snow', test: has('wet') },
    ],
  },
  {
    key: 'division',
    title: 'Divisional',
    note: 'How well the teams know each other.',
    buckets: [
      { label: 'Division game', test: (r) => r.facts.div },
      { label: 'Same conference', test: (r) => !r.facts.div && r.facts.conf },
      { label: 'AFC vs NFC', test: (r) => !r.facts.conf },
    ],
  },
  {
    key: 'rematch',
    title: 'Rematch',
    note: 'Second meeting this season. The last two rows are spread picks only: which side of the first result did you take?',
    buckets: [
      { label: 'Rematch', test: (r) => r.facts.rematch === true },
      { label: 'First meeting', test: (r) => r.facts.rematch === false },
      { label: 'Took the first winner', kind: 'ats', test: (r) => backed(r) && r.facts.firstWinner && leanTeam(r) === r.facts.firstWinner },
      { label: 'Took the first loser', kind: 'ats', test: (r) => backed(r) && r.facts.firstWinner && leanTeam(r) !== r.facts.firstWinner },
    ],
  },
  {
    key: 'travel',
    title: 'Travel',
    note: "The road team's trip, stadium to stadium. Neutral-site games are on their own row.",
    buckets: [
      { label: 'Under 500 miles', test: (r) => r.facts.miles !== undefined && r.facts.miles < 500 },
      { label: '500–1,500 miles', test: (r) => r.facts.miles >= 500 && r.facts.miles < 1500 },
      { label: '1,500+ miles', test: (r) => r.facts.miles >= 1500 },
      { label: '2+ time zones', test: (r) => r.facts.zones >= 2 },
      { label: 'West team, 1 PM ET', test: (r) => r.facts.westEarly === true },
      { label: 'Neutral site', test: (r) => r.facts.neutral === true },
    ],
  },
  {
    key: 'rest',
    title: 'Rest',
    note: 'Short week = either team on 5 days or less. Off a bye = either team with 13+ days.',
    buckets: [
      { label: 'Short week', test: (r) => r.facts.hasRest && r.facts.short },
      { label: 'Off a bye', test: (r) => r.facts.hasRest && r.facts.bye },
      { label: 'Normal rest', test: (r) => r.facts.hasRest && !r.facts.short && !r.facts.bye },
    ],
  },
  {
    key: 'hangover',
    title: "Last week's hangover",
    note: `Spread picks on teams whose last game was decided by ${BLOWOUT}+. Are you chasing what you just watched?`,
    buckets: [
      { label: 'Took a blowout winner', kind: 'ats', test: (r) => backed(r) && lastOf(r, r.lean) >= BLOWOUT },
      { label: 'Against a blowout winner', kind: 'ats', test: (r) => backed(r) && lastOf(r, other(r.lean)) >= BLOWOUT },
      { label: 'Took a blowout loser', kind: 'ats', test: (r) => backed(r) && lastOf(r, r.lean) !== null && lastOf(r, r.lean) <= -BLOWOUT },
      { label: 'Against a blowout loser', kind: 'ats', test: (r) => backed(r) && lastOf(r, other(r.lean)) !== null && lastOf(r, other(r.lean)) <= -BLOWOUT },
    ],
  },
  {
    key: 'primetime',
    title: 'Prime time',
    note: 'Kickoffs at 7 PM ET or later, against everything earlier.',
    buckets: [
      { label: 'Any night game', dup: true, test: (r) => r.facts.slot !== 'day' },
      { label: 'Daytime', test: (r) => r.facts.slot === 'day' },
      { label: 'Thursday night', test: (r) => r.facts.slot === 'thu' },
      { label: 'Sunday night', test: (r) => r.facts.slot === 'sun' },
      { label: 'Monday night', test: (r) => r.facts.slot === 'mon' },
    ],
  },
];
// ---------- Habits: which way a player leans off the Vegas line ----------
const fav = (r) => (r.lock < 0 ? 'home' : r.lock > 0 ? 'away' : null);
const onFav = (r) => backed(r) && fav(r) && r.lean === fav(r);
const onDog = (r) => backed(r) && fav(r) && r.lean !== fav(r);

export const HABITS = [
  { label: `Underdogs of ${BIG_LINE}+`, kind: 'ats', test: (r) => onDog(r) && Math.abs(r.lock) >= BIG_LINE, bad: 'Go higher on big favorites', good: 'Keep taking the points in mismatches' },
  { label: `Underdogs under ${BIG_LINE}`, kind: 'ats', test: (r) => onDog(r) && Math.abs(r.lock) < BIG_LINE, bad: 'Give the favorite a little more', good: 'Trust the dog in closer games' },
  { label: 'Favorites', kind: 'ats', test: onFav, bad: 'Stop laying extra points', good: 'Trust it when you like the favorite' },
  { label: 'Home side of the spread', kind: 'ats', test: (r) => r.lean === 'home', bad: 'You give home teams too much', good: 'Your home-team reads are paying' },
  { label: 'Road side of the spread', kind: 'ats', test: (r) => r.lean === 'away', bad: 'You give road teams too much', good: 'Your road-team reads are paying' },
  { label: 'Spreads 3+ off Vegas', kind: 'ats', test: (r) => backed(r) && Math.abs(r.g - r.lock) >= 3, bad: 'Rein in your big spread swings', good: 'Your bold spreads are paying' },
  { label: 'Spreads within 3 of Vegas', kind: 'ats', test: (r) => backed(r) && Math.abs(r.g - r.lock) < 3, bad: 'Small spread leans are costing you', good: 'Trust your small spread leans' },
  { label: 'Overs', kind: 'ou', test: (r) => r.ouSide === 'over', bad: 'Guess totals lower', good: 'Trust your overs' },
  { label: 'Unders', kind: 'ou', test: (r) => r.ouSide === 'under', bad: 'Guess totals higher', good: 'Trust your unders' },
  { label: 'Totals 3+ off Vegas', kind: 'ou', test: (r) => Math.abs(r.gt - r.lockT) >= 3, bad: 'Rein in your big total swings', good: 'Your bold totals are paying' },
  { label: 'Totals within 3 of Vegas', kind: 'ou', test: (r) => r.gt !== r.lockT && Math.abs(r.gt - r.lockT) < 3, bad: 'Small total leans are costing you', good: 'Trust your small total leans' },
];

// Strength of a record: net wins scaled by sample size, so 18-8 outranks 12-8.
const strength = (rec) => (rec.w - rec.l) / Math.sqrt(picksIn(rec));
const BREAK_EVEN = 0.524; // win rate needed at standard -110 odds

function extremes(rows) {
  const spots = HABITS.map((h) => ({ ...h, rec: summarize(rows.filter(h.test), h.kind).rec }))
    .filter((h) => picksIn(h.rec) >= MIN_PICKS)
    .map((h) => ({ ...h, score: strength(h.rec), pct: h.rec.w / picksIn(h.rec) }));
  const leak = spots.filter((h) => h.pct < 0.5).sort((a, b) => a.score - b.score)[0] || null;
  const best = spots.filter((h) => h.pct > BREAK_EVEN).sort((a, b) => b.score - a.score)[0] || null;
  return { leak, best };
}

function headToHead(rows) {
  const s = summarize(rows);
  const bv = { w: 0, l: 0, p: 0 };
  const win = newRec();
  for (const r of rows) {
    for (const x of [r.bvSpread, r.bvTotal]) {
      if (x === 'W') bv.w++;
      else if (x === 'L') bv.l++;
      else if (x === 'T') bv.p++;
    }
    // Winner: guess < 0 means the player had the home team winning. Pick'ems and ties don't count.
    const s1 = -r.g * r.margin;
    if (s1 > 0) win.w++;
    else if (s1 < 0) win.l++;
  }
  return { ...s, bv, win };
}

// Big mismatches: record on the underdog side, plus how far below Vegas the player had the favorite.
function tracker(rows) {
  const big = rows.filter((r) => r.lock !== null && Math.abs(r.lock) >= BIG_LINE);
  const gap = big.reduce((sum, r) => sum + (Math.abs(r.lock) - Math.sign(r.lock) * r.g), 0);
  return { rec: summarize(big.filter(onDog), 'ats').rec, games: big.length, gap: big.length ? gap / big.length : null };
}

function teamReport(rows) {
  const by = new Map();
  for (const r of rows) {
    for (const t of [r.home_team, r.away_team]) {
      if (!by.has(t)) by.set(t, []);
      by.get(t).push(r);
    }
  }
  const list = [...by]
    .map(([name, rs]) => {
      const s = summarize(rs);
      const v = vegasMiss(rs);
      return { name, abbr: team(name).abbr, color: team(name).color, games: rs.length, rec: s.rec, off: s.off, edge: v.off === null ? null : s.off - v.off };
    })
    .filter((t) => t.games >= MIN_TEAM_GAMES && picksIn(t.rec) > 0)
    .sort((a, b) => b.rec.w - b.rec.l - (a.rec.w - a.rec.l) || a.off - b.off);
  const half = Math.min(3, Math.floor(list.length / 2));
  return { best: list.slice(0, half), worst: half ? list.slice(-half).reverse() : [] };
}

export function buildInsights(rawRows, ctx) {
  const facts = new Map();
  const rows = (rawRows || [])
    .filter((r) => !r.is_bot)
    .map(analyzeRow)
    .filter((r) => r.final)
    .map((r) => {
      if (!facts.has(r.game_id)) facts.set(r.game_id, gameFacts(r, ctx));
      return { ...r, facts: facts.get(r.game_id), lean: atsLean(r.g, r.lock), ouSide: ouLean(r.gt, r.lockT) };
    });

  const names = new Map(rows.map((r) => [r.player_id, r.name]));
  const players = [...names]
    .map(([id, name]) => ({ id, name, rows: rows.filter((r) => r.player_id === id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({
      id: p.id,
      name: p.name,
      rows: p.rows,
      ...extremes(p.rows),
      h2h: headToHead(p.rows),
      before: tracker(p.rows.filter((r) => r.week < TRACK_FROM_WEEK)),
      since: tracker(p.rows.filter((r) => r.week >= TRACK_FROM_WEEK)),
      teams: teamReport(p.rows),
    }));

  const situations = SITUATIONS.map((s) => ({
    ...s,
    buckets: s.buckets
      .map((b) => {
        const inBucket = rows.filter(b.test);
        return {
          label: b.label,
          kind: b.kind || 'both',
          vegas: vegasMiss(inBucket, b.kind),
          players: players.map((p) => ({ id: p.id, name: p.name, ...summarize(p.rows.filter(b.test), b.kind) })),
        };
      })
      .filter((b) => b.vegas.games > 0),
  }));

  const noForecast = [...facts.values()].filter((f) => f.weather && f.weather.length === 0).length;
  return { players, situations, vegas: vegasMiss(rows), noForecast, finals: facts.size };
}

// ---------- Edge strip: the situations that apply to one upcoming or revealed game ----------
// Before the reveal only line-free situations are matched, so nothing hints at the Vegas line.
export function edgeFor(ins, ctx, game, playerId, guess, revealed) {
  const p = ins?.players.find((x) => x.id === playerId);
  if (!p) return null;
  const facts = gameFacts(game, ctx);
  const n = (v) => (v === null || v === undefined ? null : Number(v));
  const g = n(guess?.home_spread);
  const gt = n(guess?.total);
  const lock = n(guess?.vegas_home_spread_at_lock ?? game.vegas?.home_spread);
  const lockT = n(guess?.vegas_total_at_lock ?? game.vegas?.total);
  const lineKnown = revealed && g !== null && gt !== null && lock !== null && lockT !== null;
  const row = {
    ...game,
    facts,
    g,
    gt,
    lock,
    lockT,
    lean: lineKnown ? atsLean(g, lock) : null,
    ouSide: lineKnown ? ouLean(gt, lockT) : null,
  };

  const items = [];
  for (const s of SITUATIONS) {
    for (const b of s.buckets) {
      if (b.dup || !b.test(row)) continue;
      const rs = p.rows.filter(b.test);
      items.push({ label: b.label, rec: summarize(rs, b.kind).rec, rows: rs, kind: b.kind || 'both' });
    }
  }
  for (const name of [game.away_team, game.home_team]) {
    const rows = p.rows.filter((r) => r.home_team === name || r.away_team === name);
    items.push({ label: `${team(name).abbr} games`, rec: summarize(rows).rec, rows, kind: 'both', team: name });
  }
  if (lineKnown) {
    for (const h of HABITS) {
      if (h.test(row)) {
        const rs = p.rows.filter(h.test);
        items.push({ label: h.label, rec: summarize(rs, h.kind).rec, rows: rs, kind: h.kind, habit: h });
      }
    }
  }
  const shown = items
    .filter((i) => picksIn(i.rec) > 0)
    .map((i) => ({ ...i, score: strength(i.rec), pct: i.rec.w / picksIn(i.rec), early: picksIn(i.rec) < MIN_PICKS }))
    .map((i) => ({ ...i, mark: i.pct < 0.476 ? 'bad' : i.pct > 0.524 ? 'good' : 'even' }))
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .slice(0, 3)
    .map((i) => ({ ...i, why: i.mark === 'even' ? null : explain(i) }));
  return { name: p.name, items: shown, leak: lineKnown ? null : p.leak };
}

// ---------- Why: the biggest cause behind a good or bad spot ----------
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = (v) => Math.abs(v).toFixed(1);

function sideRec(rows, pick, key) {
  let w = 0;
  let l = 0;
  for (const r of rows) {
    const g = r[key];
    if (!g || !pick(r)) continue;
    if (g.res === 'W') w++;
    else if (g.res === 'L') l++;
  }
  return { w, l };
}
const recTxt = (name, x) => (x.w + x.l ? ` ${name}: ${x.w}-${x.l}.` : '');
const vegasTxt = (you, vegas) =>
  Math.abs(vegas) < 0.5
    ? ' Vegas was close.'
    : ` Vegas missed by ${r1(vegas)}${Math.sign(vegas) === Math.sign(you) ? ' too' : ' the other way'}.`;

// Spread misses measured from the favorite's side (or the named team's side).
// Positive = they did better than the guess.
function spreadSide(rows, teamName) {
  const rs = rows.filter((r) => r.lock !== null && (teamName || r.lock !== 0));
  if (rs.length < 3) return null;
  const sideOf = (r) => (teamName ? (r.home_team === teamName ? 1 : -1) : r.lock < 0 ? 1 : -1);
  const you = mean(rs.map((r) => sideOf(r) * (r.margin + r.g)));
  const vegas = mean(rs.map((r) => sideOf(r) * (r.margin + r.lock)));
  return { you, vegas, extra: Math.abs(you) - Math.abs(vegas) };
}
function totalSide(rows) {
  const rs = rows.filter((r) => r.lockT !== null);
  if (rs.length < 3) return null;
  const you = mean(rs.map((r) => r.gt - r.actualTotal));
  const vegas = mean(rs.map((r) => r.lockT - r.actualTotal));
  return { you, vegas, extra: Math.abs(you) - Math.abs(vegas) };
}

function explain(item) {
  const rows = item.rows || [];
  const abbr = item.team ? team(item.team).abbr : null;
  const fav = (r) => (r.lock < 0 ? 'home' : r.lock > 0 ? 'away' : null);
  const sp = item.kind === 'ou' ? null : spreadSide(rows, item.team);
  const tt = item.kind === 'ats' ? null : totalSide(rows);

  if (item.mark === 'good') {
    const opts = [sp && { k: 's', edge: -sp.extra }, tt && { k: 't', edge: -tt.extra }].filter(Boolean).sort((a, b) => b.edge - a.edge);
    const top = opts[0];
    if (top && top.edge >= 0.5) {
      const mine = top.k === 's' ? sp : tt;
      const what = top.k === 's' ? 'spreads' : 'totals';
      return {
        text: `Your ${what} landed ${r1(top.edge)} closer to the final than Vegas's here.`,
        tip: item.habit ? item.habit.good : `Trust your ${what} in this spot`,
        _m: mine,
      };
    }
    const ov = sideRec(rows, (r) => r.ouSide === 'over', 'ouLock');
    const un = sideRec(rows, (r) => r.ouSide === 'under', 'ouLock');
    const best = [['Overs', ov], ['Unders', un]].sort((a, b) => b[1].w - b[1].l - (a[1].w - a[1].l))[0];
    return { text: `Your picks win here even when Vegas is closer.${recTxt(best[0], best[1])}`, tip: item.habit ? item.habit.good : 'Keep doing what you do here' };
  }

  // Bad spot: the part where you missed by more than Vegas did.
  const opts = [sp && { k: 's', extra: sp.extra }, tt && { k: 't', extra: tt.extra }].filter(Boolean).sort((a, b) => b.extra - a.extra);
  const top = opts[0];
  if (top && top.extra >= 0.75) {
    if (top.k === 's') {
      const who = abbr || 'Favorites';
      const up = sp.you > 0;
      const text = up ? `${who} beat your guess by ${r1(sp.you)}.` : `${who} fell ${r1(sp.you)} short of your guess.`;
      let side = '';
      if (!abbr) {
        side = up
          ? recTxt('Underdogs', sideRec(rows, (r) => r.lean && r.lean !== 'none' && fav(r) && r.lean !== fav(r), 'atsLock'))
          : recTxt('Favorites', sideRec(rows, (r) => fav(r) && r.lean === fav(r), 'atsLock'));
      }
      const tip = abbr ? (up ? `Rate ${abbr} higher` : `Rate ${abbr} lower`) : up ? 'Give the favorite 2–3 more' : 'Give the underdog more';
      return { text: text + vegasTxt(sp.you, sp.vegas) + side, tip: item.habit ? item.habit.bad : tip };
    }
    const high = tt.you > 0;
    const side = high
      ? recTxt('Overs', sideRec(rows, (r) => r.ouSide === 'over', 'ouLock'))
      : recTxt('Unders', sideRec(rows, (r) => r.ouSide === 'under', 'ouLock'));
    const what = abbr ? `${abbr} totals` : 'totals';
    return {
      text: `Your totals ran ${r1(tt.you)} ${high ? 'high' : 'low'}.${vegasTxt(tt.you, tt.vegas)}${side}`,
      tip: item.habit ? item.habit.bad : `Guess ${what} ${high ? 'lower' : 'higher'} here`,
    };
  }
  // You missed about as much as Vegas: the losses come from which side you took.
  const dog = sideRec(rows, (r) => r.lean && r.lean !== 'none' && fav(r) && r.lean !== fav(r), 'atsLock');
  const ov = sideRec(rows, (r) => r.ouSide === 'over', 'ouLock');
  const un = sideRec(rows, (r) => r.ouSide === 'under', 'ouLock');
  const worst = [['Underdogs', dog], ['Overs', ov], ['Unders', un]].sort((a, b) => a[1].w - a[1].l - (b[1].w - b[1].l))[0];
  return {
    text: `Vegas missed these by about as much as you.${recTxt(worst[0], worst[1])}`,
    tip: item.habit ? item.habit.bad : 'Hard spot for everyone: stay close to your usual number',
  };
}
