// Bannerfall engine: pure battle logic, no DOM. The renderer animates the
// event lists this module returns, and test/engine.test.mjs drives it in Node.
import { CLASSES, WEAPONS, TERRAIN, TRIANGLE, HEROES, CHAPTERS } from './data.js';

export function makeRng(seed = 1) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const key = (x, y) => x + ',' + y;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

let nextId = 1;
export function makeUnit(spec, team, saved = null) {
  const cls = CLASSES[spec.cls];
  const level = spec.level ?? saved?.level ?? 1;
  const stats = { ...cls.base };
  // Auto-level: expected growth, deterministic, so enemy strength is readable.
  for (let lv = 1; lv < level; lv++) {
    for (const k of Object.keys(stats)) {
      stats[k] += Math.floor((cls.growth[k] / 100) * lv) - Math.floor((cls.growth[k] / 100) * (lv - 1));
    }
  }
  if (saved) Object.assign(stats, saved.stats);
  const hero = HEROES.find(h => h.id === spec.id);
  return {
    id: nextId++, team, cls: spec.cls, name: spec.name ?? hero?.name ?? cls.name,
    heroId: spec.id ?? null, lord: !!spec.lord || !!hero?.lord, boss: !!spec.boss,
    guard: !!spec.guard, x: spec.x, y: spec.y, level,
    xp: saved?.xp ?? 0, stats, maxHp: stats.hp, hp: stats.hp,
    weapon: spec.weapon ?? cls.weapon, mov: cls.mov + (saved?.bonusMov ?? 0),
    bonusMt: saved?.bonusMt ?? 0, acted: false, movedTiles: 0,
    cooldown: 0, shieldwall: 0, smoke: 0, alive: true,
    color: hero?.color ?? (team === 'player' ? '#3f6fd8' : '#b83a3a'),
    accent: hero?.accent ?? '#e8dcc0',
  };
}

export class Battle {
  constructor(chapter, party, opts = {}) {
    this.chapter = chapter;
    this.rng = makeRng(opts.seed ?? 20261213);
    this.grid = chapter.map.map(row => [...row]);
    this.h = this.grid.length;
    this.w = this.grid[0].length;
    this.turn = 1;
    this.phase = 'player'; // player | enemy | done
    this.units = [];
    this.tonics = opts.tonics ?? 0;
    this.log = [];
    this.result = null; // 'victory' | 'defeat'
    this.reinforced = new Set();
    chapter.heroes.forEach((heroId, i) => {
      const hero = HEROES.find(h => h.id === heroId);
      const [x, y] = chapter.deploy[i];
      const saved = party?.[heroId];
      this.units.push(makeUnit({ ...hero, x, y }, 'player', saved));
    });
    for (const e of chapter.enemies) this.units.push(makeUnit(e, 'enemy'));
    if (opts.extraUnits) for (const u of opts.extraUnits) this.units.push(u);
  }

  terrainAt(x, y) { return TERRAIN[this.grid[y]?.[x]] ?? TERRAIN['.']; }
  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  unitAt(x, y) { return this.units.find(u => u.alive && u.x === x && u.y === y) ?? null; }
  alive(team) { return this.units.filter(u => u.alive && u.team === team); }

