'use client';

import { useEffect, useMemo, useState } from 'react';
import { getBrowserClient } from '../lib/supabase';
import { SEASON } from '../lib/nfl';
import { buildInsights, picksIn, MIN_PICKS, TRACK_FROM_WEEK, BIG_LINE, MIN_TEAM_GAMES } from '../lib/insights';

const f1 = (v) => (v === null || v === undefined ? '—' : v.toFixed(1));
const rec = (r) => `${r.w}-${r.l}${r.p ? `-${r.p}` : ''}`;
const pctOf = (r) => (picksIn(r) ? Math.round((100 * r.w) / picksIn(r)) : null);

function tone(r) {
  if (picksIn(r) < MIN_PICKS) return 'early';
  const p = r.w / picksIn(r);
  return p > 0.524 ? 'good' : p < 0.476 ? 'bad' : '';
}

function Spot({ title, sub, players, pick, tip, empty }) {
  return (
    <section className="card stat-card">
      <div className="stat-head">
        <h3>{title}</h3>
        <div className="muted small">{sub}</div>
      </div>
      <div className="ins-cols">
        {players.map((p) => {
          const s = pick(p);
          return (
            <div key={p.id} className="ins-col">
              <div className="rank-name">{p.name}</div>
              {s ? (
                <>
                  <div className={`ins-rec ${tone(s.rec)}`}>{rec(s.rec)}</div>
                  <div className="small">{s.label}</div>
                  <div className="ins-tip small">→ {tip(s)}</div>
                </>
              ) : (
                <div className="muted small">{empty}</div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Compare({ players, vegas }) {
  const lines = [
    ['Spreads', (p) => rec(p.h2h.ats)],
    ['Totals', (p) => rec(p.h2h.ou)],
    ['Winners', (p) => rec(p.h2h.win)],
    ['Beat Vegas', (p) => rec(p.h2h.bv)],
    ['Avg miss', (p) => f1(p.h2h.off)],
  ];
  const cols = { gridTemplateColumns: `minmax(0, 1.1fr) repeat(${players.length}, minmax(0, 1fr))` };
  return (
    <section className="card stat-card">
      <div className="stat-head">
        <h3>Head to head</h3>
        <div className="muted small">Every finished game. Vegas&apos;s average miss: {f1(vegas.off)} points</div>
      </div>
      <div className="ins-grid" style={cols}>
        <span />
        {players.map((p) => (
          <span key={p.id} className="rank-name">{p.name}</span>
        ))}
        {lines.map(([label, get]) => [
          <span key={label} className="muted small">{label}</span>,
          ...players.map((p) => (
            <span key={label + p.id} className="ins-num">{get(p)}</span>
          )),
        ])}
      </div>
    </section>
  );
}

function Gap({ v }) {
  if (v === null) return <>no games yet</>;
  if (Math.abs(v) < 0.05) return <>even with Vegas</>;
  return <>{f1(Math.abs(v))} {v > 0 ? 'below' : 'above'} Vegas</>;
}

function Working({ players }) {
  return (
    <section className="card stat-card">
      <div className="stat-head">
        <h3>Is it working?</h3>
        <div className="muted small">
          Taking underdogs of {BIG_LINE}+ against the spread, before and since Week {TRACK_FROM_WEEK}. The small line is how you rate those
          big favorites.
        </div>
      </div>
      <div className="ins-cols">
        {players.map((p) => (
          <div key={p.id} className="ins-col">
            <div className="rank-name">{p.name}</div>
            <div className="muted small">Before</div>
            <div className="ins-num">{rec(p.before.rec)}</div>
            <div className="muted small"><Gap v={p.before.gap} /></div>
            <div className="muted small ins-top">Since Week {TRACK_FROM_WEEK}</div>
            <div className="ins-num">{rec(p.since.rec)}</div>
            <div className="muted small"><Gap v={p.since.gap} /></div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Bucket({ b }) {
  return (
    <div className="ins-bucket">
      <div className="ins-bucket-top">
        <strong>{b.label}</strong>
        <span className="muted small">
          {b.vegas.games} {b.vegas.games === 1 ? 'game' : 'games'} · Vegas off {f1(b.vegas.off)}
        </span>
      </div>
      <div className="ins-cols">
        {b.players.map((p) => {
          const n = picksIn(p.rec);
          return (
            <div key={p.id} className="ins-col">
              <div className="muted small">{p.name}</div>
              {p.games === 0 ? (
                <div className="muted small">No picks</div>
              ) : (
                <>
                  <div className="ins-line">
                    <span className={`ins-num ${tone(p.rec)}`}>{rec(p.rec)}</span>
                    {n < MIN_PICKS ? (
                      <span className="ins-early">early · {n}</span>
                    ) : (
                      <span className="muted small">{pctOf(p.rec)}%</span>
                    )}
                  </div>
                  {b.kind === 'both' && (
                    <>
                      <div className="muted small">Spread {rec(p.ats)}</div>
                      <div className="muted small">Total {rec(p.ou)}</div>
                    </>
                  )}
                  <div className="muted small">Off by {f1(p.off)}</div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TeamList({ title, list }) {
  return (
    <>
      <div className="muted small ins-top">{title}</div>
      {list.map((t) => (
        <div key={t.name} className="ins-team">
          <span className="chip sm" style={{ '--team': t.color }}>{t.abbr}</span>
          <span className="ins-num">{rec(t.rec)}</span>
        </div>
      ))}
    </>
  );
}

export default function Insights({ ctx }) {
  const sb = getBrowserClient();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    sb.rpc('get_season_rows', { p_season: SEASON }).then(({ data, error }) => {
      if (error) setErr(error.message);
      else setRows(data || []);
    });
  }, [sb]);

  const data = useMemo(() => (rows ? buildInsights(rows, ctx) : null), [rows, ctx]);

  if (err) return <div className="error pad">{err}</div>;
  if (!data) return <div className="empty">Loading insights…</div>;
  if (data.players.length === 0) return <div className="empty">Insights show up once games finish.</div>;

  const { players, situations } = data;
  return (
    <div className="season">
      <Spot
        title="Biggest leak"
        sub="The habit costing you the most, graded on the line you locked"
        players={players}
        pick={(p) => p.leak}
        tip={(s) => s.bad}
        empty="No clear leak yet."
      />
      <Spot
        title="Best spot"
        sub="The habit paying off the most"
        players={players}
        pick={(p) => p.best}
        tip={(s) => s.good}
        empty="No clear strength yet."
      />
      <Compare players={players} vegas={data.vegas} />
      <Working players={players} />

      <div className="ins-intro">
        <h3>Situations</h3>
        <div className="muted small">
          Pick record on spreads and totals together, and average points off the final. Anything under {MIN_PICKS} picks is marked early:
          don&apos;t trust it yet.
        </div>
      </div>

      {!ctx && <div className="muted small">Loading game details…</div>}
      {ctx &&
        situations.map((s) => (
          <details key={s.key} className="card stat-card ins-det">
            <summary>
              <h3>{s.title}</h3>
            </summary>
            <div className="muted small">
              {s.note}
              {s.key === 'weather' && data.noForecast > 0 && ` ${data.noForecast} outdoor games have no saved forecast.`}
            </div>
            {s.buckets.length === 0 && <div className="muted small">No games yet.</div>}
            {s.buckets.map((b) => (
              <Bucket key={b.label} b={b} />
            ))}
          </details>
        ))}

      <details className="card stat-card ins-det">
        <summary>
          <h3>Team report card</h3>
        </summary>
        <div className="muted small">
          Pick record in games involving each team, {MIN_TEAM_GAMES}+ games. All early: no team plays often enough to be sure.
        </div>
        <div className="ins-cols">
          {players.map((p) => (
            <div key={p.id} className="ins-col">
              <div className="rank-name">{p.name}</div>
              <TeamList title="Reads best" list={p.teams.best} />
              <TeamList title="Reads worst" list={p.teams.worst} />
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
