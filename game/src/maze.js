// Maze generation and pathfinding for Lanternfall.
// A maze is a tile grid: odd coordinates are rooms, even ones are walls
// until carved. Recursive backtracker carves a perfect maze, then a few
// extra walls are knocked through ("braiding") so wrong turns loop back
// instead of always dead-ending — chases need escape routes.

export const WALL = 1;
export const FLOOR = 0;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function generateMaze(cols, rows, rng, braid = 0.12) {
  const w = cols * 2 + 1;
  const h = rows * 2 + 1;
  const tiles = new Uint8Array(w * h).fill(WALL);
  const seen = new Uint8Array(cols * rows);
  const stack = [[0, 0]];
  seen[0] = 1;
  tiles[w + 1] = FLOOR;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const options = [];
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny * cols + nx]) {
        options.push([nx, ny, dx, dy]);
      }
    }
    if (!options.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = rng.pick(options);
    seen[ny * cols + nx] = 1;
    tiles[(cy * 2 + 1 + dy) * w + (cx * 2 + 1 + dx)] = FLOOR; // knock the wall between
    tiles[(ny * 2 + 1) * w + (nx * 2 + 1)] = FLOOR;
    stack.push([nx, ny]);
  }
  // Braid: open some interior walls that join two floors, making loops.
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (tiles[y * w + x] !== WALL) continue;
      const horiz = tiles[y * w + x - 1] === FLOOR && tiles[y * w + x + 1] === FLOOR;
      const vert = tiles[(y - 1) * w + x] === FLOOR && tiles[(y + 1) * w + x] === FLOOR;
      if ((horiz || vert) && rng.chance(braid)) tiles[y * w + x] = FLOOR;
    }
  }
  return { tiles, w, h, cols, rows };
}

export const tileAt = (maze, x, y) =>
  (x < 0 || y < 0 || x >= maze.w || y >= maze.h) ? WALL : maze.tiles[y * maze.w + x];

// Breadth-first distances over floor tiles; `blocked` is an optional Set of
// tile indices treated as walls (the locked gate, while it stands).
export function bfsDistances(maze, sx, sy, blocked = null) {
  const dist = new Int32Array(maze.w * maze.h).fill(-1);
  const queue = [sy * maze.w + sx];
  dist[sy * maze.w + sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % maze.w, cy = (cur / maze.w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= maze.w || ny >= maze.h) continue;
      const ni = ny * maze.w + nx;
      if (dist[ni] !== -1 || maze.tiles[ni] === WALL) continue;
      if (blocked && blocked.has(ni)) continue;
      dist[ni] = dist[cur] + 1;
      queue.push(ni);
    }
  }
  return dist;
}

// Shortest tile path from (sx,sy) to (tx,ty), as [x,y] centres, or null.
export function findPath(maze, sx, sy, tx, ty, blocked = null) {
  const prev = new Int32Array(maze.w * maze.h).fill(-2);
  const start = sy * maze.w + sx, goal = ty * maze.w + tx;
  const queue = [start];
  prev[start] = -1;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === goal) break;
    const cx = cur % maze.w, cy = (cur / maze.w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= maze.w || ny >= maze.h) continue;
      const ni = ny * maze.w + nx;
      if (prev[ni] !== -2 || maze.tiles[ni] === WALL) continue;
      if (blocked && blocked.has(ni) && ni !== goal) continue;
      prev[ni] = cur;
      queue.push(ni);
    }
  }
  if (prev[goal] === -2) return null;
  const path = [];
  for (let cur = goal; cur !== -1; cur = prev[cur]) {
    path.push([cur % maze.w, (cur / maze.w) | 0]);
  }
  return path.reverse();
}

// The floor tile farthest (by walking distance) from a start tile.
export function farthestFloor(maze, sx, sy, blocked = null) {
  const dist = bfsDistances(maze, sx, sy, blocked);
  let best = sy * maze.w + sx, bestD = 0;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] > bestD) { bestD = dist[i]; best = i; }
  }
  return { x: best % maze.w, y: (best / maze.w) | 0, dist: bestD, distances: dist };
}

// Dead ends (floor with exactly one floor neighbour) — good hiding spots
// for the key and shards, since finding them means committing to a branch.
export function deadEnds(maze) {
  const out = [];
  for (let y = 1; y < maze.h - 1; y++) {
    for (let x = 1; x < maze.w - 1; x++) {
      if (maze.tiles[y * maze.w + x] === WALL) continue;
      let n = 0;
      for (const [dx, dy] of DIRS) if (tileAt(maze, x + dx, y + dy) === FLOOR) n++;
      if (n === 1) out.push({ x, y });
    }
  }
  return out;
}

// All floor tiles at least `minDist` walking steps from the start.
export function floorsBeyond(maze, distances, minDist) {
  const out = [];
  for (let i = 0; i < distances.length; i++) {
    if (distances[i] >= minDist) out.push({ x: i % maze.w, y: (i / maze.w) | 0, d: distances[i] });
  }
  return out;
}
