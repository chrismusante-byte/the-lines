import { weekOf, weekStart, seasonOf, SEASON, PRE_FIRST, isPreseason, roundHalf } from './nfl';

const ODDS_ROOT = 'https://api.the-odds-api.com/v4/sports';
const REGULAR = 'americanfootball_nfl';
const PRESEASON = 'americanfootball_nfl_preseason';

// Preseason games are a separate feed. Only ask for it around the preseason, so it costs nothing the rest of the year.
export function feeds(now = Date.now()) {
  const from = weekStart(SEASON, PRE_FIRST) - 10 * 24 * 3600 * 1000;
  return now >= from && now < weekStart(SEASON, 1) ? [PRESEASON, REGULAR] : [REGULAR];
}

// Pulls one kind of data from every active feed. Throws "status: body" if the regular feed fails.
async function pull(path) {
  let remaining = NaN;
  const events = [];
  for (const key of feeds()) {
    const r = await fetch(`${ODDS_ROOT}/${key}/${path}`, { cache: 'no-store' });
    const left = parseInt(r.headers.get('x-requests-remaining') || '', 10);
    if (!Number.isNaN(left)) remaining = left;
    if (!r.ok) {
      const body = await r.text().catch(() => '');
      if (key === PRESEASON && (r.status === 404 || r.status === 422)) continue; // feed not open yet
      throw new Error(`${r.status}: ${body.slice(0, 200)}`);
    }
    for (const e of await r.json()) events.push({ ...e, preseason: key === PRESEASON });
  }
  return { events, remaining };
}

function median(nums) {
  const a = nums.filter((n) => typeof n === 'number' && !Number.isNaN(n)).sort((x, y) => x - y);
  if (a.length === 0) return null;
  const mid = Math.floor(a.length / 2);
  const m = a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  return roundHalf(m);
}

// Turn one Odds API event into a consensus line (median across US books).
export function normalizeEvent(ev) {
  const spreads = [];
  const totals = [];
  let books = 0;
  let dkSpread = null;
  let dkTotal = null;
  for (const bm of ev.bookmakers || []) {
    // DraftKings' own number: "Joe (DK)", a stand-in for Joe Fortenbaugh.
    if (bm.key === 'draftkings') {
      for (const mk of bm.markets || []) {
        if (mk.key === 'spreads') {
          const o = (mk.outcomes || []).find((x) => x.name === ev.home_team);
          if (o && typeof o.point === 'number') dkSpread = o.point;
        }
        if (mk.key === 'totals') {
          const o = (mk.outcomes || []).find((x) => x.name === 'Over');
          if (o && typeof o.point === 'number') dkTotal = o.point;
        }
      }
    }
    let counted = false;
    for (const mk of bm.markets || []) {
      if (mk.key === 'spreads') {
        const o = (mk.outcomes || []).find((x) => x.name === ev.home_team);
        if (o && typeof o.point === 'number') {
          spreads.push(o.point);
          counted = true;
        }
      }
      if (mk.key === 'totals') {
        const o = (mk.outcomes || []).find((x) => x.name === 'Over');
        if (o && typeof o.point === 'number') {
          totals.push(o.point);
          counted = true;
        }
      }
    }
    if (counted) books += 1;
  }
  return {
    id: ev.id,
    season: seasonOf(ev.commence_time),
    week: weekOf(ev.commence_time),
    home_team: ev.home_team,
    away_team: ev.away_team,
    commence_time: ev.commence_time,
    home_spread: median(spreads),
    total: median(totals),
    books,
    dk_home_spread: dkSpread,
    dk_total: dkTotal,
  };
}

/*
 * ops = {
 *   claim(kind, minMinutes) -> { data, error }
 *   ingestLines(rows, remaining) -> { data, error }
 *   ingestScores(rows) -> { data, error }
 *   record(kind, ok, message) -> { error }
 * }
 * Returns a short status string; strings starting with "error" are failures.
 */
export async function refreshLines(apiKey, ops, minMinutes) {
  const { data: due, error: claimErr } = await ops.claim('odds', minMinutes);
  if (claimErr) return `error claim: ${claimErr.message}`;
  if (!due) return 'skipped';

  let status;
  try {
    const { events, remaining } = await pull(`odds?regions=us&markets=spreads,totals&oddsFormat=american&apiKey=${apiKey}`);
    const now = Date.now();
    const rows = events
      .filter((e) => new Date(e.commence_time).getTime() > now)
      .map((e) => ({ pre: e.preseason, row: normalizeEvent(e) }))
      .filter((x) => (x.pre ? isPreseason(x.row.week) && x.row.week >= PRE_FIRST && x.row.week !== 0 : x.row.week >= 1))
      .map((x) => x.row);
    const { data: n, error } = await ops.ingestLines(rows, Number.isNaN(remaining) ? null : remaining);
    status = error ? `error db: ${error.message}` : `updated ${n} of ${events.length} games`;
  } catch (e) {
    status = `error fetch: ${e.message}`;
  }
  console.log('[odds] lines:', status);
  await ops.record('odds', !status.startsWith('error'), status);
  return status;
}

export async function refreshScores(apiKey, ops, minMinutes) {
  const { data: due, error: claimErr } = await ops.claim('scores', minMinutes);
  if (claimErr) return `error claim: ${claimErr.message}`;
  if (!due) return 'skipped';

  let status;
  try {
    const { events } = await pull(`scores?daysFrom=3&apiKey=${apiKey}`);
    const rows = events
      .filter((e) => Array.isArray(e.scores))
      .map((e) => {
        const h = e.scores.find((s) => s.name === e.home_team);
        const a = e.scores.find((s) => s.name === e.away_team);
        return {
          id: e.id,
          completed: !!e.completed,
          home_score: h ? parseInt(h.score, 10) : null,
          away_score: a ? parseInt(a.score, 10) : null,
        };
      });
    const { data: n, error } = await ops.ingestScores(rows);
    status = error ? `error db: ${error.message}` : `updated ${n}`;
  } catch (e) {
    status = `error fetch: ${e.message}`;
  }
  console.log('[odds] scores:', status);
  await ops.record('scores', !status.startsWith('error'), status);
  return status;
}
