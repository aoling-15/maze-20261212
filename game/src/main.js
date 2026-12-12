// Lanternfall — The Sunken Maze. Carry the last lantern through procedurally
// generated, fog-covered mazes: find the gold key, open the locked gate,
// gather ember shards, outrun the sentry wisps and reach the glowing exit
// portal. Every run is timed, every step counted, and the map fills in as
// you explore. WASD/arrows/drag to move, Shift/Space to dash, P pause,
// M mute, R retry, Enter to descend.

import { generateMaze, bfsDistances, findPath, farthestFloor, deadEnds, WALL } from './maze.js';
import { makeRng, hashSeed, clamp, lerp, fmtTime } from './random.js';
import { ensureAudio, toggleMute, isMuted, sfx } from './audio.js';
import { drawGame } from './render.js';

const LEVEL_NAMES = [
  'THE SHALLOWS', 'DROWNED STAIRS', 'THE BELL VAULT', 'SILT GALLERIES',
  'THE GLOAMING DEEP', 'EMBER CATACOMBS', 'THE LAST LANTERN', 'ABYSSAL HALLS',
];
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
const seedParam = params.get('seed');
const baseSeed = seedParam !== null ? hashSeed(seedParam) : (Date.now() % 2147483647);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let W = 0, H = 0, dpr = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
}
window.addEventListener('resize', resize);
resize();

const g = {
  mode: 'title', level: 1, levelName: LEVEL_NAMES[0],
  score: 0, best: 0, hearts: 3, maxHearts: 3,
  levelTime: 0, totalTime: 0, steps: 0, totalSteps: 0, par: 60,
  shardsGot: 0, hasKey: false, gateOpen: false, muted: false,
  maze: null, player: { x: 1.5, y: 1.5, face: 0, moving: false },
  sentries: [], shards: [], key: null, gate: null, exit: { x: 1, y: 1 },
  heartPickup: null, explored: new Uint8Array(0), exploredCount: 0,
  particles: [], floaters: [], trail: [],
  cam: { x: 1.5, y: 1.5 }, shake: 0, hurtFlash: 0, invuln: 0,
  stamina: 1, message: null, objectiveText: '', objectiveTarget: null,
  lastClear: null, combo: 0, comboT: 0,
};
let distanceWalked = 0;
let stepSoundAt = 0;
let lockedHintAt = 0;

function levelConfig(level) {
  return {
    cols: Math.min(12 + level * 2, 26),
    rows: Math.min(10 + level * 2, 22),
    sentries: Math.min(1 + level, 6),
    shards: 7 + level * 2,
    braid: Math.min(0.06 + level * 0.012, 0.16),
    sentrySpeed: 2.05 + level * 0.16,
  };
}

