// Season picks: what the 51 picks are, and how they score.
// Season numbers: 2027 = real season. 12026 = practice round scored against 2026.
import { TEAMS } from './teams';

export const PRACTICE = 12026;
export const realSeason = (s) => s % 10000;
export const DIVISIONS = ['AFC East', 'AFC North', 'AFC South', 'AFC West', 'NFC East', 'NFC North', 'NFC South', 'NFC West'];
const ALL = Object.keys(TEAMS);
export const teamsIn = (part) => ALL.filter((t) => TEAMS[t].div.startsWith(part)).sort();
export const ALL_TEAMS = [...ALL].sort();
export const TOTAL_PICKS = 51;
export const ALL_WINS = 272; // 32 teams x 17 games / 2

// kind: 'team' pick from a list, 'name' type a player. auto: scored from game results
export const OTHERS = [
  ...DIVISIONS.map((d) => ({ key: `div:${d}`, label: `${d} winner`, group: 'Champions', kind: 'team', options: teamsIn(d), auto: true })),
  { key: 'conf:AFC', label: 'AFC champion', group: 'Champions', kind: 'team', options: teamsIn('AFC'), auto: true },
  { key: 'conf:NFC', label: 'NFC champion', group: 'Champions', kind: 'team', options: teamsIn('NFC'), auto: true },
  { key: 'sb', label: 'Super Bowl champion', group: 'Champions', kind: 'team', options: null, auto: true }, // one of your two conference champs
  { key: 'mvp', label: 'MVP', group: 'Awards', kind: 'name' },
  { key: 'opoy', label: 'Offensive Player of the Year', group: 'Awards', kind: 'name' },
  { key: 'dpoy', label: 'Defensive Player of the Year', group: 'Awards', kind: 'name' },
  { key: 'oroy', label: 'Offensive Rookie of the Year', group: 'Awards', kind: 'name' },
  { key: 'droy', label: 'Defensive Rookie of the Year', group: 'Awards', kind: 'name' },
  { key: 'coach', label: 'First coach fired', group: 'Fun ones', kind: 'team', options: ALL_TEAMS },
  { key: 'last_win', label: 'Last team to get a win', group: 'Fun ones', kind: 'team', options: ALL_TEAMS, auto: true },
  { key: 'last_loss', label: 'Last team to lose', group: 'Fun ones', kind: 'team', options: ALL_TEAMS, auto: true },
];
export const ALL_KEYS = [...ALL_TEAMS.map((t) => `win:${t}`), ...OTHERS.map((o) => o.key)];

export const winsTotal = (picks) => ALL_TEAMS.reduce((s, t) => s + (picks[`win:${t}`] ? Number(picks[`win:${t}`]) : 0), 0);

// "P. Mahomes", "Mahomes" and "Patrick Mahomes II" all count as the same player
export function sameName(a, b) {
  const parts = (s) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s-]/g, ' ')
      .split(/\s+/).filter((x) => x && !/^(jr|sr|ii|iii|iv|v)$/.test(x));
  const x = parts(a);
  const y = parts(b);
  if (!x.length || !y.length || x[x.length - 1] !== y[y.length - 1]) return false;
  if (x.length === 1 || y.length === 1) return true;
  // First names: "Josh" fits "Joshua" and "P" fits "Patrick", but "A.J." does not fit "Amon-Ra"
  const first = (z) => (z[0].length === 1 && z[1].length === 1 ? z[0] + z[1] : z[0]).replace(/-/g, '');
  const f = first(x);
  const g = first(y);
  return f.startsWith(g) || g.startsWith(f);
}

