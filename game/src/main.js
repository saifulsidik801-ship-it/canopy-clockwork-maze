// Canopy Clockwork — The Sky-Garden Maze
// A living hedge maze above the clouds. You are Sprocket, a clockwork gardener:
// gather sunseeds, fetch the brass key, open the blossom gate and reach the exit
// before the garden clock runs down — while gnome wardens hunt you through the hedges.
// 12 procedural levels across 5 biomes, 3 warden castes (BFS chaser, ambusher,
// patroller), portals, sprinkler traps, a fox companion, a fog minimap that fills
// as you explore, combo scoring, synthesized music + SFX, keyboard/mouse/touch.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
canvas.width = W; canvas.height = H;

const params = new URLSearchParams(location.search);
const BOT = params.get('bot') === '1';
const SHOT = params.get('shot') || '';
let seedBase = parseInt(params.get('seed') || '7', 10) || 7;

// ---------- deterministic RNG ----------
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (x1, y1, x2, y2) => (x1 - x2) ** 2 + (y1 - y2) ** 2;

// ---------- art ----------
const art = {};
for (const name of ['canopy-hero', 'gardener', 'warden', 'fox']) {
  const img = new Image();
  img.src = `./art/${name}.jpg`;
  art[name] = img;
}

// ---------- biomes ----------
const BIOMES = [
  { name: 'Blossom Terrace', hedge: '#2e7d46', hedgeDark: '#1d5730', hedgeLite: '#57b06e', floor: '#e9dcbb', floorAlt: '#dfcfa6', flower: ['#ff8fb5', '#ffd166', '#ffffff', '#ff6b9d'], sky: ['#aee3ff', '#e8fbff'], accent: '#ff8fb5' },
  { name: 'Wisteria Falls', hedge: '#2c6e63', hedgeDark: '#1b4a43', hedgeLite: '#4da892', floor: '#e3ddc8', floorAlt: '#d3c9ab', flower: ['#b388ff', '#8ecbff', '#ffffff', '#e1bee7'], sky: ['#b8d8ff', '#f3e8ff'], accent: '#b388ff' },
  { name: 'Sunfruit Grove', hedge: '#4a7d2e', hedgeDark: '#33571e', hedgeLite: '#7ab54d', floor: '#f2e3ba', floorAlt: '#e6d096', flower: ['#ffb347', '#ff7847', '#ffe066', '#ffffff'], sky: ['#ffe3a3', '#fff7e0'], accent: '#ffb347' },
  { name: 'Tealglass Pools', hedge: '#1f6f6b', hedgeDark: '#144c49', hedgeLite: '#3fa8a0', floor: '#d8e8d5', floorAlt: '#bfd8ba', flower: ['#7fe7dc', '#ffffff', '#ffd166', '#4dd0e1'], sky: ['#a8ecff', '#e6fff8'], accent: '#3fa8a0' },
  { name: 'Rosewood Crown', hedge: '#5d7d2e', hedgeDark: '#3f571e', hedgeLite: '#8ab54d', floor: '#efdcC0', floorAlt: '#e2c9a0', flower: ['#ff5d73', '#ffb3c1', '#ffffff', '#ffd166'], sky: ['#ffd9c4', '#fff3e6'], accent: '#ff5d73' },
];

// ---------- maze ----------
const TILE = 56;
function genMaze(cols, rows, rng) {
  // grid of cells with walls between; recursive backtracker + loop carving
  const cells = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++)
    cells.push({ x, y, walls: [true, true, true, true], seen: false }); // N E S W
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows) ? null : cells[y * cols + x];
  const stack = [at(0, 0)]; at(0, 0).seen = true;
  const DIRS = [[0, -1, 0, 2], [1, 0, 1, 3], [0, 1, 2, 0], [-1, 0, 3, 1]];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const opts = DIRS.filter(([dx, dy]) => { const n = at(cur.x + dx, cur.y + dy); return n && !n.seen; });
    if (!opts.length) { stack.pop(); continue; }
    const [dx, dy, w, ow] = opts[(rng() * opts.length) | 0];
    const nxt = at(cur.x + dx, cur.y + dy);
    cur.walls[w] = false; nxt.walls[ow] = false; nxt.seen = true;
    stack.push(nxt);
  }
  // carve extra loops so chases have escape routes
  const loops = Math.floor(cols * rows * 0.09);
  for (let i = 0; i < loops; i++) {
    const c = cells[(rng() * cells.length) | 0];
    const [dx, dy, w, ow] = DIRS[(rng() * 4) | 0];
    const n = at(c.x + dx, c.y + dy);
    if (n) { c.walls[w] = false; n.walls[ow] = false; }
  }
  // solid tile map: (2*cols+1) x (2*rows+1), 1 = hedge
  const tw = cols * 2 + 1, th = rows * 2 + 1;
  const solid = new Uint8Array(tw * th).fill(1);
  for (const c of cells) {
    solid[(c.y * 2 + 1) * tw + c.x * 2 + 1] = 0;
    if (!c.walls[1]) solid[(c.y * 2 + 1) * tw + c.x * 2 + 2] = 0;
    if (!c.walls[2]) solid[(c.y * 2 + 2) * tw + c.x * 2 + 1] = 0;
  }
  return { cols, rows, tw, th, solid, cells };
}
function bfsPath(maze, sx, sy, tx, ty, passGate) {
  const { tw, th, solid } = maze;
  const prev = new Int32Array(tw * th).fill(-2);
  const q = [sy * tw + sx]; prev[sy * tw + sx] = -1;
  const goal = ty * tw + tx;
  for (let head = 0; head < q.length; head++) {
    const cur = q[head];
    if (cur === goal) break;
    const cx = cur % tw, cy = (cur / tw) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
      const ni = ny * tw + nx;
      if (prev[ni] !== -2) continue;
      if (solid[ni] && !(passGate && nx === passGate.x && ny === passGate.y)) continue;
      prev[ni] = cur; q.push(ni);
    }
  }
  if (prev[goal] === -2) return null;
  const path = [];
  for (let c = goal; c !== -1; c = prev[c]) path.push({ x: c % tw, y: (c / tw) | 0 });
  return path.reverse();
}
function bfsDist(maze, sx, sy) {
  const { tw, th, solid } = maze;
  const d = new Int32Array(tw * th).fill(-1);
  const q = [sy * tw + sx]; d[sy * tw + sx] = 0;
  for (let head = 0; head < q.length; head++) {
    const cur = q[head], cx = cur % tw, cy = (cur / tw) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
      const ni = ny * tw + nx;
      if (d[ni] !== -1 || solid[ni]) continue;
      d[ni] = d[cur] + 1; q.push(ni);
    }
  }
  return d;
}

// ---------- audio (synthesized, no files) ----------
let AC = null, muted = false, musicTimer = 0, noteIdx = 0;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, dur, type, vol, slideTo) {
  if (muted || !audio()) return;
  const t = AC.currentTime;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  seed: () => tone(880 + Math.random() * 220, 0.14, 'sine', 0.10, 1320),
  key: () => { tone(659, 0.16, 'triangle', 0.14); setTimeout(() => tone(988, 0.22, 'triangle', 0.14), 110); },
  gate: () => tone(392, 0.4, 'triangle', 0.16, 784),
  portal: () => tone(1200, 0.3, 'sine', 0.10, 300),
  hurt: () => tone(220, 0.3, 'sawtooth', 0.12, 110),
  splash: () => tone(500, 0.2, 'sine', 0.08, 180),
  win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.32, 'triangle', 0.15), i * 130)),
  lose: () => [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, 0.36, 'triangle', 0.14), i * 170)),
};
const MELODY = [523, 587, 659, 784, 659, 587, 523, 587, 440, 523, 587, 659, 587, 523, 440, 392];
function music(dt) {
  if (muted || !AC || state.screen !== 'play') return;
  musicTimer -= dt;
  if (musicTimer <= 0) {
    musicTimer = 0.42;
    tone(MELODY[noteIdx % MELODY.length], 0.4, 'triangle', 0.035);
    if (noteIdx % 4 === 0) tone(MELODY[noteIdx % MELODY.length] / 2, 0.8, 'sine', 0.045);
    noteIdx++;
  }
}

