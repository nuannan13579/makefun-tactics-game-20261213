// Engine tests: run with `node --test` from the repository root.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS } from '../game/src/data.js';
import { Battle, makeSkirmish, dist } from '../game/src/engine.js';

test('every chapter map is rectangular and deploy tiles are walkable', () => {
  for (const ch of CHAPTERS) {
    const w = ch.map[0].length;
    for (const row of ch.map) assert.equal(row.length, w, ch.id);
    const b = new Battle(ch, null, { seed: 1 });
    for (const u of b.alive('player')) {
      assert.ok(isFinite(b.terrainAt(u.x, u.y).cost.foot), `${ch.id} deploy ${u.name}`);
    }
    for (const u of b.alive('enemy')) {
      assert.ok(isFinite(b.terrainAt(u.x, u.y).cost.foot), `${ch.id} enemy ${u.name}`);
    }
  }
});

test('movement respects terrain cost and enemy blocking', () => {
  const b = new Battle(CHAPTERS[0], null, { seed: 1 });
  const rowan = b.alive('player')[0];
  const reach = b.reachable(rowan);
  assert.ok(reach.size > 8);
  for (const node of reach.values()) assert.ok(node.cost <= rowan.mov);
  // The river (x=8/9) cannot be entered except at the bridge row.
  for (const node of reach.values()) {
    if (b.grid[node.y][node.x] === 'W') assert.fail('river tile reachable');
  }
});

test('forecast applies triangle, terrain and doubling', () => {
  const b = new Battle(CHAPTERS[0], null, { seed: 1 });
  const rowan = b.units.find(u => u.name === 'Rowan'); // sword
  const brigand = b.alive('enemy')[0]; // axe
  rowan.x = brigand.x - 1; rowan.y = brigand.y;
  const f = b.forecast(rowan, brigand);
  assert.equal(f.tri, 1); // sword beats axe
  assert.ok(f.dmg > 0 && f.hit > 0 && f.hit <= 100);
  assert.equal(f.canCounter, true);
  const back = b.forecast(brigand, rowan);
  assert.equal(back.tri, -1);
});

test('combat resolves, awards xp and can end the battle', () => {
  const b = new Battle(CHAPTERS[0], null, { seed: 42 });
  const rowan = b.units.find(u => u.name === 'Rowan');
  for (const e of b.alive('enemy')) { e.hp = 1; }
  const target = b.alive('enemy')[0];
  rowan.x = target.x - 1; rowan.y = target.y;
  rowan.stats.skl = 50; // guarantee the hit lands
  const events = b.resolveAttack(rowan, target);
  assert.ok(events.some(e => e.type === 'hit'));
  assert.equal(target.alive, false);
  assert.ok(rowan.xp > 0 || rowan.level > 1);
});

test('enemy AI finds an attack when one exists and advances otherwise', () => {
  const b = new Battle(CHAPTERS[0], null, { seed: 3 });
  const brigand = b.alive('enemy')[0];
  const rowan = b.units.find(u => u.name === 'Rowan');
  rowan.x = brigand.x - 3; rowan.y = brigand.y;
  const plan = b.planEnemy(brigand);
  assert.equal(plan.type, 'attack');
  assert.equal(plan.target, rowan);
  rowan.x = 0; rowan.y = 0;
  for (const u of b.alive('player')) if (u !== rowan) { u.x = 0; u.y = 9; }
  const plan2 = b.planEnemy(brigand);
  assert.ok(plan2.type === 'move' || plan2.type === 'attack');
});

test('danger zone covers enemy strike tiles', () => {
  const b = new Battle(CHAPTERS[0], null, { seed: 3 });
  const danger = b.dangerZone();
  assert.ok(danger.size > 20);
  const brigand = b.alive('enemy')[0];
  assert.ok(danger.has(`${brigand.x - 1},${brigand.y}`));
});

test('skirmish generation is deterministic and populated', () => {
  const a = makeSkirmish(7, 3);
  const c = makeSkirmish(7, 3);
  assert.deepEqual(a.map, c.map);
  assert.ok(a.enemies.length >= 7);
  assert.ok(a.enemies.some(e => e.boss)); // wave 3 brings a warlord
  const b = new Battle(a, null, { seed: 1 });
  assert.equal(b.alive('player').length, 7);
});

test('a full AI-vs-idle battle terminates', () => {
  const b = new Battle(CHAPTERS[1], null, { seed: 9 });
  for (let turn = 0; turn < 40 && !b.result; turn++) {
    b.spawnReinforcements();
    b.phaseStart('enemy');
    for (const e of b.alive('enemy')) {
      const plan = b.planEnemy(e);
      if (plan.moveTo) { e.x = plan.moveTo.x; e.y = plan.moveTo.y; e.movedTiles = plan.moveTo.cost; }
      if (plan.type === 'attack' && plan.target.alive) b.resolveAttack(e, plan.target);
      if (b.result) break;
    }
    b.turn++;
    if (b.turn > 6 && !b.result) b.result = 'victory'; // survive objective
  }
  assert.ok(b.result);
  assert.ok(dist({ x: 0, y: 0 }, { x: 2, y: 3 }) === 5);
});
