// Sunset Strikers — Golden Frog Cup
// An original 5-a-side arcade soccer game. Canvas 2D, no assets, no network.
// You lead the Amber Frogs (gold) against the Violet Comets (purple).
// Controls: WASD / arrows move · Shift sprint · J or click pass · hold K / mouse to shoot
//           L or Space tackle / switch · P pause · M mute · R restart
import { SoundKit } from './audio.js';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
// Pitch geometry (side view, goals left and right)
const P = { x: 90, y: 128, w: 1100, h: 500 };
const GOAL_H = 150, GOAL_D = 34;
const MATCH_SECONDS = 120; // two real minutes shown as a 90-minute clock
const sound = new SoundKit();
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = Number(params.get('seed') || 7);
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;

const TEAMS = [
  { name: 'AMBER FROGS', short: 'FRO', shirt: '#f7b731', shirt2: '#e8890c', shorts: '#274156', skin: '#f2c79b', dir: 1 },
  { name: 'VIOLET COMETS', short: 'COM', shirt: '#8b5cf6', shirt2: '#6d28d9', shorts: '#1e1b3a', skin: '#c98d64', dir: -1 },
];
// formation slots as fractions of pitch (x from own goal, y across)
const FORM = [
  { role: 'GK', x: 0.045, y: 0.50, speed: 205 },
  { role: 'DF', x: 0.24, y: 0.26, speed: 228 },
  { role: 'DF', x: 0.24, y: 0.74, speed: 228 },
  { role: 'MF', x: 0.42, y: 0.50, speed: 248 },
  { role: 'FW', x: 0.46, y: 0.50, speed: 262 },
];

let state, players, ball, keys = {}, mouse = { x: W / 2, y: H / 2, down: false };
let controlled = null, charge = 0, charging = false, particles = [], banner = null;
let lastTouch = 0, tackleCd = 0, switchCd = 0, frame = 0;

function homePos(team, slot) {
  const t = TEAMS[team];
  const fx = t.dir === 1 ? slot.x : 1 - slot.x;
  return { x: P.x + fx * P.w, y: P.y + slot.y * P.h };
}
function makePlayers() {
  players = [];
  for (let team = 0; team < 2; team++) FORM.forEach((slot, i) => {
    const h = homePos(team, slot);
    players.push({
      team, slot, role: slot.role, num: [1, 4, 5, 8, 9][i],
      x: h.x, y: h.y, vx: 0, vy: 0, face: TEAMS[team].dir, run: rnd() * 6,
      kickCd: 0, stun: 0, dive: 0,
    });
  });
}
function resetPositions(kickTeam) {
  for (const p of players) { const h = homePos(p.team, p.slot); p.x = h.x; p.y = h.y; p.vx = p.vy = 0; p.stun = 0; }
  const fw = players.find(p => p.team === kickTeam && p.role === 'FW');
  fw.x = W / 2 - TEAMS[kickTeam].dir * 26; fw.y = P.y + P.h / 2;
  ball = { x: W / 2, y: P.y + P.h / 2, vx: 0, vy: 0, owner: fw, spin: 0, trail: [] };
  controlled = players.find(p => p.team === 0 && p.role === 'MF');
  charge = 0; charging = false;
}
function newMatch() {
  makePlayers();
  state = { mode: 'menu', score: [0, 0], clock: 0, shots: [0, 0], poss: [0, 0], msgT: 0, diff: 1 };
  resetPositions(0);
}
newMatch();

function goalMouth(team) { // goal that `team` attacks
  const x = TEAMS[team].dir === 1 ? P.x + P.w : P.x;
  return { x, top: P.y + P.h / 2 - GOAL_H / 2, bot: P.y + P.h / 2 + GOAL_H / 2, cy: P.y + P.h / 2 };
}
function say(text, sub, color = '#ffd94d', secs = 2.2) { banner = { text, sub, color, t: secs, total: secs }; }
function burst(x, y, colors, n = 90) {
  for (let i = 0; i < n; i++) particles.push({
    x, y, vx: (rnd() - 0.5) * 520, vy: -rnd() * 420 - 60, g: 620,
    life: 1.4 + rnd(), t: 0, s: 4 + rnd() * 6, c: colors[(rnd() * colors.length) | 0], r: rnd() * 6.3,
  });
}

