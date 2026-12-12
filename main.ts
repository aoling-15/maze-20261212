// LANTERNFALL — The Sunken Maze, handed in for the make.fun best-maze-game
// bounty. The game itself is the static site under game/ (canvas, ES modules,
// no network, no assets); this program copies game/ and screenshots/ beside
// it into the output directory and writes dossier.json there with the
// vendored make.fun library, exactly the hand-in the kit describes.
// Locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:  node serve.ts   then open the printed address.

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps, mirrored so a local run refuses what the grader would.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// A keeper's checklist before the descent: name what is being handed in.
const shots = existsSync(join(here, 'screenshots'))
  ? readdirSync(join(here, 'screenshots')).filter((n) => !n.startsWith('.')).sort()
  : [];
console.log(`lanternfall: handing in game/ with ${shots.length} screenshots (${shots.join(', ')})`);

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`lanternfall: dossier.json written (${dossier.length} bytes) — the way out is marked.`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`lanternfall: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