function buildLevel(level) {
  const cfg = levelConfig(level);
  const rng = makeRng(baseSeed + level * 7919);
  const maze = generateMaze(cfg.cols, cfg.rows, rng, cfg.braid);
  const start = { x: 1, y: 1 };
  const far = farthestFloor(maze, start.x, start.y);
  const exit = { x: far.x, y: far.y };
  const solution = findPath(maze, start.x, start.y, exit.x, exit.y) || [[1, 1], [exit.x, exit.y]];

  // Locked gate: a corridor tile on the solution route whose blocking
  // really seals the exit, so the key detour is mandatory, not decorative.
  let gate = null;
  for (let f = 0.82; f >= 0.42 && !gate; f -= 0.04) {
    const idx = Math.floor(solution.length * f);
    const [gx, gy] = solution[idx];
    if ((gx === start.x && gy === start.y) || (gx === exit.x && gy === exit.y)) continue;
    const blocked = new Set([gy * maze.w + gx]);
    const dist = bfsDistances(maze, start.x, start.y, blocked);
    if (dist[exit.y * maze.w + exit.x] === -1) gate = { x: gx, y: gy };
  }
  if (!gate) {
    const [gx, gy] = solution[Math.floor(solution.length * 0.7)];
    gate = { x: gx, y: gy };
  }
  const gateBlocked = new Set([gate.y * maze.w + gate.x]);
  const reach = bfsDistances(maze, start.x, start.y, gateBlocked);

  // Key: a reachable dead end well off the direct route.
  const ends = deadEnds(maze).filter((e) => {
    const d = reach[e.y * maze.w + e.x];
    return d > solution.length * 0.22 && !(e.x === exit.x && e.y === exit.y);
  });
  ends.sort((a, b) => reach[b.y * maze.w + b.x] - reach[a.y * maze.w + a.x]);
  const keyPool = ends.slice(0, Math.max(1, Math.ceil(ends.length / 2)));
  const keyTile = keyPool.length ? rng.pick(keyPool) : { x: 1, y: maze.h - 2 };

  // Ember shards scattered over dead ends and far floors, kept apart.
  const taken = new Set([start.y * maze.w + start.x, exit.y * maze.w + exit.x,
    gate.y * maze.w + gate.x, keyTile.y * maze.w + keyTile.x]);
  const shardSpots = rng.shuffle(deadEnds(maze).concat(
    [...Array(maze.w * maze.h).keys()]
      .filter((i) => far.distances[i] > solution.length * 0.3)
      .map((i) => ({ x: i % maze.w, y: (i / maze.w) | 0 })),
  ));
  const shards = [];
  for (const spot of shardSpots) {
    if (shards.length >= cfg.shards) break;
    const i = spot.y * maze.w + spot.x;
    if (taken.has(i)) continue;
    if (shards.some((s) => Math.abs(s.x - spot.x) + Math.abs(s.y - spot.y) < 5)) continue;
    taken.add(i);
    shards.push({ x: spot.x, y: spot.y, got: false, phase: rng.range(0, 6.28) });
  }

  // Sentries spawn far from the start, spread out.
  const sentrySpots = rng.shuffle([...Array(maze.w * maze.h).keys()]
    .filter((i) => far.distances[i] > solution.length * 0.45)
    .map((i) => ({ x: i % maze.w, y: (i / maze.w) | 0 })));
  const sentries = [];
  for (const spot of sentrySpots) {
    if (sentries.length >= cfg.sentries) break;
    if (sentries.some((s) => Math.hypot(s.x - spot.x, s.y - spot.y) < 7)) continue;
    sentries.push({
      x: spot.x + 0.5, y: spot.y + 0.5, homeX: spot.x, homeY: spot.y,
      path: null, pathI: 0, state: 'patrol', repath: rng.range(0, 0.5),
      stun: 0, phase: rng.range(0, 6.28), speed: cfg.sentrySpeed * rng.range(0.92, 1.08),
    });
  }

  Object.assign(g, {
    level, levelName: LEVEL_NAMES[(level - 1) % LEVEL_NAMES.length],
    maze, exit, gate, shards, sentries,
    key: { x: keyTile.x, y: keyTile.y, got: false },
    heartPickup: level >= 2 && rng.chance(0.8)
      ? (() => { const s = shardSpots.find((p) => !taken.has(p.y * maze.w + p.x)); return s ? { x: s.x, y: s.y, got: false } : null; })()
      : null,
    explored: new Uint8Array(maze.w * maze.h), exploredCount: 0,
    shardsGot: 0, hasKey: false, gateOpen: false,
    levelTime: 0, steps: 0, stamina: 1, invuln: 0, shake: 0, hurtFlash: 0,
    particles: [], floaters: [], trail: [], combo: 0, comboT: 0,
    par: Math.round(solution.length / 2.15 + 22), // route + key detour at a brisk walk
    solution,
  });
  g.player = { x: start.x + 0.5, y: start.y + 0.5, face: 0, moving: false };
  g.cam = { x: g.player.x, y: g.player.y };
  distanceWalked = 0;
  revealAround(g.player.x, g.player.y, 5.2);
  updateObjective();
  say(`Level ${level} — ${g.levelName}. Find the gold key!`);
  statusEl.textContent = `Level ${level}, ${g.levelName}. Find the key, open the gate, reach the exit.`;
}

function say(text, seconds = 3.2) { g.message = { text, t: seconds }; }

function updateObjective() {
  if (!g.hasKey && !g.gateOpen) {
    g.objectiveText = 'OBJECTIVE · FIND THE GOLD KEY';
    g.objectiveTarget = { x: g.key.x, y: g.key.y, color: '#facc15' };
  } else if (!g.gateOpen) {
    g.objectiveText = 'OBJECTIVE · OPEN THE LOCKED GATE';
    g.objectiveTarget = { x: g.gate.x, y: g.gate.y, color: '#f87171' };
  } else {
    g.objectiveText = 'OBJECTIVE · REACH THE EXIT PORTAL';
    g.objectiveTarget = { x: g.exit.x, y: g.exit.y, color: '#34d399' };
  }
}