  // Dijkstra over movement costs. Allies can be passed through, enemies block.
  reachable(unit) {
    const cls = CLASSES[unit.cls];
    const best = new Map([[key(unit.x, unit.y), { x: unit.x, y: unit.y, cost: 0, from: null }]]);
    const queue = [{ x: unit.x, y: unit.y, cost: 0 }];
    while (queue.length) {
      queue.sort((a, b) => a.cost - b.cost);
      const cur = queue.shift();
      if (cur.cost > best.get(key(cur.x, cur.y)).cost) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cur.x + dx, ny = cur.y + dy;
        if (!this.inBounds(nx, ny)) continue;
        const step = this.terrainAt(nx, ny).cost[cls.moveType];
        if (!isFinite(step)) continue;
        const occ = this.unitAt(nx, ny);
        if (occ && occ.team !== unit.team) continue;
        const cost = cur.cost + step;
        if (cost > unit.mov) continue;
        const prev = best.get(key(nx, ny));
        if (!prev || cost < prev.cost) {
          best.set(key(nx, ny), { x: nx, y: ny, cost, from: key(cur.x, cur.y) });
          queue.push({ x: nx, y: ny, cost });
        }
      }
    }
    // Tiles occupied by anyone (except self) are pass-through only, not stops.
    for (const [k, node] of [...best]) {
      const occ = this.unitAt(node.x, node.y);
      if (occ && occ !== unit) best.delete(k);
    }
    return best;
  }

  pathTo(unit, tx, ty) {
    const reach = this.reachable(unit);
    let node = reach.get(key(tx, ty));
    if (!node) return null;
    const path = [];
    while (node) { path.unshift({ x: node.x, y: node.y }); node = node.from ? reach.get(node.from) ?? this.#passNode(unit, node.from) : null; }
    return path;
  }
  // Path reconstruction may pass through ally-occupied tiles that reachable()
  // removed as stops; recompute their links on demand.
  #passNode(unit, k) {
    const [x, y] = k.split(',').map(Number);
    // Re-run a full Dijkstra keeping pass-through nodes.
    const cls = CLASSES[unit.cls];
    const best = new Map([[key(unit.x, unit.y), { x: unit.x, y: unit.y, cost: 0, from: null }]]);
    const queue = [{ x: unit.x, y: unit.y, cost: 0 }];
    while (queue.length) {
      queue.sort((a, b) => a.cost - b.cost);
      const cur = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cur.x + dx, ny = cur.y + dy;
        if (!this.inBounds(nx, ny)) continue;
        const step = this.terrainAt(nx, ny).cost[cls.moveType];
        if (!isFinite(step)) continue;
        const occ = this.unitAt(nx, ny);
        if (occ && occ.team !== unit.team) continue;
        const cost = cur.cost + step;
        if (cost > unit.mov) continue;
        const prev = best.get(key(nx, ny));
        if (!prev || cost < prev.cost) {
          best.set(key(nx, ny), { x: nx, y: ny, cost, from: key(cur.x, cur.y) });
          queue.push({ x: nx, y: ny, cost });
        }
      }
    }
    return best.get(k) ?? null;
  }

  weaponOf(unit) { return WEAPONS[unit.weapon]; }

  // Tiles a unit could attack from a given position (weapon range ring).
  attackTilesFrom(unit, x, y) {
    const [lo, hi] = this.weaponOf(unit).range;
    const tiles = [];
    for (let dy = -hi; dy <= hi; dy++) for (let dx = -hi; dx <= hi; dx++) {
      const d = Math.abs(dx) + Math.abs(dy);
      if (d < lo || d > hi) continue;
      if (this.inBounds(x + dx, y + dy)) tiles.push({ x: x + dx, y: y + dy });
    }
    return tiles;
  }

  // Union of every tile any enemy could strike next phase (danger zone).
  dangerZone() {
    const danger = new Set();
    for (const e of this.alive('enemy')) {
      for (const node of this.reachable(e).values()) {
        for (const t of this.attackTilesFrom(e, node.x, node.y)) danger.add(key(t.x, t.y));
      }
    }
    return danger;
  }

  forecast(att, def, opts = {}) {
    const aw = this.weaponOf(att), dw = this.weaponOf(def);
    const d = dist(att, def);
    const attTerr = this.terrainAt(att.x, att.y), defTerr = this.terrainAt(def.x, def.y);
    const tri = TRIANGLE[aw.type] === dw.type ? 1 : TRIANGLE[dw.type] === aw.type ? -1 : 0;
    const heightBonus = attTerr.height > defTerr.height ? 1 : 0;
    let dmg = att.stats.atk + aw.mt + att.bonusMt + tri + heightBonus;
    if (CLASSES[att.cls].skill === 'charge') dmg += Math.min(4, att.movedTiles);
    if (opts.skill === 'reckless') dmg += 5;
    dmg -= (aw.magic ? def.stats.res : def.stats.def + (def.shieldwall > 0 ? 4 : 0)) + defTerr.def;
    dmg = Math.max(0, dmg);
    let hit = aw.hit + att.stats.skl * 2 + Math.floor(att.stats.luk / 2) + tri * 15 + heightBonus * 10;
    if (opts.skill === 'reckless') hit -= 20;
    if (opts.skill === 'deadeye') hit += 30;
    const avoid = def.stats.spd * 2 + def.stats.luk + defTerr.avoid + (def.smoke > 0 ? 45 : 0);
    hit = Math.max(0, Math.min(100, hit - avoid));
    let crit = aw.crit + Math.floor(att.stats.skl / 2) - def.stats.luk;
    if (opts.skill === 'deadeye') crit += 25;
    // Rogue backstab: +30 crit when another ally stands beside the target.
    if (att.cls === 'rogue' && this.units.some(u => u.alive && u.team === att.team && u !== att && dist(u, def) === 1)) crit += 30;
    crit = Math.max(0, Math.min(100, crit));
    const doubles = att.stats.spd - def.stats.spd >= 4;
    const canCounter = def.alive && d >= dw.range[0] && d <= dw.range[1] && dw.type !== 'staff' && !opts.noCounter;
    return { dmg, hit, crit, doubles, tri, canCounter, heightBonus };
  }

  // Resolve one attack action. Returns animation events; mutates HP/XP.
  resolveAttack(att, def, opts = {}) {
    const events = [];
    const strike = (a, d, isCounter) => {
      const f = this.forecast(a, d, isCounter ? {} : opts);
      const hitRoll = this.rng() * 100;
      if (hitRoll >= f.hit) {
        events.push({ type: 'miss', att: a, def: d });
        return;
      }
      const crit = this.rng() * 100 < f.crit;
      const dmg = crit ? f.dmg * 3 : f.dmg;
      d.hp = Math.max(0, d.hp - dmg);
      events.push({ type: 'hit', att: a, def: d, dmg, crit, weapon: a.weapon });
      if (d.hp <= 0 && d.alive) {
        d.alive = false;
        events.push({ type: 'death', unit: d });
      }
    };
    strike(att, def, false);
    const f = this.forecast(att, def, opts);
    if (def.alive && f.canCounter) strike(def, att, true);
    if (att.alive && def.alive && f.doubles) strike(att, def, false);
    else if (att.alive && def.alive && this.forecast(def, att).doubles && f.canCounter) strike(def, att, true);
    // XP for the player side.
    if (att.team === 'player') {
      const gained = !def.alive ? 30 + Math.max(0, (def.level - att.level) * 4) : 10;
      events.push(...this.gainXp(att, gained));
    }
    if (def.team === 'player' && att.alive === false) events.push(...this.gainXp(def, 20));
    this.checkEnd();
    return events;
  }

  resolveHeal(healer, target) {
    const amount = Math.min(target.maxHp - target.hp, WEAPONS[healer.weapon].heal + Math.floor(healer.stats.atk / 2));
    target.hp += amount;
    const events = [{ type: 'heal', att: healer, def: target, dmg: amount }];
    if (healer.team === 'player') events.push(...this.gainXp(healer, 15));
    return events;
  }

  resolveAoe(att, tx, ty) {
    const events = [{ type: 'aoe', att, x: tx, y: ty }];
    const tiles = [{ x: tx, y: ty }, { x: tx + 1, y: ty }, { x: tx - 1, y: ty }, { x: tx, y: ty + 1 }, { x: tx, y: ty - 1 }];
    let kills = 0;
    for (const t of tiles) {
      const victim = this.unitAt(t.x, t.y);
      if (!victim || victim.team === att.team) continue;
      const dmg = Math.max(1, att.stats.atk + 6 - victim.stats.res);
      victim.hp = Math.max(0, victim.hp - dmg);
      events.push({ type: 'hit', att, def: victim, dmg, crit: false, weapon: 'emberstorm' });
      if (victim.hp <= 0 && victim.alive) { victim.alive = false; kills++; events.push({ type: 'death', unit: victim }); }
    }
    if (att.team === 'player') events.push(...this.gainXp(att, 12 + kills * 25));
    this.checkEnd();
    return events;
  }

  gainXp(unit, amount) {
    const events = [];
    unit.xp += amount;
    while (unit.xp >= 100) {
      unit.xp -= 100;
      unit.level++;
      const growth = CLASSES[unit.cls].growth;
      const gains = {};
      for (const k of Object.keys(unit.stats)) {
        if (this.rng() * 100 < growth[k]) { unit.stats[k]++; gains[k] = 1; }
      }
      if (gains.hp) { unit.maxHp++; unit.hp++; }
      events.push({ type: 'levelup', unit, gains });
    }
    return events;
  }

  checkEnd() {
    if (this.result) return this.result;
    const lord = this.units.find(u => u.lord);
    if (lord && !lord.alive) { this.result = 'defeat'; this.phase = 'done'; return this.result; }
    const obj = this.chapter.objective;
    const enemies = this.alive('enemy');
    if (obj.type === 'rout' && enemies.length === 0) this.result = 'victory';
    if (obj.type === 'boss' && !enemies.some(u => u.boss)) this.result = 'victory';
    if (obj.type === 'survive' && enemies.length === 0) this.result = 'victory';
    if (this.result) this.phase = 'done';
    return this.result;
  }

  // Start-of-phase upkeep: terrain healing, buff/cooldown ticking.
  phaseStart(team) {
    const events = [];
    for (const u of this.alive(team)) {
      u.acted = false; u.movedTiles = 0;
      if (u.cooldown > 0) u.cooldown--;
      if (u.shieldwall > 0) u.shieldwall--;
      if (u.smoke > 0) u.smoke--;
      const healPct = this.terrainAt(u.x, u.y).heal;
      if (healPct && u.hp < u.maxHp) {
        const amount = Math.min(u.maxHp - u.hp, Math.ceil(u.maxHp * healPct / 100));
        u.hp += amount;
        events.push({ type: 'heal', att: u, def: u, dmg: amount, terrain: true });
      }
    }
    return events;
  }

  // Reinforcements arriving at the start of an enemy phase.
  spawnReinforcements() {
    const events = [];
    for (const wave of this.chapter.reinforcements ?? []) {
      if (wave.turn !== this.turn || this.reinforced.has(wave.turn)) continue;
      this.reinforced.add(wave.turn);
      for (const spec of wave.units) {
        if (this.unitAt(spec.x, spec.y)) continue;
        const u = makeUnit(spec, 'enemy');
        this.units.push(u);
        events.push({ type: 'reinforce', unit: u });
      }
    }
    return events;
  }

  // ---- Enemy AI -----------------------------------------------------------
  // Scores every (destination, target) pair: expected damage, kill bonus,
  // counterattack risk, terrain safety, and pressure toward the objective.
  planEnemy(unit) {
    const reach = this.reachable(unit);
    const players = this.alive('player');
    if (!players.length) return { type: 'wait' };
    // Guard units hold position until a player comes within striking reach.
    if (unit.guard) {
      const threat = players.some(p => dist(p, unit) <= unit.mov + 2);
      if (!threat && this.turn < 6) return { type: 'wait' };
      unit.guard = false;
    }
    const weapon = this.weaponOf(unit);
    if (weapon.type === 'staff') {
      const hurt = this.alive('enemy').filter(u => u !== unit && u.hp < u.maxHp * 0.7)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (hurt) {
        for (const node of reach.values()) {
          if (Math.abs(node.x - hurt.x) + Math.abs(node.y - hurt.y) === 1) {
            return { type: 'heal', moveTo: node, target: hurt };
          }
        }
      }
    }
    let best = null;
    const ghost = { ...unit };
    for (const node of reach.values()) {
      ghost.x = node.x; ghost.y = node.y;
      ghost.movedTiles = node.cost;
      const terr = this.terrainAt(node.x, node.y);
      for (const target of players) {
        const d = dist(ghost, target);
        if (d < weapon.range[0] || d > weapon.range[1]) continue;
        const f = this.forecast(ghost, target);
        const strikes = f.doubles ? 2 : 1;
        let score = (f.dmg * f.hit / 100) * strikes * 2 + f.hit / 20 + f.crit / 10;
        if (f.dmg * strikes >= target.hp && f.hit > 40) score += 60; // kill
        if (target.lord) score += 12;
        if (target.hp < target.maxHp * 0.4) score += 10;
        if (f.canCounter && target.alive) {
          const cf = this.forecast(target, ghost);
          score -= (cf.dmg * cf.hit / 100) * 1.4;
          if (cf.dmg >= unit.hp) score -= 50;
        }
        score += terr.avoid / 10 + terr.def * 2 + terr.height * 3;
        score -= node.cost * 0.2;
        if (!best || score > best.score) best = { type: 'attack', moveTo: node, target, score };
      }
    }
    if (best) return best;
    // No attack available: advance toward the nearest player, preferring cover.
    let bestMove = null;
    for (const node of reach.values()) {
      const nearest = Math.min(...players.map(p => Math.abs(p.x - node.x) + Math.abs(p.y - node.y)));
      const terr = this.terrainAt(node.x, node.y);
      const score = -nearest * 3 + terr.avoid / 8 + terr.def * 2 + terr.height * 2 - node.cost * 0.1;
      if (!bestMove || score > bestMove.score) bestMove = { type: 'move', moveTo: node, score };
    }
    return bestMove ?? { type: 'wait' };
  }
}

