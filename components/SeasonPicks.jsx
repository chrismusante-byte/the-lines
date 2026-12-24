'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBrowserClient } from '../lib/supabase';
import { SEASON, FIRST_SEASON, fmtNum } from '../lib/nfl';
import { team } from '../lib/teams';
import { label } from '../lib/players';
import {
  PRACTICE, realSeason, DIVISIONS, teamsIn, ALL_TEAMS, ALL_KEYS, TOTAL_PICKS, ALL_WINS, OTHERS, winsTotal, records, answers, isRight, score,
} from '../lib/seasonpicks';

const GROUPS = ['Champions', 'Awards', 'Fun ones'];
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const short = (p) => (p.is_bot ? p.name.replace('AI ', '🤖') : p.name);

function Chip({ name, sm = true }) {
  const t = team(name);
  return (
    <span className={`chip ${sm ? 'sm' : ''}`} style={{ '--team': t.color }}>
      {t.abbr}
    </span>
  );
}

function PickForm({ data, reload }) {
  const sb = getBrowserClient();
  const me = data.players.find((p) => p.is_me);
  const others = data.players.filter((p) => !p.is_me);
  const [picks, setPicks] = useState(me.picks || {});
  const [state, setState] = useState('');
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef({});
  const timer = useRef(null);
  const inFlight = useRef(null);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current) await inFlight.current;
    const batch = pending.current;
    if (!Object.keys(batch).length) return true;
    pending.current = {};
    setState('Saving…');
    const run = sb.rpc('save_season_picks', { p_season: data.season, p_picks: batch });
    inFlight.current = run;
    const { error } = await run;
    inFlight.current = null;
    if (error) {
      pending.current = { ...batch, ...pending.current }; // keep it for the next try
      setErr(error.message);
      setState('Not saved');
      return false;
    }
    setErr('');
    setState('Saved');
    return true;
  }, [sb, data.season]);

  // Don't lose the last change when leaving the tab
  useEffect(() => () => void flush(), [flush]);

  function change(patch) {
    setConfirm(false);
    setPicks((p) => {
      const n = { ...p, ...patch };
      for (const k of Object.keys(patch)) if (!patch[k]) delete n[k];
      return n;
    });
    Object.assign(pending.current, patch);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  }

  function pick(item, value) {
    const patch = { [item.key]: value };
    // The Super Bowl pick has to be one of your two conference champions
    if (item.key.startsWith('conf:') && picks.sb && picks.sb === picks[item.key] && value !== picks.sb) patch.sb = '';
    change(patch);
  }

  function step(t, d) {
    const cur = picks[`win:${t}`];
    const n = cur === undefined ? 8 : Math.max(0, Math.min(17, Number(cur) + d));
    change({ [`win:${t}`]: String(n) });
  }

  async function lock() {
    if (!confirm) return setConfirm(true);
    setBusy(true);
    if (await flush()) {
      const { error } = await sb.rpc('lock_season_picks', { p_season: data.season });
      if (error) setErr(error.message);
      else await reload();
    }
    setBusy(false);
    setConfirm(false);
  }

  const done = ALL_KEYS.filter((k) => picks[k]).length;
  const teamsDone = ALL_TEAMS.filter((t) => picks[`win:${t}`]).length;
  const sum = winsTotal(picks);
  const optionsFor = (o) => (o.key === 'sb' ? [picks['conf:AFC'], picks['conf:NFC']].filter(Boolean) : o.options);

  function practiceFill() {
    const patch = {};
    const wins = {};
    let left = ALL_WINS;
    ALL_TEAMS.forEach((t, i) => {
      wins[t] = 8 + (i % 2);
      left -= wins[t];
    });
    for (let k = 0; k < 90; k++) {
      const a = ALL_TEAMS[Math.floor(Math.random() * 32)];
      const b = ALL_TEAMS[Math.floor(Math.random() * 32)];
      if (a !== b && wins[a] < 14 && wins[b] > 3) (wins[a]++, wins[b]--);
    }
    for (const t of ALL_TEAMS) if (!picks[`win:${t}`]) patch[`win:${t}`] = String(wins[t]);
    const best = (list) => [...list].sort((a, b) => wins[b] - wins[a])[0];
    for (const o of OTHERS) {
      if (picks[o.key]) continue;
      if (o.key === 'sb') patch.sb = patch['conf:AFC'] || picks['conf:AFC'];
      else if (o.kind === 'name') patch[o.key] = 'Practice Player';
      else if (o.key === 'last_win' || o.key === 'coach') patch[o.key] = [...ALL_TEAMS].sort((a, b) => wins[a] - wins[b])[o.key === 'coach' ? 1 : 0];
      else patch[o.key] = best(o.options);
    }
    change(patch);
  }

  return (
    <>
      <section className="card stat-card">
        <div className="rank-line">
          <h3>{done} of {TOTAL_PICKS} done</h3>
          <span className="muted small" aria-live="polite">{state}</span>
        </div>
        <div className="muted small">
          {data.deadline ? `Lock by ${day(data.deadline)}, the Week 1 kickoff. ` : 'Practice never closes. '}
          Vegas and everyone else&apos;s picks stay hidden until you lock.
        </div>
        <div className="others">
          {others.map((p) => (
            <span key={p.id} className={`pill ${p.locked ? 'yes' : ''}`}>
              {label(p)} {p.locked ? 'locked in' : `${p.count} of ${TOTAL_PICKS}`}
            </span>
          ))}
        </div>
        {data.season === PRACTICE && done < TOTAL_PICKS && (
          <button className="btn ghost" onClick={practiceFill}>Fill in the rest for me (practice only)</button>
        )}
      </section>

      <section className="card stat-card">
        <div className="stat-head">
          <h3>Win totals</h3>
          <div className="muted small">
            Your wins add up to <strong className="sp-sum">{sum}</strong>
            {teamsDone === 32 ? ` of ${ALL_WINS}` : ` with ${teamsDone} of 32 teams done. All 32 should reach ${ALL_WINS}`}.
            {teamsDone === 32 && sum !== ALL_WINS ? ` That's ${Math.abs(sum - ALL_WINS)} too ${sum > ALL_WINS ? 'many' : 'few'}, but you can still lock.` : ''}
          </div>
        </div>
        {DIVISIONS.map((d) => {
          const ts = teamsIn(d);
          const n = ts.filter((t) => picks[`win:${t}`]).length;
          return (
            <details key={d} className="scout" open={d === DIVISIONS[0]}>
              <summary>
                {d} <span className="muted small">{n === 4 ? '✓' : `${n} of 4`}</span>
              </summary>
              {ts.map((t) => (
                <div key={t} className="sp-row">
                  <span className="sp-team"><Chip name={t} /> <span className="small">{t.split(' ').pop()}</span></span>
                  <span className="sp-step">
                    <button className="icon-btn" aria-label={`Fewer wins for ${t}`} onClick={() => step(t, -1)}>−</button>
                    <span className="sp-n">{picks[`win:${t}`] ?? '–'}</span>
                    <button className="icon-btn" aria-label={`More wins for ${t}`} onClick={() => step(t, 1)}>+</button>
                  </span>
                </div>
              ))}
            </details>
          );
        })}
      </section>

      {GROUPS.map((g) => (
        <section key={g} className="card stat-card">
          <h3>{g}</h3>
          {OTHERS.filter((o) => o.group === g).map((o) => (
            <label key={o.key} className="sp-row">
              <span>{o.label}</span>
              {o.kind === 'team' ? (
                <select value={picks[o.key] || ''} onChange={(e) => pick(o, e.target.value)}>
                  <option value="">{o.key === 'sb' && !optionsFor(o).length ? 'Pick champs first' : 'Pick'}</option>
                  {optionsFor(o).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              ) : (
                <input type="text" maxLength={60} placeholder="Player name" autoComplete="off" value={picks[o.key] || ''} onChange={(e) => change({ [o.key]: e.target.value })} />
              )}
            </label>
          ))}
        </section>
      ))}

      {err && <div className="error">{err}</div>}
      <button className="btn primary block" disabled={busy || done < TOTAL_PICKS} onClick={lock}>
        {busy ? 'Locking…' : done < TOTAL_PICKS ? `${TOTAL_PICKS - done} picks to go` : confirm ? 'Tap again to lock. No changes after this.' : 'Lock my season picks'}
      </button>
    </>
  );
}