function revealAround(wx, wy, radius) {
  const maze = g.maze;
  const x0 = Math.max(0, Math.floor(wx - radius)), x1 = Math.min(maze.w - 1, Math.ceil(wx + radius));
  const y0 = Math.max(0, Math.floor(wy - radius)), y1 = Math.min(maze.h - 1, Math.ceil(wy + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (Math.hypot(x + 0.5 - wx, y + 0.5 - wy) > radius) continue;
      const i = y * maze.w + x;
      if (!g.explored[i]) { g.explored[i] = 1; g.exploredCount++; }
    }
  }
}

function isSolid(tx, ty) {
  const maze = g.maze;
  if (tx < 0 || ty < 0 || tx >= maze.w || ty >= maze.h) return true;
  if (maze.tiles[ty * maze.w + tx] === WALL) return true;
  if (g.gate && !g.gateOpen && tx === g.gate.x && ty === g.gate.y) return true;
  return false;
}

// Circle-vs-tile collision, resolved per axis so the keeper slides along walls.
function moveEntity(e, dx, dy, radius) {
  const tryAxis = (nx, ny) => {
    const x0 = Math.floor(nx - radius), x1 = Math.floor(nx + radius);
    const y0 = Math.floor(ny - radius), y1 = Math.floor(ny + radius);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!isSolid(tx, ty)) continue;
        const closestX = clamp(nx, tx, tx + 1);
        const closestY = clamp(ny, ty, ty + 1);
        if ((nx - closestX) ** 2 + (ny - closestY) ** 2 < radius * radius) return false;
      }
    }
    return true;
  };
  if (tryAxis(e.x + dx, e.y)) e.x += dx;
  if (tryAxis(e.x, e.y + dy)) e.y += dy;
}

function burst(x, y, color, n = 16, speed = 2.6) {
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    g.particles.push({
      x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - 0.7,
      life: 0.55 + Math.random() * 0.5, maxLife: 1, color, size: 0.7 + Math.random(),
    });
  }
}
function floater(x, y, text, color) {
  g.floaters.push({ x, y, text, color, life: 1.25 });
}

// ---- input ----
const keys = new Set();
let pointer = null;
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  ensureAudio();
  if (k === 'm') { g.muted = toggleMute(); say(g.muted ? 'Sound off' : 'Sound on', 1.4); return; }
  if (k === 'p' || k === 'escape') {
    if (g.mode === 'play') g.mode = 'pause';
    else if (g.mode === 'pause') g.mode = 'play';
    return;
  }
  if (k === 'enter') { advance(); return; }
  if (k === 'r' && (g.mode === 'play' || g.mode === 'pause')) {
    g.score = Math.max(0, g.score - 150);
    buildLevel(g.level);
    g.mode = 'play';
    say('Back to the stairs. −150 pts');
    return;
  }
  keys.add(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  pointer = { x: e.clientX, y: e.clientY, id: e.pointerId };
  if (g.mode !== 'play' && g.mode !== 'pause') advance();
});
canvas.addEventListener('pointermove', (e) => {
  if (pointer && e.pointerId === pointer.id) { pointer.x = e.clientX; pointer.y = e.clientY; }
});
const endPointer = (e) => { if (pointer && e.pointerId === pointer.id) pointer = null; };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function advance() {
  ensureAudio();
  if (g.mode === 'title') {
    g.score = 0; g.hearts = g.maxHearts; g.totalTime = 0; g.totalSteps = 0;
    buildLevel(1);
    g.mode = 'play';
    sfx.click();
  } else if (g.mode === 'clear') {
    buildLevel(g.level + 1);
    g.mode = 'play';
    sfx.click();
  } else if (g.mode === 'over') {
    g.score = 0; g.hearts = g.maxHearts; g.totalTime = 0; g.totalSteps = 0;
    buildLevel(1);
    g.mode = 'play';
    sfx.click();
  } else if (g.mode === 'pause') {
    g.mode = 'play';
  }
}