function kickBall(p, tx, ty, power, lift = 0) {
  const dx = tx - ball.x, dy = ty - ball.y, d = Math.hypot(dx, dy) || 1;
  ball.vx = dx / d * power; ball.vy = dy / d * power;
  ball.owner = null; ball.spin = (rnd() - 0.5) * 8; ball.lift = lift;
  p.kickCd = 0.35; lastTouch = p.team;
}
function passBall(p) {
  const mates = players.filter(q => q.team === p.team && q !== p && q.role !== 'GK');
  // prefer the teammate most in line with where the player faces / mouse for the human
  let best = mates[0], bestScore = -1e9;
  for (const m of mates) {
    const ahead = (m.x - p.x) * TEAMS[p.team].dir;
    let s = ahead * 1.4 - Math.abs(m.y - p.y) * 0.7 - dist(p, m) * 0.25;
    if (p.team === 0) s -= Math.hypot(m.x - mouse.x, m.y - mouse.y) * 0.9;
    if (s > bestScore) { bestScore = s; best = m; }
  }
  const lead = 0.35;
  kickBall(p, best.x + best.vx * lead, best.y + best.vy * lead, clamp(dist(p, best) * 2.6, 300, 640));
  sound.pass();
}
function shootBall(p, power01) {
  const g = goalMouth(p.team);
  let ty = g.cy + (rnd() - 0.5) * (GOAL_H * 0.62);
  if (p.team === 0) ty = clamp(mouse.y, g.top + 12, g.bot - 12);
  kickBall(p, g.x + TEAMS[p.team].dir * 30, ty, 560 + power01 * 560, power01);
  state.shots[p.team]++;
  sound.kick(0.4 + power01 * 0.6);
}
function tackle(p) {
  if (tackleCd > 0 || !ball.owner || ball.owner.team === p.team) return;
  tackleCd = 0.55;
  p.vx += TEAMS[p.team].dir * 260; // lunge
  if (dist(p, ball.owner) < 52) {
    const victim = ball.owner;
    victim.stun = 0.7;
    ball.owner = p; lastTouch = p.team;
    sound.tackle(); burst(ball.x, ball.y, ['#ffffff', '#ffd94d'], 14);
    if (p.team === 0) controlled = p;
  } else sound.noise(0.08, 0.04, 0, 600);
}
function switchPlayer() {
  if (switchCd > 0) return; switchCd = 0.25;
  const cands = players.filter(p => p.team === 0 && p.role !== 'GK')
    .sort((a, b) => dist(a, ball) - dist(b, ball));
  controlled = cands[0] === controlled ? cands[1] : cands[0];
  sound.click();
}

function aiThink(p, dt) {
  const t = TEAMS[p.team], g = goalMouth(p.team), own = goalMouth(1 - p.team);
  const home = homePos(p.team, p.slot);
  let tx = home.x, ty = home.y, speed = p.slot.speed * (p.team === 1 ? 0.92 + state.diff * 0.09 : 0.97);
  const hasBall = ball.owner === p;
  const teamHas = ball.owner && ball.owner.team === p.team;
  const loose = !ball.owner;
  // shift formation with the ball
  tx += (ball.x - W / 2) * 0.22; ty += (ball.y - (P.y + P.h / 2)) * 0.18;

  if (p.role === 'GK') {
    tx = own.x + t.dir * 34;
    ty = clamp(ball.y, own.top + 18, own.bot - 18);
    speed = 300;
    if (hasBall) { p.decide = (p.decide || 0) - dt; if (p.decide <= 0) { passBall(p); p.decide = 1; } }
    else if (loose && dist(p, ball) < 120 && Math.abs(ball.x - own.x) < 190) { tx = ball.x; ty = ball.y; }
  } else if (hasBall) {
    // dribble toward goal, veer away from nearest opponent
    tx = g.x; ty = g.cy + Math.sin(frame * 0.01 + p.num) * 90;
    const opp = nearest(p, 1 - p.team);
    if (opp && dist(p, opp) < 95) ty += (p.y < opp.y ? -1 : 1) * 130;
    speed *= 0.94;
    p.decide = (p.decide || 0.6) - dt;
    const dGoal = Math.abs(ball.x - g.x);
    if (p.decide <= 0) {
      p.decide = 0.55 + rnd() * 0.5;
      if (dGoal < 330 && rnd() < 0.75) shootBall(p, 0.45 + rnd() * 0.45);
      else if (opp && dist(p, opp) < 80 && rnd() < 0.62) passBall(p);
    }
  } else if (teamHas) {
    tx += t.dir * 130; // push up in support
    if (p.role === 'FW') { tx = lerp(tx, g.x - t.dir * 190, 0.55); ty = lerp(ty, g.cy + (p.num % 2 ? -110 : 110), 0.5); }
  } else if (loose) {
    const rank = players.filter(q => q.team === p.team && q.role !== 'GK')
      .sort((a, b) => dist(a, ball) - dist(b, ball)).indexOf(p);
    if (rank === 0) { tx = ball.x + ball.vx * 0.18; ty = ball.y + ball.vy * 0.18; speed *= 1.06; }
  } else {
    // defending: closest presses, others goal-side
    const rank = players.filter(q => q.team === p.team && q.role !== 'GK')
      .sort((a, b) => dist(a, ball) - dist(b, ball)).indexOf(p);
    if (rank === 0) {
      tx = ball.x; ty = ball.y; speed *= 1.05;
      if (p.team === 1 && dist(p, ball.owner) < 46 && rnd() < dt * (1.6 + state.diff)) tackle(p);
    } else { tx = lerp(tx, own.x + t.dir * 210, 0.35); ty = lerp(ty, ball.y, 0.3); }
  }
  moveToward(p, tx, ty, speed, dt);
}
function nearest(p, team) {
  let best = null, bd = 1e9;
  for (const q of players) if (q.team === team && q.role !== 'GK') { const d = dist(p, q); if (d < bd) { bd = d; best = q; } }
  return best;
}
function moveToward(p, tx, ty, speed, dt) {
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  if (d < 4) { p.vx *= 0.8; p.vy *= 0.8; return; }
  const sp = Math.min(speed, d * 6);
  p.vx = lerp(p.vx, dx / d * sp, 1 - Math.pow(0.0015, dt));
  p.vy = lerp(p.vy, dy / d * sp, 1 - Math.pow(0.0015, dt));
}
function humanControl(dt) {
  const p = controlled; if (!p) return;
  let dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  let dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  const sprint = keys.shift ? 1.38 : 1;
  const has = ball.owner === p;
  const speed = 272 * sprint * (has ? 0.93 : 1);
  if (dx || dy) {
    const d = Math.hypot(dx, dy);
    p.vx = lerp(p.vx, dx / d * speed, 1 - Math.pow(0.0008, dt));
    p.vy = lerp(p.vy, dy / d * speed, 1 - Math.pow(0.0008, dt));
  } else { p.vx *= Math.pow(0.0001, dt); p.vy *= Math.pow(0.0001, dt); }
  if (charging) charge = clamp(charge + dt * 1.5, 0, 1);
}

