import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from '../../../lib/supabase';
import { refreshLines, refreshScores } from '../../../lib/odds';
import { refreshContext } from '../../../lib/context';
import { runBotsJob } from '../../../lib/botjob';
import { runSeasonBots } from '../../../lib/seasonbots';
import { SEASON } from '../../../lib/nfl';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Called by the Supabase scheduler (pg_cron) before kickoffs and after games.
// Body: { "kinds": ["lines", "scores"] }   Header: Authorization: Bearer <CRON_SECRET>
export async function POST(req) {
  const secret = (process.env.CRON_SECRET || '').trim();
  const authz = req.headers.get('authorization') || '';
  if (!secret || authz !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  const apiKey = (process.env.ODDS_API_KEY || '').trim();

  let kinds = [];
  try {
    const body = await req.json();
    kinds = Array.isArray(body?.kinds) ? body.kinds : [];
  } catch {}

  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ops = {
    claim: (kind, min) => sb.rpc('cron_claim_fetch', { p_secret: secret, p_kind: kind, p_min_minutes: min }),
    ingestLines: (rows, remaining) =>
      sb.rpc('cron_ingest_lines', { p_secret: secret, p_rows: rows, p_remaining: remaining }),
    ingestScores: (rows) => sb.rpc('cron_ingest_scores', { p_secret: secret, p_rows: rows }),
    record: (kind, ok, message) =>
      sb.rpc('cron_record_result', { p_secret: secret, p_kind: kind, p_ok: ok, p_message: message }),
  };

  const out = { ok: true };
  if (apiKey && kinds.includes('lines')) out.lines = await refreshLines(apiKey, ops, 5);
  if (apiKey && kinds.includes('scores')) out.scores = await refreshScores(apiKey, ops, 5);

  if (kinds.includes('context') || kinds.includes('history')) {
    const { data: due } = await ops.claim('context', 20);
    if (due || kinds.includes('history')) {
      const ctxOps = {
        upsertResults: (rows) => sb.rpc('cron_upsert_results', { p_secret: secret, p_rows: rows }),
        setInjuries: (rows) => sb.rpc('cron_set_injuries', { p_secret: secret, p_rows: rows }),
        setForecasts: (rows) => sb.rpc('cron_set_forecasts', { p_secret: secret, p_rows: rows }),
        setSeeds: (season, seeds) => sb.rpc('cron_set_seeds', { p_secret: secret, p_season: season, p_seeds: seeds }),
        upcomingOutdoor: () => sb.rpc('cron_upcoming_outdoor', { p_secret: secret }),
      };
      try {
        out.context = await refreshContext(ctxOps, { history: kinds.includes('history') });
      } catch (e) {
        out.context = `error context: ${e.message}`;
      }
      console.log('[cron] context:', out.context);
      await ops.record('context', !String(out.context).includes('error'), out.context);
    } else out.context = 'skipped';
  }
  // AI bot players. 'bots_dry' runs the model but saves nothing (for testing).
  if (kinds.includes('bots') || kinds.includes('bots_dry')) {
    const dry = kinds.includes('bots_dry');
    const due = dry ? true : (await ops.claim('bots', 50)).data;
    if (due) {
      try {
        out.bots = await runBotsJob(sb, secret, (process.env.ANTHROPIC_API_KEY || '').trim(), { dry });
      } catch (e) {
        out.bots = `error bots: ${e.message}`;
      }
      console.log('[cron] bots:', typeof out.bots === 'string' ? out.bots : out.bots.status);
      if (!dry) {
        const msg = typeof out.bots === 'string' ? out.bots : out.bots.status;
        await ops.record('bots', !msg.startsWith('error'), msg);
      }
    } else out.bots = 'skipped';
  }
  // Season picks from the AI players, once a year before Week 1.
  if (kinds.includes('season_bots')) {
    const { data: due } = await ops.claim('season_bots', 50);
    if (due) {
      let r;
      try {
        r = await runSeasonBots(sb, secret, (process.env.ANTHROPIC_API_KEY || '').trim(), SEASON);
      } catch (e) {
        r = { status: `error season bots: ${e.message}` };
      }
      out.season_bots = r.status;
      console.log('[cron] season bots:', r.status);
      await ops.record('season_bots', !r.status.startsWith('error'), r.status);
    } else out.season_bots = 'skipped';
  }
  return Response.json(out);
}
