// Bannerfall — Ashes of the Vale. A complete turn-based tactics campaign:
// five chapters, seven heroes, terrain, weapon triangle, skills, enemy AI,
// a camp shop between battles, and an endless skirmish mode.
import { CHAPTERS, HEROES, CLASSES, WEAPONS, TERRAIN, SKILLS, SHOP, PALETTES } from './data.js';
import { Battle, makeSkirmish, dist } from './engine.js';
import { TILE_W, TILE_H, iso, shade, drawTile, drawTileFeature, drawHighlight, drawUnitFigure } from './art.js';
import { ensureAudio, setMuted, isMuted, sfx, startMusic } from './audio.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

const S = {
  screen: 'title', // title | howto | campaign | battle | camp | ending
  time: 0, mouse: { x: 0, y: 0 }, buttons: [],
  battle: null, chapterIdx: 0, skirmishWave: 0, skirmishSeed: 7,
  party: {}, gold: 400, tonics: 0, unlocked: 0,
  selected: null, reach: null, inspect: null, mode: 'idle', // idle|menu|target|aoe|healtarget
  skillMode: null, hoverTile: null, cursor: { x: 0, y: 0 },
  danger: false, dangerSet: null, busy: false, banner: null,
  particles: [], floaters: [], shake: 0, speed: 1,
  preBattleParty: null, shopPick: null, message: '', hintIdx: 0,
  ending: null, log: [],
};

function freshParty() {
  const party = {};
  for (const h of HEROES) party[h.id] = null;
  return party;
}
function save() {
  try {
    localStorage.setItem('bannerfall-save', JSON.stringify({
      party: S.party, gold: S.gold, tonics: S.tonics, unlocked: S.unlocked,
    }));
  } catch { /* private mode */ }
}
function load() {
  try {
    const raw = localStorage.getItem('bannerfall-save');
    if (!raw) return false;
    const d = JSON.parse(raw);
    S.party = d.party ?? freshParty();
    S.gold = d.gold ?? 400; S.tonics = d.tonics ?? 0; S.unlocked = d.unlocked ?? 0;
    return true;
  } catch { return false; }
}
const hasSave = load();
if (!hasSave) S.party = freshParty();

function snapshotParty() {
  const snap = {};
  for (const u of S.battle.alive('player')) {
    snap[u.heroId] = {
      level: u.level, xp: u.xp, stats: { ...u.stats },
      bonusMt: u.bonusMt, bonusMov: u.mov - CLASSES[u.cls].mov,
    };
  }
  // Fallen heroes retreat injured: keep their pre-battle record.
  for (const id of Object.keys(S.party)) if (!snap[id]) snap[id] = S.party[id];
  return snap;
}

// ---- Board geometry -------------------------------------------------------
function boardTransform() {
  const b = S.battle;
  const minX = iso(0, b.h - 1).x - TILE_W / 2, maxX = iso(b.w - 1, 0).x + TILE_W / 2;
  const minY = iso(0, 0).y - TILE_H / 2 - 70, maxY = iso(b.w - 1, b.h - 1).y + TILE_H / 2 + 16;
  const inBattle = S.screen === 'battle';
  const areaW = inBattle ? 952 : 1280, areaH = inBattle ? 612 : 700;
  const scale = Math.min(areaW / (maxX - minX), areaH / (maxY - minY), 1.12);
  return {
    scale,
    ox: (areaW - (maxX - minX) * scale) / 2 - minX * scale,
    oy: (inBattle ? 96 : 6) + (areaH - (maxY - minY) * scale) / 2 - minY * scale,
  };
}
function tileCenter(x, y) {
  const b = S.battle;
  const t = b.terrainAt(x, y);
  const p = iso(x, y, t.height);
  const tr = boardTransform();
  return { x: tr.ox + p.x * tr.scale, y: tr.oy + p.y * tr.scale, scale: tr.scale };
}
function screenToTile(mx, my) {
  const b = S.battle;
  if (!b) return null;
  const tr = boardTransform();
  const px = (mx - tr.ox) / tr.scale, py = (my - tr.oy) / tr.scale;
  // Invert iso, ignoring height, then test nearby tiles for the true hit.
  const fx = (px / (TILE_W / 2) + py / (TILE_H / 2)) / 2;
  const fy = (py / (TILE_H / 2) - px / (TILE_W / 2)) / 2;
  let best = null, bestD = 1e9;
  for (let y = Math.max(0, Math.floor(fy) - 1); y <= Math.min(b.h - 1, Math.ceil(fy) + 1); y++) {
    for (let x = Math.max(0, Math.floor(fx) - 1); x <= Math.min(b.w - 1, Math.ceil(fx) + 1); x++) {
      const c = iso(x, y, b.terrainAt(x, y).height);
      const d = Math.abs(px - c.x) / (TILE_W / 2) + Math.abs(py - c.y) / (TILE_H / 2);
      if (d < bestD) { bestD = d; best = { x, y }; }
    }
  }
  return bestD <= 1.15 ? best : null;
}

// ---- Animation helpers ----------------------------------------------------
const wait = ms => new Promise(r => setTimeout(r, ms / S.speed));
function tween(dur, fn) {
  return new Promise(resolve => {
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / (dur / S.speed));
      fn(t);
      if (t < 1) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  });
}
function burst(x, y, color, n = 16, speed = 2.6, life = 620, size = 3) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * speed;
    S.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.2,
      life: life * (0.6 + Math.random() * 0.7), age: 0, color,
      size: size * (0.6 + Math.random()),
    });
  }
}
function floater(x, y, text, color = '#fff', big = false) {
  S.floaters.push({ x, y, text, color, age: 0, big });
}
async function showBanner(text, sub = '', color = '#d8b25c') {
  S.banner = { text, sub, color, age: 0 };
  sfx.horn();
  await wait(1150);
  S.banner = null;
}

// ---- Battle flow ----------------------------------------------------------
function startChapter(idx, skirmish = false) {
  S.chapterIdx = idx;
  const chapter = skirmish ? makeSkirmish(S.skirmishSeed, S.skirmishWave) : CHAPTERS[idx];
  S.preBattleParty = JSON.parse(JSON.stringify(S.party));
  S.battle = new Battle(chapter, S.party, { tonics: S.tonics, seed: 1000 + idx * 37 + S.skirmishWave });
  for (const u of S.battle.units) { u.rx = u.x; u.ry = u.y; u.dir = u.team === 'player' ? 1 : -1; u.flash = 0; u.raise = 0; }
  S.selected = null; S.mode = 'idle'; S.dangerSet = null;
  S.screen = 'battle';
  S.hintIdx = 0;
  S.message = chapter.intro;
  if (!SHOT) showBanner(chapter.title.split('—')[0].trim().toUpperCase(), chapter.objective.text);
}

async function animateMove(unit, path) {
  if (!path || path.length < 2) { unit.rx = unit.x; unit.ry = unit.y; return; }
  sfx.move();
  unit.moving = true;
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1], to = path[i];
    unit.dir = to.x > from.x || to.y < from.y ? 1 : -1;
    await tween(150, t => {
      unit.rx = from.x + (to.x - from.x) * t;
      unit.ry = from.y + (to.y - from.y) * t;
    });
  }
  unit.moving = false;
  unit.rx = unit.x; unit.ry = unit.y;
}

