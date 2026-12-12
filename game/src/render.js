// Rendering for Lanternfall: neon-edged sunken stone, lantern light over
// fog of war, a minimap that fills as you explore, and a HUD that always
// shows the run's time, steps and score. Pure canvas, no assets.

import { WALL } from './maze.js';
import { clamp, fmtTime } from './random.js';

const FONT = '"Avenir Next", "Segoe UI", system-ui, -apple-system, sans-serif';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
function panel(ctx, x, y, w, h, r = 14, alpha = 0.82) {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = `rgba(10,14,32,${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(94,234,212,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
function text(ctx, str, x, y, size, color, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
const hash2 = (x, y) => {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  return ((h * 1274126177) >>> 0) / 4294967296;
};

export function drawGame(ctx, W, H, g, now) {
  const s = clamp(Math.min(W / 980, H / 1180), 0.62, 1.25);
  const hudH = 96 * s;
  // Deep-water backdrop with drifting motes.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#070b1d');
  bg.addColorStop(0.55, '#05070f');
  bg.addColorStop(1, '#0a0618');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(148,197,255,0.5)';
  for (let i = 0; i < 70; i++) {
    const mx = (hash2(i, 7) * W + now * 0.006 * (1 + hash2(i, 3))) % W;
    const my = (hash2(i, 11) * H + Math.sin(now / 1600 + i) * 8 + H) % H;
    ctx.globalAlpha = 0.12 + hash2(i, 5) * 0.3;
    ctx.beginPath(); ctx.arc(mx, my, 1 + hash2(i, 9) * 1.8, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Camera: title shows the whole sunken maze; play follows the keeper.
  const maze = g.maze;
  let tile, camX, camY;
  if (g.mode === 'title') {
    tile = Math.min(W / (maze.w + 1.2), (H - hudH) / (maze.h + 1.2));
    camX = maze.w / 2; camY = maze.h / 2;
  } else {
    tile = clamp(Math.min(W, H - hudH) / 13.2, 38, 78);
    camX = g.cam.x; camY = g.cam.y;
  }
  const viewW = W / tile, viewH = (H - hudH) / tile;
  const shakeX = g.shake > 0 ? (Math.random() - 0.5) * g.shake * 14 : 0;
  const shakeY = g.shake > 0 ? (Math.random() - 0.5) * g.shake * 14 : 0;
  const ox = W / 2 - camX * tile + shakeX;
  const oy = hudH + (H - hudH) / 2 - camY * tile + shakeY;
  const px = (wx) => ox + wx * tile;
  const py = (wy) => oy + wy * tile;

  drawTiles(ctx, g, tile, px, py, camX, camY, viewW, viewH, now);
  drawPickups(ctx, g, tile, px, py, now);
  if (g.gate) drawGate(ctx, g, tile, px, py, now);
  drawPortal(ctx, g, tile, px, py, now);
  for (const sentry of g.sentries) drawSentry(ctx, g, sentry, tile, px, py, now);
  drawPlayer(ctx, g, tile, px, py, now);
  drawParticles(ctx, g, tile, px, py);
  drawLanternLight(ctx, g, W, H, hudH, tile, px, py, now);
  drawCompass(ctx, g, tile, px, py, now, s);
  drawHud(ctx, W, g, s, hudH, now);
  drawMinimap(ctx, W, g, s, hudH, now);
  drawObjective(ctx, g, s, hudH, now);
  drawFloaters(ctx, g, tile, px, py, s);
  if (g.message && g.message.t > 0 && g.mode === 'play') {
    const a = clamp(g.message.t, 0, 1);
    ctx.globalAlpha = a;
    panel(ctx, W / 2 - 260 * s, H - 118 * s, 520 * s, 52 * s, 26 * s);
    text(ctx, g.message.text, W / 2, H - 92 * s, 23 * s, '#fef3c7', 'center');
    ctx.globalAlpha = 1;
  }
  if (g.mode === 'title') drawTitle(ctx, W, H, g, s, now);
  if (g.mode === 'clear') drawClear(ctx, W, H, g, s, now);
  if (g.mode === 'over') drawOver(ctx, W, H, g, s, now);
  if (g.mode === 'pause') drawPause(ctx, W, H, s);
  if (g.hurtFlash > 0) {
    ctx.fillStyle = `rgba(239,68,68,${g.hurtFlash * 0.28})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawTiles(ctx, g, tile, px, py, camX, camY, viewW, viewH, now) {
  const maze = g.maze;
  const x0 = Math.max(0, Math.floor(camX - viewW / 2 - 1));
  const x1 = Math.min(maze.w - 1, Math.ceil(camX + viewW / 2 + 1));
  const y0 = Math.max(0, Math.floor(camY - viewH / 2 - 1));
  const y1 = Math.min(maze.h - 1, Math.ceil(camY + viewH / 2 + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * maze.w + x;
      const explored = g.explored[i];
      const d = Math.hypot(x + 0.5 - g.player.x, y + 0.5 - g.player.y);
      // On the title overview the whole explored maze glows evenly.
      const lit = g.mode === 'title' && explored ? 0.62 : clamp(1 - d / 6.2, 0, 1);
      const sx = px(x), sy = py(y);
      if (maze.tiles[i] === WALL) {
        // Sunken stone block with a neon rim that brightens near the lantern.
        const base = explored ? 0.55 + lit * 0.45 : 0.16;
        const grad = ctx.createLinearGradient(sx, sy, sx, sy + tile);
        grad.addColorStop(0, `rgba(${58 + lit * 40},${64 + lit * 30},${128 + lit * 60},${base})`);
        grad.addColorStop(1, `rgba(16,20,48,${base})`);
        rr(ctx, sx + 1.5, sy + 1.5, tile - 3, tile - 3, tile * 0.14);
        ctx.fillStyle = grad;
        ctx.fill();
        const huePick = hash2(x, y);
        ctx.strokeStyle = huePick > 0.72
          ? `rgba(192,132,252,${0.14 + lit * 0.75})`
          : `rgba(45,212,191,${0.12 + lit * 0.8})`;
        ctx.lineWidth = 1 + lit * 1.8;
        ctx.stroke();
        if (explored && hash2(x * 3, y * 5) > 0.82) { // barnacle glints
          ctx.fillStyle = `rgba(165,243,252,${0.25 + lit * 0.5})`;
          ctx.beginPath();
          ctx.arc(sx + tile * (0.25 + hash2(x, y * 2) * 0.5), sy + tile * 0.3, 2.2, 0, 7);
          ctx.fill();
        }
      } else {
        const warm = lit * lit;
        const checker = (x + y) % 2 === 0;
        ctx.fillStyle = !explored
          ? '#060913'
          : `rgb(${14 + warm * 74 + (checker ? 4 : 0)},${20 + warm * 58},${42 + warm * 30})`;
        ctx.fillRect(sx, sy, tile + 1, tile + 1);
        if (explored && hash2(x * 7, y * 3) > 0.86) { // cracked flagstone
          ctx.strokeStyle = `rgba(148,197,255,${0.1 + lit * 0.25})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx + tile * 0.2, sy + tile * 0.75);
          ctx.lineTo(sx + tile * 0.5, sy + tile * 0.45);
          ctx.lineTo(sx + tile * 0.8, sy + tile * 0.6);
          ctx.stroke();
        }
      }
    }
  }
}

function glowDot(ctx, x, y, r, color, alpha = 0.55) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawPickups(ctx, g, tile, px, py, now) {
  for (const shard of g.shards) {
    if (shard.got) continue;
    const i = shard.y * g.maze.w + shard.x;
    if (!g.explored[i]) continue;
    const cx = px(shard.x + 0.5), cy = py(shard.y + 0.5) + Math.sin(now / 420 + shard.phase) * tile * 0.06;
    glowDot(ctx, cx, cy, tile * 0.75, 'rgba(251,146,60,0.8)', 0.5);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(now / 700 + shard.phase);
    const r = tile * 0.21;
    ctx.beginPath();
    ctx.moveTo(0, -r); ctx.lineTo(r * 0.62, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.62, 0);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, -r, 0, r);
    grad.addColorStop(0, '#fde68a'); grad.addColorStop(0.55, '#fb923c'); grad.addColorStop(1, '#ea580c');
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = '#fff7ed'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();
  }
  if (g.key && !g.key.got && g.explored[g.key.y * g.maze.w + g.key.x]) {
    const cx = px(g.key.x + 0.5), cy = py(g.key.y + 0.5) + Math.sin(now / 380) * tile * 0.07;
    glowDot(ctx, cx, cy, tile * 1.05, 'rgba(250,204,21,0.85)', 0.65);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.6 + Math.sin(now / 600) * 0.12);
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = tile * 0.09; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-tile * 0.16, 0, tile * 0.16, 0, 7); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(tile * 0.34, 0);
    ctx.moveTo(tile * 0.24, 0); ctx.lineTo(tile * 0.24, tile * 0.14);
    ctx.moveTo(tile * 0.34, 0); ctx.lineTo(tile * 0.34, tile * 0.18);
    ctx.stroke();
    ctx.restore();
    text(ctx, 'KEY', cx, cy - tile * 0.52, Math.max(12, tile * 0.24), '#fde047', 'center', 800);
  }
  if (g.heartPickup && !g.heartPickup.got && g.explored[g.heartPickup.y * g.maze.w + g.heartPickup.x]) {
    const cx = px(g.heartPickup.x + 0.5), cy = py(g.heartPickup.y + 0.5);
    glowDot(ctx, cx, cy, tile * 0.8, 'rgba(244,114,182,0.8)', 0.55);
    drawHeart(ctx, cx, cy, tile * 0.3, '#f472b6');
  }
}

function drawHeart(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, r * 0.85);
  ctx.bezierCurveTo(-r * 1.25, -r * 0.1, -r * 0.62, -r * 1.05, 0, -r * 0.42);
  ctx.bezierCurveTo(r * 0.62, -r * 1.05, r * 1.25, -r * 0.1, 0, r * 0.85);
  ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.restore();
}

function drawGate(ctx, g, tile, px, py, now) {
  const gate = g.gate;
  if (!g.explored[gate.y * g.maze.w + gate.x] && g.mode !== 'title') return;
  const x = px(gate.x), y = py(gate.y);
  const open = g.gateOpen;
  glowDot(ctx, x + tile / 2, y + tile / 2, tile * 1.1, open ? 'rgba(52,211,153,0.7)' : 'rgba(239,68,68,0.75)', 0.5);
  rr(ctx, x + 2, y + 2, tile - 4, tile - 4, tile * 0.12);
  ctx.fillStyle = open ? 'rgba(6,40,32,0.55)' : 'rgba(52,16,24,0.92)';
  ctx.fill();
  ctx.strokeStyle = open ? '#34d399' : '#f87171';
  ctx.lineWidth = 2.4; ctx.stroke();
  if (!open) {
    ctx.strokeStyle = '#fca5a5'; ctx.lineWidth = Math.max(2, tile * 0.055); ctx.lineCap = 'round';
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(x + (tile * i) / 4, y + tile * 0.14);
      ctx.lineTo(x + (tile * i) / 4, y + tile * 0.86);
      ctx.stroke();
    }
    // Padlock.
    const cx = x + tile / 2, cy = y + tile / 2;
    ctx.strokeStyle = '#fde047'; ctx.lineWidth = Math.max(2, tile * 0.06);
    ctx.beginPath(); ctx.arc(cx, cy - tile * 0.08, tile * 0.13, Math.PI, 0); ctx.stroke();
    rr(ctx, cx - tile * 0.17, cy - tile * 0.08, tile * 0.34, tile * 0.3, 4);
    ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.fillStyle = '#713f12';
    ctx.beginPath(); ctx.arc(cx, cy + tile * 0.05, tile * 0.045, 0, 7); ctx.fill();
    text(ctx, 'LOCKED GATE', cx, y - tile * 0.22, Math.max(11, tile * 0.23), '#fca5a5', 'center', 800);
  } else {
    text(ctx, 'OPEN', x + tile / 2, y - tile * 0.22, Math.max(11, tile * 0.23), '#6ee7b7', 'center', 800);
  }
  void now;
}

function drawPortal(ctx, g, tile, px, py, now) {
  const cx = px(g.exit.x + 0.5), cy = py(g.exit.y + 0.5);
  const pulse = 1 + Math.sin(now / 300) * 0.07;
  glowDot(ctx, cx, cy, tile * 1.9 * pulse, 'rgba(45,255,190,0.9)', 0.75);
  for (let ring = 0; ring < 3; ring++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(now / (ring % 2 ? -620 : 480) + ring);
    ctx.strokeStyle = ['#34d399', '#2dd4bf', '#a7f3d0'][ring];
    ctx.lineWidth = Math.max(2, tile * 0.055);
    ctx.setLineDash([tile * 0.34, tile * 0.16]);
    ctx.beginPath();
    ctx.arc(0, 0, tile * (0.42 - ring * 0.1) * pulse, 0, 7);
    ctx.stroke();
    ctx.restore();
  }
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, tile * 0.3);
  core.addColorStop(0, '#ecfdf5'); core.addColorStop(0.55, '#34d399'); core.addColorStop(1, 'rgba(5,150,105,0.15)');
  ctx.fillStyle = core;
  ctx.beginPath(); ctx.arc(cx, cy, tile * 0.29 * pulse, 0, 7); ctx.fill();
  // Rising sparks.
  ctx.fillStyle = '#a7f3d0';
  for (let i = 0; i < 9; i++) {
    const t = ((now / 1300) + i / 9) % 1;
    const ang = i * 2.4 + now / 900;
    ctx.globalAlpha = 1 - t;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * tile * 0.34 * (1 - t * 0.5), cy - t * tile * 0.85, 2.4, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  text(ctx, 'EXIT', cx, cy - tile * 0.72, Math.max(13, tile * 0.3), '#6ee7b7', 'center', 900);
}

function drawSentry(ctx, g, sentry, tile, px, py, now) {
  const i = Math.floor(sentry.y) * g.maze.w + Math.floor(sentry.x);
  if (!g.explored[i] && g.mode !== 'title') return;
  const cx = px(sentry.x), cy = py(sentry.y) + Math.sin(now / 260 + sentry.phase) * tile * 0.045;
  const chasing = sentry.state === 'chase';
  glowDot(ctx, cx, cy, tile * (chasing ? 1.15 : 0.8), chasing ? 'rgba(239,68,68,0.9)' : 'rgba(217,70,239,0.8)', 0.6);
  ctx.save();
  ctx.translate(cx, cy);
  // Spiked wisp body.
  ctx.beginPath();
  const spikes = 9;
  for (let k = 0; k < spikes * 2; k++) {
    const ang = (k / (spikes * 2)) * Math.PI * 2 + now / 900;
    const r = tile * (k % 2 ? 0.24 : 0.36);
    const vx = Math.cos(ang) * r, vy = Math.sin(ang) * r;
    if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, tile * 0.38);
  grad.addColorStop(0, chasing ? '#fca5a5' : '#f0abfc');
  grad.addColorStop(0.55, chasing ? '#dc2626' : '#a21caf');
  grad.addColorStop(1, '#3b0764');
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = chasing ? '#fecaca' : '#f5d0fe'; ctx.lineWidth = 1.6; ctx.stroke();
  // Eye that tracks the keeper.
  const look = Math.atan2(g.player.y - sentry.y, g.player.x - sentry.x);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(0, 0, tile * 0.15, 0, 7); ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(Math.cos(look) * tile * 0.055, Math.sin(look) * tile * 0.055, tile * 0.075, 0, 7);
  ctx.fill();
  ctx.restore();
  if (chasing) text(ctx, '!', cx, cy - tile * 0.55, Math.max(16, tile * 0.42), '#f87171', 'center', 900);
}

function drawPlayer(ctx, g, tile, px, py, now) {
  const p = g.player;
  // Lantern trail.
  for (let i = 0; i < g.trail.length; i++) {
    const t = g.trail[i];
    ctx.globalAlpha = (i / g.trail.length) * 0.35;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(px(t.x), py(t.y), tile * 0.1 * (i / g.trail.length), 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (g.invuln > 0 && Math.floor(now / 110) % 2 === 0 && g.mode === 'play') ctx.globalAlpha = 0.45;
  const cx = px(p.x), cy = py(p.y);
  const bob = p.moving ? Math.sin(now / 95) * tile * 0.035 : Math.sin(now / 600) * tile * 0.02;
  glowDot(ctx, cx, cy, tile * 1.5, 'rgba(251,191,36,0.85)', 0.55);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(cx, cy + tile * 0.3, tile * 0.26, tile * 0.1, 0, 0, 7); ctx.fill();
  // Cloak.
  const grad = ctx.createLinearGradient(cx, cy - tile * 0.4, cx, cy + tile * 0.38);
  grad.addColorStop(0, '#2dd4bf'); grad.addColorStop(0.6, '#0f766e'); grad.addColorStop(1, '#134e4a');
  ctx.beginPath();
  ctx.moveTo(cx, cy - tile * 0.42 + bob);
  ctx.bezierCurveTo(cx + tile * 0.34, cy - tile * 0.3 + bob, cx + tile * 0.3, cy + tile * 0.28, cx + tile * 0.2, cy + tile * 0.36);
  ctx.lineTo(cx - tile * 0.2, cy + tile * 0.36);
  ctx.bezierCurveTo(cx - tile * 0.3, cy + tile * 0.28, cx - tile * 0.34, cy - tile * 0.3 + bob, cx, cy - tile * 0.42 + bob);
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = '#99f6e4'; ctx.lineWidth = 1.8; ctx.stroke();
  // Hood + face.
  ctx.fillStyle = '#0b3b39';
  ctx.beginPath(); ctx.arc(cx, cy - tile * 0.17 + bob, tile * 0.21, 0, 7); ctx.fill();
  ctx.fillStyle = '#fde68a';
  const fx = Math.cos(p.face) * tile * 0.045, fy = Math.sin(p.face) * tile * 0.03;
  ctx.beginPath(); ctx.arc(cx + fx, cy - tile * 0.15 + bob + fy, tile * 0.135, 0, 7); ctx.fill();
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(cx + fx - tile * 0.05, cy - tile * 0.16 + bob + fy, tile * 0.022, 0, 7);
  ctx.arc(cx + fx + tile * 0.05, cy - tile * 0.16 + bob + fy, tile * 0.022, 0, 7);
  ctx.fill();
  // Lantern held toward facing.
  const lx = cx + Math.cos(p.face) * tile * 0.42;
  const ly = cy + Math.sin(p.face) * tile * 0.3 + tile * 0.08 + bob;
  glowDot(ctx, lx, ly, tile * 0.85, 'rgba(253,224,71,0.95)', 0.8);
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = Math.max(2, tile * 0.045);
  ctx.beginPath(); ctx.moveTo(cx + Math.cos(p.face) * tile * 0.18, cy + tile * 0.05); ctx.lineTo(lx, ly - tile * 0.1); ctx.stroke();
  rr(ctx, lx - tile * 0.1, ly - tile * 0.12, tile * 0.2, tile * 0.26, 4);
  ctx.fillStyle = '#451a03'; ctx.fill();
  ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath(); ctx.arc(lx, ly + tile * 0.01, tile * 0.065 + Math.sin(now / 130) * 1.2, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawParticles(ctx, g, tile, px, py) {
  for (const p of g.particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(px(p.x), py(p.y), Math.max(1, p.size * tile * 0.05), 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawLanternLight(ctx, g, W, H, hudH, tile, px, py, now) {
  if (g.mode === 'title') return;
  const cx = px(g.player.x), cy = py(g.player.y);
  const flicker = 1 + Math.sin(now / 170) * 0.02 + Math.sin(now / 61) * 0.012;
  const r = tile * 5.6 * flicker;
  const grad = ctx.createRadialGradient(cx, cy, tile * 0.6, cx, cy, r);
  grad.addColorStop(0, 'rgba(255,214,120,0.16)');
  grad.addColorStop(0.55, 'rgba(255,180,80,0.05)');
  grad.addColorStop(1, 'rgba(2,4,12,0.62)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, hudH, W, H - hudH);
  // Soft vignette.
  const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, hudH, W, H - hudH);
}

function drawCompass(ctx, g, tile, px, py, now, s) {
  if (g.mode !== 'play') return;
  const target = g.objectiveTarget;
  if (!target) return;
  const cx = px(g.player.x), cy = py(g.player.y);
  const ang = Math.atan2(target.y + 0.5 - g.player.y, target.x + 0.5 - g.player.x);
  const dist = Math.hypot(target.x + 0.5 - g.player.x, target.y + 0.5 - g.player.y);
  if (dist < 2.2) return;
  const ax = cx + Math.cos(ang) * tile * 0.95;
  const ay = cy + Math.sin(ang) * tile * 0.95 + Math.sin(now / 300) * 3;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(tile * 0.24, 0); ctx.lineTo(-tile * 0.14, -tile * 0.14); ctx.lineTo(-tile * 0.05, 0); ctx.lineTo(-tile * 0.14, tile * 0.14);
  ctx.closePath();
  ctx.fillStyle = target.color;
  ctx.shadowColor = target.color; ctx.shadowBlur = 12;
  ctx.fill();
  ctx.restore();
  text(ctx, `${Math.round(dist)}`, ax, ay - tile * 0.34, Math.max(11, 13 * s), target.color, 'center', 800);
}

function drawHud(ctx, W, g, s, hudH) {
  panel(ctx, 10 * s, 10 * s, W - 20 * s, hudH - 16 * s, 16 * s);
  const midY = hudH / 2 - 2 * s;
  text(ctx, 'LANTERNFALL', 30 * s, midY - 17 * s, 25 * s, '#5eead4', 'left', 900);
  text(ctx, `LEVEL ${g.level} · ${g.levelName}`, 30 * s, midY + 17 * s, 16 * s, '#a5b4fc', 'left', 700);
  const stats = [
    ['TIME', fmtTime(g.levelTime), '#fef08a'],
    ['PAR', fmtTime(g.par), '#94a3b8'],
    ['STEPS', String(g.steps), '#e0f2fe'],
    ['SCORE', g.score.toLocaleString('en-US'), '#fda4af'],
    ['SHARDS', `${g.shardsGot}/${g.shards.length}`, '#fdba74'],
  ];
  const startX = W * 0.315;
  const gap = (W * 0.425) / stats.length;
  stats.forEach(([label, value, color], i) => {
    const x = startX + gap * (i + 0.5);
    text(ctx, label, x, midY - 19 * s, 13.5 * s, '#7c8db5', 'center', 800);
    text(ctx, value, x, midY + 13 * s, 27 * s, color, 'center', 900);
  });
  // Hearts, key, stamina on the right.
  const hx = W - 196 * s;
  for (let i = 0; i < g.maxHearts; i++) {
    drawHeart(ctx, hx + i * 34 * s, midY - 16 * s, 13 * s, i < g.hearts ? '#fb7185' : 'rgba(100,116,139,0.4)');
  }
  text(ctx, g.hasKey ? 'KEY HELD' : g.gateOpen ? 'GATE OPEN' : 'NO KEY', hx + 34 * s, midY + 18 * s, 15 * s,
    g.hasKey || g.gateOpen ? '#fde047' : '#64748b', 'center', 800);
  const barX = W - 108 * s, barW = 82 * s;
  text(ctx, 'DASH', barX + barW / 2, midY - 24 * s, 12 * s, '#7c8db5', 'center', 800);
  rr(ctx, barX, midY - 12 * s, barW, 12 * s, 6 * s);
  ctx.fillStyle = 'rgba(30,41,59,0.9)'; ctx.fill();
  rr(ctx, barX, midY - 12 * s, barW * clamp(g.stamina, 0, 1), 12 * s, 6 * s);
  ctx.fillStyle = g.stamina > 0.25 ? '#2dd4bf' : '#f87171'; ctx.fill();
  text(ctx, g.muted ? 'MUTED · M' : 'P PAUSE · M MUTE', barX + barW / 2, midY + 18 * s, 12.5 * s, '#64748b', 'center', 700);
}

function drawMinimap(ctx, W, g, s, hudH, now) {
  const maze = g.maze;
  const boxW = 252 * s;
  const cell = Math.min((boxW - 24 * s) / maze.w, (196 * s) / maze.h);
  const mapW = cell * maze.w, mapH = cell * maze.h;
  const x = W - boxW - 14 * s, y = hudH + 12 * s;
  panel(ctx, x, y, boxW, mapH + 52 * s, 14 * s);
  const pct = Math.round((g.exploredCount / (maze.w * maze.h)) * 100);
  text(ctx, 'MAP', x + 16 * s, y + 19 * s, 16 * s, '#5eead4', 'left', 900);
  text(ctx, `${pct}% EXPLORED`, x + boxW - 16 * s, y + 19 * s, 15 * s, '#fde68a', 'right', 800);
  const mx = x + (boxW - mapW) / 2, my = y + 36 * s;
  ctx.fillStyle = 'rgba(2,6,18,0.9)';
  ctx.fillRect(mx - 3, my - 3, mapW + 6, mapH + 6);
  for (let ty = 0; ty < maze.h; ty++) {
    for (let tx = 0; tx < maze.w; tx++) {
      const i = ty * maze.w + tx;
      if (!g.explored[i]) continue;
      ctx.fillStyle = maze.tiles[i] === WALL ? '#334155' : '#bae6fd';
      ctx.globalAlpha = maze.tiles[i] === WALL ? 0.95 : 0.85;
      ctx.fillRect(mx + tx * cell, my + ty * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
  ctx.globalAlpha = 1;
  const dot = (tx, ty, color, r = 4.5) => {
    ctx.fillStyle = color;
    ctx.shadowColor = color; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(mx + (tx + 0.5) * cell, my + (ty + 0.5) * cell, r * s, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
  };
  for (const shard of g.shards) if (!shard.got && g.explored[shard.y * maze.w + shard.x]) dot(shard.x, shard.y, '#fb923c', 2.6);
  if (g.gate && !g.gateOpen) dot(g.gate.x, g.gate.y, '#ef4444', 5);
  if (g.key && !g.key.got) dot(g.key.x, g.key.y, '#facc15', 5);
  dot(g.exit.x, g.exit.y, '#34d399', 6 + Math.sin(now / 280) * 1.2);
  text(ctx, 'EXIT', mx + (g.exit.x + 0.5) * cell, my + (g.exit.y + 0.5) * cell - 13 * s, 11 * s, '#6ee7b7', 'center', 900);
  for (const sentry of g.sentries) {
    const i = Math.floor(sentry.y) * maze.w + Math.floor(sentry.x);
    if (g.explored[i]) dot(Math.floor(sentry.x), Math.floor(sentry.y), '#e879f9', 4);
  }
  // Keeper: white ringed dot with a pulse.
  const pxm = mx + g.player.x * cell, pym = my + g.player.y * cell;
  ctx.strokeStyle = `rgba(254,240,138,${0.65 - ((now / 900) % 1) * 0.55})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(pxm, pym, (5 + ((now / 900) % 1) * 9) * s, 0, 7); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(pxm, pym, 5.5 * s, 0, 7); ctx.fill(); ctx.stroke();
}

function drawObjective(ctx, g, s, hudH) {
  if (g.mode !== 'play' && g.mode !== 'title') return;
  const label = g.objectiveText;
  ctx.font = `800 ${17 * s}px ${FONT}`;
  const w = ctx.measureText(label).width + 44 * s;
  panel(ctx, 14 * s, hudH + 12 * s, w, 42 * s, 21 * s);
  ctx.fillStyle = g.objectiveTarget ? g.objectiveTarget.color : '#5eead4';
  ctx.beginPath(); ctx.arc(36 * s, hudH + 33 * s, 7 * s, 0, 7); ctx.fill();
  text(ctx, label, 52 * s, hudH + 34 * s, 17 * s, '#e2e8f0', 'left', 800);
}

function drawFloaters(ctx, g, tile, px, py, s) {
  for (const f of g.floaters) {
    ctx.globalAlpha = clamp(f.life, 0, 1);
    text(ctx, f.text, px(f.x), py(f.y), 21 * s, f.color, 'center', 900);
  }
  ctx.globalAlpha = 1;
  void tile;
}

function bigTitle(ctx, W, y, s, main, sub, mainColor = '#5eead4') {
  ctx.save();
  ctx.shadowColor = 'rgba(45,212,191,0.75)';
  ctx.shadowBlur = 34 * s;
  const grad = ctx.createLinearGradient(W / 2 - 320 * s, 0, W / 2 + 320 * s, 0);
  grad.addColorStop(0, '#67e8f9'); grad.addColorStop(0.5, mainColor); grad.addColorStop(1, '#c084fc');
  text(ctx, main, W / 2, y, 76 * s, grad, 'center', 900);
  ctx.restore();
  text(ctx, sub, W / 2, y + 52 * s, 24 * s, '#cbd5e1', 'center', 700);
}

function drawTitle(ctx, W, H, g, s, now) {
  // Dim the overview just enough for the title to land; maze stays visible.
  ctx.fillStyle = 'rgba(3,6,18,0.3)';
  ctx.fillRect(0, 0, W, H);
  const cy = H * 0.365;
  panel(ctx, W / 2 - 385 * s, cy - 215 * s, 770 * s, 500 * s, 26 * s, 0.76);
  bigTitle(ctx, W, cy - 132 * s, s, 'LANTERNFALL', 'T H E   S U N K E N   M A Z E');
  text(ctx, 'Carry the last lantern down. Find the gold key, open the locked gate,', W / 2, cy - 38 * s, 21 * s, '#e2e8f0', 'center', 600);
  text(ctx, 'and reach the glowing EXIT before the sentries snuff you out.', W / 2, cy - 8 * s, 21 * s, '#e2e8f0', 'center', 600);
  const rows = [
    ['WASD / ARROWS / DRAG', 'move the keeper'],
    ['SHIFT / SPACE', 'dash (watch the DASH meter)'],
    ['EMBER SHARDS', '+100 pts and −2s off the clock'],
    ['MAP (top right)', 'fills in as you explore'],
    ['P pause · M mute · R retry', 'every level is timed & counted'],
  ];
  rows.forEach(([k, v], i) => {
    const y = cy + 42 * s + i * 37 * s;
    text(ctx, k, W / 2 - 24 * s, y, 19 * s, '#fde68a', 'right', 800);
    text(ctx, v, W / 2 + 8 * s, y, 19 * s, '#cbd5e1', 'left', 600);
  });
  const pulse = 0.72 + Math.sin(now / 340) * 0.28;
  ctx.globalAlpha = pulse;
  rr(ctx, W / 2 - 190 * s, cy + 238 * s, 380 * s, 58 * s, 29 * s);
  ctx.fillStyle = '#0d9488'; ctx.fill();
  ctx.strokeStyle = '#5eead4'; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, '▶  PRESS ENTER / TAP TO DESCEND', W / 2, cy + 268 * s, 21 * s, '#ecfdf5', 'center', 900);
  ctx.globalAlpha = 1;
  if (g.best > 0) text(ctx, `BEST SCORE ${g.best.toLocaleString('en-US')}`, W / 2, cy + 322 * s, 17 * s, '#94a3b8', 'center', 700);
}

function statRows(ctx, W, y, s, rows) {
  rows.forEach(([label, value, color], i) => {
    const ry = y + i * 44 * s;
    text(ctx, label, W / 2 - 26 * s, ry, 21 * s, '#94a3b8', 'right', 700);
    text(ctx, value, W / 2 + 10 * s, ry, 25 * s, color || '#f8fafc', 'left', 900);
  });
}

function drawClear(ctx, W, H, g, s, now) {
  ctx.fillStyle = 'rgba(3,10,14,0.45)';
  ctx.fillRect(0, 0, W, H);
  const cy = H * 0.44;
  panel(ctx, W / 2 - 340 * s, cy - 250 * s, 680 * s, 520 * s, 26 * s);
  bigTitle(ctx, W, cy - 168 * s, s, 'LEVEL CLEAR!', `LEVEL ${g.level} · ${g.levelName} — THE PORTAL HUMS`, '#34d399');
  const c = g.lastClear || {};
  statRows(ctx, W, cy - 62 * s, s, [
    ['TIME', `${fmtTime(g.levelTime)}  (par ${fmtTime(g.par)})`, g.levelTime <= g.par ? '#6ee7b7' : '#fde68a'],
    ['STEPS', String(g.steps), '#e0f2fe'],
    ['SHARDS', `${g.shardsGot}/${g.shards.length}`, '#fdba74'],
    ['TIME BONUS', `+${(c.timeBonus || 0).toLocaleString('en-US')}`, '#6ee7b7'],
    ['SCORE', g.score.toLocaleString('en-US'), '#fda4af'],
  ]);
  const stars = c.stars || 1;
  for (let i = 0; i < 3; i++) {
    text(ctx, '★', W / 2 + (i - 1) * 62 * s, cy + 178 * s, 46 * s, i < stars ? '#facc15' : 'rgba(100,116,139,0.45)', 'center', 900);
  }
  ctx.globalAlpha = 0.72 + Math.sin(now / 340) * 0.28;
  text(ctx, 'PRESS ENTER — DEEPER, DARKER, FASTER', W / 2, cy + 232 * s, 21 * s, '#5eead4', 'center', 900);
  ctx.globalAlpha = 1;
}

function drawOver(ctx, W, H, g, s, now) {
  ctx.fillStyle = 'rgba(16,4,10,0.55)';
  ctx.fillRect(0, 0, W, H);
  const cy = H * 0.44;
  panel(ctx, W / 2 - 340 * s, cy - 240 * s, 680 * s, 490 * s, 26 * s);
  bigTitle(ctx, W, cy - 158 * s, s, 'LANTERN OUT', 'THE SENTRIES FOUND YOU IN THE DARK', '#fb7185');
  statRows(ctx, W, cy - 52 * s, s, [
    ['REACHED', `LEVEL ${g.level} · ${g.levelName}`, '#e2e8f0'],
    ['TOTAL TIME', fmtTime(g.totalTime), '#fef08a'],
    ['TOTAL STEPS', String(g.totalSteps), '#e0f2fe'],
    ['SCORE', g.score.toLocaleString('en-US'), '#fda4af'],
    ['BEST', Math.max(g.best, g.score).toLocaleString('en-US'), '#fde68a'],
  ]);
  ctx.globalAlpha = 0.72 + Math.sin(now / 340) * 0.28;
  text(ctx, 'PRESS ENTER — LIGHT IT AGAIN', W / 2, cy + 212 * s, 22 * s, '#5eead4', 'center', 900);
  ctx.globalAlpha = 1;
}

function drawPause(ctx, W, H, s) {
  ctx.fillStyle = 'rgba(3,6,18,0.62)';
  ctx.fillRect(0, 0, W, H);
  bigTitle(ctx, W, H * 0.44, s, 'PAUSED', 'P OR ENTER TO KEEP WALKING');
}
