import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from '../../../lib/supabase';
import { runSeasonBots } from '../../../lib/seasonbots';
import { fetchSeeds } from '../../../lib/context';
import { runBotsJob } from '../../../lib/botjob';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Test-only: runs both bots on the upcoming slate and returns their numbers WITHOUT saving.
// Works only on Vercel preview deployments (which are behind Vercel login). Disabled in production.
export async function GET(req) {
  if (process.env.VERCEL_ENV !== 'preview') {
    return Response.json({ ok: false, error: 'not available' }, { status: 404 });
  }
  const secret = (process.env.CRON_SECRET || '').trim();
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  // ?season=12026 tests the season picks; &save=1 stores them (practice season only)
  const q = new URL(req.url).searchParams;
  if (q.get('seeds')) return Response.json(await fetchSeeds(Number(q.get('seeds'))));
  if (q.get('season')) {
    const season = Number(q.get('season'));
    const save = q.get('save') === '1' && season === 12026;
    return Response.json(await runSeasonBots(sb, secret, (process.env.ANTHROPIC_API_KEY || '').trim(), season, { dry: !save, slateOnly: q.get('slate') === '1' }));
  }
  const out = await runBotsJob(sb, secret, (process.env.ANTHROPIC_API_KEY || '').trim(), { dry: true });
  return Response.json(out);
}