async function animateEvents(events) {
  for (const ev of events) {
    if (ev.type === 'hit' || ev.type === 'miss') {
      const att = ev.att, def = ev.def;
      const ranged = dist(att, def) > 1;
      att.dir = def.x >= att.x ? 1 : -1;
      await tween(180, t => { att.raise = Math.sin(t * Math.PI); });
      const dc = tileCenter(def.x, def.y);
      if (ev.weapon === 'emberstorm' || WEAPONS[ev.weapon]?.magic) {
        sfx.magic();
        burst(dc.x, dc.y - 34, '#ffb35c', 22, 3.2, 700, 3.6);
        burst(dc.x, dc.y - 34, '#ff6a3c', 14, 2.2, 560, 3);
      } else if (WEAPONS[ev.weapon]?.type === 'bow') {
        sfx.bow();
        const ac = tileCenter(att.x, att.y);
        const arrow = { x: ac.x, y: ac.y - 40 };
        S.projectiles = S.projectiles ?? [];
        S.projectiles.push(arrow);
        await tween(240, t => {
          arrow.x = ac.x + (dc.x - ac.x) * t;
          arrow.y = ac.y - 40 + (dc.y - 36 - (ac.y - 40)) * t - Math.sin(t * Math.PI) * 46;
        });
        S.projectiles = S.projectiles.filter(p => p !== arrow);
      } else {
        sfx.swing();
        await tween(140, t => { att.lunge = Math.sin(t * Math.PI) * 13; });
        att.lunge = 0;
      }
      if (ev.type === 'miss') {
        sfx.miss();
        floater(dc.x, dc.y - 66, 'MISS', '#cfd6e4');
        await wait(260);
      } else {
        if (ev.crit) { sfx.crit(); S.shake = 7; } else sfx.hit();
        def.flash = 1;
        burst(dc.x, dc.y - 30, ev.crit ? '#ffd76a' : '#e8e2d0', ev.crit ? 24 : 12, 2.8, 520, 3);
        floater(dc.x, dc.y - 70, (ev.crit ? 'CRIT ' : '') + ev.dmg, ev.crit ? '#ffd76a' : '#ffffff', ev.crit);
        await wait(430);
        def.flash = 0;
      }
      att.raise = 0;
    } else if (ev.type === 'heal') {
      const dc = tileCenter(ev.def.x, ev.def.y);
      sfx.heal();
      burst(dc.x, dc.y - 26, '#7fd8c8', 16, 1.5, 800, 3);
      floater(dc.x, dc.y - 70, '+' + ev.dmg, '#7fe8b0');
      await wait(420);
    } else if (ev.type === 'death') {
      const dc = tileCenter(ev.unit.x, ev.unit.y);
      sfx.death();
      burst(dc.x, dc.y - 26, ev.unit.team === 'enemy' ? '#ff8a6a' : '#9ab8ff', 26, 3, 800, 3.4);
      floater(dc.x, dc.y - 76, ev.unit.name + ' falls!', '#ffb35c', true);
      ev.unit.deathAge = 0;
      await wait(560);
    } else if (ev.type === 'levelup') {
      const dc = tileCenter(ev.unit.x, ev.unit.y);
      sfx.levelup();
      burst(dc.x, dc.y - 34, '#ffd76a', 30, 2.4, 950, 3.4);
      const gains = Object.keys(ev.gains).map(k => k.toUpperCase() + '+1').join(' ');
      floater(dc.x, dc.y - 84, 'LEVEL ' + ev.unit.level + '!', '#ffd76a', true);
      if (gains) floater(dc.x, dc.y - 60, gains, '#fff2c8');
      await wait(850);
    } else if (ev.type === 'aoe') {
      const dc = tileCenter(ev.x, ev.y);
      sfx.explosion();
      S.shake = 9;
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c = tileCenter(ev.x + dx, ev.y + dy);
        burst(c.x, c.y - 16, '#ff8a3c', 18, 3.4, 750, 4);
        burst(c.x, c.y - 16, '#ffd76a', 10, 2.2, 600, 3);
      }
      floater(dc.x, dc.y - 80, 'EMBERSTORM', '#ffb35c', true);
      await wait(520);
    } else if (ev.type === 'reinforce') {
      const dc = tileCenter(ev.unit.x, ev.unit.y);
      burst(dc.x, dc.y - 24, '#ff6a5c', 18, 2.4, 650, 3);
      floater(dc.x, dc.y - 70, 'Reinforcements!', '#ff9a8a');
      await wait(380);
    }
  }
}

function targetsInRange(unit, team) {
  const [lo, hi] = WEAPONS[unit.weapon].range;
  return S.battle.alive(team).filter(t => {
    const d = dist(unit, t);
    return d >= lo && d <= hi;
  });
}

async function finishUnitAction(unit) {
  unit.acted = true;
  S.selected = null; S.mode = 'idle'; S.skillMode = null; S.reach = null;
  S.dangerSet = null;
  if (checkBattleEnd()) return;
  const obj = S.battle.chapter.objective;
  if (obj.type === 'seize' && unit.lord && S.battle.grid[unit.y][unit.x] === 'G') {
    S.battle.result = 'victory';
    checkBattleEnd();
    return;
  }
  if (S.battle.alive('player').every(u => u.acted)) {
    await wait(350);
    await enemyPhase();
  }
}

function checkBattleEnd() {
  const b = S.battle;
  if (!b.result) return false;
  S.busy = true;
  (async () => {
    await wait(700);
    if (b.result === 'victory') {
      sfx.victory();
      S.party = snapshotParty();
      if (b.chapter.id === 'skirmish') {
        S.gold += b.chapter.gold;
        S.ending = { victory: true, skirmish: true, gold: b.chapter.gold };
      } else {
        S.gold += b.chapter.gold;
        S.unlocked = Math.max(S.unlocked, S.chapterIdx + 1);
        S.ending = { victory: true, gold: b.chapter.gold, final: S.chapterIdx === CHAPTERS.length - 1 };
      }
      save();
    } else {
      sfx.defeat();
      S.party = S.preBattleParty;
      S.ending = { victory: false };
    }
    S.screen = 'ending';
    S.busy = false;
  })();
  return true;
}

async function enemyPhase() {
  const b = S.battle;
  S.busy = true;
  b.phase = 'enemy';
  await showBanner('ENEMY PHASE', 'Turn ' + b.turn, '#e86a5c');
  await animateEvents(b.spawnReinforcements());
  await animateEvents(b.phaseStart('enemy'));
  for (const unit of b.alive('enemy')) {
    if (b.result) break;
    const plan = b.planEnemy(unit);
    if (plan.moveTo && (plan.moveTo.x !== unit.x || plan.moveTo.y !== unit.y)) {
      const path = b.pathTo(unit, plan.moveTo.x, plan.moveTo.y);
      unit.x = plan.moveTo.x; unit.y = plan.moveTo.y;
      unit.movedTiles = plan.moveTo.cost;
      await animateMove(unit, path);
    }
    if (plan.type === 'attack' && plan.target.alive) {
      await animateEvents(b.resolveAttack(unit, plan.target));
    } else if (plan.type === 'heal' && plan.target.alive) {
      await animateEvents(b.resolveHeal(unit, plan.target));
    }
    unit.acted = true;
    if (checkBattleEnd()) { S.busy = false; return; }
    await wait(120);
  }
  b.turn++;
  const obj = b.chapter.objective;
  if (obj.type === 'survive' && b.turn > obj.turns) {
    b.result = 'victory';
    S.busy = false;
    checkBattleEnd();
    return;
  }
  b.phase = 'player';
  await showBanner('PLAYER PHASE', 'Turn ' + b.turn + ' — ' + obj.text, '#7fb8ff');
  await animateEvents(b.phaseStart('player'));
  S.dangerSet = null;
  S.busy = false;
}

// ---- Drawing --------------------------------------------------------------
function rr(x, y, w, h, r = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function panel(x, y, w, h, fill = 'rgba(16,20,32,0.88)') {
  rr(x, y, w, h, 12);
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = 'rgba(216,178,92,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
}
function text(str, x, y, size = 16, color = '#f2ead8', align = 'left', weight = 600, font = 'Georgia, serif') {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function wrap(str, x, y, maxW, size = 15, color = '#e8e0cc', lh = 21, align = 'left') {
  ctx.font = `500 ${size}px Georgia, serif`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    if (ctx.measureText(trial).width > maxW && line) {
      text(line, x, yy, size, color, align, 500);
      line = word; yy += lh;
    } else line = trial;
  }
  if (line) text(line, x, yy, size, color, align, 500);
  return yy + lh;
}
function addButton(x, y, w, h, label, fn, opts = {}) {
  const hover = S.mouse.x >= x && S.mouse.x <= x + w && S.mouse.y >= y && S.mouse.y <= y + h;
  S.buttons.push({ x, y, w, h, fn, disabled: opts.disabled });
  rr(x, y, w, h, 9);
  ctx.fillStyle = opts.disabled ? 'rgba(60,64,78,0.7)'
    : hover ? (opts.fill ?? 'rgba(216,178,92,0.92)') : (opts.fill ?? 'rgba(38,46,70,0.92)');
  ctx.fill();
  ctx.strokeStyle = hover && !opts.disabled ? '#ffe9b0' : 'rgba(216,178,92,0.6)';
  ctx.lineWidth = 1.6; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, opts.size ?? 17,
    opts.disabled ? '#8a90a4' : hover ? '#241c10' : '#f2ead8', 'center', 700);
  if (opts.sub) text(opts.sub, x + w / 2, y + h + 12, 12.5, '#b8c0d4', 'center', 500);
  return hover;
}

