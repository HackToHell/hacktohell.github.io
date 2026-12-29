import test from 'node:test';
import assert from 'node:assert/strict';
import * as jsEngine from '../src/engine.js';
import {loadWasmEngine} from '../src/engine-wasm.js';
import {replay, CASES} from './replay.mjs';

const wasmEngine = await loadWasmEngine();

test('Blood WASM RNG matches JS Mulberry32 bit-for-bit across 1000 draws', () => {
  const jw = new jsEngine.World(20261228);
  const ww = new wasmEngine.World(20261228);
  assert.equal(ww.cur, jw.cur);
  assert.equal(ww.curGold, jw.curGold);
  assert.equal(ww.next, jw.next);
  assert.equal(ww.nextGold, jw.nextGold);
  for (let i = 0; i < 1000; i++) {
    assert.equal(ww.rnd(), jw.rnd(), `mismatch at draw ${i}`);
  }
  ww.dispose();
});

test('Blood WASM matches JS on fire, swap, trace, and merge scoring', () => {
  const jw = new jsEngine.World(42);
  const ww = new wasmEngine.World(42);
  jw.newGoal(); ww.newGoal();

  jw.setAim(0.45); ww.setAim(0.45);
  const jt = jw.trace(0.45), wt = ww.trace(0.45);
  assert.ok(Math.abs(jt.x - wt.x) < 1e-6);
  assert.ok(Math.abs(jt.y - wt.y) < 1e-6);
  assert.equal(wt.pts.length, jt.pts.length);

  jw.swap(); ww.swap();
  assert.equal(ww.cur, jw.cur);
  assert.equal(ww.next, jw.next);

  assert.equal(ww.fire(), jw.fire());
  assert.equal(ww.shots, jw.shots);
  for (let i = 0; i < 200; i++) { jw.step(); ww.step(); }
  assert.equal(ww.bodies.length, jw.bodies.length);
  assert.ok(Math.abs(ww.bodies[0].x - jw.bodies[0].x) < 1e-4);
  assert.ok(Math.abs(ww.bodies[0].y - jw.bodies[0].y) < 1e-4);

  // Merge two level-2 pimkins
  jw.add(2, 200, 120); jw.add(2, 220, 120);
  ww.add(2, 200, 120); ww.add(2, 220, 120);
  for (let i = 0; i < 40; i++) { jw.step(); ww.step(); }
  assert.equal(ww.score, jw.score);
  assert.equal(ww.merges, jw.merges);
  assert.equal(ww.top, jw.top);
  ww.dispose();
});

test('JS and Blood WASM save JSON is mutually interchangeable', () => {
  const jw = new jsEngine.World(77);
  jw.newGoal();
  jw.setAim(-0.3);
  jw.fire();
  for (let i = 0; i < 240; i++) jw.step();
  const jsJson = jw.save();

  // Load JS save into Blood WASM
  const ww = wasmEngine.World.load(jsJson);
  assert.equal(ww.score, jw.score);
  assert.equal(ww.level, jw.level);
  assert.equal(ww.shots, jw.shots);
  assert.equal(ww.cur, jw.cur);
  assert.equal(ww.next, jw.next);
  assert.equal(ww.bodies.length, jw.bodies.length);

  // Save from Blood WASM and load back into JS
  const wasmJson = ww.save();
  const jw2 = jsEngine.World.load(wasmJson);
  assert.equal(jw2.score, jw.score);
  assert.equal(jw2.level, jw.level);
  assert.equal(jw2.shots, jw.shots);
  assert.equal(jw2.bodies.length, jw.bodies.length);
  ww.dispose();
});

test('Blood WASM replays are deterministic across seeded normal, blitz, and daily runs', () => {
  const sampleCases = [CASES[0], CASES[1], CASES[16], CASES[20]];
  for (const [seed, opts] of sampleCases) {
    const r1 = replay(wasmEngine, seed, opts, 6000);
    const r2 = replay(wasmEngine, seed, opts, 6000);
    assert.deepEqual(r1, r2, `seed ${seed} must be deterministic`);
    assert.ok(r1.shots > 5, `seed ${seed} should fire shots`);
    assert.ok(r1.score > 0, `seed ${seed} should score points`);
  }
});