// ---------- game state ----------
const state = {
  screen: 'title', level: 1, score: 0, lives: 3, time: 0, totalTime: 0,
  seedsGot: 0, seedsTotal: 0, hasKey: false, gateOpen: false,
  combo: 0, comboTimer: 0, shake: 0, flash: 0, message: '', msgTimer: 0,
  best: parseInt(localStorage.getItem('canopy-best') || '0', 10) || 0,
};
let maze = null, biome = BIOMES[0], rng = mulberry(seedBase);
let player, fox, wardens, seeds, keyItem, gate, exit, portals, sprinklers, props;
let explored, particles, petals, butterflies, floaters, trail;
let cam = { x: 0, y: 0 };
let levelTime = 0, elapsed = 0;

function tileCenter(tx, ty) { return { x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 }; }
function isSolidPx(x, y, r) {
  const pts = [[x - r, y - r], [x + r, y - r], [x - r, y + r], [x + r, y + r], [x, y - r], [x, y + r], [x - r, y], [x + r, y]];
  for (const [px, py] of pts) {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= maze.tw || ty >= maze.th) return true;
    if (maze.solid[ty * maze.tw + tx]) return true;
    if (!state.gateOpen && gate && tx === gate.x && ty === gate.y) return true;
  }
  return false;
}
function moveEntity(e, vx, vy, dt) {
  const nx = e.x + vx * dt, ny = e.y + vy * dt;
  if (!isSolidPx(nx, e.y, e.r)) e.x = nx;
  if (!isSolidPx(e.x, ny, e.r)) e.y = ny;
}

function startLevel(level) {
  state.level = level;
  biome = BIOMES[(level - 1) % BIOMES.length];
  rng = mulberry(seedBase * 1000 + level * 131);
  const cols = 11 + Math.min(9, level), rows = 8 + Math.min(6, level);
  maze = genMaze(cols, rows, rng);
  const start = { x: 1, y: 1 };
  const dist = bfsDist(maze, start.x, start.y);
  // exit = farthest reachable cell tile; key = far but not near exit; gate sits before exit
  let exitT = start, bestD = -1;
  for (let y = 1; y < maze.th; y += 2) for (let x = 1; x < maze.tw; x += 2) {
    const d = dist[y * maze.tw + x];
    if (d > bestD) { bestD = d; exitT = { x, y }; }
  }
  exit = exitT;
  const pathToExit = bfsPath(maze, start.x, start.y, exit.x, exit.y, null) || [];
  gate = pathToExit.length > 6 ? pathToExit[pathToExit.length - 4] : null;
  let keyT = start, bestK = -1;
  for (let y = 1; y < maze.th; y += 2) for (let x = 1; x < maze.tw; x += 2) {
    const d = dist[y * maze.tw + x];
    const de = Math.abs(x - exit.x) + Math.abs(y - exit.y);
    const scoreK = d + de * 1.5;
    if (d > 8 && de > 6 && scoreK > bestK) { bestK = scoreK; keyT = { x, y }; }
  }
  keyItem = { ...tileCenter(keyT.x, keyT.y), tx: keyT.x, ty: keyT.y, taken: false };
  // sunseeds scattered on floor tiles
  seeds = [];
  const floorTiles = [];
  for (let y = 0; y < maze.th; y++) for (let x = 0; x < maze.tw; x++)
    if (!maze.solid[y * maze.tw + x] && dist[y * maze.tw + x] > 3) floorTiles.push({ x, y });
  const seedCount = Math.min(42, 16 + level * 3);
  for (let i = 0; i < seedCount && floorTiles.length; i++) {
    const t = floorTiles.splice((rng() * floorTiles.length) | 0, 1)[0];
    seeds.push({ ...tileCenter(t.x, t.y), taken: false, phase: rng() * 6.28 });
  }
  state.seedsGot = 0; state.seedsTotal = seeds.length;
  state.hasKey = false; state.gateOpen = false;
  // portals: two far-apart floor tiles
  portals = [];
  if (level >= 2 && floorTiles.length > 10) {
    const a = floorTiles[(rng() * floorTiles.length) | 0];
    let b = a, bd = -1;
    for (const t of floorTiles) { const d = Math.abs(t.x - a.x) + Math.abs(t.y - a.y); if (d > bd) { bd = d; b = t; } }
    portals = [{ ...tileCenter(a.x, a.y), hue: '#b388ff' }, { ...tileCenter(b.x, b.y), hue: '#4dd0e1' }];
  }
  // sprinkler traps on corridor tiles
  sprinklers = [];
  const sprCount = Math.min(7, 2 + level);
  for (let i = 0; i < sprCount && floorTiles.length; i++) {
    const t = floorTiles.splice((rng() * floorTiles.length) | 0, 1)[0];
    sprinklers.push({ ...tileCenter(t.x, t.y), phase: rng() * 4, period: 3.6 + rng() * 1.4 });
  }
  // decorative props anchored on hedge tops / floor corners (deterministic per tile)
  props = [];
  const propRng = mulberry(seedBase * 77 + level * 17);
  for (let y = 0; y < maze.th; y++) for (let x = 0; x < maze.tw; x++) {
    const r = propRng();
    if (maze.solid[y * maze.tw + x]) {
      if (r < 0.055) props.push({ kind: 'tree', x: x * TILE + TILE / 2, y: y * TILE + TILE / 2, s: 0.55 + propRng() * 0.45, hue: propRng() });
      else if (r < 0.085) props.push({ kind: 'gear', x: x * TILE + TILE / 2, y: y * TILE + TILE / 2, s: 0.6 + propRng() * 0.6, hue: propRng() });
      else if (r < 0.105) props.push({ kind: 'lamp', x: x * TILE + TILE / 2, y: y * TILE + TILE / 2, s: 1, hue: propRng() });
    } else if (r < 0.045) {
      props.push({ kind: 'fountain', x: x * TILE + 14, y: y * TILE + 14, s: 0.55 + propRng() * 0.3, hue: propRng() });
    } else if (r < 0.10) {
      props.push({ kind: 'shroom', x: x * TILE + 12 + propRng() * 30, y: y * TILE + 12 + propRng() * 30, s: 0.5 + propRng() * 0.6, hue: propRng() });
    }
  }
  const sc = tileCenter(start.x, start.y);
  player = { x: sc.x, y: sc.y, r: 15, vx: 0, vy: 0, face: 1, walk: 0, invuln: 0, dashCd: 0, dashT: 0 };
  fox = { x: sc.x - 34, y: sc.y + 10, r: 12, walk: 0 };
  trail = [];
  // wardens: castes cycle chaser / ambusher / patroller
  wardens = [];
  const wCount = Math.min(6, 2 + Math.floor(level / 2));
  const far = floorTiles.filter(t => dist[t.y * maze.tw + t.x] > bestD * 0.45);
  for (let i = 0; i < wCount && far.length; i++) {
    const t = far.splice((rng() * far.length) | 0, 1)[0];
    const c = tileCenter(t.x, t.y);
    wardens.push({
      x: c.x, y: c.y, r: 15, caste: ['chaser', 'ambusher', 'patroller'][i % 3],
      path: [], repath: rng() * 0.5, walk: rng() * 6, stun: 0,
      home: { x: t.x, y: t.y }, patrolT: null,
      speed: 118 + level * 6 + (i % 3) * 10,
    });
  }
  explored = new Uint8Array(maze.tw * maze.th);
  particles = []; floaters = [];
  petals = Array.from({ length: 46 }, () => ({ x: rng() * W, y: rng() * H, s: 1.6 + rng() * 2.6, v: 12 + rng() * 26, ph: rng() * 6.28, hue: rng() }));
  butterflies = Array.from({ length: 14 }, () => ({ x: rng() * maze.tw * TILE, y: rng() * maze.th * TILE, ph: rng() * 6.28, hue: rng(), tx: 0, ty: 0 }));
  levelTime = 75 + level * 12 + cols * 2;
  state.time = levelTime; elapsed = 0;
  cam.x = clamp(player.x - W / 2, 0, Math.max(0, maze.tw * TILE - W));
  cam.y = clamp(player.y - H / 2, 0, Math.max(0, maze.th * TILE - H));
  state.message = `Level ${level} · ${biome.name} — find the brass key!`;
  state.msgTimer = 3.2;
  announce(state.message);
}
function announce(t) { statusEl.textContent = t; }
function newGame() {
  state.score = 0; state.lives = 3; state.totalTime = 0; state.combo = 0;
  startLevel(1);
  state.screen = 'play';
}

