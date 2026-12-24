import { team } from './teams';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

// A season runs July 1 to June 30, so the app rolls over to the new season by itself every July.
export function seasonOf(date) {
  const d = new Date(date);
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}
export const SEASON = seasonOf(Date.now());
export const FIRST_SEASON = 2026;

// The app flips to the next NFL week on Tuesday morning, once Monday Night Football is over.
// Week 1 opens the Tuesday after Labor Day, 10:00 UTC (6 AM Eastern). Same rule as private.week_start in the database.
export function weekStart(season, week = 1) {
  const sep1 = new Date(Date.UTC(season, 8, 1, 10)).getUTCDay(); // 0 = Sunday
  const laborDay = 1 + ((8 - sep1) % 7);
  return Date.UTC(season, 8, laborDay + 1, 10) + (week - 1) * WEEK_MS;
}

// Preseason: -4 Hall of Fame game, -3 to -1 preseason weeks 1 to 3. Week 0 is the off week before Week 1.
export const PRE_FIRST = -4;
export const LAST_WEEK = 23;
export function isPreseason(week) {
  return week < 1;
}

export function weekOf(date) {
  const t = new Date(date).getTime();
  return Math.floor((t - weekStart(seasonOf(t))) / WEEK_MS) + 1;
}

export function currentWeek(now = Date.now()) {
  const w = weekOf(now);
  if (w === 0) return 1;
  return Math.min(LAST_WEEK, Math.max(PRE_FIRST, w));
}

// Next or previous week for the arrows. 2026 has no preseason games stored.
export function stepWeek(w, dir, season = SEASON) {
  const first = season > FIRST_SEASON ? PRE_FIRST : 1;
  let n = w + dir;
  if (n === 0) n += dir;
  return Math.min(LAST_WEEK, Math.max(first, n));
}

export function weekLabel(w) {
  if (w === PRE_FIRST) return 'HOF Game';
  if (w < 1) return `Preseason ${w + 4}`;
  if (w <= 18) return `Week ${w}`;
  const playoff = { 19: 'Wild Card', 20: 'Divisional', 21: 'Conf. Champ.', 22: 'Pro Bowl wk', 23: 'Super Bowl' };
  return playoff[w] || `Week ${w}`;
}

export function roundHalf(x) {
  return Math.round(x * 2) / 2;
}

export function fmtNum(n) {
  if (n === null || n === undefined) return '—';
  const v = Number(n);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

// home_spread < 0 means the home team is favored.
export function fmtSpread(homeSpread, home, away) {
  if (homeSpread === null || homeSpread === undefined) return '—';
  const s = Number(homeSpread);
  if (s === 0) return 'PK';
  if (s < 0) return `${team(home).abbr} −${fmtNum(-s)}`;
  return `${team(away).abbr} −${fmtNum(s)}`;
}

export function fmtSigned(n) {
  const v = Number(n);
  if (v === 0) return '0';
  return `${v > 0 ? '+' : '−'}${fmtNum(Math.abs(v))}`;
}

// Which side a guess "likes" against the Vegas line.
export function atsLean(guessHomeSpread, vegasHomeSpread) {
  if (guessHomeSpread == null || vegasHomeSpread == null) return null;
  const g = Number(guessHomeSpread);
  const v = Number(vegasHomeSpread);
  if (g < v) return 'home';
  if (g > v) return 'away';
  return 'none';
}

export function ouLean(guessTotal, vegasTotal) {
  if (guessTotal == null || vegasTotal == null) return null;
  const g = Number(guessTotal);
  const v = Number(vegasTotal);
  if (g > v) return 'over';
  if (g < v) return 'under';
  return 'none';
}

// Final-score analysis against a line. Returns null until scores exist.
export function gameResult(game, vegasHomeSpread, vegasTotal) {
  if (game.home_score == null || game.away_score == null) return null;
  const margin = game.home_score - game.away_score; // home minus away
  const actualTotal = game.home_score + game.away_score;
  const res = { margin, actualTotal, final: !!game.completed };
  if (vegasHomeSpread != null) {
    const cover = margin + Number(vegasHomeSpread); // >0 home covered
    res.coverSide = cover > 0 ? 'home' : cover < 0 ? 'away' : 'push';
    res.coverBy = Math.abs(cover);
  }
  if (vegasTotal != null) {
    const diff = actualTotal - Number(vegasTotal);
    res.ouSide = diff > 0 ? 'over' : diff < 0 ? 'under' : 'push';
    res.ouBy = Math.abs(diff);
  }
  return res;
}
