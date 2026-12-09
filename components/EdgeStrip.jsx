'use client';

import { useState } from 'react';
import { edgeFor } from '../lib/insights';

const rec = (r) => `${r.w}-${r.l}${r.p ? `-${r.p}` : ''}`;
const ICON = { bad: '⚠', good: '✓', even: '·' };

// Collapsed "Your edge" strip on a game card: the signed-in player's records in this game's situations.
export default function EdgeStrip({ ins, ctx, game, meId }) {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState(meId);
  if (!ins || !ctx) return null;

  const people = ins.players;
  const viewId = people.some((p) => p.id === who) ? who : meId;
  const guessOf = (id) => game.guesses.find((g) => g.player_id === id);
  const revealed = game.revealed || game.started;
  const mine = edgeFor(ins, ctx, game, meId, guessOf(meId), revealed);
  if (!mine) return null;
  const view = viewId === meId ? mine : edgeFor(ins, ctx, game, viewId, guessOf(viewId), revealed);
  const bad = mine.items.filter((i) => i.mark === 'bad').length;
  const good = mine.items.filter((i) => i.mark === 'good').length;
  const others = people.filter((p) => p.id !== viewId);

  return (
    <div className={`edge ${open ? 'open' : ''}`}>
      <button type="button" className="edge-bar" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>Your edge</span>
        <span className="edge-count">
          {bad > 0 && <span className="edge-bad">{bad} ⚠</span>}
          {good > 0 && <span className="edge-good">{good} ✓</span>}
          {bad + good === 0 && <span className="muted">no strong spots</span>}
        </span>
      </button>
      {open && view && (
        <div className="edge-body">
          <div className="edge-who">
            <span className="rank-name">{viewId === meId ? 'You' : view.name}</span>
            {others.map((p) => (
              <button type="button" key={p.id} className="link small" onClick={() => setWho(p.id)}>
                {p.id === meId ? 'Back to you' : `See ${p.name}`}
              </button>
            ))}
          </div>
          {view.items.length === 0 && <div className="muted small">No graded games in these spots yet.</div>}
          {view.items.map((i) => (
            <div key={i.label} className={`edge-row ${i.mark} ${i.early ? 'early' : ''}`}>
              <span className="edge-icon">{ICON[i.mark]}</span>
              <span className="edge-label">{i.label}</span>
              {i.early && <span className="ins-early">early</span>}
              <span className="edge-rec">{rec(i.rec)}</span>
              {i.why && (
                <div className="edge-why small">
                  {i.why.text}
                  <div className="edge-tipline">→ {i.why.tip}</div>
                </div>
              )}
            </div>
          ))}
          {view.leak && (
            <div className="edge-tip small">
              Reminder: {viewId === meId ? "you're" : `${view.name} is`} {rec(view.leak.rec)} on {view.leak.label.toLowerCase()}.{' '}
              {view.leak.bad}.
            </div>
          )}
          {!revealed && <div className="muted tiny">Spots that depend on the Vegas line show after you reveal.</div>}
        </div>
      )}
    </div>
  );
}