function VegasForm({ data, reload }) {
  const sb = getBrowserClient();
  const have = Object.keys(data.vegas || {}).length;
  const [v, setV] = useState(() => Object.fromEntries(ALL_TEAMS.map((t) => [t, data.vegas?.[t] ?? ''])));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setErr('');
    setBusy(true);
    const { error } = await sb.rpc('set_season_vegas', { p_season: data.season, p_rows: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x).trim()])) });
    setBusy(false);
    if (error) return setErr(error.message);
    reload();
  }
  return (
    <details className="scout" open={have === 0}>
      <summary>{have < 32 ? `Enter the Vegas win totals (${have} of 32)` : 'Fix a Vegas win total'}</summary>
      <div className="muted small">Your odds service doesn&apos;t carry these, so type them in once, like 9.5.</div>
      <div className="sp-vegas">
        {ALL_TEAMS.map((t) => (
          <label key={t}>
            <Chip name={t} />
            <input type="text" inputMode="decimal" aria-label={`Vegas wins for ${t}`} value={v[t]} onChange={(e) => setV({ ...v, [t]: e.target.value })} />
          </label>
        ))}
      </div>
      {err && <div className="error">{err}</div>}
      <button className="btn primary block" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save Vegas totals'}</button>
    </details>
  );
}