function update(dt) {
  frame++;
  tackleCd -= dt; switchCd -= dt;
  if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
  for (const pt of particles) { pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += pt.g * dt; pt.r += dt * 5; }
  particles = particles.filter(pt => pt.t < pt.life);
  if (state.mode !== 'play') return;

  state.clock += dt;
  if (ball.owner) state.poss[ball.owner.team] += dt;
  if (state.clock >= MATCH_SECONDS) return fullTime();

  // auto-switch to ball carrier / nearest defender when possession flips
  if (ball.owner && ball.owner.team === 0 && ball.owner.role !== 'GK') controlled = ball.owner;

  for (const p of players) {
    p.kickCd -= dt; p.stun -= dt;
    if (p.stun > 0) { p.vx *= 0.9; p.vy *= 0.9; }
    else if (p === controlled) humanControl(dt);
    else aiThink(p, dt);
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.x = clamp(p.x, P.x - 6, P.x + P.w + 6);
    p.y = clamp(p.y, P.y + 8, P.y + P.h - 8);
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > 20) { p.face = p.vx >= 0 ? 1 : -1; p.run += dt * sp * 0.055; }
    // soft separation
    for (const q of players) if (q !== p) {
      const d = dist(p, q);
      if (d > 0 && d < 26) { p.x += (p.x - q.x) / d * (26 - d) * 0.4; p.y += (p.y - q.y) / d * (26 - d) * 0.4; }
    }
  }

  // ball
  ball.trail.unshift({ x: ball.x, y: ball.y });
  if (ball.trail.length > 14) ball.trail.pop();
  if (ball.owner) {
    const o = ball.owner;
    const ahead = 20;
    ball.x = lerp(ball.x, o.x + o.face * ahead + o.vx * 0.05, 1 - Math.pow(0.00001, dt));
    ball.y = lerp(ball.y, o.y + 12 + o.vy * 0.05, 1 - Math.pow(0.00001, dt));
    ball.vx = o.vx; ball.vy = o.vy;
  } else {
    ball.x += ball.vx * dt; ball.y += ball.vy * dt;
    const fr = Math.pow(0.32, dt);
    ball.vx *= fr; ball.vy *= fr;
    // goal check before walls
    for (let team = 0; team < 2; team++) {
      const g = goalMouth(team);
      const crossed = TEAMS[team].dir === 1 ? ball.x > g.x + 8 : ball.x < g.x - 8;
      if (crossed && ball.y > g.top && ball.y < g.bot) return goalScored(team);
    }
    // posts
    for (const gx of [P.x, P.x + P.w]) for (const gy of [P.y + P.h / 2 - GOAL_H / 2, P.y + P.h / 2 + GOAL_H / 2]) {
      if (Math.hypot(ball.x - gx, ball.y - gy) < 13) {
        ball.vx *= -0.72; ball.vy += (ball.y < gy ? -1 : 1) * 90; sound.post();
        say('OFF THE POST!', '', '#ffffff', 1.1);
      }
    }
    // walls (arcade: ball stays in play, throw-in style bounce)
    if (ball.y < P.y + 8) { ball.y = P.y + 8; ball.vy = Math.abs(ball.vy) * 0.75; }
    if (ball.y > P.y + P.h - 8) { ball.y = P.y + P.h - 8; ball.vy = -Math.abs(ball.vy) * 0.75; }
    if (ball.x < P.x - GOAL_D + 6) { ball.x = P.x - GOAL_D + 6; ball.vx = Math.abs(ball.vx) * 0.7; }
    if (ball.x > P.x + P.w + GOAL_D - 6) { ball.x = P.x + P.w + GOAL_D - 6; ball.vx = -Math.abs(ball.vx) * 0.7; }
    // pickup / interception / keeper save
    for (const p of players) {
      if (p.kickCd > 0 || p.stun > 0) continue;
      const d = dist(p, ball), spd = Math.hypot(ball.vx, ball.vy);
      const reach = p.role === 'GK' ? 40 : 27;
      if (d < reach) {
        if (spd > 640 && p.role !== 'GK' && rnd() < 0.55) { // deflect a rocket
          ball.vx *= -0.35; ball.vy += (rnd() - 0.5) * 260; p.stun = 0.35; sound.tackle(); continue;
        }
        if (p.role === 'GK' && spd > 520 && rnd() < 0.45) { // parry
          ball.vx = TEAMS[p.team].dir * (260 + rnd() * 180);
          ball.vy = (ball.y < P.y + P.h / 2 ? -1 : 1) * (200 + rnd() * 160);
          p.dive = 0.5; sound.tackle(); say('SAVED!', '', '#a5f3fc', 1.0); continue;
        }
        ball.owner = p; lastTouch = p.team; p.decide = 0.5;
        if (p.team === 0 && p.role !== 'GK') controlled = p;
        break;
      }
    }
  }
}
function goalScored(team) {
  state.score[team]++;
  state.mode = 'goal'; state.msgT = 2.6;
  const g = goalMouth(team);
  burst(g.x, g.cy, team === 0 ? ['#ffd94d', '#f7b731', '#ffffff', '#7ee787'] : ['#c4b5fd', '#8b5cf6', '#ffffff'], 130);
  if (team === 0) { sound.goal(); say('GOOOAL!', 'The Amber Frogs strike at sunset', '#ffd94d', 2.6); }
  else { sound.concede(); say('COMETS SCORE', 'Heads up, Frogs — go again', '#c4b5fd', 2.6); }
  sound.whistle(1);
}
function fullTime() {
  state.mode = 'end'; sound.whistle(3);
  const [a, b] = state.score;
  if (a > b) { burst(W / 2, 240, ['#ffd94d', '#f7b731', '#ffffff', '#7ee787'], 180); sound.goal(); }
}
function startMatch() {
  sound.wake();
  const diff = state.diff;
  newMatch(); state.diff = diff; state.mode = 'play';
  say('KICK OFF!', 'Amber Frogs vs Violet Comets', '#ffffff', 1.6);
  sound.whistle(1);
}

