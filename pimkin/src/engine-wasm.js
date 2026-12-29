// Headless & browser JS wrapper around the Blood WASM engine (`world_*` exports).
// Implements the same public API as src/engine.js so tests/replay.mjs and tools/playtest.mjs
// can run and benchmark Blood WASM side-by-side against the JS engine.
import {W, H, LINE, OVER, CANNON, MAX_AIM, KING, RADII, POWERS, CHARMS, TUNE, levelRules, value} from './engine.js';

const POWER_IDS = POWERS.map(p => p.id);
const CHARM_IDS = CHARMS.map(c => c.id);
const EV_NAMES = [
  '', 'fire', 'swap', 'arm', 'use', 'snipe', 'seen', 'merge', 'bank', 'gold',
  'zap', 'pop', 'boom', 'swirl', 'catch', 'gain', 'level', 'kings', 'hot', 'cold',
  'spurt', 'shock', 'charm', 'goal', 'saved', 'dead', 'fuse', 'settle', 'bump', 'wall',
];

const NOOP_ENV = {
  gl_begin(){}, gl_flush_quads(){}, gl_flush_balls(){}, gl_set_layout(){},
  audio_upload(){}, audio_play(){}, audio_set_music_gain(){}, audio_time(){ return -1; },
  audio_wake(){}, audio_sleep(){}, audio_set_volume(){},
  ui_set_mode(){}, ui_hud(){}, ui_announce(){}, ui_card_visible(){}, ui_cheer(){},
  ui_open_pick(){}, ui_open_guide(){}, ui_charm_row(){}, ui_game_over(){}, ui_title_info(){},
  vibrate(){}, save_run(){}, clear_run(){}, save_meta(){}, save_made(){}, save_daily(){},
};

const dec = new TextDecoder();
const enc = new TextEncoder();

