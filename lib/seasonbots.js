// AI Sharp and AI Square make the 51 season picks once a year. They get last season's results plus
// current coaches and rosters. No betting numbers are ever included.
import { BOTS, BOT_MODEL } from './bots';
import { TEAMS, team } from './teams';
import { ALL_TEAMS, OTHERS, DIVISIONS, records, realSeason } from './seasonpicks';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const SKIP = new Set(['OT', 'G', 'C', 'LT', 'LG', 'RG', 'RT', 'PK', 'P', 'LS', 'H', 'PR', 'KR', 'FB']);
const DEPTH = { QB: 2, RB: 2, HB: 2 }; // everyone else: starters only

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

// Coach, starters and rookies for each team, from ESPN's current depth charts and rosters
export async function fetchRosters() {
  const list = (await getJson(`${ESPN}/teams?limit=40`)).sports[0].leagues[0].teams.map((t) => t.team).filter((t) => TEAMS[t.displayName]);
  const out = {};
  const queue = [...list];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const t = queue.shift();
        const [d, dc] = await Promise.all([getJson(`${ESPN}/teams/${t.id}/roster`), getJson(`${ESPN}/teams/${t.id}/depthcharts`)]);
        const starters = {};
        for (const chart of dc.depthchart || [])
          for (const slot of Object.values(chart.positions || {})) {
            const pos = slot.position?.abbreviation;
            if (!pos || SKIP.has(pos)) continue;
            const names = (starters[pos] ??= []);
            for (const a of (slot.athletes || []).slice(0, DEPTH[pos] || 1)) if (!names.includes(a.displayName)) names.push(a.displayName);
          }
        const people = (d.athletes || []).flatMap((g) => g.items || []);
        const rookies = people.filter((a) => a.experience?.years === 0 && !SKIP.has(a.position?.abbreviation)).map((a) => `${a.position?.abbreviation} ${a.displayName}`);
        const c = d.coach?.[0];
        if (!starters.QB?.length) throw new Error(`no depth chart for ${t.displayName}`);
        out[t.displayName] = { coach: c ? `${c.firstName} ${c.lastName}` : null, coach_years: c?.experience ?? null, starters, rookies: rookies.slice(0, 25) };
      }
    })
  );
  if (Object.keys(out).length !== 32) throw new Error(`only ${Object.keys(out).length} teams loaded`);
  return out;
}

export function buildSeasonSlate(results, rosters, season) {
  const { rec } = records(results, season - 1);
  const pts = {};
  for (const r of results.filter((x) => x.season_type === 2 && x.completed))
    for (const [t, f, a] of [[r.home_team, r.home_score, r.away_score], [r.away_team, r.away_score, r.home_score]]) {
      const p = (pts[t] ??= { f: 0, a: 0, n: 0 });
      p.f += f; p.a += a; p.n++;
    }
  return DIVISIONS.map((d) => ({
    division: d,
    teams: ALL_TEAMS.filter((t) => TEAMS[t].div === d).map((t) => ({
      abbr: team(t).abbr, team: t,
      last_season: `${rec[t].w}-${rec[t].l}${rec[t].t ? `-${rec[t].t}` : ''}`,
      points_per_game: pts[t] ? Math.round((pts[t].f / pts[t].n) * 10) / 10 : null,
      points_allowed_per_game: pts[t] ? Math.round((pts[t].a / pts[t].n) * 10) / 10 : null,
      ...rosters[t],
    })),
  }));
}

const abbrs = ALL_TEAMS.map((t) => team(t).abbr);
const byAbbr = Object.fromEntries(ALL_TEAMS.map((t) => [team(t).abbr, t]));
const field = (k) => k.replace(/[: ]/g, '_');
const TOOL = {
  name: 'submit_season_picks',
  description: 'Submit all of your season picks.',
  input_schema: {
    type: 'object',
    properties: {
      wins: { type: 'object', description: 'Wins for each of the 32 teams, whole numbers 0 to 17. They must add up to 272.', properties: Object.fromEntries(abbrs.map((a) => [a, { type: 'integer' }])), required: abbrs },
      ...Object.fromEntries(OTHERS.map((o) => [field(o.key), o.kind === 'team'
        ? { type: 'string', enum: (o.options || ALL_TEAMS).map((t) => team(t).abbr), description: o.label }
        : { type: 'string', description: `${o.label}: full player name, from the rosters given` }])),
      reason: { type: 'string', description: 'Your boldest call and why, under 40 words, in your voice.' },
    },
    required: ['wins', ...OTHERS.map((o) => field(o.key)), 'reason'],
  },
};

async function ask(apiKey, botKey, slate, season) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: BOT_MODEL, max_tokens: 16000,
      system: `${BOTS[botKey].style}

It is just before the ${season} NFL season. Make your season predictions from the report given: last season's results, current coaches, starters and rookies. The report is current, so trust it over your memory for who plays or coaches where. Do not use or recall any betting numbers. Every team plays 17 games, so wins across the league add up to 272. Your Super Bowl champion must be your AFC or NFC champion. Rookie awards must go to players listed as rookies. Call submit_season_picks once with everything filled in.`,
      tools: [TOOL], tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content: `Season report:\n${JSON.stringify(slate)}` }],
    }),
  });
  if (!r.ok) throw new Error(`claude ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
  const j = await r.json();
  const x = (j.content || []).find((c) => c.type === 'tool_use')?.input;
  if (!x?.wins) throw new Error(`no picks returned (stop: ${j.stop_reason})`);
  const picks = {};
  for (const [a, n] of Object.entries(x.wins)) if (byAbbr[a]) picks[`win:${byAbbr[a]}`] = String(Math.max(0, Math.min(17, Math.round(Number(n)))));
  for (const o of OTHERS) {
    const v = x[field(o.key)];
    if (v) picks[o.key] = o.kind === 'team' ? byAbbr[v] || '' : String(v).slice(0, 60);
  }
  if (picks.sb !== picks['conf:AFC'] && picks.sb !== picks['conf:NFC']) picks.sb = picks['conf:AFC'];
  return { picks, note: String(x.reason || '').slice(0, 300), usage: j.usage };
}

export async function runSeasonBots(sb, secret, apiKey, season, { dry = false, slateOnly = false } = {}) {
  if (!apiKey) return { status: 'error: ANTHROPIC_API_KEY is not set' };
  const { data, error } = await sb.rpc('cron_season_bots', { p_secret: secret, p_season: season });
  if (error) return { status: `error slate: ${error.message}` };
  const bots = data.bots.filter((b) => BOTS[b.bot_key]);
  if (!bots.length) return { status: 'nothing to do' };
  const slate = buildSeasonSlate(data.results, await fetchRosters(), realSeason(season));
  if (slateOnly) return { status: 'slate', size: JSON.stringify(slate).length, slate };
  const out = { status: '', picks: {} };
  const parts = await Promise.all(
    bots.map(async (b) => {
      try {
        const r = await ask(apiKey, b.bot_key, slate, realSeason(season));
        out.picks[b.name] = r;
        const n = Object.keys(r.picks).length;
        if (dry) return `${b.name} ${n}/51`;
        const { data: saved, error: e } = await sb.rpc('cron_lock_season_bot', { p_secret: secret, p_season: season, p_player: b.id, p_picks: r.picks, p_note: r.note });
        return e ? `error ${b.name}: ${e.message}` : `${b.name} saved ${saved}`;
      } catch (e) {
        return `error ${b.name}: ${e.message}`;
      }
    })
  );
  out.status = `${parts.some((p) => p.startsWith('error')) ? 'error ' : ''}${parts.join(' · ')}`;
  return out;
}