export function chapterById(id) { return CHAPTERS.find(c => c.id === id); }

// Procedural skirmish: a fresh map and escalating waves for replay value.
export function makeSkirmish(seed, wave) {
  const rng = makeRng(seed + wave * 7919);
  const W = 13, H = 10;
  const grid = Array.from({ length: H }, () => Array(W).fill('.'));
  const scatter = (ch, n) => {
    for (let i = 0; i < n; i++) {
      const x = Math.floor(rng() * W), y = Math.floor(rng() * H);
      if (grid[y][x] === '.') grid[y][x] = ch;
    }
  };
  scatter('F', 14); scatter('H', 6); scatter('W', 5); scatter('M', 3);
  grid[8][6] = 'V'; grid[1][6] = 'T';
  const deploy = [[6, 9], [5, 9], [7, 9], [4, 9], [8, 9], [5, 8], [7, 8]];
  for (const [x, y] of deploy) grid[y][x] = '.';
  const kinds = ['brigand', 'soldier', 'archer', 'cultist', 'wolfrider'];
  const enemies = [];
  const count = Math.min(6 + wave, 12);
  for (let i = 0; i < count; i++) {
    let x, y, tries = 0;
    do { x = Math.floor(rng() * W); y = Math.floor(rng() * 4); tries++; }
    while ((grid[y][x] === 'W' || grid[y][x] === 'M' || enemies.some(e => e.x === x && e.y === y)) && tries < 40);
    enemies.push({ cls: kinds[Math.floor(rng() * kinds.length)], x, y, level: 1 + Math.floor(wave / 2) });
  }
  if (wave % 3 === 0) enemies.push({ cls: 'warlord', x: 6, y: 1, name: 'Wave Warlord', boss: true, level: 3 + wave });
  return {
    id: 'skirmish', title: 'Skirmish — Wave ' + wave,
    intro: 'Hold the vale against wave ' + wave + '.',
    objective: { type: 'rout', text: 'Rout wave ' + wave },
    palette: ['dawn', 'forest', 'dusk', 'ash'][wave % 4], gold: 300 + wave * 100,
    map: grid.map(r => r.join('')), deploy,
    heroes: HEROES.map(h => h.id), enemies, hints: [],
  };
}