export async function loadWasmEngine(wasmBytes) {
  let bytes = wasmBytes;
  if (!bytes) {
    if (typeof process !== 'undefined' && process.versions?.node) {
      const fs = await import('node:fs');
      const url = new URL('../public/pimkin.wasm', import.meta.url);
      bytes = fs.readFileSync(url);
    } else {
      const res = await fetch('./pimkin.wasm');
      bytes = await res.arrayBuffer();
    }
  }
  const {instance} = await WebAssembly.instantiate(bytes, {env: NOOP_ENV});
  const ex = instance.exports;
  if (ex.__wasm_call_ctors) ex.__wasm_call_ctors();

  // Reusable scratch buffers in WASM linear memory
  const STATE_LEN = 36;
  const TRACE_LEN = 7 + 120;
  const BODIES_MAX = 256;
  const EV_MAX = 256;
  const JSON_MAX = 65536;

  const statePtr = ex.blood_alloc(STATE_LEN * 8, 8) >>> 0;
  const tracePtr = ex.blood_alloc(TRACE_LEN * 8, 8) >>> 0;
  const bodiesPtr = ex.blood_alloc(BODIES_MAX * 8 * 8, 8) >>> 0;
  const evPtr = ex.blood_alloc(EV_MAX * 4, 4) >>> 0;
  const jsonPtr = ex.blood_alloc(JSON_MAX, 8) >>> 0;

  const f64 = (ptr, len) => new Float64Array(ex.memory.buffer, ptr, len);
  const i32 = (ptr, len) => new Int32Array(ex.memory.buffer, ptr, len);
  const u8 = (ptr, len) => new Uint8Array(ex.memory.buffer, ptr, len);

  const decodeKind = k => k === -1 ? 'rocket' : k === -2 ? 'wild' : k;

  class WasmWorld {
    constructor(seed = 1, opts = {}, existingHandle = null) {
      this._h = existingHandle ?? ex.world_new(seed >>> 0, opts.blitz ? 1 : 0);
      this.ev = [];
      this.inv = {pin: 0, rocket: 0, wild: 0, sniper: 0, pump: 0, twister: 0};
      this.offer = null;
      this.bodies = [];
      this._syncState();
    }
    dispose() {
      if (this._h) { ex.world_drop(this._h); this._h = 0n; }
    }
    _syncState() {
      ex.world_read_state(this._h, statePtr, STATE_LEN);
      const s = f64(statePtr, STATE_LEN);
      this.score = s[0];
      this.level = s[1];
      this.merges = s[2];
      this.shots = s[3];
      this.combo = s[4];
      this.top = s[5];
      this.armed = s[6] >= 0 ? POWER_IDS[s[6]] : null;
      this.aim = s[7];
      this.cool = s[8];
      this.fuse = s[9];
      this.swirl = s[10];
      this.calm = s[11];
      this.danger = s[12];
      this.dead = s[13] !== 0;
      this.ready = s[14] !== 0;
      this.streak = s[15];
      this.cur = s[16];
      this.curGold = s[17] !== 0;
      this.next = s[18];
      this.nextGold = s[19] !== 0;
      this.loaded = decodeKind(s[20]);
      this.line = s[34];
      this.t = s[35];
      for (let i = 0; i < 6; i++) this.inv[POWER_IDS[i]] = s[25 + i];
      const olen = s[24];
      if (olen > 0) {
        const arr = [];
        for (let i = 0; i < olen; i++) arr.push(CHARM_IDS[s[31 + i]]);
        this.offer = arr;
      } else {
        this.offer = null;
      }
      const nb = ex.world_read_bodies(this._h, bodiesPtr, BODIES_MAX * 8) >>> 0;
      const bv = f64(bodiesPtr, nb * 8);
      this.bodies.length = nb;
      for (let i = 0; i < nb; i++) {
        const o = i * 8;
        this.bodies[i] = {
          id: bv[o], t: decodeKind(bv[o + 1]), x: bv[o + 2], y: bv[o + 3],
          r: bv[o + 4], ang: bv[o + 5], landed: bv[o + 6] !== 0, gold: bv[o + 7] !== 0,
        };
      }
    }
    _pullEvents() {
      const n = ex.world_drain_events(this._h, evPtr, EV_MAX) >>> 0;
      if (n > 0) {
        const evs = i32(evPtr, Math.min(n, EV_MAX));
        for (let i = 0; i < evs.length; i++) this.ev.push({k: EV_NAMES[evs[i]] || ''});
      }
    }
    rnd() { return ex.world_rnd(this._h); }
    newGoal() { ex.world_new_goal(this._h); }
    setAim(a) { ex.world_set_aim(this._h, a); this.aim = a; }
    swap() { ex.world_swap(this._h); this._pullEvents(); this._syncState(); }
    arm(id) {
      const pi = POWER_IDS.indexOf(id);
      const ok = ex.world_arm(this._h, pi) !== 0;
      this._pullEvents(); this._syncState();
      return ok;
    }
    fire() {
      const ok = ex.world_fire(this._h) !== 0;
      this._pullEvents(); this._syncState();
      return ok;
    }
    useAt(x, y) {
      const ok = ex.world_use_at(this._h, x, y) !== 0;
      this._pullEvents(); this._syncState();
      return ok;
    }
    choose(id) {
      const ci = CHARM_IDS.indexOf(id);
      if (ci >= 0) ex.world_choose(this._h, ci);
      this._pullEvents(); this._syncState();
    }
    add(t, x, y, vx = 0, vy = 0, r0 = 0) {
      const tk = t === 'rocket' ? -1 : t === 'wild' ? -2 : t;
      ex.world_add_body(this._h, tk, x, y, vx, vy, r0);
      this._syncState();
      return this.bodies[this.bodies.length - 1];
    }
    step(h = 1 / 120) {
      ex.world_step(this._h, 1, h);
      this._pullEvents();
      this._syncState();
    }
    stepMany(steps, h = 1 / 120) {
      ex.world_step(this._h, steps >>> 0, h);
      this._pullEvents();
      this._syncState();
    }
    trace(a = this.aim) {
      ex.world_trace(this._h, a, tracePtr, TRACE_LEN);
      const t = f64(tracePtr, TRACE_LEN);
      const nPts = t[5] | 0;
      const pts = [];
      for (let i = 0; i < nPts; i++) pts.push([t[7 + i * 2], t[8 + i * 2]]);
      const hitIdx = t[4] | 0;
      return {
        x: t[0], y: t[1], r: t[2], pts,
        hit: hitIdx >= 0 ? this.bodies[hitIdx] : null,
      };
    }
    save() {
      const n = ex.world_save(this._h, jsonPtr, JSON_MAX) >>> 0;
      return dec.decode(u8(jsonPtr, n));
    }
    static load(str) {
      const b = enc.encode(str);
      u8(jsonPtr, b.length).set(b);
      const h = ex.world_load(jsonPtr, b.length);
      if (!h) throw new Error('Failed to load world JSON in Blood WASM');
      return new WasmWorld(1, {}, h);
    }
  }

  return {
    W, H, LINE, OVER, CANNON, MAX_AIM, KING, RADII, POWERS, CHARMS, TUNE, levelRules, value,
    World: WasmWorld,
    exports: ex,
  };
}