// ---------- input ----------
const keys = {};
let joy = null; // touch joystick {id, ox, oy, dx, dy}
addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  audio();
  if (state.screen === 'title' && (e.key === 'Enter' || e.key === ' ')) newGame();
  else if ((state.screen === 'over' || state.screen === 'win') && (e.key === 'Enter' || e.key === ' ')) newGame();
  else if (state.screen === 'clear' && (e.key === 'Enter' || e.key === ' ')) { startLevel(state.level + 1); state.screen = 'play'; }
  else if (e.key.toLowerCase() === 'p' || e.key === 'Escape') {
    if (state.screen === 'play') state.screen = 'pause';
    else if (state.screen === 'pause') state.screen = 'play';
  } else if (e.key.toLowerCase() === 'm') muted = !muted;
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('pointerdown', e => {
  audio();
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
  if (state.screen !== 'play') {
    if (state.screen === 'clear') { startLevel(state.level + 1); state.screen = 'play'; }
    else newGame();
    return;
  }
  joy = { id: e.pointerId, ox: x, oy: y, dx: 0, dy: 0 };
});
canvas.addEventListener('pointermove', e => {
  if (!joy || e.pointerId !== joy.id) return;
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
  joy.dx = clamp((x - joy.ox) / 55, -1, 1);
  joy.dy = clamp((y - joy.oy) / 55, -1, 1);
});
const endJoy = e => { if (joy && e.pointerId === joy.id) joy = null; };
canvas.addEventListener('pointerup', endJoy);
canvas.addEventListener('pointercancel', endJoy);

// ---------- bot (real-input autoplay for screenshots / demo) ----------
let botPath = [], botRepath = 0;
function botInput(dt) {
  botRepath -= dt;
  const ptx = Math.floor(player.x / TILE), pty = Math.floor(player.y / TILE);
  if (botRepath <= 0 || !botPath.length) {
    botRepath = 0.6;
    let target;
    if (!state.hasKey) target = { x: keyItem.tx, y: keyItem.ty };
    else target = exit;
    // detour to a nearby seed sometimes, like a real player would
    let bestSeed = null, bd = 7;
    for (const s of seeds) {
      if (s.taken) continue;
      const d = Math.hypot(s.x - player.x, s.y - player.y) / TILE;
      if (d < bd) { bd = d; bestSeed = s; }
    }
    if (bestSeed && rng() < 0.75) target = { x: Math.floor(bestSeed.x / TILE), y: Math.floor(bestSeed.y / TILE) };
    botPath = bfsPath(maze, ptx, pty, target.x, target.y, state.hasKey ? gate : null) || [];
  }
  while (botPath.length && Math.hypot(botPath[0].x * TILE + TILE / 2 - player.x, botPath[0].y * TILE + TILE / 2 - player.y) < 14) botPath.shift();
  if (!botPath.length) return { x: 0, y: 0, dash: false };
  const t = tileCenter(botPath[0].x, botPath[0].y);
  const dx = t.x - player.x, dy = t.y - player.y;
  const m = Math.hypot(dx, dy) || 1;
  // flee a warden that gets close, dash away
  let fx = 0, fy = 0, dash = false;
  for (const w of wardens) {
    const d = Math.hypot(w.x - player.x, w.y - player.y);
    if (d < 95) { fx += (player.x - w.x) / d; fy += (player.y - w.y) / d; if (d < 62) dash = true; }
  }
  return { x: dx / m + fx * 0.9, y: dy / m + fy * 0.9, dash };
}

// ---------- update ----------
function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, v = (0.3 + Math.random() * 0.7) * speed;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0.5 + Math.random() * 0.6, t: 0, color, s: 2 + Math.random() * 4 });
  }
}
function floater(x, y, text, color) { floaters.push({ x, y, text, color, t: 0 }); }