function AnswerForm({ data, item, reload }) {
  const sb = getBrowserClient();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(data.answers?.[item.key] || '');
  const [err, setErr] = useState('');
  async function save() {
    const { error } = await sb.rpc('set_season_answer', { p_season: data.season, p_key: item.key, p_value: v });
    if (error) return setErr(error.message);
    setOpen(false);
    reload();
  }
  if (!open) return <button className="link small" onClick={() => setOpen(true)}>{data.answers?.[item.key] ? 'Change' : 'Enter winner'}</button>;
  return (
    <div className="sp-answer">
      {item.kind === 'team' ? (
        <select aria-label={item.label} value={v} onChange={(e) => setV(e.target.value)}>
          <option value="">Not decided</option>
          {ALL_TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      ) : (
        <input type="text" aria-label={item.label} value={v} placeholder="Player name" onChange={(e) => setV(e.target.value)} />
      )}
      <button className="btn" onClick={save}>Save</button>
      {err && <div className="error">{err}</div>}
    </div>
  );
}

function Results({ data, ctx, reload }) {
  const sb = getBrowserClient();
  const season = realSeason(data.season);
  const { rec, done } = useMemo(() => records(ctx?.results, season), [ctx, season]);
  const ans = useMemo(() => answers(ctx?.results, season, data.seeds, data.answers), [ctx, season, data]);
  const shown = data.players.filter((p) => p.picks);
  const waiting = data.players.filter((p) => !p.picks);
  const scored = shown.map((p) => ({ ...p, s: score(p.picks, rec, done, ans, data.vegas) }));
  const vegasMiss = (() => {
    const ts = ALL_TEAMS.filter((t) => data.vegas?.[t] !== undefined && rec[t].gp);
    if (ts.length < 32) return null;
    return ts.reduce((s, t) => s + Math.abs(data.vegas[t] - (done ? rec[t].w : (rec[t].w / rec[t].gp) * 17)), 0) / 32;
  })();
  const byMiss = scored.filter((p) => p.s.avgMiss !== null).sort((a, b) => a.s.avgMiss - b.s.avgMiss);
  const byRight = [...scored].sort((a, b) => b.s.right - a.s.right);
  const cols = { gridTemplateColumns: `minmax(0, 1.3fr) repeat(${shown.length + 1}, minmax(0, 1fr))` };
  const started = ALL_TEAMS.some((t) => rec[t].gp);

  return (
    <>
      {waiting.length > 0 && !data.closed && (
        <div className="notice sp-flat">
          You&apos;re locked in. {waiting.map((p) => label(p)).join(' and ')} {waiting.length === 1 ? 'hasn’t' : 'haven’t'} locked yet, so those picks stay hidden.
        </div>
      )}

      <section className="card stat-card">
        <div className="stat-head">
          <h3>Closest on win totals</h3>
          <div className="muted small">{done ? 'Average wins off the final record' : 'Average wins off each team’s current pace'} (lower is better)</div>
        </div>
        {!byMiss.length ? <div className="muted small">Starts once games are played.</div> : (
          <ol className="rank">
            {byMiss.map((p, i) => (
              <li key={p.id} className={i === 0 ? 'lead' : ''}>
                <span className="rank-n">{i + 1}</span>
                <div className="rank-body">
                  <div className="rank-line"><span className="rank-name">{label(p)}</span><span className="rank-big">{p.s.avgMiss.toFixed(1)}</span></div>
                  {p.s.ouW + p.s.ouL > 0 && <div className="muted small">Over/unders {done ? '' : 'on pace '}{p.s.ouW}-{p.s.ouL}</div>}
                </div>
              </li>
            ))}
          </ol>
        )}
        {vegasMiss !== null && byMiss.length > 0 && <div className="muted small">Vegas is off by {vegasMiss.toFixed(1)}</div>}
      </section>

      <section className="card stat-card">
        <div className="stat-head">
          <h3>Most correct picks</h3>
          <div className="muted small">1 point each for the other 19. {scored[0]?.s.settled || 0} decided so far.</div>
        </div>
        <ol className="rank">
          {byRight.map((p, i) => (
            <li key={p.id} className={p.s.right > 0 && p.s.right === byRight[0].s.right ? 'lead' : ''}>
              <span className="rank-n">{1 + byRight.filter((x) => x.s.right > p.s.right).length}</span>
              <div className="rank-body">
                <div className="rank-line"><span className="rank-name">{label(p)}</span><span className="rank-big">{p.s.right}</span></div>
                {p.is_bot && p.note && <div className="muted small">“{p.note}”</div>}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="card stat-card">
        <h3>Win totals</h3>
        <VegasForm key={JSON.stringify(data.vegas)} data={data} reload={reload} />
        {DIVISIONS.map((d) => (
          <details key={d} className="scout" open={d === DIVISIONS[0]}>
            <summary>{d}</summary>
            <div className="sp-grid sp-hd" style={cols}>
              <span />
              {shown.map((p) => <span key={p.id}>{p.name.replace('AI ', '')}</span>)}
              <span>Vegas</span>
            </div>
            {teamsIn(d).map((t) => {
              const r = rec[t];
              const v = data.vegas?.[t];
              const pace = done ? r.w : r.gp ? (r.w / r.gp) * 17 : null;
              return (
                <div key={t} className="sp-grid" style={cols}>
                  <span>
                    <Chip name={t} />
                    <span className="muted tiny sp-pace">{r.gp ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}` : ''}</span>
                    {r.gp > 0 && !done && <span className="muted tiny sp-pace">pace {pace.toFixed(1)}</span>}
                  </span>
                  {shown.map((p) => {
                    const g = p.picks[`win:${t}`];
                    const side = g === undefined || v === undefined || Number(g) === Number(v) ? null : Number(g) > v ? 'Over' : 'Under';
                    const good = side && pace !== null && pace !== Number(v) ? (side === 'Over') === pace > v : null;
                    return (
                      <span key={p.id}>
                        <b>{g ?? '–'}</b>
                        {side && <span className={`tiny ${good === null ? 'muted' : good ? 'sp-yes' : 'sp-no'}`}>{side}</span>}
                      </span>
                    );
                  })}
                  <span className="muted">{v === undefined ? '–' : fmtNum(v)}</span>
                </div>
              );
            })}
          </details>
        ))}
      </section>

      {GROUPS.map((g) => (
        <section key={g} className="card stat-card">
          <h3>{g}</h3>
          {OTHERS.filter((o) => o.group === g).map((o) => {
            const a = ans[o.key];
            const few = a && a.values.length <= 4;
            const names = (vs) => vs.map((x) => (o.kind === 'name' ? x : team(x).abbr)).join(', ');
            return (
              <div key={o.key} className="log-game">
                <div className="log-top">
                  <strong>{o.label}</strong>
                  <span className="small">
                    {a ? (a.final ? <span className="sp-ans">{names(a.values)}</span> : <span className="muted">{few ? `${o.key.startsWith('last') ? 'Left' : 'Now'}: ${names(a.values)}` : `${a.values.length} teams left`}</span>) : null}{' '}
                    {!o.auto && <AnswerForm data={data} item={o} reload={reload} />}
                  </span>
                </div>
                <div className="others">
                  {shown.map((p) => {
                    const v = p.picks[o.key];
                    const ok = isRight(o, v, a);
                    const cls = a?.final ? (ok ? 'yes' : 'no') : '';
                    return (
                      <span key={p.id} className={`pill ${cls}`}>
                        {short(p)}: {v ? (o.kind === 'name' ? v : team(v).abbr) : '–'}{a?.final ? (ok ? ' ✓' : ' ✗') : ''}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </section>
      ))}

      {!started && <div className="muted small sp-center">Records and pace fill in once Week 1 is played.</div>}
      {data.season === PRACTICE && (
        <button className="btn ghost block" onClick={async () => { await sb.rpc('reset_practice_picks'); reload(); }}>Clear my practice picks and start over</button>
      )}
    </>
  );
}

export default function SeasonPicks({ ctx }) {
  const sb = getBrowserClient();
  const real = Math.max(SEASON, FIRST_SEASON + 1); // the first real season of picks is 2027
  const [season, setSeason] = useState(SEASON > FIRST_SEASON ? real : PRACTICE);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const { data: d, error } = await sb.rpc('get_season_picks', { p_season: season });
    if (error) return setErr(error.message);
    setErr('');
    setData(d);
  }, [sb, season]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  return (
    <div className="season">
      {SEASON < FIRST_SEASON + 2 && (
        <div className="seg">
          <button className={season === real ? 'on' : ''} onClick={() => setSeason(real)}>{real} picks</button>
          <button className={season === PRACTICE ? 'on' : ''} onClick={() => setSeason(PRACTICE)}>Practice</button>
        </div>
      )}
      {err && <div className="error">{err}</div>}
      {!data && !err && <div className="empty">Loading season picks…</div>}
      {data && season === PRACTICE && (
        <div className="muted small">Practice round: make picks as if it&apos;s before the {FIRST_SEASON} season, lock, and see how you&apos;d be doing. Nothing here counts.</div>
      )}
      {data && !data.open && (
        <div className="empty">
          {real} season picks open {new Date(data.opens).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}.
          <br />
          Try the Practice round until then.
        </div>
      )}
      {data && data.open && (data.locked || data.closed ? <Results data={data} ctx={ctx} reload={load} /> : <PickForm data={data} reload={load} />)}
    </div>
  );
}
