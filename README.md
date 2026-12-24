# The Lines

Weekly NFL line-guessing game. Each player guesses the spread and total for every game, locks it in, then reveals the Vegas line.

## Stack
- Next.js (App Router) on Vercel
- Supabase (auth + Postgres; all reads/writes go through RPC functions)
- The Odds API (consensus spread/total = median across US books; final scores)

## Environment variables (Vercel)
- `ODDS_API_KEY` — required, server only
- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` — optional (defaults are baked in)

## Rules enforced in the database
- Guesses can be changed until you reveal the game or it kicks off.
- The Vegas line is snapshotted every time you lock/update a guess.
- You can't see the line or other players' numbers until you reveal.
- Every line change we observe is stored in `line_snapshots` (for line-movement analysis).

## Seasons, preseason and season picks
- The season rolls over by itself every July 1. Week 1 opens the Tuesday after Labor Day (`lib/nfl.js` and `private.week_start` use the same rule).
- Preseason games are weeks -4 to -1. The season functions in the database only return week 1 and up, so preseason never reaches the overall stats.
- Season picks ("Futures" tab): 51 picks, hidden until you lock. Tables `season_picks`, `season_locks`, `season_vegas`, `season_answers`. Season 12026 is the practice round.
- AI players make season picks in the two weeks before Week 1 (`lib/seasonbots.js`), without any betting numbers.

_Last deploy trigger: MVP-1 preview_