function update(dt) {
  music(dt);
  for (const p of petals) {
    p.y += p.v * dt; p.x += Math.sin(performance.now() / 900 + p.ph) * 22 * dt;
    if (p.y > H + 12) { p.y = -12; p.x = Math.random() * W; }
  }
  if (state.screen !== 'play') return;
  elapsed += dt; state.totalTime += dt;
  state.time -= dt;
  state.msgTimer = Math.max(0, state.msgTimer - dt);
  state.comboTimer -= dt;
  if (state.comboTimer <= 0) state.combo = 0;
  state.shake = Math.max(0, state.shake - dt * 26);
  state.flash = Math.max(0, state.flash - dt * 2.2);
  if (state.time <= 0) { loseLife('The garden clock ran out!'); return; }

  // input vector
  let ix = 0, iy = 0, dash = false;
  if (BOT) { const b = botInput(dt); ix = b.x; iy = b.y; dash = b.dash; }
  else {
    if (keys['arrowleft'] || keys['a']) ix -= 1;
    if (keys['arrowright'] || keys['d']) ix += 1;
    if (keys['arrowup'] || keys['w']) iy -= 1;
    if (keys['arrowdown'] || keys['s']) iy += 1;
    if (joy) { ix += joy.dx; iy += joy.dy; }
    dash = !!(keys['shift'] || keys[' ']);
  }
  const im = Math.hypot(ix, iy);
  if (im > 1) { ix /= im; iy /= im; }
  player.dashCd = Math.max(0, player.dashCd - dt);
  player.dashT = Math.max(0, player.dashT - dt);
  if (dash && player.dashCd <= 0 && im > 0.1) {
    player.dashT = 0.22; player.dashCd = 1.6;
    burst(player.x, player.y, '#bfe8ff', 10, 90);
    tone(700, 0.16, 'sine', 0.06, 1200);
  }
  const speed = player.dashT > 0 ? 430 : 238;
  player.vx = ix * speed; player.vy = iy * speed;
  if (ix !== 0) player.face = ix > 0 ? 1 : -1;
  if (im > 0.1) player.walk += dt * (player.dashT > 0 ? 20 : 13);
  moveEntity(player, player.vx, player.vy, dt);
  player.invuln = Math.max(0, player.invuln - dt);
  trail.unshift({ x: player.x, y: player.y });
  if (trail.length > 90) trail.pop();
  // fox follows the trail
  const follow = trail[Math.min(34, trail.length - 1)] || player;
  const fdx = follow.x - fox.x, fdy = follow.y - fox.y;
  const fd = Math.hypot(fdx, fdy);
  if (fd > 6) { fox.x += fdx / fd * Math.min(fd, 265 * dt); fox.y += fdy / fd * Math.min(fd, 265 * dt); fox.walk += dt * 15; }

  // explored fog
  const ptx = Math.floor(player.x / TILE), pty = Math.floor(player.y / TILE);
  for (let y = pty - 3; y <= pty + 3; y++) for (let x = ptx - 3; x <= ptx + 3; x++)
    if (x >= 0 && y >= 0 && x < maze.tw && y < maze.th && (x - ptx) ** 2 + (y - pty) ** 2 <= 11)
      explored[y * maze.tw + x] = 1;

  // seeds
  for (const s of seeds) {
    if (s.taken) continue;
    if (dist2(s.x, s.y, player.x, player.y) < 30 ** 2) {
      s.taken = true; state.seedsGot++;
      state.combo++; state.comboTimer = 3.5;
      const pts = 25 * Math.min(8, 1 + Math.floor(state.combo / 4));
      state.score += pts;
      floater(s.x, s.y - 18, `+${pts}`, '#b8860b');
      burst(s.x, s.y, '#ffd166', 9, 110);
      sfx.seed();
    }
  }
  // key
  if (!keyItem.taken && dist2(keyItem.x, keyItem.y, player.x, player.y) < 34 ** 2) {
    keyItem.taken = true; state.hasKey = true; state.score += 300;
    floater(keyItem.x, keyItem.y - 24, 'BRASS KEY! +300', '#8a5a00');
    burst(keyItem.x, keyItem.y, '#ffcf4d', 26, 170);
    state.message = 'Key in hand — open the blossom gate by the exit!';
    state.msgTimer = 3; announce(state.message); sfx.key();
  }
  // gate
  if (gate && !state.gateOpen && state.hasKey) {
    const gc = tileCenter(gate.x, gate.y);
    if (dist2(gc.x, gc.y, player.x, player.y) < (TILE * 1.15) ** 2) {
      state.gateOpen = true; state.score += 200;
      burst(gc.x, gc.y, biome.accent, 34, 200);
      floater(gc.x, gc.y - 26, 'GATE OPEN! +200', '#1d7a4a');
      sfx.gate();
    }
  }
  // exit
  const ec = tileCenter(exit.x, exit.y);
  if (state.gateOpen && dist2(ec.x, ec.y, player.x, player.y) < 32 ** 2) { levelClear(); return; }
  // portals
  if (portals.length === 2 && !player.portalCd) {
    for (let i = 0; i < 2; i++) {
      if (dist2(portals[i].x, portals[i].y, player.x, player.y) < 26 ** 2) {
        const o = portals[1 - i];
        burst(player.x, player.y, portals[i].hue, 20, 150);
        player.x = o.x; player.y = o.y; player.portalCd = 1.2;
        burst(player.x, player.y, o.hue, 20, 150);
        sfx.portal();
        break;
      }
    }
  }
  player.portalCd = Math.max(0, (player.portalCd || 0) - dt);
  // sprinklers: periodic spray slows + costs time if caught
  for (const sp of sprinklers) {
    const cyc = (elapsed + sp.phase) % sp.period;
    sp.active = cyc < 1.1;
    sp.warn = cyc > sp.period - 0.7;
    if (sp.active && dist2(sp.x, sp.y, player.x, player.y) < 44 ** 2 && player.invuln <= 0) {
      state.time = Math.max(1, state.time - 2.5);
      player.invuln = 1.1; state.flash = 0.5;
      floater(player.x, player.y - 30, 'SOAKED! -2.5s', '#1976d2');
      burst(player.x, player.y, '#7fd4ff', 16, 140);
      sfx.splash();
    }
  }
  // wardens
  for (const w of wardens) {
    w.walk += dt * 11;
    if (w.stun > 0) { w.stun -= dt; continue; }
    w.repath -= dt;
    const wtx = Math.floor(w.x / TILE), wty = Math.floor(w.y / TILE);
    if (w.repath <= 0) {
      w.repath = 0.45;
      let target = { x: ptx, y: pty };
      if (w.caste === 'ambusher') {
        target = {
          x: clamp(ptx + Math.round(player.vx / 90), 1, maze.tw - 2),
          y: clamp(pty + Math.round(player.vy / 90), 1, maze.th - 2),
        };
        if (maze.solid[target.y * maze.tw + target.x]) target = { x: ptx, y: pty };
      } else if (w.caste === 'patroller') {
        const dP = Math.hypot(w.x - player.x, w.y - player.y);
        if (dP > TILE * 5.5) {
          if (!w.patrolT || (wtx === w.patrolT.x && wty === w.patrolT.y)) {
            const opts = [];
            for (let y = 1; y < maze.th; y += 2) for (let x = 1; x < maze.tw; x += 2)
              if (!maze.solid[y * maze.tw + x]) opts.push({ x, y });
            w.patrolT = opts[(Math.random() * opts.length) | 0];
          }
          target = w.patrolT;
        }
      }
      w.path = bfsPath(maze, wtx, wty, target.x, target.y, state.gateOpen ? gate : null) || [];
    }
    while (w.path.length && Math.hypot(w.path[0].x * TILE + TILE / 2 - w.x, w.path[0].y * TILE + TILE / 2 - w.y) < 12) w.path.shift();
    if (w.path.length) {
      const t = tileCenter(w.path[0].x, w.path[0].y);
      const dx = t.x - w.x, dy = t.y - w.y, m = Math.hypot(dx, dy) || 1;
      moveEntity(w, dx / m * w.speed, dy / m * w.speed, dt);
    }
    // catch
    if (player.invuln <= 0 && dist2(w.x, w.y, player.x, player.y) < 34 ** 2) {
      if (player.dashT > 0) {
        w.stun = 2.6; state.score += 150;
        floater(w.x, w.y - 30, 'WARDEN STUNNED! +150', '#6a1b9a');
        burst(w.x, w.y, '#ce93d8', 22, 170);
        tone(500, 0.25, 'square', 0.07, 900);
      } else {
        loseLife('A gnome warden caught you!');
        return;
      }
    }
  }
  // butterflies wander
  for (const b of butterflies) {
    b.ph += dt * 3;
    if (!b.tx || Math.hypot(b.tx - b.x, b.ty - b.y) < 30) {
      b.tx = clamp(b.x + (Math.random() - 0.5) * 700, 40, maze.tw * TILE - 40);
      b.ty = clamp(b.y + (Math.random() - 0.5) * 700, 40, maze.th * TILE - 40);
    }
    b.x += (b.tx - b.x) * dt * 0.25 + Math.sin(b.ph * 2.1) * 26 * dt;
    b.y += (b.ty - b.y) * dt * 0.25 + Math.cos(b.ph * 1.7) * 22 * dt;
  }
  // particles + floaters
  for (const p of particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
  particles = particles.filter(p => p.t < p.life);
  for (const f of floaters) { f.t += dt; f.y -= 42 * dt; }
  floaters = floaters.filter(f => f.t < 1.25);
  // camera: smooth follow, clamped (camera-controls skill: smooth pos + look separately)
  const lookX = player.x + player.vx * 0.32, lookY = player.y + player.vy * 0.32;
  const tx = clamp(lookX - W / 2, 0, Math.max(0, maze.tw * TILE - W));
  const ty = clamp(lookY - H / 2, 0, Math.max(0, maze.th * TILE - H));
  cam.x = lerp(cam.x, tx, 1 - Math.pow(0.0015, dt));
  cam.y = lerp(cam.y, ty, 1 - Math.pow(0.0015, dt));
}
function loseLife(why) {
  state.lives--; state.shake = 14; state.flash = 1; sfx.hurt();
  burst(player.x, player.y, '#ff5d73', 30, 210);
  if (state.lives <= 0) {
    state.screen = 'over';
    if (state.score > state.best) { state.best = state.score; localStorage.setItem('canopy-best', String(state.best)); }
    sfx.lose(); announce(`Game over. Score ${state.score}.`);
  } else {
    const keepScore = state.score;
    startLevel(state.level);
    state.score = keepScore;
    player.invuln = 2;
    state.message = `${why} ${state.lives} ${state.lives === 1 ? 'life' : 'lives'} left!`;
    state.msgTimer = 3; announce(state.message);
  }
}
function levelClear() {
  const timeBonus = Math.round(state.time) * 10;
  const seedBonus = state.seedsGot === state.seedsTotal ? 500 : 0;
  state.score += 500 + timeBonus + seedBonus;
  state.clearInfo = { timeBonus, seedBonus, seeds: state.seedsGot, total: state.seedsTotal, timeLeft: Math.ceil(state.time) };
  burst(player.x, player.y, '#ffd166', 60, 260);
  sfx.win();
  if (state.level >= 12) {
    state.screen = 'win';
    if (state.score > state.best) { state.best = state.score; localStorage.setItem('canopy-best', String(state.best)); }
    announce(`You conquered all 12 gardens! Score ${state.score}.`);
  } else {
    state.screen = 'clear';
    announce(`Level ${state.level} clear! Score ${state.score}.`);
  }
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function hash2(x, y) { let h = (x * 374761393 + y * 668265263) ^ seedBase * 97; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967296; }
function drawChar(img, x, y, size, bob, flip, ring) {
  ctx.save();
  ctx.translate(x, y + bob);
  // shadow
  ctx.fillStyle = 'rgba(20,50,30,0.30)';
  ctx.beginPath(); ctx.ellipse(0, size * 0.46, size * 0.34, size * 0.12, 0, 0, 6.29); ctx.fill();
  if (ring) {
    ctx.strokeStyle = ring; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(0, 0, size * 0.54, 0, 6.29); ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(0, 0, size * 0.5, 0, 6.29); ctx.clip();
  if (img && img.complete && img.naturalWidth) {
    ctx.scale(flip, 1);
    // crop the head/upper body: source is portrait for gardener/warden, square for fox
    const sw = img.naturalWidth, sh = img.naturalHeight;
    const cropH = Math.min(sh, sw * 1.15);
    ctx.drawImage(img, 0, 0, sw, cropH, -size / 2, -size / 2, size, size * cropH / sw);
  } else {
    ctx.fillStyle = '#ffd166'; ctx.fillRect(-size / 2, -size / 2, size, size);
  }
  ctx.restore();
}
function drawWorld() {
  const shX = state.shake ? (Math.random() - 0.5) * state.shake : 0;
  const shY = state.shake ? (Math.random() - 0.5) * state.shake : 0;
  // sky backdrop beyond the garden island
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, biome.sky[0]); grad.addColorStop(1, biome.sky[1]);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  // drifting clouds (parallax)
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 9; i++) {
    const cx = ((i * 317 + performance.now() / 90) % (W + 360)) - 180;
    const cy = 36 + (i * 83) % 620;
    for (const [ox, oy, r] of [[0, 0, 44], [38, 6, 32], [-40, 8, 30], [8, -14, 30]]) {
      ctx.beginPath(); ctx.ellipse(cx + ox, cy + oy, r * 1.5, r * 0.62, 0, 0, 6.29); ctx.fill();
    }
  }
  ctx.save();
  ctx.translate(-Math.round(cam.x) + shX, -Math.round(cam.y) + shY);
  const x0 = Math.max(0, Math.floor(cam.x / TILE) - 1), x1 = Math.min(maze.tw - 1, Math.ceil((cam.x + W) / TILE) + 1);
  const y0 = Math.max(0, Math.floor(cam.y / TILE) - 1), y1 = Math.min(maze.th - 1, Math.ceil((cam.y + H) / TILE) + 1);
  // island base + rim
  ctx.fillStyle = '#8a6b48';
  rr(-26, -14, maze.tw * TILE + 52, maze.th * TILE + 64, 34); ctx.fill();
  ctx.fillStyle = '#a37f56';
  rr(-18, -18, maze.tw * TILE + 36, maze.th * TILE + 40, 28); ctx.fill();
  // floor tiles: stone path with checker + speckles + grass tufts
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (maze.solid[y * maze.tw + x]) continue;
    ctx.fillStyle = (x + y) % 2 ? biome.floor : biome.floorAlt;
    ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    const h1 = hash2(x, y), h2 = hash2(y, x + 40);
    ctx.fillStyle = 'rgba(120,95,60,0.20)';
    ctx.beginPath(); ctx.ellipse(x * TILE + 12 + h1 * 32, y * TILE + 12 + h2 * 32, 7, 4, h1 * 3, 0, 6.29); ctx.fill();
    if (h2 > 0.55) { // grass tuft
      ctx.strokeStyle = biome.hedgeLite; ctx.lineWidth = 2;
      const gx = x * TILE + 8 + h1 * 40, gy = y * TILE + TILE - 7;
      for (let b = -1; b <= 1; b++) { ctx.beginPath(); ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + b * 4, gy - 8, gx + b * 7, gy - 13); ctx.stroke(); }
    }
    if (h1 > 0.86) { // tiny floor flower
      ctx.fillStyle = biome.flower[(h2 * 4) | 0];
      const fx = x * TILE + 10 + h2 * 36, fy = y * TILE + 10 + h1 * 36;
      for (let p = 0; p < 5; p++) { ctx.beginPath(); ctx.arc(fx + Math.cos(p * 1.257) * 3.4, fy + Math.sin(p * 1.257) * 3.4, 2.6, 0, 6.29); ctx.fill(); }
      ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(fx, fy, 2.2, 0, 6.29); ctx.fill();
    }
  }
  // exit blossom arch (under hedges layer so arch posts read over floor)
  drawExit();
  // portals
  for (const p of portals) drawPortal(p);
  // sprinklers
  for (const sp of sprinklers) drawSprinkler(sp);
  // seeds
  const now = performance.now() / 1000;
  for (const s of seeds) {
    if (s.taken) continue;
    const bob = Math.sin(now * 3.4 + s.phase) * 3.5;
    ctx.save(); ctx.translate(s.x, s.y + bob);
    ctx.fillStyle = 'rgba(255,190,40,0.35)';
    ctx.beginPath(); ctx.arc(0, 0, 13 + Math.sin(now * 4 + s.phase) * 2.5, 0, 6.29); ctx.fill();
    ctx.rotate(now * 1.6 + s.phase);
    ctx.fillStyle = '#ffbe28';
    for (let p = 0; p < 8; p++) { ctx.rotate(0.785); ctx.beginPath(); ctx.ellipse(0, -8.5, 3.2, 6, 0, 0, 6.29); ctx.fill(); }
    ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(0, 0, 5.4, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#e08a00'; ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, 6.29); ctx.fill();
    ctx.restore();
  }
  // key
  if (!keyItem.taken) {
    const bob = Math.sin(now * 2.6) * 4;
    ctx.save(); ctx.translate(keyItem.x, keyItem.y + bob);
    ctx.fillStyle = 'rgba(255,207,77,0.4)';
    ctx.beginPath(); ctx.arc(0, 0, 24 + Math.sin(now * 3.6) * 4, 0, 6.29); ctx.fill();
    ctx.rotate(-0.6 + Math.sin(now * 2) * 0.14);
    ctx.strokeStyle = '#c98a12'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-9, 0, 9, 0, 6.29); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(24, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(17, 0); ctx.lineTo(17, 9); ctx.moveTo(24, 0); ctx.lineTo(24, 11); ctx.stroke();
    ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(-9, 0, 9, 3.4, 5.6); ctx.stroke();
    ctx.restore();
    label(keyItem.x, keyItem.y - 36 + bob, 'BRASS KEY', '#8a5a00');
  }
  // hedges: layered leafy blocks with flowers — the dense living walls
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!maze.solid[y * maze.tw + x]) continue;
    drawHedge(x, y);
  }
  // gate (drawn over hedge layer: it blocks a corridor tile)
  if (gate && !state.gateOpen) drawGate();
  // props sorted by y for depth
  const sortedProps = props.filter(p => p.x > cam.x - 90 && p.x < cam.x + W + 90 && p.y > cam.y - 90 && p.y < cam.y + H + 90)
    .sort((a, b) => a.y - b.y);
  for (const p of sortedProps) drawProp(p, now);
  // butterflies
  for (const b of butterflies) {
    if (b.x < cam.x - 40 || b.x > cam.x + W + 40 || b.y < cam.y - 40 || b.y > cam.y + H + 40) continue;
    const flap = Math.abs(Math.sin(b.ph * 6)) * 0.85 + 0.15;
    ctx.save(); ctx.translate(b.x, b.y + Math.sin(b.ph * 2.4) * 5);
    ctx.fillStyle = biome.flower[(b.hue * 4) | 0];
    for (const s of [-1, 1]) {
      ctx.save(); ctx.scale(s * flap, 1);
      ctx.beginPath(); ctx.ellipse(7, -3, 8, 5.4, -0.5, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.ellipse(6, 4, 6.4, 4.4, 0.5, 0, 6.29); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#4a3728'; ctx.beginPath(); ctx.ellipse(0, 0, 2.2, 6, 0, 0, 6.29); ctx.fill();
    ctx.restore();
  }
  // fox + player + wardens (y-sorted-ish: fox, wardens, player on top)
  drawChar(art.fox, fox.x, fox.y, 52, Math.abs(Math.sin(fox.walk)) * -4, player.face, null);
  for (const w of wardens) {
    const ring = w.caste === 'chaser' ? '#e53935' : w.caste === 'ambusher' ? '#8e24aa' : '#fb8c00';
    drawChar(art.warden, w.x, w.y, 60, Math.abs(Math.sin(w.walk)) * -4.5, w.x < player.x ? 1 : -1, ring);
    if (w.stun > 0) label(w.x, w.y - 42, '✦ ✦ ✦', '#6a1b9a');
    else if (Math.hypot(w.x - player.x, w.y - player.y) < TILE * 4.4) label(w.x, w.y - 42, '!', '#c62828');
  }
  const blink = player.invuln > 0 && Math.floor(now * 14) % 2 === 0;
  if (!blink) drawChar(art.gardener, player.x, player.y, 64, Math.abs(Math.sin(player.walk)) * -5, player.face, '#ffd166');
  if (state.hasKey) label(player.x + 20, player.y - 34, '🗝', '#8a5a00');
  // particles + floaters
  for (const p of particles) {
    ctx.globalAlpha = 1 - p.t / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = 1 - f.t / 1.25;
    ctx.font = '800 19px system-ui, sans-serif';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,252,240,0.9)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // falling petals (screen space)
  for (const p of petals) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ph + now * 0.9);
    ctx.fillStyle = biome.flower[(p.hue * 4) | 0] + 'cc';
    ctx.beginPath(); ctx.ellipse(0, 0, p.s * 1.5, p.s * 0.8, 0, 0, 6.29); ctx.fill();
    ctx.restore();
  }
  if (state.flash > 0) { ctx.fillStyle = `rgba(229,57,53,${state.flash * 0.28})`; ctx.fillRect(0, 0, W, H); }
}
function label(x, y, text, color) {
  ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,252,240,0.92)';
  ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
}
function drawHedge(x, y) {
  const px = x * TILE, py = y * TILE;
  const h = hash2(x * 3 + 1, y * 5 + 2);
  // base shadow + body
  ctx.fillStyle = biome.hedgeDark;
  rr(px + 1, py + 7, TILE - 2, TILE - 4, 13); ctx.fill();
  ctx.fillStyle = biome.hedge;
  rr(px + 1, py + 1, TILE - 2, TILE - 8, 13); ctx.fill();
  // leafy bumps
  for (let i = 0; i < 6; i++) {
    const hh = hash2(x * 11 + i * 7, y * 13 + i * 3);
    const bx = px + 9 + hh * (TILE - 18);
    const by = py + 8 + hash2(i * 17 + x, i * 19 + y) * (TILE - 24);
    ctx.fillStyle = i % 2 ? biome.hedgeLite : biome.hedge;
    ctx.beginPath(); ctx.arc(bx, by, 8.5 + hh * 5, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath(); ctx.ellipse(px + TILE / 2, py + 11, TILE * 0.34, 6.5, 0, 0, 6.29); ctx.fill();
  // flowers on the hedge
  const n = h > 0.72 ? 3 : h > 0.4 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const hh = hash2(x * 23 + i * 29, y * 31 + i * 7);
    const fx = px + 10 + hh * (TILE - 20), fy = py + 9 + hash2(i * 37 + y, i * 41 + x) * (TILE - 26);
    ctx.fillStyle = biome.flower[(hh * 4) | 0];
    for (let p = 0; p < 5; p++) { ctx.beginPath(); ctx.arc(fx + Math.cos(p * 1.257) * 3.6, fy + Math.sin(p * 1.257) * 3.6, 3, 0, 6.29); ctx.fill(); }
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(fx, fy, 2.4, 0, 6.29); ctx.fill();
  }
}
function drawProp(p, now) {
  ctx.save(); ctx.translate(p.x, p.y);
  if (p.kind === 'tree') {
    ctx.fillStyle = 'rgba(20,50,30,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 16 * p.s, 26 * p.s, 9 * p.s, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#7a5230'; ctx.fillRect(-4 * p.s, -6 * p.s, 8 * p.s, 24 * p.s);
    const cols = [biome.accent, biome.flower[0], biome.hedgeLite];
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + p.hue * 6, r = (i === 0 ? 0 : 17) * p.s;
      ctx.fillStyle = cols[i % 3];
      ctx.beginPath(); ctx.arc(Math.cos(a) * r, -22 * p.s + Math.sin(a) * r * 0.7, (19 - (i % 3) * 3) * p.s, 0, 6.29); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc((hash2(i, p.hue * 99) - 0.5) * 44 * p.s, -30 * p.s + hash2(p.hue * 77, i) * 26 * p.s, 3.4 * p.s, 0, 6.29); ctx.fill(); }
  } else if (p.kind === 'gear') {
    ctx.rotate(now * 0.5 * (p.hue > 0.5 ? 1 : -1) + p.hue * 6);
    ctx.fillStyle = '#c9973f';
    for (let i = 0; i < 8; i++) { ctx.rotate(0.785); ctx.fillRect(-4 * p.s, -21 * p.s, 8 * p.s, 11 * p.s); }
    ctx.beginPath(); ctx.arc(0, 0, 15 * p.s, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#8a6420'; ctx.beginPath(); ctx.arc(0, 0, 6.5 * p.s, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#ffe1a0'; ctx.beginPath(); ctx.arc(0, 0, 3 * p.s, 0, 6.29); ctx.fill();
  } else if (p.kind === 'lamp') {
    ctx.fillStyle = '#5d4a33'; ctx.fillRect(-2.4, -16, 4.8, 30);
    const glow = ctx.createRadialGradient(0, -22, 2, 0, -22, 34);
    glow.addColorStop(0, 'rgba(255,220,130,0.85)'); glow.addColorStop(1, 'rgba(255,220,130,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, -22, 34, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#ffdf8e'; rr(-8, -32, 16, 19, 5); ctx.fill();
    ctx.strokeStyle = '#8a6420'; ctx.lineWidth = 2.4; rr(-8, -32, 16, 19, 5); ctx.stroke();
    ctx.fillStyle = '#8a6420'; ctx.beginPath(); ctx.moveTo(-11, -32); ctx.lineTo(0, -41); ctx.lineTo(11, -32); ctx.closePath(); ctx.fill();
  } else if (p.kind === 'fountain') {
    ctx.fillStyle = '#b8c9c2'; ctx.beginPath(); ctx.ellipse(0, 6 * p.s, 21 * p.s, 10 * p.s, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#7fd4e8'; ctx.beginPath(); ctx.ellipse(0, 4 * p.s, 17 * p.s, 8 * p.s, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#9db3aa'; ctx.fillRect(-2.6 * p.s, -13 * p.s, 5.2 * p.s, 17 * p.s);
    ctx.strokeStyle = 'rgba(140,220,245,0.9)'; ctx.lineWidth = 2.2;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(0, -14 * p.s);
      ctx.quadraticCurveTo(i * 8 * p.s, -22 * p.s - Math.sin(now * 5 + i) * 2, i * 13 * p.s, 2 * p.s);
      ctx.stroke();
    }
  } else if (p.kind === 'shroom') {
    ctx.fillStyle = '#fff4e0'; ctx.fillRect(-3.4 * p.s, -2 * p.s, 6.8 * p.s, 11 * p.s);
    ctx.fillStyle = p.hue > 0.5 ? '#e5484d' : '#fb8c00';
    ctx.beginPath(); ctx.arc(0, -2 * p.s, 11 * p.s, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    for (const [ox, oy] of [[-5, -8], [3, -11], [6, -5]]) { ctx.beginPath(); ctx.arc(ox * p.s, oy * p.s, 2.2 * p.s, 0, 6.29); ctx.fill(); }
  }
  ctx.restore();
}
function drawExit() {
  const c = tileCenter(exit.x, exit.y);
  const now = performance.now() / 1000;
  ctx.save(); ctx.translate(c.x, c.y);
  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 62);
  glow.addColorStop(0, state.gateOpen ? 'rgba(255,215,110,0.85)' : 'rgba(200,200,200,0.35)');
  glow.addColorStop(1, 'rgba(255,215,110,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 62, 0, 6.29); ctx.fill();
  // stone steps + arch posts
  ctx.fillStyle = '#c9b18c';
  ctx.beginPath(); ctx.ellipse(0, 20, 30, 10, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#e6d3ab';
  ctx.beginPath(); ctx.ellipse(0, 15, 24, 8, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#8a6b48';
  ctx.fillRect(-27, -34, 8, 52); ctx.fillRect(19, -34, 8, 52);
  ctx.strokeStyle = biome.hedge; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, -30, 26, Math.PI, 0); ctx.stroke();
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + i * Math.PI / 8;
    const fx = Math.cos(a) * 26, fy = -30 + Math.sin(a) * 26;
    ctx.fillStyle = biome.flower[i % 4];
    for (let p = 0; p < 5; p++) { ctx.beginPath(); ctx.arc(fx + Math.cos(p * 1.257 + now) * 3.6, fy + Math.sin(p * 1.257 + now) * 3.6, 3.2, 0, 6.29); ctx.fill(); }
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(fx, fy, 2.5, 0, 6.29); ctx.fill();
  }
  // glowing doorway
  ctx.fillStyle = state.gateOpen ? 'rgba(255,236,170,0.95)' : 'rgba(160,170,165,0.75)';
  rr(-17, -30, 34, 48, 16); ctx.fill();
  if (state.gateOpen) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) {
      const sx = Math.sin(now * 2.2 + i * 2.4) * 11, sy = -22 + ((now * 26 + i * 13) % 38);
      ctx.beginPath(); ctx.arc(sx, sy, 2.4, 0, 6.29); ctx.fill();
    }
  }
  ctx.restore();
  label(c.x, c.y - 72, state.gateOpen ? 'EXIT — GO!' : 'EXIT (locked gate ahead)', state.gateOpen ? '#1d7a4a' : '#5d6d63');
}
function drawGate() {
  const c = tileCenter(gate.x, gate.y);
  ctx.save(); ctx.translate(c.x, c.y);
  ctx.fillStyle = '#6d4c2f';
  ctx.fillRect(-TILE / 2, -TILE / 2, TILE, TILE);
  ctx.fillStyle = '#8a6238';
  for (let i = 0; i < 4; i++) ctx.fillRect(-TILE / 2 + 3 + i * 13.5, -TILE / 2 + 3, 10.5, TILE - 6);
  ctx.fillStyle = '#5d3f24';
  ctx.fillRect(-TILE / 2, -8, TILE, 7); ctx.fillRect(-TILE / 2, 12, TILE, 7);
  // blossom vines
  for (let i = 0; i < 8; i++) {
    const fx = -22 + hash2(i, gate.x) * 44, fy = -24 + hash2(gate.y, i) * 48;
    ctx.fillStyle = biome.flower[i % 4];
    for (let p = 0; p < 5; p++) { ctx.beginPath(); ctx.arc(fx + Math.cos(p * 1.257) * 3.4, fy + Math.sin(p * 1.257) * 3.4, 2.9, 0, 6.29); ctx.fill(); }
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(fx, fy, 2.2, 0, 6.29); ctx.fill();
  }
  // padlock
  ctx.strokeStyle = '#c98a12'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, -4, 9, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#e6a817'; rr(-12, -5, 24, 21, 5); ctx.fill();
  ctx.fillStyle = '#7a5200'; ctx.beginPath(); ctx.arc(0, 4, 4, 0, 6.29); ctx.fill();
  ctx.fillRect(-2, 4, 4, 8);
  ctx.restore();
  label(c.x, c.y - TILE / 2 - 10, state.hasKey ? 'OPEN IT!' : 'LOCKED GATE', '#7a4a12');
}
function drawPortal(p) {
  const now = performance.now() / 1000;
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.strokeStyle = p.hue; ctx.lineWidth = 4;
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = 0.85 - i * 0.24;
    ctx.beginPath();
    ctx.ellipse(0, 0, 17 - i * 4.5, 23 - i * 5.5, Math.sin(now * 2.4 + i) * 0.22, 0, 6.29);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = p.hue;
  for (let i = 0; i < 6; i++) {
    const a = now * 3 + i * 1.047;
    ctx.beginPath(); ctx.arc(Math.cos(a) * 19, Math.sin(a) * 25, 2.6, 0, 6.29); ctx.fill();
  }
  ctx.restore();
}
function drawSprinkler(sp) {
  ctx.save(); ctx.translate(sp.x, sp.y);
  ctx.fillStyle = '#7d8a91'; ctx.beginPath(); ctx.arc(0, 0, 9, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#546e7a'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#b0bec5'; ctx.beginPath(); ctx.arc(0, -3, 3.4, 0, 6.29); ctx.fill();
  if (sp.warn && !sp.active) {
    ctx.strokeStyle = 'rgba(25,118,210,0.65)'; ctx.lineWidth = 2.4; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.arc(0, 0, 44, 0, 6.29); ctx.stroke(); ctx.setLineDash([]);
  }
  if (sp.active) {
    const now = performance.now() / 1000;
    ctx.strokeStyle = 'rgba(110,200,250,0.85)'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const a = i * 0.628 + now * 2.6;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
      ctx.quadraticCurveTo(Math.cos(a) * 30, Math.sin(a) * 30 - 13, Math.cos(a) * 45, Math.sin(a) * 45);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(150,220,255,0.30)';
    ctx.beginPath(); ctx.arc(0, 0, 45, 0, 6.29); ctx.fill();
  }
  ctx.restore();
}

// ---------- HUD ----------
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(255,252,240,0.92)';
  rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(122,82,48,0.55)'; ctx.lineWidth = 2; rr(x, y, w, h, 14); ctx.stroke();
}
function drawHUD() {
  // top bar
  panel(14, 12, 618, 64);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#274d33'; ctx.font = '800 21px system-ui, sans-serif';
  ctx.fillText(`🌿 Lv ${state.level}/12 · ${biome.name}`, 30, 40);
  ctx.font = '700 17px system-ui, sans-serif'; ctx.fillStyle = '#5d4a33';
  const hearts = '❤️'.repeat(Math.max(0, state.lives)) + '🤍'.repeat(Math.max(0, 3 - state.lives));
  ctx.fillText(`${hearts}   ⭐ ${state.score.toLocaleString()}   🌻 ${state.seedsGot}/${state.seedsTotal}   ${state.hasKey ? '🗝️ KEY!' : '🗝️ find the key'}`, 30, 65);
  // timer
  panel(W - 252, 12, 238, 64);
  const t = Math.max(0, Math.ceil(state.time));
  ctx.fillStyle = t <= 15 ? '#c62828' : '#274d33';
  ctx.font = '800 30px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`⏰ ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, W - 133, 46);
  const frac = clamp(state.time / levelTime, 0, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; rr(W - 232, 56, 198, 9, 4.5); ctx.fill();
  ctx.fillStyle = t <= 15 ? '#e53935' : '#43a047'; rr(W - 232, 56, 198 * frac, 9, 4.5); ctx.fill();
  // combo + dash
  if (state.combo >= 3) {
    ctx.fillStyle = '#e65100'; ctx.font = '800 21px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`🔥 COMBO ×${state.combo}`, 18, 108);
  }
  panel(14, H - 52, 238, 40);
  ctx.fillStyle = '#5d4a33'; ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(player.dashCd <= 0 ? '⚡ SHIFT dash ready' : `⚡ dash ${player.dashCd.toFixed(1)}s`, 28, H - 26);
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; rr(150, H - 38, 88, 8, 4); ctx.fill();
  ctx.fillStyle = '#29b6f6'; rr(150, H - 38, 88 * (1 - player.dashCd / 1.6), 8, 4); ctx.fill();
  // objective banner
  if (state.msgTimer > 0) {
    ctx.globalAlpha = Math.min(1, state.msgTimer);
    ctx.font = '800 24px system-ui, sans-serif';
    const tw = ctx.measureText(state.message).width + 44;
    panel(W / 2 - tw / 2, 88, tw, 46);
    ctx.fillStyle = '#274d33'; ctx.textAlign = 'center';
    ctx.fillText(state.message, W / 2, 119);
    ctx.globalAlpha = 1;
  }
  drawMinimap();
  // touch joystick
  if (joy) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(joy.ox, joy.oy, 52, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(46,125,70,0.8)';
    ctx.beginPath(); ctx.arc(joy.ox + joy.dx * 38, joy.oy + joy.dy * 38, 24, 0, 6.29); ctx.fill();
  }
}
function drawMinimap() {
  const mw = 196, mh = Math.round(mw * maze.th / maze.tw);
  const mx = W - mw - 14, my = H - mh - 14;
  panel(mx - 8, my - 30, mw + 16, mh + 40);
  ctx.fillStyle = '#274d33'; ctx.font = '800 14px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('🗺️ Garden map', mx, my - 11);
  const sx = mw / maze.tw, sy = mh / maze.th;
  for (let y = 0; y < maze.th; y++) for (let x = 0; x < maze.tw; x++) {
    if (!explored[y * maze.tw + x]) { ctx.fillStyle = 'rgba(90,110,95,0.35)'; }
    else ctx.fillStyle = maze.solid[y * maze.tw + x] ? biome.hedge : biome.floor;
    ctx.fillRect(mx + x * sx, my + y * sy, sx + 0.6, sy + 0.6);
  }
  const dot = (tx, ty, color, r) => {
    ctx.fillStyle = color; ctx.beginPath();
    ctx.arc(mx + (tx + 0.5) * sx, my + (ty + 0.5) * sy, r, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4; ctx.stroke();
  };
  if (explored[exit.y * maze.tw + exit.x] || state.hasKey) dot(exit.x, exit.y, '#43a047', 5);
  if (!keyItem.taken && explored[keyItem.ty * maze.tw + keyItem.tx]) dot(keyItem.tx, keyItem.ty, '#ffb300', 4.4);
  for (const w of wardens) {
    const wx = Math.floor(w.x / TILE), wy = Math.floor(w.y / TILE);
    if (explored[wy * maze.tw + wx]) dot(wx, wy, '#e53935', 3.6);
  }
  dot(Math.floor(player.x / TILE), Math.floor(player.y / TILE), '#1565c0', 5);
}

// ---------- screens ----------
function drawTitle() {
  const img = art['canopy-hero'];
  if (img.complete && img.naturalWidth) {
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    ctx.drawImage(img, (W - img.naturalWidth * s) / 2, (H - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
  } else { ctx.fillStyle = '#2e7d46'; ctx.fillRect(0, 0, W, H); }
  const shade = ctx.createLinearGradient(0, H * 0.42, 0, H);
  shade.addColorStop(0, 'rgba(10,40,24,0)'); shade.addColorStop(1, 'rgba(10,40,24,0.82)');
  ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 76px Georgia, serif';
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(20,60,35,0.85)';
  ctx.strokeText('CANOPY CLOCKWORK', W / 2, 118);
  ctx.fillStyle = '#fff8e1'; ctx.fillText('CANOPY CLOCKWORK', W / 2, 118);
  ctx.font = 'italic 700 30px Georgia, serif'; ctx.fillStyle = '#ffe082';
  ctx.strokeText('— The Sky-Garden Maze —', W / 2, 160);
  ctx.fillText('— The Sky-Garden Maze —', W / 2, 160);
  // characters row
  drawChar(art.gardener, W / 2 - 225, H - 292, 138, Math.sin(performance.now() / 420) * 5, 1, '#ffd166');
  drawChar(art.fox, W / 2, H - 284, 128, Math.sin(performance.now() / 420 + 2) * 5, 1, null);
  drawChar(art.warden, W / 2 + 225, H - 292, 138, Math.sin(performance.now() / 420 + 4) * 5, -1, '#e53935');
  ctx.font = '800 20px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,60,35,0.8)';
  for (const [t, x] of [['Sprocket', W / 2 - 225], ['Pip the fox', W / 2], ['Gnome wardens', W / 2 + 225]]) {
    ctx.strokeText(t, x, H - 208); ctx.fillText(t, x, H - 208);
  }
  panel(W / 2 - 465, H - 112, 930, 96);
  ctx.fillStyle = '#274d33'; ctx.font = '700 18.5px system-ui, sans-serif';
  ctx.fillText('🌻 Gather sunseeds · 🗝️ fetch the brass key · 🚪 open the blossom gate · 🏁 reach the exit in time', W / 2, H - 76);
  ctx.font = '600 16.5px system-ui, sans-serif'; ctx.fillStyle = '#5d4a33';
  ctx.fillText('WASD / arrows / touch to move · SHIFT dash (stuns wardens!) · P pause · M mute · 12 levels, 5 biomes', W / 2, H - 46);
  const pulse = 1 + Math.sin(performance.now() / 300) * 0.04;
  ctx.save(); ctx.translate(W / 2, H - 158); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#2e9e57'; rr(-170, -27, 340, 54, 27); ctx.fill();
  ctx.strokeStyle = '#fff8e1'; ctx.lineWidth = 3; rr(-170, -27, 340, 54, 27); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '900 26px system-ui, sans-serif';
  ctx.fillText('▶  START GARDENING', 0, 9);
  ctx.restore();
  if (state.best > 0) {
    ctx.fillStyle = '#ffe082'; ctx.font = '800 19px system-ui, sans-serif';
    ctx.fillText(`⭐ Best score: ${state.best.toLocaleString()}`, W / 2, 196);
  }
}
function drawOverlay(title, lines, btn) {
  ctx.fillStyle = 'rgba(12,38,24,0.62)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 330, H / 2 - 215, 660, 430);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#274d33'; ctx.font = '900 46px Georgia, serif';
  ctx.fillText(title, W / 2, H / 2 - 138);
  ctx.font = '700 21px system-ui, sans-serif'; ctx.fillStyle = '#5d4a33';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 - 78 + i * 36));
  const pulse = 1 + Math.sin(performance.now() / 300) * 0.04;
  ctx.save(); ctx.translate(W / 2, H / 2 + 148); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#2e9e57'; rr(-180, -28, 360, 56, 28); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText(btn, 0, 9);
  ctx.restore();
}
function draw() {
  if (state.screen === 'title') { drawTitle(); return; }
  drawWorld();
  drawHUD();
  if (state.screen === 'pause') drawOverlay('⏸ Paused', ['The garden holds its breath…', `Level ${state.level} · Score ${state.score.toLocaleString()}`, 'Press P to keep gardening'], '▶  RESUME (P)');
  else if (state.screen === 'clear') {
    const c = state.clearInfo;
    drawOverlay(`🌸 Level ${state.level} Clear!`, [
      `${biome.name} conquered with ${c.timeLeft}s to spare`,
      `🌻 Sunseeds ${c.seeds}/${c.total}${c.seedBonus ? '  ·  PERFECT +500!' : ''}`,
      `⏰ Time bonus +${c.timeBonus.toLocaleString()}`,
      `⭐ Score ${state.score.toLocaleString()}   ❤️ × ${state.lives}`,
      `Next: ${BIOMES[state.level % BIOMES.length].name} — more wardens, bigger maze`,
    ], '▶  NEXT GARDEN');
  } else if (state.screen === 'over') {
    drawOverlay('🍂 The Garden Wins…', [
      `You reached level ${state.level} of 12`,
      `⭐ Final score ${state.score.toLocaleString()}`,
      `🏆 Best score ${state.best.toLocaleString()}`,
      'Tip: dash INTO a warden to stun it for +150!',
    ], '↻  TRY AGAIN');
  } else if (state.screen === 'win') {
    drawOverlay('👑 Crown of the Canopy!', [
      'All 12 sky-gardens conquered — Sprocket is a legend!',
      `⭐ Final score ${state.score.toLocaleString()}`,
      `🏆 Best score ${state.best.toLocaleString()}`,
      `⏱️ Total time ${Math.floor(state.totalTime / 60)}:${String(Math.floor(state.totalTime % 60)).padStart(2, '0')}`,
    ], '↻  PLAY AGAIN');
  }
}

// ---------- boot / shot modes ----------
startLevel(SHOT === 'late' ? 7 : SHOT === 'mid' ? 4 : 1);
if (BOT || SHOT) {
  state.screen = 'play';
  if (SHOT === 'title') state.screen = 'title';
}
// ?fast=N — let the bot really play N seconds of game time before first render
// (used for screenshots: same update loop, same bot inputs, no staged state)
const FAST = parseFloat(params.get('fast') || '0') || 0;
if (FAST > 0 && state.screen === 'play') {
  for (let t = 0; t < FAST; t += 1 / 30) update(1 / 30);
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