function inputVector() {
  let dx = 0, dy = 0;
  if (keys.has('a') || keys.has('arrowleft')) dx -= 1;
  if (keys.has('d') || keys.has('arrowright')) dx += 1;
  if (keys.has('w') || keys.has('arrowup')) dy -= 1;
  if (keys.has('s') || keys.has('arrowdown')) dy += 1;
  if (dx === 0 && dy === 0 && pointer && g.mode === 'play') {
    // Drag-steer: head from screen centre toward the pointer.
    const vx = pointer.x - W / 2, vy = pointer.y - H / 2;
    const len = Math.hypot(vx, vy);
    if (len > 26) { dx = vx / len; dy = vy / len; }
  }
  const len = Math.hypot(dx, dy);
  return len > 0 ? { x: dx / len, y: dy / len } : { x: 0, y: 0 };
}

function clearLevel() {
  const timeBonus = Math.max(0, Math.round((g.par - g.levelTime) * 20));
  const shardBonus = g.shardsGot === g.shards.length ? 500 : 0;
  const heartBonus = g.hearts * 150;
  g.score += 400 + timeBonus + shardBonus + heartBonus;
  const stars = g.levelTime <= g.par * 0.8 && g.hearts === g.maxHearts ? 3
    : g.levelTime <= g.par * 1.25 ? 2 : 1;
  g.lastClear = { timeBonus: timeBonus + shardBonus + heartBonus, stars };
  g.best = Math.max(g.best, g.score);
  g.mode = 'clear';
  burst(g.exit.x + 0.5, g.exit.y + 0.5, '#34d399', 42, 4);
  burst(g.exit.x + 0.5, g.exit.y + 0.5, '#fde68a', 26, 3);
  sfx.win();
  statusEl.textContent = `Level ${g.level} clear in ${fmtTime(g.levelTime)}, ${g.steps} steps. Score ${g.score}.`;
}

function gameOver() {
  g.best = Math.max(g.best, g.score);
  g.mode = 'over';
  burst(g.player.x, g.player.y, '#fb7185', 40, 3.6);
  sfx.lose();
  statusEl.textContent = `Lantern out on level ${g.level}. Score ${g.score}. Press Enter to retry.`;
}

function updateSentry(sentry, dt) {
  if (sentry.stun > 0) { sentry.stun -= dt; return; }
  sentry.repath -= dt;
  const pTile = { x: Math.floor(g.player.x), y: Math.floor(g.player.y) };
  const sTile = { x: Math.floor(sentry.x), y: Math.floor(sentry.y) };
  const blocked = g.gateOpen ? null : new Set([g.gate.y * g.maze.w + g.gate.x]);
  if (sentry.repath <= 0) {
    sentry.repath = 0.45;
    const dist = bfsDistances(g.maze, sTile.x, sTile.y, blocked);
    const dPlayer = dist[pTile.y * g.maze.w + pTile.x];
    const wasChasing = sentry.state === 'chase';
    sentry.state = dPlayer !== -1 && dPlayer <= 8 ? 'chase' : 'patrol';
    if (sentry.state === 'chase' && !wasChasing) sfx.spot();
    if (sentry.state === 'chase') {
      sentry.path = findPath(g.maze, sTile.x, sTile.y, pTile.x, pTile.y, blocked);
      sentry.pathI = 1;
    } else if (!sentry.path || sentry.pathI >= sentry.path.length) {
      // Patrol: wander to a far reachable floor, preferring dead ends.
      const options = [];
      for (let i = 0; i < dist.length; i++) {
        if (dist[i] >= 9 && dist[i] <= 26) options.push(i);
      }
      if (options.length) {
        const pick = options[(Math.random() * options.length) | 0];
        sentry.path = findPath(g.maze, sTile.x, sTile.y, pick % g.maze.w, (pick / g.maze.w) | 0, blocked);
        sentry.pathI = 1;
      }
    }
  }
  if (!sentry.path || sentry.pathI >= sentry.path.length) return;
  const [tx, ty] = sentry.path[sentry.pathI];
  const targetX = tx + 0.5, targetY = ty + 0.5;
  const dx = targetX - sentry.x, dy = targetY - sentry.y;
  const len = Math.hypot(dx, dy);
  const speed = sentry.speed * (sentry.state === 'chase' ? 1.18 : 0.72);
  if (len < 0.08) { sentry.pathI++; return; }
  moveEntity(sentry, (dx / len) * speed * dt, (dy / len) * speed * dt, 0.3);
}