// Records from finished regular-season games
export function records(results, season) {
  const rec = {};
  for (const t of ALL_TEAMS) rec[t] = { w: 0, l: 0, t: 0, gp: 0, firstWin: null, firstLoss: null };
  const games = (results || [])
    .filter((r) => r.season === season && r.season_type === 2 && r.completed && rec[r.home_team] && rec[r.away_team])
    .sort((a, b) => new Date(a.game_date) - new Date(b.game_date));
  for (const g of games) {
    const m = g.home_score - g.away_score;
    for (const [t, d] of [[g.home_team, m], [g.away_team, -m]]) {
      const r = rec[t];
      r.gp++;
      if (d > 0) { r.w++; r.firstWin ??= g.game_date; }
      else if (d < 0) { r.l++; r.firstLoss ??= g.game_date; }
      else r.t++;
    }
  }
  return { rec, played: games.length, done: games.length >= 271 }; // 271: a cancelled game has happened before
}

// The answer to each non-win-total pick: { values: [...], final } or null when there's nothing to show yet
export function answers(results, season, seeds, manual) {
  const { rec, played, done } = records(results, season);
  const out = {};
  const pct = (t) => (rec[t].gp ? (rec[t].w + rec[t].t / 2) / rec[t].gp : 0);
  if (played) {
    for (const d of DIVISIONS) {
      const ts = teamsIn(d);
      const seeded = ts.filter((t) => seeds?.[t] >= 1 && seeds[t] <= 4);
      if (seeded.length === 1) out[`div:${d}`] = { values: seeded, final: done };
      else {
        const best = Math.max(...ts.map(pct));
        const top = ts.filter((t) => pct(t) === best);
        out[`div:${d}`] = { values: top, final: false };
      }
    }
    // Last to get a win / last to lose: still waiting, or the latest first one (same kickoff = both count)
    const lastOf = (field) => {
      const waiting = ALL_TEAMS.filter((t) => !rec[t][field]);
      if (waiting.length) return { values: waiting, final: done || waiting.length === 1 };
      const latest = Math.max(...ALL_TEAMS.map((t) => new Date(rec[t][field]).getTime()));
      return { values: ALL_TEAMS.filter((t) => new Date(rec[t][field]).getTime() === latest), final: true };
    };
    if (played >= 32) {
      out.last_win = lastOf('firstWin');
      out.last_loss = lastOf('firstLoss');
    }
  }
  const champs = (results || []).filter((r) => r.season === season && r.season_type === 3 && r.completed && TEAMS[r.home_team] && TEAMS[r.away_team]);
  const winner = (g) => (g.home_score > g.away_score ? g.home_team : g.away_team);
  for (const g of champs) {
    if (g.week === 3) out[`conf:${TEAMS[winner(g)].div.slice(0, 3)}`] = { values: [winner(g)], final: true };
    if (g.week === 5) out.sb = { values: [winner(g)], final: true };
  }
  for (const [k, v] of Object.entries(manual || {})) out[k] = { values: [v], final: true };
  return out;
}

export function isRight(item, pick, ans) {
  if (!pick || !ans) return null;
  return ans.values.some((v) => (item.kind === 'name' ? sameName(v, pick) : v === pick));
}

// One player's score. Win totals: average miss, against the final count or the current pace.
export function score(picks, rec, done, ans, vegas) {
  let miss = 0, n = 0, right = 0, settled = 0, ouW = 0, ouL = 0;
  for (const t of ALL_TEAMS) {
    const p = picks?.[`win:${t}`];
    const r = rec[t];
    if (p === undefined || !r.gp) continue;
    const pace = done ? r.w : (r.w / r.gp) * 17;
    miss += Math.abs(Number(p) - pace);
    n++;
    const v = vegas?.[t];
    if (v !== undefined && Number(p) !== Number(v) && pace !== Number(v)) (Number(p) > v) === (pace > v) ? ouW++ : ouL++;
  }
  for (const o of OTHERS) {
    const a = ans[o.key];
    if (!a?.final) continue;
    settled++;
    if (isRight(o, picks?.[o.key], a)) right++;
  }
  return { avgMiss: n ? miss / n : null, right, settled, ouW, ouL };
}