function drawBackground(palette) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, palette.sky[0]);
  grad.addColorStop(0.55, palette.sky[1]);
  grad.addColorStop(1, palette.sky[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Distant ridge silhouettes.
  for (const [base, amp, alpha] of [[300, 90, 0.30], [380, 70, 0.42]]) {
    ctx.fillStyle = `rgba(18,20,34,${alpha})`;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 64) {
      ctx.lineTo(x, base - Math.abs(Math.sin(x * 0.011 + base)) * amp - Math.sin(x * 0.004 + base) * 26);
    }
    ctx.lineTo(W, H);
    ctx.closePath(); ctx.fill();
  }
  // Drifting embers.
  for (let i = 0; i < 46; i++) {
    const ex = (i * 173 + S.time / (26 + (i % 5) * 7)) % (W + 40) - 20;
    const ey = H - ((i * 97 + S.time / (18 + (i % 4) * 6)) % (H + 30));
    ctx.fillStyle = `rgba(255,${150 + (i % 3) * 30},80,${0.25 + 0.3 * Math.abs(Math.sin(S.time / 500 + i))})`;
    ctx.beginPath(); ctx.arc(ex, ey, 1.6 + (i % 3) * 0.7, 0, 7); ctx.fill();
  }
}

function drawBoard() {
  const b = S.battle;
  const palette = PALETTES[b.chapter.palette];
  const tr = boardTransform();
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
  ctx.translate(tr.ox, tr.oy);
  ctx.scale(tr.scale, tr.scale);
  // Ground shadow slab under the map.
  const c1 = iso(0, b.h - 1), c2 = iso(b.w - 1, b.h - 1), c3 = iso(b.w - 1, 0), c0 = iso(0, 0);
  ctx.fillStyle = 'rgba(10,12,20,0.45)';
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y + 26); ctx.lineTo(c3.x + 40, c3.y + 26);
  ctx.lineTo(c2.x, c2.y + 52); ctx.lineTo(c1.x - 40, c1.y + 26);
  ctx.closePath(); ctx.fill();

  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    drawTile(ctx, b.grid[y][x], x, y, palette, S.time);
  }
  // Danger zone under highlights.
  if (S.danger && S.dangerSet) {
    for (const k of S.dangerSet) {
      const [x, y] = k.split(',').map(Number);
      drawHighlight(ctx, x, y, b.terrainAt(x, y).height, 'rgba(232,60,50,0.20)', null);
    }
  }
  // Movement range.
  if (S.selected && S.mode === 'idle' && S.reach) {
    for (const node of S.reach.values()) {
      const pulse = 0.30 + 0.10 * Math.sin(S.time / 220);
      drawHighlight(ctx, node.x, node.y, b.terrainAt(node.x, node.y).height,
        `rgba(90,160,255,${pulse})`, 'rgba(160,205,255,0.75)');
    }
    // Enemies the selected unit could strike after moving.
    const [lo, hi] = WEAPONS[S.selected.weapon].range;
    for (const e of b.alive('enemy')) {
      const canHit = [...S.reach.values()].some(n => {
        const d = Math.abs(n.x - e.x) + Math.abs(n.y - e.y);
        return d >= lo && d <= hi;
      });
      if (canHit) drawHighlight(ctx, e.x, e.y, b.terrainAt(e.x, e.y).height,
        'rgba(255,80,60,0.30)', 'rgba(255,140,110,0.9)');
    }
  }
  if (S.inspect && S.inspect.alive && S.mode === 'idle') {
    const reach = b.reachable(S.inspect);
    for (const node of reach.values()) {
      drawHighlight(ctx, node.x, node.y, b.terrainAt(node.x, node.y).height,
        'rgba(255,150,90,0.20)', 'rgba(255,180,120,0.55)');
      for (const t of b.attackTilesFrom(S.inspect, node.x, node.y)) {
        drawHighlight(ctx, t.x, t.y, b.terrainAt(t.x, t.y).height, 'rgba(255,60,50,0.13)', null);
      }
    }
  }
  if (S.mode === 'target' || S.mode === 'healtarget' || S.mode === 'aoe') {
    const unit = S.selected;
    const tiles = S.mode === 'aoe'
      ? b.attackTilesFrom({ weapon: 'longBow' }, unit.x, unit.y)
      : b.attackTilesFrom(unit, unit.x, unit.y);
    for (const t of tiles) {
      drawHighlight(ctx, t.x, t.y, b.terrainAt(t.x, t.y).height,
        S.mode === 'healtarget' ? 'rgba(90,230,170,0.32)' : 'rgba(255,80,60,0.32)',
        S.mode === 'healtarget' ? 'rgba(150,255,205,0.9)' : 'rgba(255,150,120,0.95)');
    }
  }
  if (S.hoverTile && b.inBounds(S.hoverTile.x, S.hoverTile.y)) {
    drawHighlight(ctx, S.hoverTile.x, S.hoverTile.y,
      b.terrainAt(S.hoverTile.x, S.hoverTile.y).height, null, 'rgba(255,240,190,0.95)');
  }
  if (S.selected) {
    const u = S.selected;
    const p = iso(u.rx, u.ry, b.terrainAt(u.x, u.y).height);
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 4, 25, 11, 0, 0, 7); ctx.stroke();
  }

  // Features and units, painter-sorted by depth.
  const drawables = [];
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const ch = b.grid[y][x];
    if ('FHMTGV'.includes(ch)) drawables.push({ depth: x + y - 0.4, fn: () => drawTileFeature(ctx, ch, x, y, palette, S.time) });
  }
  for (const u of b.units) {
    if (!u.alive && u.deathAge === undefined) continue;
    drawables.push({ depth: u.rx + u.ry, fn: () => drawUnit(u) });
  }
  drawables.sort((a, z) => a.depth - z.depth);
  for (const d of drawables) d.fn();

  // Projectiles (arrows).
  for (const p of S.projectiles ?? []) {
    ctx.strokeStyle = '#f2ead8'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(p.x - 9, p.y + 3); ctx.lineTo(p.x + 5, p.y - 2); ctx.stroke();
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath(); ctx.arc(p.x + 6, p.y - 2, 2.6, 0, 7); ctx.fill();
  }
  ctx.restore();

  // Particles and floaters live in screen space.
  for (const p of S.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of S.floaters) {
    ctx.globalAlpha = Math.max(0, 1 - f.age / 1150);
    ctx.font = `800 ${f.big ? 27 : 21}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(12,10,16,0.85)';
    ctx.strokeText(f.text, f.x, f.y - f.age / 16);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y - f.age / 16);
  }
  ctx.globalAlpha = 1;
}

function drawUnit(u) {
  const b = S.battle;
  const terr = b.terrainAt(Math.round(u.rx), Math.round(u.ry));
  const p = iso(u.rx, u.ry, terr.height);
  const bob = u.alive && !u.moving ? Math.sin(S.time / 420 + u.id * 1.7) * 1.6 : 0;
  ctx.save();
  if (!u.alive) ctx.globalAlpha = Math.max(0, 1 - (u.deathAge ?? 0) / 700);
  // Shadow + team ring.
  ctx.fillStyle = 'rgba(10,14,10,0.32)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 5, 21, 8.5, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = u.team === 'player' ? 'rgba(110,175,255,0.95)' : 'rgba(255,105,85,0.95)';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 5, 20, 8, 0, 0, 7); ctx.stroke();
  drawUnitFigure(ctx, u, p.x, p.y + 3, u.dir ?? 1, {
    bob, time: S.time, moving: u.moving, flash: u.flash ?? 0,
    raise: u.raise ?? 0, lunge: u.lunge ?? 0,
    grey: u.team === 'player' && u.acted && b.phase === 'player',
  });
  // HP bar.
  if (u.alive) {
    const w = 40, frac = Math.max(0, u.hp / u.maxHp);
    ctx.fillStyle = 'rgba(10,12,18,0.78)';
    rr(p.x - w / 2 - 1, p.y - 62 - (u.boss ? 12 : 0), w + 2, 8, 3); ctx.fill();
    ctx.fillStyle = frac > 0.5 ? '#6fe07a' : frac > 0.25 ? '#ffd76a' : '#ff6a5c';
    if (frac > 0) { rr(p.x - w / 2, p.y - 61 - (u.boss ? 12 : 0), w * frac, 6, 3); ctx.fill(); }
    if (u.lord || u.boss) {
      text(u.lord ? '★' : '♛', p.x, p.y - 74 - (u.boss ? 12 : 0), 15,
        u.lord ? '#ffd76a' : '#ff9a8a', 'center', 800);
    }
  }
  ctx.restore();
}

function unitCard(u, x, y, w) {
  const cls = CLASSES[u.cls];
  const weapon = WEAPONS[u.weapon];
  panel(x, y, w, 196);
  // Mini portrait.
  ctx.save();
  rr(x + 10, y + 10, 62, 76, 8); ctx.clip();
  const grad = ctx.createLinearGradient(0, y, 0, y + 90);
  grad.addColorStop(0, '#3c4a72'); grad.addColorStop(1, '#1c2438');
  ctx.fillStyle = grad; ctx.fillRect(x + 10, y + 10, 62, 76);
  drawUnitFigure(ctx, u, x + 41, y + 80, 1, { time: S.time, scale: 1.05 });
  ctx.restore();
  rr(x + 10, y + 10, 62, 76, 8);
  ctx.strokeStyle = 'rgba(216,178,92,0.6)'; ctx.lineWidth = 1.4; ctx.stroke();
  text(u.name, x + 84, y + 24, 21, '#fff2d8', 'left', 800);
  text(`${cls.name} · Lv ${u.level}${u.lord ? ' · Lord' : ''}${u.boss ? ' · Boss' : ''}`, x + 84, y + 47, 14, '#b8c8e4', 'left', 600);
  text(weapon.name + (u.bonusMt ? ` +${u.bonusMt}` : ''), x + 84, y + 67, 14, '#ffd76a', 'left', 600);
  // HP / XP bars
  const bw = w - 96;
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(x + 84, y + 78, bw, 11, 5); ctx.fill();
  ctx.fillStyle = u.hp / u.maxHp > 0.35 ? '#6fe07a' : '#ff6a5c';
  rr(x + 84, y + 78, bw * Math.max(0, u.hp / u.maxHp), 11, 5); ctx.fill();
  text(`HP ${u.hp}/${u.maxHp}`, x + 84 + bw / 2, y + 84, 12, '#10141f', 'center', 800);
  if (u.team === 'player') {
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(x + 84, y + 93, bw, 6, 3); ctx.fill();
    ctx.fillStyle = '#7fb8ff'; rr(x + 84, y + 93, bw * u.xp / 100, 6, 3); ctx.fill();
  }
  const stats = [
    ['ATK', u.stats.atk], ['SKL', u.stats.skl], ['SPD', u.stats.spd],
    ['DEF', u.stats.def + (u.shieldwall > 0 ? 4 : 0)], ['RES', u.stats.res], ['MOV', u.mov],
  ];
  stats.forEach(([label, val], i) => {
    const sx = x + 16 + (i % 3) * ((w - 24) / 3);
    const sy = y + 122 + Math.floor(i / 3) * 30;
    text(label, sx, sy, 13, '#93a4c4', 'left', 700);
    text(String(val), sx + 44, sy, 17, '#fff2d8', 'left', 800);
  });
  const skill = cls.skill ? SKILLS[cls.skill] : null;
  if (skill) {
    text(`${skill.name}${u.cooldown > 0 ? ` (ready in ${u.cooldown})` : ''}`, x + 16, y + 178, 13.5, '#7fd8c8', 'left', 700);
  }
}

function forecastPanel(att, def, x, y, w) {
  const b = S.battle;
  const opts = S.skillMode ? { skill: S.skillMode } : {};
  const f = b.forecast(att, def, opts);
  const cf = f.canCounter ? b.forecast(def, att) : null;
  panel(x, y, w, 150, 'rgba(24,18,30,0.94)');
  text('FORECAST', x + w / 2, y + 18, 14, '#ffd76a', 'center', 800);
  const col = (unit, fc, cx, label) => {
    text(unit.name, cx, y + 42, 16, unit.team === 'player' ? '#9ac8ff' : '#ff9a8a', 'center', 800);
    text(`HP ${unit.hp}`, cx, y + 62, 13, '#cfd6e4', 'center', 600);
    if (!fc) { text('—', cx, y + 92, 16, '#8a90a4', 'center', 700); return; }
    text(`${fc.dmg}${fc.doubles ? ' ×2' : ''} dmg`, cx, y + 88, 17, '#fff2d8', 'center', 800);
    text(`${fc.hit}% hit · ${fc.crit}% crit`, cx, y + 110, 13, '#cfd6e4', 'center', 600);
    const after = Math.max(0, unit.hp - (label === 'att' ? (cf ? cf.dmg * (cf.doubles ? 2 : 1) : 0) : f.dmg * (f.doubles ? 2 : 1)));
    text(`→ ${after} HP`, cx, y + 132, 13.5, after === 0 ? '#ff6a5c' : '#9fe8b0', 'center', 800);
  };
  col(att, f, x + w * 0.27, 'att');
  text('VS', x + w / 2, y + 88, 15, '#d8b25c', 'center', 800);
  col(def, cf, x + w * 0.73, 'def');
  if (f.tri !== 0) {
    text(f.tri > 0 ? 'Weapon advantage!' : 'Weapon disadvantage', x + w / 2, y + 140, 12,
      f.tri > 0 ? '#9fe8b0' : '#ff9a8a', 'center', 700);
  }
}

function drawBattleHud() {
  const b = S.battle;
  // Top bar.
  panel(12, 10, 940, 54, 'rgba(14,18,30,0.90)');
  text(b.chapter.title, 28, 30, 19, '#fff2d8', 'left', 800);
  text('Objective: ' + b.chapter.objective.text, 28, 52, 14, '#ffd76a', 'left', 600);
  const phaseText = b.phase === 'player' ? 'PLAYER PHASE' : b.phase === 'enemy' ? 'ENEMY PHASE' : '';
  text(`Turn ${b.turn}`, 700, 30, 19, '#fff2d8', 'center', 800);
  text(phaseText, 700, 52, 13, b.phase === 'player' ? '#7fb8ff' : '#ff9a8a', 'center', 800);
  text(`Enemies left: ${b.alive('enemy').length}`, 880, 30, 15, '#ff9a8a', 'center', 700);
  text(`Tonics: ${b.tonics} · Gold: ${S.gold}`, 880, 52, 13.5, '#cfd6e4', 'center', 600);

  // Right panel.
  const px = 964, pw = 304;
  const hoverUnit = S.hoverTile ? b.unitAt(S.hoverTile.x, S.hoverTile.y) : null;
  const focus = (S.mode === 'target' && hoverUnit && hoverUnit.team === 'enemy') ? null
    : (S.selected ?? S.inspect ?? hoverUnit);
  let py = 10;
  if (S.mode === 'target' && S.selected && hoverUnit && hoverUnit.team === 'enemy'
      && targetsInRange(S.selected, 'enemy').includes(hoverUnit)) {
    forecastPanel(S.selected, hoverUnit, px, py, pw);
    py += 162;
    unitCard(hoverUnit, px, py, pw);
    py += 208;
  } else if (focus) {
    unitCard(focus, px, py, pw);
    py += 208;
    const skill = CLASSES[focus.cls].skill ? SKILLS[CLASSES[focus.cls].skill] : null;
    if (skill) py = wrap(skill.desc, px + 14, py + 4, pw - 28, 13.5, '#a8c8bc', 19) + 4;
  } else {
    panel(px, py, pw, 150);
    text('THE COMPANY', px + pw / 2, py + 24, 16, '#ffd76a', 'center', 800);
    b.alive('player').forEach((u, i) => {
      const yy = py + 52 + i * 0; // roster drawn below in two columns instead
      void yy;
      const cx = px + 18 + (i % 2) * 148, cy = py + 56 + Math.floor(i / 2) * 24;
      text(`${u.acted ? '✓' : '•'} ${u.name}`, cx, cy, 14.5, u.acted ? '#7a849c' : '#f2ead8', 'left', 700);
      text(`${u.hp}/${u.maxHp}`, cx + 118, cy, 13, '#9fe8b0', 'right', 700);
    });
    py += 162;
  }
  // Terrain readout for hovered tile.
  if (S.hoverTile && b.inBounds(S.hoverTile.x, S.hoverTile.y)) {
    const t = b.terrainAt(S.hoverTile.x, S.hoverTile.y);
    panel(px, py, pw, 58, 'rgba(14,18,30,0.85)');
    text(t.name, px + 14, py + 18, 15, '#fff2d8', 'left', 800);
    const bits = [];
    if (t.avoid) bits.push(`${t.avoid > 0 ? '+' : ''}${t.avoid} avoid`);
    if (t.def) bits.push(`+${t.def} def`);
    if (t.height) bits.push('high ground');
    if (t.heal) bits.push(`heals ${t.heal}%/turn`);
    text(bits.join(' · ') || 'Open ground', px + 14, py + 40, 13, '#b8c8e4', 'left', 600);
    py += 70;
  }
  // Action menu.
  if (S.mode === 'menu' && S.selected && !S.busy) {
    const u = S.selected;
    const targets = targetsInRange(u, 'enemy');
    const allies = targetsInRange(u, 'player').filter(t => t !== u && t.hp < t.maxHp);
    const skillId = CLASSES[u.cls].skill;
    const skill = skillId ? SKILLS[skillId] : null;
    const rows = [];
    if (WEAPONS[u.weapon].type === 'staff') {
      rows.push(['Heal', () => { S.mode = 'healtarget'; }, allies.length === 0]);
    } else {
      rows.push(['Attack', () => { S.mode = 'target'; S.skillMode = null; }, targets.length === 0]);
    }
    if (skill && skill.kind !== 'passive') {
      rows.push([`${skill.name}${u.cooldown > 0 ? ` (${u.cooldown})` : ''}`, () => useSkill(u, skillId), u.cooldown > 0]);
    } else if (skill) {
      rows.push([skill.name + ' (passive)', () => {}, true]);
    }
    rows.push([`Tonic (${b.tonics})`, () => useTonic(u), b.tonics <= 0 || u.hp >= u.maxHp]);
    rows.push(['Wait', () => { sfx.confirm(); finishUnitAction(u); }, false]);
    rows.push(['Undo move', () => undoMove(u), false]);
    rows.forEach(([label, fn, disabled], i) => {
      addButton(px, py + i * 46, pw, 40, label, fn, { disabled, size: 16 });
    });
    py += rows.length * 46 + 8;
  } else if (S.mode === 'target' || S.mode === 'healtarget' || S.mode === 'aoe') {
    panel(px, py, pw, 52, 'rgba(24,18,30,0.92)');
    text(S.mode === 'aoe' ? 'Choose where the fire falls' : S.mode === 'healtarget' ? 'Choose an ally to heal' : 'Choose a target — click to strike',
      px + pw / 2, py + 26, 14.5, '#ffd76a', 'center', 700);
    py += 64;
    addButton(px, py, pw, 38, 'Back (Esc)', () => { S.mode = 'menu'; S.skillMode = null; }, { size: 15 });
    py += 48;
  }
  // Bottom-right controls.
  const by = H - 56;
  addButton(px, by, 146, 44, 'End Turn (E)', () => endTurn(), {
    disabled: S.busy || b.phase !== 'player', size: 15,
    fill: b.alive('player').every(u => u.acted) ? 'rgba(216,178,92,0.95)' : undefined,
  });
  addButton(px + 158, by, 146, 44, S.danger ? 'Danger: ON' : 'Danger (D)', () => toggleDanger(), { size: 15 });
  addButton(px, by - 52, 92, 40, isMuted() ? 'Sound: off' : 'Sound: on', () => setMuted(!isMuted()), { size: 13.5 });
  addButton(px + 102, by - 52, 92, 40, 'Speed ×' + S.speed, () => { S.speed = S.speed === 1 ? 2 : 1; }, { size: 13.5 });
  addButton(px + 204, by - 52, 100, 40, 'Retreat', () => { S.screen = 'campaign'; }, { size: 13.5 });
  // Hint / intro line along the bottom of the board.
  const hint = b.chapter.hints?.[S.hintIdx % Math.max(1, b.chapter.hints.length)];
  if (hint && b.turn <= 2) {
    panel(12, H - 48, 940, 38, 'rgba(14,18,30,0.82)');
    text('💡 ' + hint, 28, H - 29, 14.5, '#e8e0cc', 'left', 600);
  }
  if (S.banner) drawBanner();
}

function drawBanner() {
  const { text: t, sub, color } = S.banner;
  ctx.fillStyle = 'rgba(8,10,18,0.45)';
  ctx.fillRect(0, 268, 952, 150);
  ctx.fillStyle = color;
  ctx.fillRect(0, 268, 952, 3); ctx.fillRect(0, 415, 952, 3);
  text(t, 476, 330, 54, '#fff6e0', 'center', 800);
  if (sub) text(sub, 476, 378, 20, color, 'center', 700);
}

async function useSkill(u, skillId) {
  const skill = SKILLS[skillId];
  if (skill.kind === 'attack') { S.mode = 'target'; S.skillMode = skillId; return; }
  if (skill.kind === 'aoe') { S.mode = 'aoe'; S.skillMode = skillId; return; }
  // Self skills resolve immediately.
  S.busy = true;
  u.cooldown = skill.cooldown;
  const c = tileCenter(u.x, u.y);
  if (skillId === 'shieldwall') {
    u.shieldwall = 2;
    for (const ally of S.battle.alive('player')) if (dist(ally, u) <= 1) ally.shieldwall = 2;
    sfx.confirm();
    burst(c.x, c.y - 30, '#9ac8ff', 22, 2, 700, 3.4);
    floater(c.x, c.y - 76, 'SHIELDWALL +4 DEF', '#9ac8ff', true);
  } else if (skillId === 'smoke') {
    u.smoke = 2;
    sfx.move();
    burst(c.x, c.y - 20, '#b8c0d4', 30, 2.6, 900, 4.4);
    floater(c.x, c.y - 76, 'SMOKE +45 AVOID', '#cfd6e4', true);
  } else if (skillId === 'radiance') {
    const events = [];
    for (const ally of S.battle.alive('player')) {
      if (dist(ally, u) <= 1 && ally.hp < ally.maxHp) {
        const amount = Math.min(ally.maxHp - ally.hp, 12);
        ally.hp += amount;
        events.push({ type: 'heal', att: u, def: ally, dmg: amount });
      }
    }
    if (!events.length) floater(c.x, c.y - 76, 'RADIANCE', '#7fe8b0', true);
    await animateEvents(events);
  }
  await wait(420);
  S.busy = false;
  finishUnitAction(u);
}

async function useTonic(u) {
  if (S.battle.tonics <= 0) return;
  S.battle.tonics--;
  S.tonics = S.battle.tonics;
  const amount = Math.min(u.maxHp - u.hp, 12);
  u.hp += amount;
  S.busy = true;
  await animateEvents([{ type: 'heal', att: u, def: u, dmg: amount }]);
  S.busy = false;
  finishUnitAction(u);
}

function undoMove(u) {
  if (!u.preMove) return;
  u.x = u.preMove.x; u.y = u.preMove.y;
  u.rx = u.x; u.ry = u.y; u.movedTiles = 0;
  S.mode = 'idle';
  S.reach = S.battle.reachable(u);
  sfx.cancel();
}

function toggleDanger() {
  S.danger = !S.danger;
  if (S.danger) S.dangerSet = S.battle.dangerZone();
}

async function endTurn() {
  if (S.busy || S.battle.phase !== 'player') return;
  S.selected = null; S.mode = 'idle';
  await enemyPhase();
}

async function playerAttack(att, def) {
  S.busy = true;
  const skillId = S.skillMode;
  if (skillId) att.cooldown = SKILLS[skillId].cooldown;
  S.mode = 'idle';
  await animateEvents(S.battle.resolveAttack(att, def, skillId ? { skill: skillId } : {}));
  S.busy = false;
  finishUnitAction(att);
}
async function playerHeal(healer, target) {
  S.busy = true;
  S.mode = 'idle';
  await animateEvents(S.battle.resolveHeal(healer, target));
  S.busy = false;
  finishUnitAction(healer);
}
async function playerAoe(att, x, y) {
  S.busy = true;
  att.cooldown = SKILLS.emberstorm.cooldown;
  S.mode = 'idle';
  await animateEvents(S.battle.resolveAoe(att, x, y));
  S.busy = false;
  finishUnitAction(att);
}

// ---- Screens --------------------------------------------------------------
function demoBattle() {
  const b = new Battle(CHAPTERS[0], freshParty(), { seed: 5 });
  for (const u of b.units) { u.rx = u.x; u.ry = u.y; u.dir = u.team === 'player' ? 1 : -1; u.flash = 0; u.raise = 0; }
  return b;
}

function drawTitle() {
  drawBackground(PALETTES.dawn);
  if (S.battle) drawBoard();
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(10,12,24,0.55)');
  grad.addColorStop(0.45, 'rgba(10,12,24,0.18)');
  grad.addColorStop(1, 'rgba(10,12,24,0.72)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  text('BANNERFALL', W / 2, 118, 92, '#fff2d8', 'center', 800);
  text('—  A S H E S   O F   T H E   V A L E  —', W / 2, 172, 21, '#ffd76a', 'center', 700);
  wrap('Seven companions. Five battles. One banner that must not fall. ' +
       'Command Rowan\'s company across rivers, thickets and ash — every hill, forest and fort matters.',
    W / 2, 214, 760, 17, '#f2ead8', 25, 'center');
  const bx = W / 2 - 170;
  let by = 292;
  if (S.unlocked > 0 || hasSave) {
    addButton(bx, by, 340, 52, 'Continue the Campaign', () => { S.screen = 'campaign'; }, { size: 19 });
    by += 66;
  }
  addButton(bx, by, 340, 52, 'New Campaign', () => {
    S.party = freshParty(); S.gold = 400; S.tonics = 0; S.unlocked = 0; save();
    startChapter(0);
  }, { size: 19 });
  by += 66;
  addButton(bx, by, 340, 52, 'Skirmish — Endless Waves', () => {
    S.skirmishWave = 1;
    S.skirmishSeed = Math.floor(Math.random() * 100000);
    startChapter(0, true);
  }, { size: 19 });
  by += 66;
  addButton(bx, by, 340, 52, 'How to Play', () => { S.screen = 'howto'; }, { size: 19 });
  text('Mouse: select · move · strike    Keyboard: arrows + Enter, E end turn, D danger zone, Esc back',
    W / 2, H - 34, 14.5, '#cfd6e4', 'center', 600);
}

function drawHowto() {
  drawBackground(PALETTES.dusk);
  panel(190, 56, 900, 608);
  text('HOW TO PLAY', W / 2, 104, 38, '#fff2d8', 'center', 800);
  const lines = [
    ['Command', 'Each turn, every hero may move once and take one action: attack, use a skill, heal, drink a tonic, or wait. Then the enemy phase begins. If Rowan falls, the battle is lost.'],
    ['Terrain', 'Forests grant +20 avoid and +1 DEF. Hills are high ground: +10 hit and +1 damage against lower foes. Forts and villages heal whoever holds them. Rivers and peaks block movement; shallows leave you exposed.'],
    ['Weapon triangle', 'Sword beats axe, axe beats lance, lance beats sword — advantage means +1 damage and +15 hit. Bows strike from 2-3 tiles but cannot counter up close. Magic hits RES instead of DEF.'],
    ['Combat', 'The forecast shows damage, hit and crit before you commit. A unit 4+ SPD faster strikes twice. Defenders counterattack if you are in their weapon range. Rogues crit hard when an ally flanks their target; Lancers gain damage for every tile charged.'],
    ['Skills', 'Every hero has a signature skill on a cooldown: Shieldwall, Deadeye, Emberstorm, Radiance, Smoke Bomb, Reckless Swing. Time them — they swing battles.'],
    ['Campaign', 'Win chapters to earn gold, level up your heroes, and spend gold at camp on permanent upgrades. Objectives change: rout, survive, seize the gate, slay the boss. Press D to see every tile the enemy can strike.'],
  ];
  let y = 152;
  for (const [head, body] of lines) {
    text(head, 240, y, 18, '#ffd76a', 'left', 800);
    y = wrap(body, 240, y + 26, 800, 15.5, '#e8e0cc', 22) + 14;
  }
  addButton(W / 2 - 110, H - 96, 220, 48, 'Back', () => { S.screen = 'title'; }, { size: 18 });
}

function drawCampaign() {
  drawBackground(PALETTES.forest);
  text('THE CAMPAIGN', W / 2, 64, 44, '#fff2d8', 'center', 800);
  text(`Gold: ${S.gold} · Tonics: ${S.tonics}`, W / 2, 102, 17, '#ffd76a', 'center', 700);
  // Winding path of chapter nodes.
  const nodes = CHAPTERS.map((c, i) => ({ x: 190 + i * 225, y: 300 + Math.sin(i * 1.4) * 95, c, i }));
  ctx.strokeStyle = 'rgba(242,234,216,0.5)';
  ctx.lineWidth = 3; ctx.setLineDash([8, 8]);
  ctx.beginPath();
  nodes.forEach((n, i) => i === 0 ? ctx.moveTo(n.x, n.y) : ctx.lineTo(n.x, n.y));
  ctx.stroke();
  ctx.setLineDash([]);
  for (const n of nodes) {
    const unlocked = n.i <= S.unlocked;
    const done = n.i < S.unlocked;
    ctx.fillStyle = done ? '#d8b25c' : unlocked ? '#3f6fd8' : 'rgba(60,64,78,0.9)';
    ctx.beginPath(); ctx.arc(n.x, n.y, 34, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff2d8'; ctx.lineWidth = 2.4; ctx.stroke();
    text(done ? '✓' : unlocked ? '⚔' : '🔒', n.x, n.y + 1, 24, '#fff', 'center', 800);
    const title = n.c.title.split('—')[1].trim();
    text(title, n.x, n.y + 58, 16.5, unlocked ? '#fff2d8' : '#8a90a4', 'center', 800);
    text(n.c.objective.text, n.x, n.y + 80, 13, '#cfd6e4', 'center', 600);
    if (unlocked) {
      S.buttons.push({ x: n.x - 90, y: n.y - 44, w: 180, h: 140, fn: () => startChapter(n.i) });
    }
  }
  // Party roster.
  panel(190, 520, 900, 92);
  HEROES.forEach((h, i) => {
    const saved = S.party[h.id];
    const cx = 256 + i * 128;
    const fake = { cls: h.cls, name: h.name, heroId: h.id, color: h.color, accent: h.accent,
                   weapon: CLASSES[h.cls].weapon, boss: false, lord: h.lord };
    drawUnitFigure(ctx, fake, cx, 592, 1, { time: S.time + i * 300, scale: 0.92 });
    text(h.name, cx, 540, 14.5, '#fff2d8', 'center', 800);
    text('Lv ' + (saved?.level ?? 1), cx, 604, 12.5, '#b8c8e4', 'center', 600);
  });
  addButton(W / 2 - 330, H - 72, 300, 48, 'Skirmish — Endless Waves', () => {
    S.skirmishWave = 1; S.skirmishSeed = Math.floor(Math.random() * 100000);
    startChapter(0, true);
  }, { size: 17 });
  addButton(W / 2 + 30, H - 72, 300, 48, 'Title Screen', () => { S.battle = demoBattle(); S.screen = 'title'; }, { size: 17 });
}

function drawCamp() {
  drawBackground(PALETTES.dawn);
  text('CAMP', W / 2, 58, 44, '#fff2d8', 'center', 800);
  text(`Gold: ${S.gold} · Tonics: ${S.tonics} — spend before the next battle`, W / 2, 96, 17, '#ffd76a', 'center', 700);
  SHOP.forEach((item, i) => {
    const x = 90 + (i % 3) * 380, y = 140 + Math.floor(i / 3) * 168;
    const picked = S.shopPick === item.id;
    panel(x, y, 350, 150, picked ? 'rgba(70,58,28,0.94)' : 'rgba(16,20,32,0.90)');
    text(item.name, x + 18, y + 28, 19, '#fff2d8', 'left', 800);
    text(item.cost + ' gold', x + 332, y + 28, 15, S.gold >= item.cost ? '#ffd76a' : '#ff9a8a', 'right', 800);
    wrap(item.desc, x + 18, y + 58, 314, 14, '#cfd6e4', 20);
    addButton(x + 18, y + 104, 314, 36,
      item.kind === 'party' ? 'Buy' : picked ? 'Now choose a hero below…' : 'Choose hero…',
      () => buyItem(item), { disabled: S.gold < item.cost, size: 15 });
  });
  // Hero row for applying hero upgrades.
  panel(90, 492, 1100, 118);
  HEROES.forEach((h, i) => {
    const saved = S.party[h.id];
    const cx = 168 + i * 156;
    const fake = { cls: h.cls, name: h.name, heroId: h.id, color: h.color, accent: h.accent,
                   weapon: CLASSES[h.cls].weapon, boss: false, lord: h.lord };
    drawUnitFigure(ctx, fake, cx, 588, 1, { time: S.time + i * 300, scale: 0.95 });
    text(h.name + ' · Lv ' + (saved?.level ?? 1), cx, 516, 14.5, '#fff2d8', 'center', 800);
    if (S.shopPick) {
      S.buttons.push({ x: cx - 66, y: 500, w: 132, h: 104, fn: () => applyToHero(h.id) });
    }
  });
  const next = S.chapterIdx + 1;
  addButton(W / 2 - 200, H - 66, 400, 50,
    next < CHAPTERS.length ? 'March: ' + CHAPTERS[next].title.split('—')[1].trim() : 'To the Campaign Map',
    () => { S.shopPick = null; if (next < CHAPTERS.length) startChapter(next); else S.screen = 'campaign'; },
    { size: 18 });
}

function buyItem(item) {
  if (S.gold < item.cost) return;
  if (item.kind === 'party') {
    S.gold -= item.cost;
    S.tonics += 3;
    sfx.coin();
    save();
  } else {
    S.shopPick = S.shopPick === item.id ? null : item.id;
    sfx.select();
  }
}
function applyToHero(heroId) {
  const item = SHOP.find(i => i.id === S.shopPick);
  if (!item || S.gold < item.cost) return;
  S.gold -= item.cost;
  if (!S.party[heroId]) {
    const hero = HEROES.find(h => h.id === heroId);
    S.party[heroId] = { level: 1, xp: 0, stats: { ...CLASSES[hero.cls].base }, bonusMt: 0, bonusMov: 0 };
  }
  const saved = S.party[heroId];
  if (item.apply === 'mt') saved.bonusMt = (saved.bonusMt ?? 0) + 2;
  if (item.apply === 'def') { saved.stats.def += 2; saved.stats.res += 1; }
  if (item.apply === 'mov') saved.bonusMov = (saved.bonusMov ?? 0) + 1;
  if (item.apply === 'hp') { saved.stats.hp += 8; saved.stats.luk += 5; }
  S.shopPick = null;
  sfx.coin();
  save();
}

function drawEnding() {
  const b = S.battle;
  drawBackground(PALETTES[b.chapter.palette]);
  drawBoard();
  ctx.fillStyle = 'rgba(8,10,18,0.55)';
  ctx.fillRect(0, 0, W, H);
  const e = S.ending;
  panel(W / 2 - 320, 150, 640, 400);
  if (e.victory) {
    text(e.final ? 'THE BANNER STANDS' : 'VICTORY', W / 2, 222, 52, '#ffd76a', 'center', 800);
    const lines = e.final
      ? 'The Ashen King is dust, and dawn breaks over a free Vale. Rowan plants the banner where the throne stood. The company\'s names will be sung for a hundred years.'
      : e.skirmish
        ? `Wave ${S.skirmishWave} broken. The company catches its breath — the next wave is already gathering.`
        : `${b.chapter.title.split('—')[1].trim()} is won in ${b.turn} turns. The company marches on, stronger than before.`;
    wrap(lines, W / 2, 282, 540, 17, '#f2ead8', 25, 'center');
    const fallen = 7 - b.alive('player').length;
    const rank = fallen === 0 && b.turn <= 8 ? 'S' : fallen <= 1 && b.turn <= 12 ? 'A' : fallen <= 3 ? 'B' : 'C';
    text(`Rank ${rank} · Spoils: ${e.gold} gold`, W / 2, 392, 19, '#ffd76a', 'center', 800);
    const survivors = b.alive('player').map(u => `${u.name} Lv${u.level}`).join(' · ');
    wrap(survivors, W / 2, 428, 560, 14.5, '#b8c8e4', 21, 'center');
    if (e.skirmish) {
      addButton(W / 2 - 170, 468, 340, 50, 'Next Wave', () => {
        S.skirmishWave++;
        startChapter(0, true);
      }, { size: 18 });
    } else if (e.final) {
      addButton(W / 2 - 170, 468, 340, 50, 'Campaign Map', () => { S.screen = 'campaign'; }, { size: 18 });
    } else {
      addButton(W / 2 - 170, 468, 340, 50, 'Make Camp', () => { S.screen = 'camp'; }, { size: 18 });
    }
  } else {
    text('THE BANNER FALLS', W / 2, 222, 48, '#ff8a7a', 'center', 800);
    wrap('Rowan has fallen and the company scatters into the ash. But banners can be raised again — regroup and retake the field.',
      W / 2, 290, 540, 17, '#f2ead8', 25, 'center');
    addButton(W / 2 - 170, 420, 340, 50, 'Retry Battle', () => {
      if (b.chapter.id === 'skirmish') startChapter(0, true);
      else startChapter(S.chapterIdx);
    }, { size: 18 });
    addButton(W / 2 - 170, 482, 340, 46, 'Campaign Map', () => { S.screen = 'campaign'; }, { size: 16 });
  }
}

// ---- Input ----------------------------------------------------------------
canvas.addEventListener('mousemove', ev => {
  const rect = canvas.getBoundingClientRect();
  S.mouse.x = (ev.clientX - rect.left) * W / rect.width;
  S.mouse.y = (ev.clientY - rect.top) * H / rect.height;
  if (S.screen === 'battle' && S.battle) {
    S.hoverTile = screenToTile(S.mouse.x, S.mouse.y);
    if (S.hoverTile) S.cursor = S.hoverTile;
  }
});
canvas.addEventListener('click', ev => {
  ensureAudio(); startMusic();
  const rect = canvas.getBoundingClientRect();
  const mx = (ev.clientX - rect.left) * W / rect.width;
  const my = (ev.clientY - rect.top) * H / rect.height;
  for (let i = S.buttons.length - 1; i >= 0; i--) {
    const btn = S.buttons[i];
    if (!btn.disabled && mx >= btn.x && mx <= btn.x + btn.w && my >= btn.y && my <= btn.y + btn.h) {
      btn.fn();
      return;
    }
  }
  if (S.screen !== 'battle' || S.busy || !S.battle || S.battle.phase !== 'player') return;
  const tile = screenToTile(mx, my);
  if (!tile) return;
  handleTileClick(tile);
});
canvas.addEventListener('contextmenu', ev => {
  ev.preventDefault();
  if (S.inspect && S.inspect.alive && S.mode === 'idle') {
    const reach = b.reachable(S.inspect);
    for (const node of reach.values()) {
      drawHighlight(ctx, node.x, node.y, b.terrainAt(node.x, node.y).height,
        'rgba(255,150,90,0.20)', 'rgba(255,180,120,0.55)');
      for (const t of b.attackTilesFrom(S.inspect, node.x, node.y)) {
        drawHighlight(ctx, t.x, t.y, b.terrainAt(t.x, t.y).height, 'rgba(255,60,50,0.13)', null);
      }
    }
  }
  if (S.mode === 'target' || S.mode === 'healtarget' || S.mode === 'aoe') { S.mode = 'menu'; S.skillMode = null; }
  else if (S.mode === 'idle') { S.selected = null; S.reach = null; }
});

async function handleTileClick(tile) {
  const b = S.battle;
  const clicked = b.unitAt(tile.x, tile.y);
  if (S.mode === 'target' && S.selected) {
    if (clicked && clicked.team === 'enemy' && targetsInRange(S.selected, 'enemy').includes(clicked)) {
      playerAttack(S.selected, clicked);
    }
    return;
  }
  if (S.mode === 'healtarget' && S.selected) {
    if (clicked && clicked.team === 'player' && clicked !== S.selected && dist(S.selected, clicked) === 1) {
      playerHeal(S.selected, clicked);
    }
    return;
  }
  if (S.mode === 'aoe' && S.selected) {
    const d = dist(S.selected, tile);
    if (d >= 2 && d <= 3) playerAoe(S.selected, tile.x, tile.y);
    return;
  }
  if (S.mode !== 'idle') return;
  if (clicked && clicked.team === 'enemy') {
    S.inspect = S.inspect === clicked ? null : clicked;
    S.selected = null; S.reach = null;
    sfx.select();
    return;
  }
  if (clicked && clicked.team === 'player' && !clicked.acted) {
    S.inspect = null;
    S.selected = clicked;
    S.reach = b.reachable(clicked);
    sfx.select();
    return;
  }
  if (S.selected && S.reach?.has(tile.x + ',' + tile.y)) {
    const unit = S.selected;
    unit.preMove = { x: unit.x, y: unit.y };
    const path = b.pathTo(unit, tile.x, tile.y);
    const node = S.reach.get(tile.x + ',' + tile.y);
    unit.x = tile.x; unit.y = tile.y;
    unit.movedTiles = node.cost;
    S.busy = true;
    await animateMove(unit, path);
    S.busy = false;
    S.mode = 'menu';
    S.reach = null;
    sfx.confirm();
    return;
  }
  S.selected = null; S.reach = null;
}

window.addEventListener('keydown', ev => {
  ensureAudio(); startMusic();
  if (S.screen !== 'battle' || !S.battle) return;
  const b = S.battle;
  const k = ev.key.toLowerCase();
  if (k === 'arrowup' || k === 'w') S.cursor.y = Math.max(0, S.cursor.y - 1);
  else if (k === 'arrowdown' || k === 's') S.cursor.y = Math.min(b.h - 1, S.cursor.y + 1);
  else if (k === 'arrowleft' || k === 'a') S.cursor.x = Math.max(0, S.cursor.x - 1);
  else if (k === 'arrowright' || k === 'd' && ev.shiftKey) S.cursor.x = Math.min(b.w - 1, S.cursor.x + 1);
  else if (k === 'enter' || k === ' ') { if (!S.busy && b.phase === 'player') handleTileClick({ ...S.cursor }); }
  else if (k === 'escape') {
    if (S.mode !== 'idle' && S.mode !== 'menu') { S.mode = 'menu'; S.skillMode = null; }
    else if (S.mode === 'idle') { S.selected = null; S.reach = null; }
  }
  else if (k === 'e') endTurn();
  else if (k === 'd') toggleDanger();
  else if (k === 'm') setMuted(!isMuted());
  else if (k === 'tab') {
    ev.preventDefault();
    const ready = b.alive('player').filter(u => !u.acted);
    if (ready.length) {
      const idx = ready.indexOf(S.selected);
      const next = ready[(idx + 1) % ready.length];
      S.selected = next;
      S.reach = b.reachable(next);
      S.cursor = { x: next.x, y: next.y };
      S.mode = 'idle';
    }
  } else return;
  S.hoverTile = { ...S.cursor };
  if (k.startsWith('arrow')) ev.preventDefault();
});

// ---- Screenshot staging ---------------------------------------------------
function stageShot(name) {
  if (name === 'title') {
    S.battle = demoBattle();
    S.screen = 'title';
    return;
  }
  if (name === 'campaign') {
    S.unlocked = 2; S.gold = 1250; S.tonics = 3;
    S.party = freshParty();
    S.screen = 'campaign';
    return;
  }
  if (name === 'boss') {
    S.party = freshParty();
    for (const h of HEROES) {
      S.party[h.id] = { level: 6, xp: 40, stats: null, bonusMt: 2, bonusMov: 0 };
      delete S.party[h.id].stats;
    }
    startChapter(4);
    const b = S.battle;
    b.turn = 4;
    const place = (name2, x, y, hpFrac = 1) => {
      const u = b.units.find(u2 => u2.name === name2);
      if (u) { u.x = x; u.y = y; u.rx = x; u.ry = y; u.hp = Math.ceil(u.maxHp * hpFrac); }
      return u;
    };
    place('Rowan', 6, 5); place('Mira', 4, 6); place('Tobin', 8, 6, 0.7);
    place('Ansel', 5, 7); place('Wren', 9, 4, 0.85); place('Bram', 7, 5, 0.6);
    const sera = place('Sera', 6, 7);
    S.selected = sera;
    S.mode = 'aoe'; S.skillMode = 'emberstorm';
    S.hoverTile = { x: 6, y: 4 };
    S.danger = true; S.dangerSet = b.dangerZone();
    const c = tileCenter(6, 4);
    burst(c.x, c.y - 30, '#ff8a3c', 26, 3, 900, 4);
    burst(c.x, c.y - 30, '#ffd76a', 16, 2.2, 800, 3.2);
    floater(c.x, c.y - 92, 'EMBERSTORM', '#ffb35c', true);
    return;
  }
  // Default: mid-battle at Ember Ford, Mira lining up a Deadeye shot.
  S.party = freshParty();
  startChapter(0);
  const b = S.battle;
  b.turn = 3;
  const place = (name2, x, y, hpFrac = 1) => {
    const u = b.units.find(u2 => u2.name === name2);
    if (u) { u.x = x; u.y = y; u.rx = x; u.ry = y; u.hp = Math.ceil(u.maxHp * hpFrac); }
    return u;
  };
  place('Rowan', 7, 4); place('Tobin', 6, 5, 0.8); place('Sera', 5, 4);
  place('Ansel', 5, 6); place('Wren', 7, 6, 0.9); place('Bram', 5, 3, 0.75);
  const mira = place('Mira', 6, 3);
  mira.weapon = 'longBow';
  const brigand = b.alive('enemy')[0];
  brigand.x = 8; brigand.y = 4; brigand.rx = 8; brigand.ry = 4;
  brigand.hp = Math.ceil(brigand.maxHp * 0.65);
  const soldier = b.alive('enemy')[4];
  if (soldier) { soldier.x = 10; soldier.y = 5; soldier.rx = 10; soldier.ry = 5; }
  S.selected = mira;
  S.mode = 'target'; S.skillMode = 'deadeye';
  S.hoverTile = { x: 8, y: 4 };
  S.danger = true; S.dangerSet = b.dangerZone();
  const rc = tileCenter(7, 4);
  burst(rc.x, rc.y - 30, '#ffd76a', 10, 2, 800, 3);
}

// ---- Main loop ------------------------------------------------------------
S.battle = demoBattle();
if (SHOT) stageShot(SHOT);
let last = performance.now();
function frame(now) {
  const dt = Math.min(50, now - last);
  last = now;
  S.time += dt;
  S.shake = Math.max(0, S.shake - dt / 28);
  for (const p of S.particles) {
    p.age += dt; p.x += p.vx; p.y += p.vy; p.vy += 0.045;
  }
  S.particles = S.particles.filter(p => p.age < p.life);
  for (const f of S.floaters) f.age += dt;
  S.floaters = S.floaters.filter(f => f.age < 1150);
  if (S.battle) for (const u of S.battle.units) {
    if (!u.alive && u.deathAge !== undefined) u.deathAge += dt;
  }
  if (S.banner) S.banner.age += dt;
  S.buttons = [];
  if (S.screen === 'title') drawTitle();
  else if (S.screen === 'howto') drawHowto();
  else if (S.screen === 'campaign') drawCampaign();
  else if (S.screen === 'camp') drawCamp();
  else if (S.screen === 'ending') drawEnding();
  else {
    drawBackground(PALETTES[S.battle.chapter.palette]);
    drawBoard();
    drawBattleHud();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
