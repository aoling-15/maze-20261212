[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/aoling-15/maze-20261212/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/aoling-15/maze-20261212/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

# LANTERNFALL — The Sunken Maze

Carry the last lantern down through procedurally generated, fog-covered
mazes. Find the gold key hidden in a dead end, open the locked gate that
seals the way out, gather ember shards, outrun the sentry wisps, and reach
the glowing EXIT portal. Every run is **timed and counted** (time vs par,
steps, score), and the **map fills in as you explore**.

## How to play

- **WASD / arrow keys / drag** — move the keeper (smooth, wall-sliding)
- **Shift / Space** — dash, draining the DASH meter
- **Ember shards** — +100 pts (combo bonuses) and −2s off the clock
- **Gold key → locked gate → EXIT portal** — the compass arrow and the
  objective pill always point at your next goal; the minimap marks the key,
  the gate and the exit
- **Sentries** patrol, then chase when you come close; a touch costs a
  heart and +5s. Lose all hearts and the lantern goes out
- **P** pause · **M** mute · **R** retry level · **Enter** descend / next level

Levels grow larger and darker, with more sentries, more shards and tighter
par times. Clearing a level awards time, shard and heart bonuses plus a
1–3 star rating. Sound is fully synthesized with WebAudio (ambient pad,
chimes, gate groan, win arpeggio) — no audio files, no network, no assets.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Add `?seed=anything` for a deterministic set of mazes. Screenshot scenes:
`?shot=start|play|action|end&seed=1` (see `shots.json`).

## Layout

- `game/index.html` — page shell; `game/src/main.js` — game state, input,
  levels, sentry AI; `game/src/maze.js` — recursive-backtracker generation
  with braiding, BFS pathfinding; `game/src/render.js` — lantern light, fog
  of war, minimap, HUD and screens; `game/src/audio.js` — synthesized sound;
  `game/src/random.js` — seeded RNG
- `main.ts` — make.fun hand-in (copies `game/` + `screenshots/`, writes
  `dossier.json` via `vendor/makefun-game.ts`)
- `screenshots/` — four real renders of the game