// ---------- rendering ----------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function drawBackdrop() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#2b1a4d'); sky.addColorStop(0.45, '#7c2d5e');
  sky.addColorStop(0.72, '#e2603f'); sky.addColorStop(1, '#f7a83b');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // low sun
  const sun = ctx.createRadialGradient(W / 2, 470, 10, W / 2, 470, 330);
  sun.addColorStop(0, 'rgba(255,214,120,.95)'); sun.addColorStop(0.25, 'rgba(255,160,80,.55)');
  sun.addColorStop(1, 'rgba(255,140,70,0)');
  ctx.fillStyle = sun; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(W / 2, 470, 62, 0, 7); ctx.fill();
  // stands silhouette + crowd sparkle
  ctx.fillStyle = 'rgba(24,14,44,.92)';
  ctx.beginPath(); ctx.moveTo(0, 150);
  for (let x = 0; x <= W; x += 80) ctx.lineTo(x, 138 + Math.sin(x * 0.01) * 10);
  ctx.lineTo(W, 190); ctx.lineTo(0, 190); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 260; i++) {
    const x = (i * 173) % W, y = 142 + ((i * 97) % 42);
    ctx.fillStyle = ['#ffd94d', '#f9a8d4', '#a5f3fc', '#e7e5e4'][(i * 7) % 4] + 'cc';
    ctx.fillRect(x, y, 3, 3);
  }
  // floodlight glow
  for (const fx of [70, W - 70]) {
    const gl = ctx.createRadialGradient(fx, 96, 4, fx, 96, 210);
    gl.addColorStop(0, 'rgba(255,255,230,.8)'); gl.addColorStop(1, 'rgba(255,255,230,0)');
    ctx.fillStyle = gl; ctx.fillRect(fx - 220, -40, 440, 360);
    ctx.fillStyle = '#1c1233'; ctx.fillRect(fx - 4, 96, 8, 70);
    ctx.fillStyle = '#fff7d6';
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) { ctx.beginPath(); ctx.arc(fx - 16 + c * 16, 84 + r * 16, 5.5, 0, 7); ctx.fill(); }
  }
}
function drawPitch() {
  // apron
  ctx.fillStyle = '#14532d'; rr(P.x - 46, P.y - 26, P.w + 92, P.h + 52, 26); ctx.fill();
  // mowing stripes
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? '#1d7a3f' : '#22' + '8a47';
    ctx.fillRect(P.x + i * P.w / stripes, P.y, P.w / stripes + 1, P.h);
  }
  const sheen = ctx.createLinearGradient(0, P.y, 0, P.y + P.h);
  sheen.addColorStop(0, 'rgba(255,190,90,.20)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(10,40,20,.28)');
  ctx.fillStyle = sheen; ctx.fillRect(P.x, P.y, P.w, P.h);
  // lines
  ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 3.5;
  ctx.strokeRect(P.x, P.y, P.w, P.h);
  ctx.beginPath(); ctx.moveTo(W / 2, P.y); ctx.lineTo(W / 2, P.y + P.h); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, P.y + P.h / 2, 86, 0, 7); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(W / 2, P.y + P.h / 2, 5, 0, 7); ctx.fill();
  for (const side of [0, 1]) {
    const gx = side === 0 ? P.x : P.x + P.w, dir = side === 0 ? 1 : -1;
    ctx.strokeRect(dir === 1 ? gx : gx - 150, P.y + P.h / 2 - 150, 150, 300);
    ctx.strokeRect(dir === 1 ? gx : gx - 62, P.y + P.h / 2 - 82, 62, 164);
    ctx.beginPath(); ctx.arc(gx + dir * 104, P.y + P.h / 2, 4.5, 0, 7); ctx.fill();
    ctx.beginPath();
    ctx.arc(gx + dir * 104, P.y + P.h / 2, 62, dir === 1 ? -0.93 : Math.PI - 0.93, dir === 1 ? 0.93 : Math.PI + 0.93);
    ctx.stroke();
    // corner arcs (quarter circles inside the pitch)
    for (const cy of [P.y, P.y + P.h]) {
      const a0 = dir === 1 ? (cy === P.y ? 0 : -Math.PI / 2) : (cy === P.y ? Math.PI / 2 : Math.PI);
      ctx.beginPath(); ctx.arc(gx, cy, 16, a0, a0 + Math.PI / 2); ctx.stroke();
    }
  }
  drawGoal(P.x, -1); drawGoal(P.x + P.w, 1);
}
function drawGoal(gx, dir) {
  const top = P.y + P.h / 2 - GOAL_H / 2;
  ctx.fillStyle = 'rgba(240,249,255,.16)';
  ctx.fillRect(dir === 1 ? gx : gx - GOAL_D, top, GOAL_D, GOAL_H);
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) {
    ctx.beginPath(); ctx.moveTo(gx + dir * GOAL_D * i / 5, top); ctx.lineTo(gx + dir * GOAL_D * i / 5, top + GOAL_H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(gx, top + GOAL_H * i / 5); ctx.lineTo(gx + dir * GOAL_D, top + GOAL_H * i / 5); ctx.stroke();
  }
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(gx + dir * GOAL_D, top); ctx.lineTo(gx, top); ctx.lineTo(gx, top + GOAL_H); ctx.lineTo(gx + dir * GOAL_D, top + GOAL_H);
  ctx.stroke();
}
function drawPlayer(p) {
  const t = TEAMS[p.team];
  const sp = Math.hypot(p.vx, p.vy);
  const bob = Math.abs(Math.sin(p.run)) * (sp > 30 ? 3.2 : 0.8);
  const legSwing = Math.sin(p.run) * clamp(sp / 26, 0, 11);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.30)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 24, 17, 6, 0, 0, 7); ctx.fill();
  if (p === controlled && state.mode === 'play') {
    ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 24, 23 + Math.sin(frame * 0.15) * 2, 9, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath(); ctx.moveTo(p.x - 8, p.y - 52); ctx.lineTo(p.x + 8, p.y - 52); ctx.lineTo(p.x, p.y - 40); ctx.closePath(); ctx.fill();
  }
  ctx.save(); ctx.translate(p.x, p.y - bob); ctx.scale(p.face, 1);
  if (p.dive > 0) { ctx.rotate(0.7); p.dive -= 1 / 60; }
  // legs
  ctx.strokeStyle = t.skin; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-3, 8); ctx.lineTo(-3 + legSwing, 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, 8); ctx.lineTo(4 - legSwing, 22); ctx.stroke();
  // boots
  ctx.fillStyle = '#191423';
  ctx.beginPath(); ctx.ellipse(-3 + legSwing + 3, 24, 6, 3.4, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(4 - legSwing + 3, 24, 6, 3.4, 0, 0, 7); ctx.fill();
  // shorts
  ctx.fillStyle = t.shorts; rr(-10, -2, 21, 13, 4); ctx.fill();
  // shirt with sash
  const grad = ctx.createLinearGradient(0, -26, 0, 2);
  grad.addColorStop(0, t.shirt); grad.addColorStop(1, t.shirt2);
  ctx.fillStyle = grad; rr(-11, -27, 23, 27, 8); ctx.fill();
  ctx.save(); rr(-11, -27, 23, 27, 8); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.beginPath(); ctx.moveTo(-11, -8); ctx.lineTo(12, -24); ctx.lineTo(12, -16); ctx.lineTo(-11, 0); ctx.closePath(); ctx.fill();
  ctx.restore();
  // arms
  ctx.strokeStyle = t.skin; ctx.lineWidth = 6;
  const armSwing = Math.sin(p.run) * clamp(sp / 34, 0, 8);
  ctx.beginPath(); ctx.moveTo(-8, -20); ctx.lineTo(-13, -6 + armSwing); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9, -20); ctx.lineTo(14, -6 - armSwing); ctx.stroke();
  // head + hair
  ctx.fillStyle = t.skin; ctx.beginPath(); ctx.arc(1, -36, 10, 0, 7); ctx.fill();
  ctx.fillStyle = p.team === 0 ? '#3b2314' : '#17112b';
  ctx.beginPath(); ctx.arc(0, -40, 10, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillRect(-10, -42, 20, 5);
  // number
  ctx.fillStyle = '#fff'; ctx.font = '800 11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(String(p.num), 0.5, -10);
  ctx.restore();
  if (p.stun > 0) {
    ctx.fillStyle = '#fef08a'; ctx.font = '700 15px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('✦ ✦', p.x, p.y - 52);
  }
}
function drawBall() {
  for (let i = ball.trail.length - 1; i > 2; i--) {
    const tr = ball.trail[i];
    ctx.fillStyle = `rgba(255,255,255,${0.05 + (14 - i) * 0.012})`;
    ctx.beginPath(); ctx.arc(tr.x, tr.y + 12, 9 - i * 0.4, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,.32)';
  ctx.beginPath(); ctx.ellipse(ball.x, ball.y + 24, 11, 4.5, 0, 0, 7); ctx.fill();
  const lift = ball.owner ? 0 : clamp(Math.hypot(ball.vx, ball.vy) / 90, 0, 9);
  const by = ball.y + 12 - lift;
  const g = ctx.createRadialGradient(ball.x - 4, by - 5, 2, ball.x, by, 13);
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#cbd5e1');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ball.x, by, 11.5, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(15,23,42,.35)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = '#1e293b';
  const a = frame * 0.06 + ball.spin;
  for (let i = 0; i < 5; i++) {
    const ang = a + i * Math.PI * 2 / 5;
    ctx.beginPath(); ctx.arc(ball.x + Math.cos(ang) * 6.4, by + Math.sin(ang) * 6.4, 2.7, 0, 7); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(ball.x, by, 3.4, 0, 7); ctx.fill();
}
function clockText() {
  const mins = Math.min(90, Math.floor(state.clock / MATCH_SECONDS * 90));
  const secs = Math.floor((state.clock / MATCH_SECONDS * 90 - mins) * 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
function drawHUD() {
  // scoreboard pill
  const w = 560, x = W / 2 - w / 2, y = 18;
  ctx.fillStyle = 'rgba(16,11,30,.82)'; rr(x, y, w, 62, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,.55)'; ctx.lineWidth = 1.6; rr(x, y, w, 62, 18); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f7b731'; ctx.font = '800 19px system-ui';
  ctx.fillText('AMBER FROGS', x + 104, y + 27);
  ctx.fillStyle = '#c4b5fd';
  ctx.fillText('VIOLET COMETS', x + w - 104, y + 27);
  ctx.fillStyle = '#fff'; ctx.font = '900 34px system-ui';
  ctx.fillText(`${state.score[0]} — ${state.score[1]}`, W / 2, y + 40);
  ctx.fillStyle = '#ffd94d'; ctx.font = '800 19px ui-monospace,monospace';
  ctx.fillText(clockText(), W / 2, y + 58);
  ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = '600 13px system-ui';
  ctx.fillText(`shots ${state.shots[0]}`, x + 104, y + 50);
  ctx.fillText(`shots ${state.shots[1]}`, x + w - 104, y + 50);
  // possession bar
  const tot = Math.max(1, state.poss[0] + state.poss[1]);
  ctx.fillStyle = 'rgba(255,255,255,.18)'; rr(x + 40, y + 68, w - 80, 6, 3); ctx.fill();
  ctx.fillStyle = '#f7b731'; rr(x + 40, y + 68, (w - 80) * state.poss[0] / tot, 6, 3); ctx.fill();
  // controls hint
  ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.font = '600 15px system-ui';
  ctx.fillText('WASD move · Shift sprint · J / click pass · hold K / mouse shoot · L tackle · P pause', W / 2, H - 16);
  // shot power
  if (charging && ball.owner === controlled) {
    ctx.fillStyle = 'rgba(0,0,0,.45)'; rr(controlled.x - 34, controlled.y - 74, 68, 10, 5); ctx.fill();
    ctx.fillStyle = charge > 0.8 ? '#f87171' : '#ffd94d';
    rr(controlled.x - 32, controlled.y - 72, 64 * charge, 6, 3); ctx.fill();
  }
}
function drawBanner() {
  if (!banner) return;
  const a = clamp(Math.min(banner.t, banner.total - banner.t + 0.25) / 0.25, 0, 1);
  ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center';
  ctx.font = '900 84px system-ui';
  ctx.lineWidth = 12; ctx.strokeStyle = 'rgba(20,12,40,.85)';
  ctx.strokeText(banner.text, W / 2, 300);
  ctx.fillStyle = banner.color; ctx.fillText(banner.text, W / 2, 300);
  if (banner.sub) {
    ctx.font = '700 26px system-ui'; ctx.lineWidth = 7;
    ctx.strokeText(banner.sub, W / 2, 344);
    ctx.fillStyle = '#fff'; ctx.fillText(banner.sub, W / 2, 344);
  }
  ctx.restore();
}
function panel(w, h) {
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  ctx.fillStyle = 'rgba(15,10,32,.78)'; rr(x, y, w, h, 28); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,77,.6)'; ctx.lineWidth = 2; rr(x, y, w, h, 28); ctx.stroke();
  return { x, y };
}
function drawMenu() {
  const { y } = panel(760, 430);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd94d'; ctx.font = '900 74px system-ui';
  ctx.fillText('SUNSET STRIKERS', W / 2, y + 96);
  ctx.fillStyle = '#fff'; ctx.font = '800 27px system-ui';
  ctx.fillText('🏆  GOLDEN FROG CUP  🏆', W / 2, y + 140);
  ctx.font = '600 21px system-ui'; ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.fillText('Lead the Amber Frogs past the Violet Comets', W / 2, y + 186);
  ctx.fillText('in a two-minute sunset showdown.', W / 2, y + 216);
  ctx.font = '600 18px system-ui'; ctx.fillStyle = '#a5f3fc';
  ctx.fillText('WASD / arrows move · Shift sprint · J or click pass', W / 2, y + 262);
  ctx.fillText('Hold K or mouse to charge a shot · L / Space tackle', W / 2, y + 290);
  const labels = ['ROOKIE', 'PRO', 'LEGEND'];
  labels.forEach((lab, i) => {
    const bx = W / 2 - 240 + i * 170, by = y + 318;
    ctx.fillStyle = state.diff === i ? '#f7b731' : 'rgba(255,255,255,.14)';
    rr(bx, by, 140, 44, 22); ctx.fill();
    ctx.fillStyle = state.diff === i ? '#231303' : '#fff';
    ctx.font = '800 18px system-ui'; ctx.fillText(lab, bx + 70, by + 29);
  });
  ctx.fillStyle = '#fff'; ctx.font = '800 23px system-ui';
  if (Math.floor(frame / 28) % 2 === 0) ctx.fillText('Press ENTER or click to kick off', W / 2, y + 404);
}
function drawEnd() {
  const { y } = panel(720, 420);
  const [a, b] = state.score;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd94d'; ctx.font = '900 62px system-ui';
  ctx.fillText('FULL TIME', W / 2, y + 88);
  ctx.fillStyle = '#fff'; ctx.font = '900 58px system-ui';
  ctx.fillText(`FROGS ${a} — ${b} COMETS`, W / 2, y + 162);
  ctx.font = '800 28px system-ui';
  ctx.fillStyle = a > b ? '#7ee787' : a < b ? '#c4b5fd' : '#fde68a';
  ctx.fillText(a > b ? '🏆 The Golden Frog Cup is yours!' : a < b ? 'The Comets take the cup this time.' : 'Honours even at sunset.', W / 2, y + 214);
  const tot = Math.max(1, state.poss[0] + state.poss[1]);
  ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = '600 21px system-ui';
  ctx.fillText(`Shots  ${state.shots[0]} — ${state.shots[1]}      Possession  ${Math.round(state.poss[0] / tot * 100)}% — ${Math.round(state.poss[1] / tot * 100)}%`, W / 2, y + 268);
  ctx.font = '800 23px system-ui'; ctx.fillStyle = '#fff';
  if (Math.floor(frame / 28) % 2 === 0) ctx.fillText('Press ENTER or click for a rematch', W / 2, y + 344);
}
function draw() {
  drawBackdrop();
  drawPitch();
  const sorted = [...players].sort((a, b) => a.y - b.y);
  for (const p of sorted) drawPlayer(p);
  drawBall();
  for (const pt of particles) {
    ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(pt.r);
    ctx.globalAlpha = clamp(1 - pt.t / pt.life, 0, 1);
    ctx.fillStyle = pt.c; ctx.fillRect(-pt.s / 2, -pt.s / 4, pt.s, pt.s / 2);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  drawHUD();
  if (state.mode === 'menu') drawMenu();
  if (state.mode === 'end') drawEnd();
  if (state.mode === 'pause') {
    panel(420, 190); ctx.textAlign = 'center';
    ctx.fillStyle = '#fff'; ctx.font = '900 46px system-ui';
    ctx.fillText('PAUSED', W / 2, H / 2 - 6);
    ctx.font = '600 19px system-ui'; ctx.fillText('Press P to resume · R to restart', W / 2, H / 2 + 38);
  }
  drawBanner();
}

// ---------- input ----------
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys[k] = true; if (e.key === 'Shift') keys.shift = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  sound.wake();
  if (k === 'enter' && (state.mode === 'menu' || state.mode === 'end')) startMatch();
  if (k === 'r' && state.mode !== 'menu') startMatch();
  if (k === 'p') { if (state.mode === 'play') state.mode = 'pause'; else if (state.mode === 'pause') state.mode = 'play'; }
  if (k === 'm') { sound.muted = !sound.muted; say(sound.muted ? 'SOUND OFF' : 'SOUND ON', '', '#fff', 0.9); }
  if (state.mode !== 'play') return;
  if (k === 'j' && ball.owner === controlled) passBall(controlled);
  if (k === 'k' && ball.owner === controlled && !charging) { charging = true; charge = 0; }
  if (k === 'l' || k === ' ') { if (ball.owner && ball.owner.team === 1) tackle(controlled); else switchPlayer(); }
  if (k === '1') state.diff = 0; if (k === '2') state.diff = 1; if (k === '3') state.diff = 2;
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase(); keys[k] = false; if (e.key === 'Shift') keys.shift = false;
  if (k === 'k' && charging) {
    charging = false;
    if (state.mode === 'play' && ball.owner === controlled) shootBall(controlled, Math.max(0.18, charge));
    charge = 0;
  }
});
function toGame(e) {
  const r = cv.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) / r.width * W;
  mouse.y = (e.clientY - r.top) / r.height * H;
}
cv.addEventListener('mousemove', toGame);
cv.addEventListener('mousedown', e => {
  toGame(e); sound.wake();
  if (state.mode === 'menu') {
    const y = H / 2 - 215;
    for (let i = 0; i < 3; i++) {
      const bx = W / 2 - 240 + i * 170;
      if (mouse.x > bx && mouse.x < bx + 140 && mouse.y > y + 318 && mouse.y < y + 362) { state.diff = i; sound.click(); return; }
    }
    startMatch(); return;
  }
  if (state.mode === 'end') { startMatch(); return; }
  if (state.mode !== 'play') return;
  mouse.down = true;
  if (ball.owner === controlled) { charging = true; charge = 0; }
  else if (ball.owner && ball.owner.team === 1) tackle(controlled);
  else switchPlayer();
});
addEventListener('mouseup', () => {
  if (mouse.down && charging && state.mode === 'play') {
    if (ball.owner === controlled) {
      if (charge < 0.16) passBall(controlled); else shootBall(controlled, charge);
    }
    charging = false; charge = 0;
  }
  mouse.down = false;
});

// ---------- screenshot staging (real renders of staged match moments) ----------
function stageShot() {
  if (!SHOT) return;
  state.mode = 'play'; state.score = [2, 1]; state.shots = [6, 4]; state.poss = [52, 41];
  if (SHOT === 'start') { state.mode = 'menu'; state.score = [0, 0]; state.shots = [0, 0]; state.poss = [0, 0]; state.clock = 0; resetPositions(0); }
  if (SHOT === 'play') {
    state.clock = 52;
    const fw = players.find(p => p.team === 0 && p.role === 'FW');
    fw.x = 900; fw.y = 400; fw.vx = 190; fw.face = 1; controlled = fw;
    ball.owner = fw; ball.x = 926; ball.y = 400;
    const spots = [[150, 378], [430, 240], [430, 540], [700, 470], [0, 0], [1130, 378], [880, 250], [880, 545], [1010, 430], [1045, 330]];
    players.forEach((p, i) => { if (p !== fw) { p.x = spots[i][0]; p.y = spots[i][1]; } });
    players[8].vx = -160; players[9].vx = -190;
    mouse.x = 1190; mouse.y = 330; charging = true; charge = 0.62;
  }
  if (SHOT === 'goal') {
    state.clock = 88; state.score = [3, 1];
    resetPositions(0);
    ball.owner = null; ball.x = 1172; ball.y = 350;
    burst(1175, 378, ['#ffd94d', '#f7b731', '#ffffff', '#7ee787'], 120);
    say('GOOOAL!', 'The Amber Frogs strike at sunset', '#ffd94d', 9);
    const fw = players.find(p => p.team === 0 && p.role === 'FW');
    fw.x = 1010; fw.y = 360; controlled = fw;
  }
  if (SHOT === 'end') {
    state.mode = 'end'; state.clock = MATCH_SECONDS; state.score = [3, 1];
    burst(W / 2, 230, ['#ffd94d', '#f7b731', '#ffffff', '#7ee787'], 150);
  }
  // settle particles a touch so the frame is alive
  for (let i = 0; i < 26; i++) for (const pt of particles) { pt.t += 1 / 60; pt.x += pt.vx / 60; pt.y += pt.vy / 60; pt.vy += pt.g / 60; }
}
stageShot();

let last = performance.now();
function loop(now) {
  const dt = SHOT ? 0 : clamp((now - last) / 1000, 0, 1 / 30); last = now;
  if (state.mode === 'goal') {
    state.msgT -= dt;
    for (const pt of particles) { pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += pt.g * dt; }
    particles = particles.filter(pt => pt.t < pt.life);
    if (banner) banner.t -= dt;
    if (state.msgT <= 0) { state.mode = 'play'; resetPositions(lastTouch === 0 ? 1 : 0); say('KICK OFF', '', '#fff', 1.0); }
  } else update(dt);
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
// expose a tiny handle for automated play-testing
window.__sunset = { get state() { return state; }, get ball() { return ball; }, startMatch };