function update(dt, now) {
  if (g.message) g.message.t -= dt;
  g.shake = Math.max(0, g.shake - dt * 2.4);
  g.hurtFlash = Math.max(0, g.hurtFlash - dt * 2);
  for (const p of g.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.92; p.vy = p.vy * 0.92 - dt * 0.6;
    p.life -= dt;
  }
  g.particles = g.particles.filter((p) => p.life > 0);
  for (const f of g.floaters) { f.y -= dt * 0.85; f.life -= dt; }
  g.floaters = g.floaters.filter((f) => f.life > 0);
  if (g.mode !== 'play') return;

  g.levelTime += dt;
  g.totalTime += dt;
  g.invuln = Math.max(0, g.invuln - dt);
  g.comboT -= dt;
  if (g.comboT <= 0) g.combo = 0;

  const dir = inputVector();
  const wantDash = keys.has('shift') || keys.has(' ');
  const dashing = wantDash && g.stamina > 0.02 && (dir.x || dir.y);
  if (dashing && !g.wasDashing) sfx.dash();
  g.wasDashing = dashing;
  g.stamina = clamp(g.stamina + (dashing ? -dt * 0.55 : dt * 0.34), 0, 1);
  const speed = dashing ? 8.4 : 4.7;
  const beforeX = g.player.x, beforeY = g.player.y;
  if (dir.x || dir.y) {
    g.player.face = Math.atan2(dir.y, dir.x);
    moveEntity(g.player, dir.x * speed * dt, dir.y * speed * dt, 0.32);
  }
  const moved = Math.hypot(g.player.x - beforeX, g.player.y - beforeY);
  g.player.moving = moved > 0.001;
  distanceWalked += moved;
  const newSteps = Math.floor(distanceWalked);
  if (newSteps > g.steps) {
    g.totalSteps += newSteps - g.steps;
    g.steps = newSteps;
  }
  if (g.player.moving && now > stepSoundAt) {
    sfx.step();
    stepSoundAt = now + (dashing ? 170 : 270);
  }
  g.trail.push({ x: g.player.x, y: g.player.y });
  if (g.trail.length > (dashing ? 16 : 8)) g.trail.shift();
  revealAround(g.player.x, g.player.y, 5.2);

  // Camera eases after the keeper, leaning a little toward facing.
  const lookX = g.player.x + Math.cos(g.player.face) * 0.7;
  const lookY = g.player.y + Math.sin(g.player.face) * 0.7;
  g.cam.x = lerp(g.cam.x, lookX, 1 - Math.pow(0.0015, dt));
  g.cam.y = lerp(g.cam.y, lookY, 1 - Math.pow(0.0015, dt));

  // Pickups.
  const p = g.player;
  for (const shard of g.shards) {
    if (shard.got) continue;
    if (Math.hypot(p.x - (shard.x + 0.5), p.y - (shard.y + 0.5)) < 0.55) {
      shard.got = true;
      g.shardsGot++;
      g.combo++; g.comboT = 3;
      const pts = 100 + (g.combo - 1) * 25;
      g.score += pts;
      g.levelTime = Math.max(0, g.levelTime - 2);
      burst(shard.x + 0.5, shard.y + 0.5, '#fb923c', 18, 2.8);
      floater(shard.x + 0.5, shard.y, `+${pts}  −2s`, '#fdba74');
      sfx.shard(g.combo);
    }
  }
  if (g.key && !g.key.got && Math.hypot(p.x - (g.key.x + 0.5), p.y - (g.key.y + 0.5)) < 0.6) {
    g.key.got = true;
    g.hasKey = true;
    g.score += 250;
    burst(g.key.x + 0.5, g.key.y + 0.5, '#facc15', 26, 3.2);
    floater(g.key.x + 0.5, g.key.y, 'KEY! +250', '#fde047');
    say('Gold key found — now open the locked gate!');
    updateObjective();
    sfx.key();
  }
  if (g.heartPickup && !g.heartPickup.got &&
      Math.hypot(p.x - (g.heartPickup.x + 0.5), p.y - (g.heartPickup.y + 0.5)) < 0.6) {
    g.heartPickup.got = true;
    g.hearts = Math.min(g.maxHearts, g.hearts + 1);
    burst(g.heartPickup.x + 0.5, g.heartPickup.y + 0.5, '#f472b6', 20, 2.6);
    floater(g.heartPickup.x + 0.5, g.heartPickup.y, '+1 HEART', '#f9a8d4');
    sfx.heart();
  }
  // Gate: touch it with the key to swing it open; without, it rattles.
  if (g.gate && !g.gateOpen) {
    const gd = Math.hypot(p.x - (g.gate.x + 0.5), p.y - (g.gate.y + 0.5));
    if (gd < 1.05 && g.hasKey) {
      g.gateOpen = true;
      g.hasKey = false;
      g.score += 150;
      burst(g.gate.x + 0.5, g.gate.y + 0.5, '#34d399', 30, 3.4);
      floater(g.gate.x + 0.5, g.gate.y, 'GATE OPEN +150', '#6ee7b7');
      say('The gate groans open — run for the EXIT portal!');
      updateObjective();
      sfx.gate();
    } else if (gd < 1.05 && now > lockedHintAt) {
      lockedHintAt = now + 2600;
      say('Locked. The gold key is hidden in a dead end — check the map.');
      sfx.locked();
    }
  }
  // Exit portal.
  if (Math.hypot(p.x - (g.exit.x + 0.5), p.y - (g.exit.y + 0.5)) < 0.55) {
    if (g.gateOpen) { clearLevel(); return; }
    if (now > lockedHintAt) {
      lockedHintAt = now + 2600;
      say('The portal is sealed until the gate is opened.');
    }
  }
  // Sentries.
  for (const sentry of g.sentries) {
    updateSentry(sentry, dt);
    const d = Math.hypot(p.x - sentry.x, p.y - sentry.y);
    if (d < 0.58 && g.invuln <= 0) {
      g.hearts--;
      g.invuln = 1.7;
      g.shake = 1;
      g.hurtFlash = 1;
      g.levelTime += 5;
      sentry.stun = 1.1;
      const ang = Math.atan2(p.y - sentry.y, p.x - sentry.x);
      moveEntity(p, Math.cos(ang) * 1.1, Math.sin(ang) * 1.1, 0.32);
      burst(p.x, p.y, '#fb7185', 24, 3.4);
      floater(p.x, p.y - 0.6, '−1 HEART  +5s', '#fda4af');
      say(g.hearts > 0 ? 'A sentry singed your lantern! +5s penalty.' : 'The lantern gutters…');
      sfx.hurt();
      if (g.hearts <= 0) { gameOver(); return; }
    }
  }
  // Portal sparkle ambience.
  if (Math.random() < dt * 6) {
    burst(g.exit.x + 0.5 + (Math.random() - 0.5), g.exit.y + 0.5 + (Math.random() - 0.5), '#34d399', 1, 0.7);
  }
}

// ---- screenshot staging: deterministic scenes for shots.json ----
function explorePath(fraction, radius = 2.6) {
  const path = g.solution;
  const n = Math.min(path.length - 1, Math.floor(path.length * fraction));
  for (let i = 0; i <= n; i++) revealAround(path[i][0] + 0.5, path[i][1] + 0.5, radius);
  // A few side branches, as a real explorer's map would have.
  const rng = makeRng(baseSeed + 4242);
  for (let i = 4; i < n; i += 5) {
    const side = findPath(g.maze, path[i][0], path[i][1],
      clamp(path[i][0] + rng.int(-5, 5), 1, g.maze.w - 2),
      clamp(path[i][1] + rng.int(-5, 5), 1, g.maze.h - 2));
    if (side) for (const [x, y] of side) revealAround(x + 0.5, y + 0.5, 1.8);
  }
}
function placeOnPath(fraction, back = 0) {
  const path = g.solution;
  const idx = clamp(Math.floor(path.length * fraction) - back, 0, path.length - 1);
  const [x, y] = path[idx];
  g.player.x = x + 0.5; g.player.y = y + 0.5;
  const [nx, ny] = path[Math.min(idx + 2, path.length - 1)];
  g.player.face = Math.atan2(ny - y, nx - x);
  g.cam = { x: g.player.x, y: g.player.y };
  revealAround(g.player.x, g.player.y, 5.2);
  return idx;
}
function stageShot(mode) {
  if (mode === 'start') {
    buildLevel(1);
    explorePath(0.55, 3.1);
    revealAround(g.exit.x + 0.5, g.exit.y + 0.5, 2.4);
    revealAround(g.key.x + 0.5, g.key.y + 0.5, 1.6);
    g.mode = 'title';
  } else if (mode === 'play') {
    buildLevel(2);
    g.mode = 'play';
    explorePath(0.48);
    placeOnPath(0.44);
    g.score = 1450; g.levelTime = 47.3; g.totalTime = 118.6;
    g.steps = 128; g.totalSteps = 301; g.shardsGot = 4;
    g.shards.slice(0, 4).forEach((s) => { s.got = true; });
    // A sentry rounds the corner ahead, mid-patrol.
    const ahead = g.solution[clamp(Math.floor(g.solution.length * 0.44) + 6, 0, g.solution.length - 1)];
    if (g.sentries[0]) {
      g.sentries[0].x = ahead[0] + 0.5; g.sentries[0].y = ahead[1] + 0.5;
      g.sentries[0].state = 'patrol';
    }
    say('A sentry patrols ahead — dash past or detour!');
  } else if (mode === 'action') {
    buildLevel(3);
    g.mode = 'play';
    explorePath(0.92, 3);
    // Stand a few tiles before the gate, key in hand, sentry closing in.
    const gateIdx = g.solution.findIndex(([x, y]) => x === g.gate.x && y === g.gate.y);
    const idx = clamp(gateIdx - 4, 1, g.solution.length - 1);
    const [x, y] = g.solution[idx];
    g.player.x = x + 0.5; g.player.y = y + 0.5;
    g.player.face = Math.atan2(g.gate.y - y, g.gate.x - x);
    g.cam = { x: (g.player.x + g.gate.x) / 2, y: (g.player.y + g.gate.y) / 2 };
    revealAround(g.player.x, g.player.y, 6);
    revealAround(g.exit.x + 0.5, g.exit.y + 0.5, 3);
    g.hasKey = true; g.key.got = true;
    updateObjective();
    g.score = 2925; g.levelTime = 83.6; g.totalTime = 264.2;
    g.steps = 214; g.totalSteps = 612; g.shardsGot = 7;
    g.shards.slice(0, 7).forEach((s) => { s.got = true; });
    g.hearts = 2; g.stamina = 0.62;
    const behind = g.solution[clamp(idx - 3, 0, g.solution.length - 1)];
    if (g.sentries[0]) {
      g.sentries[0].x = behind[0] + 0.5; g.sentries[0].y = behind[1] + 0.5;
      g.sentries[0].state = 'chase';
    }
    for (let i = 0; i < 14; i++) {
      g.trail.push({ x: g.player.x - Math.cos(g.player.face) * i * 0.16, y: g.player.y - Math.sin(g.player.face) * i * 0.16 });
    }
    burst(g.player.x, g.player.y, '#fbbf24', 22, 3);
    floater(g.player.x, g.player.y - 0.8, 'KEY HELD!', '#fde047');
    say('Key in hand — the locked gate is just ahead!');
  } else if (mode === 'end') {
    buildLevel(2);
    explorePath(1, 3.4);
    g.gateOpen = true; g.key.got = true;
    g.player.x = g.exit.x + 0.5; g.player.y = g.exit.y + 0.5;
    g.cam = { x: g.player.x, y: g.player.y };
    revealAround(g.player.x, g.player.y, 6);
    g.score = 1875; g.levelTime = 58.4; g.totalTime = 129.7;
    g.steps = 167; g.totalSteps = 402; g.shardsGot = 8;
    g.shards.slice(0, 8).forEach((s) => { s.got = true; });
    g.lastClear = { timeBonus: 640, stars: 3 };
    g.mode = 'clear';
    burst(g.exit.x + 0.5, g.exit.y + 0.5, '#34d399', 36, 3.6);
    burst(g.exit.x + 0.5, g.exit.y + 0.5, '#fde68a', 20, 2.6);
  }
}

buildLevel(1);
if (shotMode) stageShot(shotMode);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!shotMode) update(dt, now);
  else {
    // Staged scenes still breathe: particles drift, portal spins.
    for (const p of g.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 0.35; }
    g.particles = g.particles.filter((p) => p.life > 0);
    if (g.message) g.message.t = Math.max(g.message.t, 2);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawGame(ctx, W, H, g, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
