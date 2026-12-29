// Thin browser host for the Blood WASM build of Pimkin (`public/pimkin.wasm`).
// Blood owns the game loop, physics, scene batching, Verlet strings, particles, audio synthesis,
// waltz sequencer, and input handling; this file provides the 26 `env.*` WebGL2/WebAudio/DOM imports.
import {W, H, CANNON, KING, RADII, POWERS, CHARMS, value, World as JsWorld} from './engine.js';
import {CAST, MOODS, PROPS, PAPER, TAU, drawPimkin, drawPower, drawCharm} from './art.js';
import {GL} from './gl.js';
import {store, importCode, exportCode, carryOver, leaveCookie} from './save.js';
import {canInstall, install, installed, inApp, onInstallChange, register, applyUpdate} from './pwa.js';
import {posterFile, shareNative, shareText, readChallenge} from './share.js';

const VERSION = 'v3.1 · Blood WASM';
const $ = s => document.querySelector(s);
const fmt = n => n.toLocaleString('en-US');
const text = (el, s) => { s = String(s); if (el && el.textContent !== s) el.textContent = s; };
const dec = new TextDecoder();
const enc = new TextEncoder();

const PROP_ORDER = ['barrel', 'cart', 'wheel', 'hub', 'swap', 'crate', 'chute', 'pumpkin', 'moon', 'leaf', 'spark', 'cabin'];
const POWER_IDS = POWERS.map(p => p.id);
const CHARM_IDS = CHARMS.map(c => c.id);
const MODES = ['title', 'play', 'pause', 'end'];
const STAR = [0, 100, 80, 60, 40, 25, 15, 8, 5, 3, 2, 1];
const starsAt = (t, n) => [1, 4, 12].filter(k => n >= STAR[t] * k).length;
const dayId = (off = 0) => { const d = new Date(); d.setDate(d.getDate() + off); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

export async function bootWasm() {
  carryOver();
  const cv = $('#game');
  const query = new URLSearchParams(location.search);
  const touch = matchMedia('(pointer:coarse)').matches;
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const gl = new GL(cv);
  await Promise.all([document.fonts.load('800 40px Grandstander'), document.fonts.load('400 40px Chango')]).catch(() => {});

  // Persistent metadata
  let best = store.get('best', 0), bestBlitz = store.get('bestBlitz', 0);
  let met = store.get('met', {1: 1, 2: 1}), made = store.get('made', {}), knows = store.get('knows', {}), daily = store.get('daily', {});
  let soundOn = !store.get('mute', false), extraOn = store.get('extra', false), musicOn = store.get('tune', false), volVal = store.get('volume', .6);
  let vibrateOn = store.get('vibrate', null); if (vibrateOn === null) store.set('vibrate', vibrateOn = soundOn);

  // WebAudio engine driven by Blood PCM synthesis & sequencer
  const audio = {
    ac: null, buf: new Array(13), pending: new Array(13), out: null, master: null, fx: null, mus: null,
    upload(id, samples, sr) {
      const copy = new Float32Array(samples.length);
      copy.set(samples);
      this.pending[id] = [copy, sr];
      if (this.ac) {
        const b = this.ac.createBuffer(1, copy.length, sr);
        b.copyToChannel(copy, 0);
        this.buf[id] = b;
      }
    },
    wake() {
      if (!soundOn && !musicOn) return this.sleep();
      try {
        if (!this.ac) {
          const ac = this.ac = new (window.AudioContext || window.webkitAudioContext)({latencyHint: 'interactive'});
          ex.app_prepare_audio(appH);
          for (let i = 0; i < 13; i++) {
            const p = this.pending[i];
            if (p) { const b = ac.createBuffer(1, p[0].length, p[1]); b.copyToChannel(p[0], 0); this.buf[i] = b; }
          }
          this.out = ac.createDynamicsCompressor(); this.out.threshold.value = -14; this.out.ratio.value = 5;
          this.master = ac.createGain(); this.setVol(volVal);
          this.out.connect(this.master).connect(ac.destination);
          this.fx = ac.createGain(); this.fx.connect(this.out);
          this.mus = ac.createGain(); this.mus.gain.value = .5; this.mus.connect(this.out);
          const n = ac.sampleRate * 1.1 | 0, ir = ac.createBuffer(2, n, ac.sampleRate);
          for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let y = 0; for (let i = 0; i < n; i++) { y += (Math.random() * 2 - 1 - y) * .4; d[i] = y * (1 - i / n) ** 3.2; } }
          const cvNode = ac.createConvolver(); cvNode.buffer = ir;
          const wet = ac.createGain(); wet.gain.value = .22;
          this.fx.connect(cvNode); this.mus.connect(cvNode); cvNode.connect(wet).connect(this.out);
        }
        if (this.ac.state !== 'running') return this.ac.resume();
      } catch { /* no audio */ }
    },
    setVol(v) { volVal = v; if (this.master) this.master.gain.value = v * v; },
    sleep() { if (this.ac && this.ac.state === 'running') this.ac.suspend(); },
    play(id, vol, rate, delay, isMusic) {
      const ac = this.ac;
      if (!ac || ac.state !== 'running' || !this.buf[id]) return;
      if (isMusic ? !musicOn : !soundOn) return;
      const s = ac.createBufferSource(), g = ac.createGain();
      s.buffer = this.buf[id]; s.playbackRate.value = rate; g.gain.value = vol;
      s.connect(g).connect(isMusic ? this.mus : this.fx);
      s.start(ac.currentTime + Math.max(0, delay));
    },
  };

  /* ---- 2D sprite helpers for dialogs/buttons ---- */
  function pic(c, s, draw) { const d = Math.min(devicePixelRatio || 1, 3); c.width = c.height = s * d; const x = c.getContext('2d'); x.scale(d, d); x.translate(s / 2, s / 2); draw(x, s); }
  const portrait = (c, t, o = {}) => pic(c, o.size || 112, (x, s) => { x.translate(0, s * .07); drawPimkin(x, t, s * .33, o); if (o.locked) { x.globalCompositeOperation = 'source-in'; x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#e3c79a'; x.fillRect(0, 0, c.width, c.height); } });
  const powerPic = (c, id, s = 42) => pic(c, s, x => drawPower(x, id, s * .42));
  const charmPic = (c, id, s) => pic(c, s, x => drawCharm(x, id, s * .44));

  $('#powers').innerHTML = POWERS.map((p, i) => `<button class="pw" data-id="${p.id}" title="${p.name}: ${p.hint} (key ${i + 1})"><canvas></canvas><b>${p.name}</b><i></i></button>`).join('');
  const stubs = [...document.querySelectorAll('.pw')];
  for (let i = 0; i < stubs.length; i++) {
    const b = stubs[i]; powerPic(b.firstChild, b.dataset.id);
    b.onclick = () => { ex.app_use_power(appH, i); b.blur(); };
  }

  let ex = null, appH = 0n, curMode = 'title', curLayout = null, lost = false, quality = touch ? 2.6 : 2, bakeT = 0;
  let pickAt = 0, guideOn = [], guideResume = false, guideAt = 0, posterReady = null, wasRecord = false, shareUrl = null;
  let goalKey = '', lastWorldCache = null;

  const readStr = (ptr, len) => dec.decode(new Uint8Array(ex.memory.buffer, ptr >>> 0, len >>> 0));
  const readI32 = (ptr, len) => new Int32Array(ex.memory.buffer, ptr >>> 0, len >>> 0);
  const readU32 = (ptr, len) => new Uint32Array(ex.memory.buffer, ptr >>> 0, len >>> 0);
  const readF32 = (ptr, len) => new Float32Array(ex.memory.buffer, ptr >>> 0, len >>> 0);

  let scratchPtr = 0, scratchSize = 65536, layoutPtr = 0;
  function getWorldSnapshot() {
    const n = ex.app_world_json(appH, scratchPtr, scratchSize) >>> 0;
    if (!n) return lastWorldCache || new JsWorld(1);
    const json = readStr(scratchPtr, n);
    lastWorldCache = JsWorld.load(json);
    return lastWorldCache;
  }

  // ---- Power guide animations ----
  function openGuide(ids, title) {
    if ($('#guide').open) return;
    const w = getWorldSnapshot();
    guideResume = curMode === 'play';
    if (guideResume) ex.app_pause(appH, 1);
    text($('#guide h2'), title || (ids.length > 1 ? 'What powers do' : POWERS.find(p => p.id === ids[0]).name));
    $('#guide').classList.toggle('one', ids.length === 1);
    $('#glist').innerHTML = ids.map(id => {
      const p = POWERS.find(p => p.id === id), n = w.inv[id];
      return `<div><canvas></canvas><div>${ids.length > 1 ? `<b>${p.name}</b>` : ''}<p>${p.what}</p><p>${p.how}</p>${n ? '' : `<p class="none">${p.lvl > w.level ? `Arrives at level ${p.lvl}.` : 'None left. Catch or shoot one from a parachute.'}</p>`}</div></div>`;
    }).join('');
    guideOn = [...document.querySelectorAll('#glist canvas')].map((c, i) => { const d = Math.min(devicePixelRatio || 1, 2), b = ids.length > 1 ? 160 : 300; c.width = b * d; c.height = b * .55 * d; return [c, ids[i]]; });
    guideAt = performance.now() / 1000;
    $('#guide').showModal(); $('#guide').scrollTop = 0;
  }
  $('#guide').addEventListener('close', () => {
    guideOn = [];
    if (guideResume && curMode === 'pause' && $('#paused').hidden) ex.app_pause(appH, 0);
    guideResume = false;
  });
  function powerDemo(c, W0, H0, id, time) {
    const p = (time / 3.2) % 1, k = W0 / 200; c.save(); c.scale(k, k); const h = H0 / k, ph = (a, b) => Math.max(0, Math.min(1, (p - a) / (b - a)));
    c.fillStyle = '#29406b'; c.fillRect(0, 0, 200, h); c.fillStyle = '#3f5f82'; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= 200; x += 10) c.lineTo(x, h * .7 + Math.sin(x * .04) * 5); c.lineTo(200, h); c.fill();
    const pk = (t, x, y, r, mood) => { c.save(); c.translate(x, y); drawPimkin(c, t, r, {mood}); c.restore(); };
    const ic = (i, x, y, r, a = 0) => { c.save(); c.translate(x, y); c.rotate(a); drawPower(c, i, r); c.restore(); };
    const bang = (x, y, q, col, R = 26) => { if (q <= 0 || q >= 1) return; c.globalAlpha = 1 - q; for (let i = 0; i < 9; i++) { const a = i * .7, d = R * (.4 + q * 1.3); c.save(); c.translate(x + Math.cos(a) * d, y + Math.sin(a) * d + q * q * 14); c.rotate(a + q * 5); c.fillStyle = col; c.fillRect(-4, -2, 8 * (1 - q * .5), 4); c.restore(); } c.globalAlpha = 1; };
    const tap = (x, y, q) => { if (q <= 0 || q >= 1) return; c.globalAlpha = 1 - q; c.lineWidth = 3; c.strokeStyle = '#fff'; c.beginPath(); c.arc(x, y, 10 + q * 24, 0, TAU); c.stroke(); c.globalAlpha = 1; };
    const bob = Math.sin(time * 2) * 1.5;
    if (id === 'pin') { pk(3, 52, 40 + bob, 24); if (p < .45) pk(7, 103, 48, 30, p > .25 ? 'scared' : null); pk(1, 152, 36 - bob, 18); const q = ph(.08, .42); if (p < .55) ic('pin', 142 - q * 22, h - 4 - q * 34, 16, Math.PI + .3); tap(103, 48, ph(.44, .7)); bang(103, 48, ph(.45, .85), CAST[7].c, 32); }
    if (id === 'rocket') { const hit = .45; if (p < hit) { pk(4, 72, 34, 23, p > .2 ? 'scared' : null); pk(2, 104, 28, 17, p > .2 ? 'scared' : null); pk(6, 132, 42, 25, p > .2 ? 'scared' : null); pk(0, 98, 58, 16); ic('rocket', 100, h + 12 - ph(.08, hit) * (h - 56), 15, -.6); } pk(1, 24, 24 + bob, 15); pk(3, 180, 26 - bob, 16); const q = ph(hit, .95); if (q > 0 && q < 1) { c.globalAlpha = 1 - q; for (const [r, col] of [[46, '#a32438'], [36, '#f78c2d'], [23, '#ffd35a'], [11, PAPER]]) { c.fillStyle = col; c.beginPath(); c.arc(102, 42, r * (.6 + q * .9), 0, TAU); c.fill(); } c.globalAlpha = 1; } }
    if (id === 'wild') { if (p < .45) { pk(4, 100, 40, 24); ic('wild', 100, h + 14 - ph(.08, .45) * (h - 68), 16, time * 3); } else pk(5, 100, 42, 24 + 7 * Math.min(1, ph(.45, .55) * 1.2), 'happy'); tap(100, 42, ph(.45, .8)); pk(2, 40, 32 + bob, 18); pk(1, 160, 30 - bob, 16); }
    if (id === 'sniper') { const q = ph(.45, 1); if (p < .45) { pk(5, 100, 76, 20, 'scared'); pk(0, 100, 46, 14); pk(2, 100, 21, 14, 'scared'); c.strokeStyle = '#ff5a4a'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(100, h); c.lineTo(100, 0); c.stroke(); } else { c.globalAlpha = 1 - q; c.strokeStyle = '#fff'; c.lineWidth = 9 * (1 - q); c.beginPath(); c.moveTo(100, h); c.lineTo(100, 0); c.stroke(); c.globalAlpha = 1; bang(100, 76, q, CAST[5].c); bang(100, 46, q, CAST[0].c); bang(100, 21, q, CAST[2].c); } pk(4, 48, 34 + bob, 22); pk(3, 154, 36 - bob, 20); }
    if (id === 'pump') { const q = ph(.42, .56), a = p < .42 ? Math.max(0, Math.sin(p * 46)) * 2 : 0; if (p < .42) pk(3, 82, 44, 22 + a); else pk(4, 82, 44, 22 + q * 9, 'happy'); ic('pump', 150, 56 + a * 2, 28); tap(82, 44, ph(.4, .75)); }
    if (id === 'twister') { const a = time * 3.4; [[1, 0], [4, 1], [2, 2], [4, 3.2], [3, 4.4]].forEach(([t, o]) => pk(t, 100 + Math.cos(a + o * 1.25) * 58, h * .5 + Math.sin(a + o * 1.25) * h * .27, t === 4 ? 18 : 15, t % 2 ? 'scared' : 'happy')); ic('twister', 100, h * .5, 20); }
    c.restore();
  }

  // ---- 26 WASM `extern service` imports ----
  const env = {
    gl_begin(s, ox, oy, time) {
      gl.begin(s, ox, oy, time);
    },
    gl_flush_quads(ptr, len, quadCount) {
      const g = gl.g;
      const verts = readU32(ptr, len);
      g.useProgram(gl.quadP.p);
      g.uniform4fv(gl.quadP.u.view, gl.view);
      g.uniform1i(gl.quadP.u.t0, 0); g.uniform1i(gl.quadP.u.t1, 1); g.uniform1i(gl.quadP.u.t2, 2);
      g.bindVertexArray(gl.qvao);
      g.bindBuffer(g.ARRAY_BUFFER, gl.qbuf);
      g.bufferData(g.ARRAY_BUFFER, gl.qf.byteLength, g.DYNAMIC_DRAW);
      g.bufferSubData(g.ARRAY_BUFFER, 0, verts);
      g.drawElements(g.TRIANGLES, (quadCount >>> 0) * 6, g.UNSIGNED_SHORT, 0);
      gl.calls++;
    },
    gl_flush_balls(ptr, len, ballCount, mr, mg, mb, ma, wr, wg, wb, wa) {
      const g = gl.g, u = gl.ballP.u;
      const insts = readF32(ptr, len);
      gl.moon = [mr, mg, mb, ma];
      gl.warm = [wr, wg, wb, wa];
      g.useProgram(gl.ballP.p);
      g.uniform4fv(u.view, gl.view);
      g.uniform1i(u.t0, 0); g.uniform1i(u.t1, 1);
      g.uniform4fv(u.moon, gl.moon); g.uniform4fv(u.warm, gl.warm); g.uniform1f(u.time, gl.time);
      g.bindVertexArray(gl.bvao);
      g.bindBuffer(g.ARRAY_BUFFER, gl.bbuf);
      g.bufferData(g.ARRAY_BUFFER, gl.bf.byteLength, g.DYNAMIC_DRAW);
      g.bufferSubData(g.ARRAY_BUFFER, 0, insts);
      g.drawElementsInstanced(g.TRIANGLES, gl.bcount, g.UNSIGNED_SHORT, 0, ballCount >>> 0);
      gl.calls++;
    },
    gl_set_layout(s, u, ox, oy, wide) {
      document.documentElement.classList.toggle('wide', wide !== 0);
      const r = document.documentElement.style;
      r.setProperty('--s', s.toFixed(4)); r.setProperty('--u', u.toFixed(3));
      r.setProperty('--fx', ox.toFixed(1) + 'px'); r.setProperty('--fy', oy.toFixed(1) + 'px');
      r.setProperty('--fw', (W * s).toFixed(1) + 'px');
    },

    audio_upload(sndId, ptr, len, sr) { audio.upload(sndId, readF32(ptr, len), sr >>> 0); },
    audio_play(sndId, vol, rate, delay, isMusic) { audio.play(sndId, vol, rate, delay, isMusic !== 0); },
    audio_set_music_gain(gain) { if (audio.ac && audio.mus) audio.mus.gain.setTargetAtTime(gain, audio.ac.currentTime, .3); },
    audio_time() { return audio.ac && audio.ac.state === 'running' ? audio.ac.currentTime : -1; },
    audio_wake() { audio.wake(); },
    audio_sleep() { audio.sleep(); },
    audio_set_volume(v) { audio.setVol(v); },

    ui_set_mode(mode) {
      curMode = MODES[mode] || 'title';
      document.body.className = curMode;
      $('#title').hidden = curMode !== 'title';
      $('#paused').hidden = curMode !== 'pause' || $('#pick').open || $('#guide').open || $('#dlg').open;
      if (curMode !== 'end') $('#end').hidden = true;
    },
    ui_hud(scoreBi, bestBi, rivalBi, level, dailyVal, merges, goalMerges, armed, streak, blitzMode, blitzSecs, goalKind, goalT, goalN, goalHave, combo, invPtr, invLen) {
      const score = Number(scoreBi), bestShow = Number(bestBi), rival = Number(rivalBi);
      const play = curMode === 'play';
      text($('#score'), fmt(score));
      text($('#best'), rival ? 'To beat ' + fmt(rival) : (blitzMode ? 'Blitz best ' : 'Best ') + fmt(bestShow));
      text($('#ln'), level + (dailyVal ? ', daily' : ''));
      const n = Math.max(0, goalMerges - merges), f = Math.min(1, merges / Math.max(1, goalMerges)).toFixed(3);
      if ($('#fill').dataset.f !== f) { $('#fill').dataset.f = f; $('#fill').style.transform = `scaleX(${f})`; }
      text($('#left'), innerWidth < 360 ? n + ' to go' : n === 1 ? '1 merge to go' : n + ' merges to go');
      const u = $('#use'), A = armed >= 0 ? POWERS[armed] : null;
      u.classList.toggle('on', !!A && play);
      u.classList.toggle('go1', armed === 5);
      if (A && u.dataset.id !== A.id) { u.dataset.id = A.id; text(u.querySelector('b'), A.name); text(u.querySelector('span'), A.how); powerPic(u.querySelector('canvas'), A.id); }
      if (!A) u.dataset.id = '';
      const inv = readI32(invPtr, invLen);
      stubs.forEach((b, i) => {
        const p = POWERS[i], k = inv[i] || 0, locked = p.lvl > level && !k, key = k + '|' + locked + '|' + (armed === i);
        if (b.dataset.k === key) return;
        b.dataset.k = key; b.classList.toggle('out', !k); b.setAttribute('aria-pressed', armed === i);
        text(b.lastChild, locked ? 'Lv ' + p.lvl : k); b.lastChild.classList.toggle('lv', locked);
        b.setAttribute('aria-label', `${p.name}, ${locked ? 'arrives at level ' + p.lvl : k + ' left'}. ${p.hint}`);
      });
      const g = $('#goal'); g.hidden = !goalKind;
      if (goalKind) {
        const key = goalKind + ':' + goalT;
        if (goalKey !== key) {
          goalKey = key; const c = g.querySelector('canvas');
          if (goalKind === 1) portrait(c, goalT, {size: 30});
          else if (goalKind === 5) portrait(c, 0, {size: 30});
          else charmPic(c, goalKind === 2 ? 'echo' : goalKind === 3 ? 'bank' : 'bang', 30);
        }
        text(g.querySelector('span'), goalKind === 1 ? `Make ${goalN} ${goalT === KING ? 'King' : CAST[goalT].n}` : goalKind === 5 ? 'Crack 2 Grumps' : goalKind === 2 ? 'Chain of 3' : goalKind === 3 ? '1 bank shot' : '4 in a row');
        text(g.querySelector('b'), goalKind === 4 ? Math.min(4, streak) + ' of 4' : goalKind === 2 ? Math.min(3, combo) + ' of 3' : goalHave + ' of ' + goalN);
      }
      const s = $('#streak'), hot = streak >= 5; s.hidden = streak < 2;
      if (streak > 1) { s.classList.toggle('hot', hot); text(s.firstChild, hot ? 'Fever 2×' : 'Streak'); text(s.lastChild, streak + ' hits'); }
      const c = $('#clock'); c.hidden = !blitzMode;
      if (blitzMode) { const sec = Math.ceil(blitzSecs); text(c, Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')); c.classList.toggle('low', sec <= 15); }
    },
    ui_announce(kind, arg, tPtr, tLen, bPtr, bLen) {
      const el = $('#card');
      text(el.querySelector('h2'), readStr(tPtr, tLen));
      text(el.querySelector('p'), readStr(bPtr, bLen));
      const cvCard = el.querySelector('canvas');
      if (kind === 0) portrait(cvCard, arg, {size: 66, mood: 'happy'});
      else if (kind === 1) powerPic(cvCard, POWER_IDS[arg] || 'twister', 66);
      else charmPic(cvCard, CHARM_IDS[arg] || 'bang', 66);
    },
    ui_card_visible(on) { $('#card').classList.toggle('on', on !== 0); },
    ui_cheer(pid) { const b = stubs[pid]; if (b) { b.classList.remove('got'); void b.offsetWidth; b.classList.add('got'); } },
    ui_open_pick(offPtr, offLen, ownPtr, ownLen) {
      const offers = [...readI32(offPtr, offLen)], owned = [...readI32(ownPtr, ownLen)];
      pickAt = performance.now();
      $('#paused').hidden = true;
      $('#plist').innerHTML = offers.map(ci => {
        const c = CHARMS[ci], own = owned[ci] || 0;
        return `<button data-c="${ci}">${own ? `<span class="tag2">Lv ${own + 1}</span>` : ''}<canvas></canvas><b>${c.name}</b><span>${c.what}</span></button>`;
      }).join('');
      document.querySelectorAll('#plist button').forEach(b => {
        const ci = +b.dataset.c;
        charmPic(b.querySelector('canvas'), CHARMS[ci].id, 84);
        b.onclick = () => { if (performance.now() - pickAt < 650) return; $('#pick').close(); ex.app_choose_charm(appH, ci); };
      });
      $('#pick').classList.remove('live'); $('#pick').showModal();
      setTimeout(() => $('#pick').classList.add('live'), 650);
    },
    ui_open_guide(pid, tPtr, tLen) {
      $('#paused').hidden = true;
      openGuide([POWER_IDS[pid]], readStr(tPtr, tLen));
    },
    ui_charm_row(ptr, len) {
      const owned = readI32(ptr, len);
      const el = $('.charms'), info = $('#charmInfo'); el.innerHTML = ''; text(info, '');
      CHARMS.forEach((c, i) => {
        const n = owned[i] || 0; if (!n) return;
        const k = document.createElement('canvas'), b = document.createElement('button');
        b.append(k, c.name + (n > 1 ? ' ×2' : '')); b.onclick = () => text(info, c.what);
        charmPic(k, c.id, 32); el.append(b); if (!info.textContent) text(info, c.what);
      });
    },
    ui_game_over(scoreBi, level, top, reasonTime, isRec, oldBestBi, mergesLeft, rivalBi, blitz, dailyVal, maxCombo, maxStreak, banks, golds) {
      const score = Number(scoreBi), old = Number(oldBestBi), rival = Number(rivalBi);
      wasRecord = isRec !== 0;
      $('#use').classList.remove('on');
      text($('#endTitle'), reasonTime ? "Time's up!" : 'The flags are down');
      text($('#endScore'), fmt(score));
      $('#endStats').innerHTML = [
        maxCombo > 1 && `Best chain <b>${maxCombo}</b>`,
        maxStreak > 1 && `Streak <b>${maxStreak}</b>`,
        banks && `Bank shots <b>${banks}</b>`,
        golds && `Golden <b>${golds}</b>`,
      ].filter(Boolean).map(s => `<span>${s}</span>`).join('');
      const gap = old - score;
      const vs = rival ? (score > rival ? `You beat the challenge by ${fmt(score - rival)}. Send it back!` : `${fmt(rival - score)} points short of the challenge.`) : '';
      const note = vs || (wasRecord ? (blitz ? 'New Blitz record!' : 'New best score!') : gap <= Math.max(300, old * .15) ? `Only ${fmt(gap)} points off your best.` : !reasonTime && mergesLeft <= 5 ? `${mergesLeft === 1 ? 'One merge' : mergesLeft + ' merges'} away from level ${level + 1}. So close!` : '');
      text($('#endNote'), `${note ? note + ' ' : ''}You reached level ${level} with ${CAST[top].n} as your biggest.${dailyVal ? ` Today's best: ${fmt(daily.best || score)}.${daily.run > 1 ? ` ${daily.run} days running.` : ''}` : ''}`);
      leaveCookie();
      portrait($('#endFace'), top, {size: 120, mood: reasonTime || wasRecord ? 'happy' : 'scared'});
      posterReady = null;
      const wSnap = getWorldSnapshot();
      setTimeout(() => {
        if (curMode !== 'end') return;
        $('#end').hidden = false;
        posterReady = posterFile(wSnap, wasRecord);
        posterReady.then(f => { posterReady.file = f; });
      }, reasonTime ? 750 : 1050);
    },
    ui_title_info(hasSaved, bestBi, bestBlitzBi, dailyBestBi, hasDailyToday) {
      const b = Number(bestBi), bb = Number(bestBlitzBi), db = Number(dailyBestBi);
      text($('#bPlay'), hasSaved ? 'Continue' : 'Play');
      $('#bNew').hidden = !hasSaved;
      $('#titleBest').hidden = !b && !bb;
      text($('#titleBest'), [b && 'Best ' + fmt(b), bb && 'Blitz ' + fmt(bb)].filter(Boolean).join(',  '));
      text($('#bDaily'), hasDailyToday ? 'Daily ' + fmt(db) : 'Daily run');
    },
    vibrate(ms) { try { navigator.vibrate?.(ms); } catch { /* not allowed */ } },
    save_run(slot, ptr, len) {
      const k = slot === 2 ? 'runVs' : slot === 1 ? 'runDaily' : 'run';
      store.set(k, readStr(ptr, len));
      store.set('made', made);
    },
    clear_run(slot) {
      const k = slot === 2 ? 'runVs' : slot === 1 ? 'runDaily' : 'run';
      store.set(k, null);
    },
    save_meta(key, valBi) {
      const val = Number(valBi);
      if (key === 0) store.set('best', best = val);
      else if (key === 1) store.set('bestBlitz', bestBlitz = val);
      else if (key === 2) { for (let t = 1; t <= KING; t++) if (val & (1 << t)) met[t] = 1; store.set('met', met); }
      else if (key === 3) {
        POWER_IDS.forEach((id, i) => { if (val & (1 << i)) knows[id] = 1; });
        if (val & (1 << 6)) knows.swap = 1;
        store.set('knows', knows);
      }
    },
    save_made(t, count) { made[t] = count; store.set('made', made); },
    save_daily(day, dbBi, prevBi, prevDay, run) {
      daily = {day, best: Number(dbBi), prev: Number(prevBi), prevDay, run};
      store.set('daily', daily);
    },
  };

  // Instantiate Blood WASM
  const res = await fetch('./pimkin.wasm');
  const bytes = await res.arrayBuffer();
  const {instance} = await WebAssembly.instantiate(bytes, {env});
  ex = instance.exports;
  if (ex.__wasm_call_ctors) ex.__wasm_call_ctors();
  scratchPtr = ex.blood_alloc(scratchSize, 8) >>> 0;
  layoutPtr = ex.blood_alloc(11 * 8, 8) >>> 0;

  appH = ex.app_new(Date.now() >>> 0, calm ? 1 : 0, touch ? 1 : 0);

  // Sync persisted metadata into Blood
  function pushMeta() {
    let metMask = 6;
    for (let t = 1; t <= KING; t++) if (met[t]) metMask |= (1 << t);
    let knowsMask = knows.swap ? (1 << 6) : 0;
    POWER_IDS.forEach((id, i) => { if (knows[id]) knowsMask |= (1 << i); });
    const madePtr = ex.blood_alloc(12 * 4, 4) >>> 0;
    const mv = new Int32Array(ex.memory.buffer, madePtr, 12);
    for (let t = 0; t < 12; t++) mv[t] = made[t] || 0;
    ex.app_init_meta(
      appH, BigInt(best), BigInt(bestBlitz), metMask >>> 0, knowsMask >>> 0,
      daily.day || 0, BigInt(daily.best || 0), BigInt(daily.prev || 0), daily.prevDay || 0, daily.run || 0,
      store.get('run', null) ? 1 : 0, madePtr, 12
    );
    ex.blood_free(madePtr, 12 * 4);
    ex.app_set_settings(appH, soundOn ? 1 : 0, extraOn ? 1 : 0, musicOn ? 1 : 0, vibrateOn ? 1 : 0, volVal);
  }
  pushMeta();

  // Register baked Canvas2D atlas UVs & glyphs into Blood
  function syncAtlas() {
    for (let t = 0; t <= KING; t++) {
      const b = gl.uv['b' + t];
      if (b) ex.app_register_uv(appH, t, b[0], b[1], b[2], b[3], b[4]);
      for (let m = 0; m < MOODS.length; m++) {
        const f = gl.uv['f' + t + MOODS[m]];
        if (f) ex.app_register_uv(appH, 12 + t * 5 + m, f[0], f[1], f[2], f[3], f[4]);
      }
      const e = gl.uv['e' + t];
      if (e) ex.app_register_uv(appH, 72 + t, e[0], e[1], e[2], e[3], e[4]);
    }
    PROP_ORDER.forEach((k, i) => {
      const u = gl.uv[k];
      if (u) ex.app_register_uv(appH, 84 + i, u[0], u[1], u[2], u[3], u[4]);
    });
    POWER_IDS.forEach((id, i) => {
      const u = gl.uv['p' + id];
      if (u) ex.app_register_uv(appH, 96 + i, u[0], u[1], u[2], u[3], u[4]);
    });
    const sw = gl.uv.sweat;
    if (sw) ex.app_register_uv(appH, 102, sw[0], sw[1], sw[2], sw[3], sw[4]);
    for (const ch of Object.keys(gl.adv)) {
      const cp = ch.codePointAt(0);
      const g = gl.uv['g' + ch], o = gl.uv['o' + ch];
      ex.app_register_glyph(
        appH, cp, gl.adv[ch],
        g ? g[0] : 0, g ? g[1] : 0, g ? g[2] : 0, g ? g[3] : 0,
        o ? o[0] : 0, o ? o[1] : 0, o ? o[2] : 0, o ? o[3] : 0
      );
    }
  }

  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:var(--st) var(--sr) var(--sb) var(--sl)';
  document.body.append(probe);
  function resize() {
    const vw = innerWidth, vh = innerHeight, p = getComputedStyle(probe);
    const safeT = parseFloat(p.paddingTop) || 0, safeB = (parseFloat(p.paddingBottom) || 0) * .72;
    if (!vw || !vh) return;
    const dpr = Math.min(devicePixelRatio || 1, quality);
    gl.resize(Math.round(vw * dpr), Math.round(vh * dpr));
    ex.app_resize(appH, vw, vh, safeT, safeB, dpr);
    ex.app_get_layout(appH, layoutPtr, 11);
    const lv = new Float64Array(ex.memory.buffer, layoutPtr, 11);
    curLayout = {s: lv[0], u: lv[1], wide: lv[2] !== 0, ox: lv[3], oy: lv[4], vw: lv[5], vh: lv[6], l: lv[7], r: lv[8], t: lv[9], b: lv[10]};
    const want = curLayout.s * dpr, k = want / gl.bakedAt;
    if (!gl.bakedAt) { gl.bake(want); syncAtlas(); }
    else if (k > 1.12 || k < .45) {
      clearTimeout(bakeT);
      bakeT = setTimeout(() => { if (!lost) { gl.bake(curLayout.s * dpr); syncAtlas(); } }, curMode === 'play' ? 1200 : 200);
    }
  }
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; ex.app_pause(appH, 1); });
  cv.addEventListener('webglcontextrestored', () => { gl.setup(); gl.bake(curLayout.s * Math.min(devicePixelRatio || 1, quality)); syncAtlas(); lost = false; });

  // ---- Album & Transfer ----
  const starLine = t => { const n = made[t] || 0, k = starsAt(t, n), next = [1, 4, 12][k]; return `<span class="stars" role="img" aria-label="${k} of 3 stars">${[0, 1, 2].map(i => `<svg viewBox="-1.1 -1.1 2.2 2.2"><path class="${i < k ? 'on' : ''}" d="M0-1 .29-.4.95-.31.48.15.59.81 0 .5-.59.81-.48.15-.95-.31-.29-.4Z"/></svg>`).join('')}</span><small>${next ? `${n} of ${STAR[t] * next} for the next star` : `${n} made, all stars won`}</small>`; };
  const flash = (b, s) => { const was = b.dataset.was || (b.dataset.was = b.textContent); text(b, s); clearTimeout(b._t); b._t = setTimeout(() => text(b, was), 2200); };
  async function copyCode(b) { store.set('made', made); try { await navigator.clipboard.writeText(exportCode(true)); flash(b, 'Copied'); } catch { flash(b, "Couldn't copy"); } }
  function openAlbum() {
    ex.app_pause(appH, 1);
    text($('#metCount'), `${Object.keys(met).length} of 11 pimkins met`);
    $('#album').innerHTML = CAST.slice(1).map((p, i) => { const t = i + 1, m = met[t]; return `<div><canvas></canvas><b>${m ? p.n : '?'}</b>${value(t)}<br>${m ? p.bio : `Merge two ${met[t - 1] ? CAST[t - 1].n : value(t - 1) + 's'} to meet them.`}${m ? starLine(t) : ''}</div>`; }).join('');
    document.querySelectorAll('#album canvas').forEach((c, i) => portrait(c, i + 1, {locked: !met[i + 1]}));
    let m = $('#move');
    if (!m) {
      m = document.createElement('details');
      m.innerHTML = '<summary>Move progress between devices</summary><div id="move"><p>Copy your code here, then paste it on the other device. The better score is always kept.</p><button class="go alt" id="mvCopy">Copy my code</button><input id="mvIn" aria-label="Paste a code" placeholder="Paste a code" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="go alt teal" id="mvGo">Use this code</button></div>';
      $('#dlg').append(m);
      $('#mvCopy').onclick = e => copyCode(e.currentTarget);
      $('#mvGo').onclick = e => {
        if (importCode($('#mvIn').value)) {
          best = store.get('best', 0); bestBlitz = store.get('bestBlitz', 0); met = store.get('met', met); made = store.get('made', made); knows = store.get('knows', knows); daily = store.get('daily', daily);
          pushMeta(); $('#dlg').close(); openAlbum();
        } else flash(e.currentTarget, "That code isn't complete");
      };
    }
    $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }

  // ---- Share ----
  async function share() {
    const w = getWorldSnapshot(), ready = posterReady || (posterReady = posterFile(w, wasRecord));
    const got = await shareNative(w, posterReady.file || null); if (got !== 'unavailable') return;
    const file = await ready; if (shareUrl) URL.revokeObjectURL(shareUrl);
    if (file) { shareUrl = URL.createObjectURL(file); $('#shareImg').src = shareUrl; }
    text($('#shareHint'), 'Send the picture, or the link so a friend can try the same balloons.');
    $('#shareDlg').showModal();
  }
  const savePoster = f => { const a = document.createElement('a'); a.href = shareUrl; a.download = f.name; a.click(); };
  $('#bShareCopy').onclick = async e => { const b = e.currentTarget, f = await posterReady; try { await navigator.clipboard.write([new ClipboardItem({'image/png': f})]); flash(b, 'Copied'); } catch { savePoster(f); flash(b, 'Saved instead'); } };
  $('#bShareSave').onclick = async () => savePoster(await posterReady);
  $('#bShareTxt').onclick = async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(shareText(getWorldSnapshot())); flash(b, 'Copied'); } catch { flash(b, "Couldn't copy"); } };

  // ---- Start / Resume helpers ----
  function startRun(o = {}) {
    const seed = o.day ? o.day * 31 : o.seed ?? (query.has('seed') ? +query.get('seed') : (Math.random() * 2 ** 32) >>> 0);
    ex.app_start(appH, seed >>> 0, o.blitz ? 1 : 0, o.day || 0, BigInt(o.rival || 0));
  }
  function resumeRun(k) {
    const d = store.get(k, null); if (!d) return false;
    const b = enc.encode(d);
    if (b.length > scratchSize) return false;
    new Uint8Array(ex.memory.buffer, scratchPtr, b.length).set(b);
    return ex.app_resume(appH, scratchPtr, b.length) !== 0;
  }

  // ---- Input forwarding straight to Blood ----
  addEventListener('pointermove', e => ex.app_pointer_move(appH, e.clientX, e.clientY));
  cv.addEventListener('pointerdown', e => {
    try { cv.setPointerCapture(e.pointerId); } catch { /* released */ }
    ex.app_pointer_down(appH, e.clientX, e.clientY, e.button);
  });
  cv.addEventListener('pointerup', e => ex.app_pointer_up(appH, e.clientX, e.clientY));
  cv.addEventListener('pointercancel', () => ex.app_pointer_cancel(appH));
  addEventListener('contextmenu', e => { if (e.target.closest?.('input')) return; e.preventDefault(); ex.app_context_menu(appH); });
  for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, e => e.preventDefault(), {passive: false});
  addEventListener('keydown', e => {
    const k = e.key;
    if ($('#pick').open) { if (k >= '1' && k <= '3') { const btn = document.querySelectorAll('#plist button')[k - 1]; btn?.click(); } return; }
    if (document.querySelector('dialog[open]')) return;
    if (k === 'm' || k === 'M') return hush();
    if (k === 'b' || k === 'B') return flip('setMusic');
    if (k === 'Escape') { ex.app_key_down(appH, 6, e.shiftKey ? 1 : 0); return; }
    if (k === 'p' || k === 'P') { ex.app_key_down(appH, 5, e.shiftKey ? 1 : 0); return; }
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') ex.app_key_down(appH, 1, e.shiftKey ? 1 : 0);
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') ex.app_key_down(appH, 2, e.shiftKey ? 1 : 0);
    else if (k === ' ' || k === 'ArrowUp') { if (document.activeElement?.tagName === 'BUTTON' && k === ' ') return; e.preventDefault(); ex.app_key_down(appH, 3, e.shiftKey ? 1 : 0); }
    else if (k === 'x' || k === 'X' || k === 'ArrowDown') ex.app_key_down(appH, 4, e.shiftKey ? 1 : 0);
    else if (k >= '1' && k <= '6') ex.app_key_down(appH, 10 + (+k - 1), e.shiftKey ? 1 : 0);
  });
  addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') ex.app_key_up(appH, 1, e.shiftKey ? 1 : 0);
    if (k === 'arrowright' || k === 'd') ex.app_key_up(appH, 2, e.shiftKey ? 1 : 0);
  });
  addEventListener('blur', () => ex.app_blur(appH));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { ex.app_pause(appH, 1); audio.sleep(); leaveCookie(); } else if (audio.ac) audio.wake(); });
  addEventListener('pagehide', () => ex.app_save_now(appH));
  addEventListener('resize', resize); visualViewport?.addEventListener('resize', resize);

  // ---- Settings & Buttons ----
  function syncSettings() {
    ex.app_set_settings(appH, soundOn ? 1 : 0, extraOn ? 1 : 0, musicOn ? 1 : 0, vibrateOn ? 1 : 0, volVal);
  }
  const SETTINGS = {
    setSound: [() => soundOn, v => { soundOn = v; store.set('mute', !v); syncSettings(); }],
    setExtra: [() => extraOn, v => { extraOn = v; store.set('extra', v); syncSettings(); }],
    setMusic: [() => musicOn, v => { musicOn = v; store.set('tune', v); syncSettings(); }],
    setBuzz: [() => vibrateOn, v => { vibrateOn = v; store.set('vibrate', v); syncSettings(); if (v) try { navigator.vibrate?.(30); } catch {} }],
  };
  function showSettings() {
    for (const [id, [get]] of Object.entries(SETTINGS)) $('#' + id).checked = get();
    $('#setVol').value = Math.round(volVal * 100);
    $('#setExtra').disabled = !soundOn;
    $('#setVol').disabled = !soundOn && !musicOn;
  }
  // Add runtime switcher inside Settings dialog so users can switch between Blood WASM and JS anytime
  const swRow = document.createElement('label');
  swRow.className = 'opt';
  swRow.innerHTML = '<span><b>Blood WASM engine</b>Compiled from Blood to WebAssembly</span><input type="checkbox" role="switch" id="setWasm" checked>';
  $('#setDlg').append(swRow);
  $('#setWasm').onchange = e => {
    const u = new URL(location.href);
    if (e.target.checked) u.searchParams.set('wasm', '1'); else u.searchParams.delete('wasm');
    location.href = u.toString();
  };

  function openSettings() { showSettings(); $('#setDlg').showModal(); }
  for (const [id, [, set]] of Object.entries(SETTINGS)) $('#' + id).onchange = e => { set(e.target.checked); showSettings(); audio.wake(); };
  $('#setVol').oninput = e => { volVal = e.target.value / 100; store.set('volume', volVal); syncSettings(); };
  $('#rowBuzz').hidden = !navigator.vibrate || !touch;
  const flip = id => { const [get, set] = SETTINGS[id]; set(!get()); audio.wake(); };
  function hush() { if (soundOn || musicOn) { if (soundOn) flip('setSound'); if (musicOn) flip('setMusic'); } else flip('setSound'); }
  function sure(b, go) { let t = 0; const was = b.textContent; b.onclick = () => { if (t) { clearTimeout(t); t = 0; text(b, was); go(); return; } text(b, 'Tap again to lose this run'); t = setTimeout(() => { t = 0; text(b, was); }, 3000); }; }
  const click = (id, f) => { $(id).onclick = f; }, close = id => () => $(id).close();
  const dailySave = () => { try { return JSON.parse(store.get('runDaily', null) || '{}').daily === dayId(); } catch { return false; } };

  click('#bPlay', () => { if (!resumeRun('run')) startRun(); });
  click('#bBlitz', () => startRun({blitz: true}));
  sure($('#bNew'), () => startRun());
  sure($('#bRestart'), () => ex.app_again(appH, dayId(), (Math.random() * 2 ** 32) >>> 0));
  click('#bAgain', () => ex.app_again(appH, dayId(), (Math.random() * 2 ** 32) >>> 0));
  click('#bHome', () => ex.app_go_title(appH, dayId()));
  click('#bQuit', () => ex.app_go_title(appH, dayId()));
  click('#bShare', share);
  click('#bPause', e => { e.currentTarget.blur(); ex.app_pause(appH, 1); });
  click('#bResume', () => ex.app_pause(appH, 0));
  click('#bDaily', () => {
    const y = dayId(-1), t = daily.day === dayId(), prev = t ? (daily.prevDay === y ? daily.prev : 0) : daily.day === y ? daily.best : 0, rows = [];
    if (t) rows.push(['Your best today', fmt(daily.best)]);
    if (prev) rows.push(['Yesterday', fmt(prev)]);
    if (daily.run > 1 && (t || daily.day === y)) rows.push(['Days in a row', daily.run]);
    $('#dstats').innerHTML = rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    text($('#bDailyGo'), dailySave() ? 'Continue today' : t ? 'Play it again' : "Play today's run");
    $('#dailyDlg').showModal();
  });
  click('#bDailyGo', () => { $('#dailyDlg').close(); if (!(dailySave() && resumeRun('runDaily'))) startRun({day: dayId()}); });
  for (const [b, d] of [['#bDailyX', '#dailyDlg'], ['#bShareX', '#shareDlg'], ['#bClose', '#dlg'], ['#bInstallX', '#installDlg'], ['#bVsX', '#vsDlg'], ['#bSetX', '#setDlg']]) click(b, close(d));
  for (const b of ['#bAlbum', '#bAlbum2', '#bAlbum3']) click(b, openAlbum);
  for (const b of ['#bSet', '#bSet2']) click(b, openSettings);
  click('#bCancel', e => { ex.app_cancel_armed(appH); e.currentTarget.blur(); });
  click('#bGo', e => { ex.app_trigger_twister(appH); e.currentTarget.blur(); });
  click('#bGuide', () => openGuide(POWER_IDS));
  click('#bGot', () => { if (performance.now() / 1000 - guideAt > .5) $('#guide').close(); });
  click('#bCode', e => copyCode(e.currentTarget));
  $('#pick').addEventListener('cancel', e => e.preventDefault());

  const offer = () => { const k = canInstall(); for (const b of ['#bInstall', '#bInstall2', '#bInstall3']) $(b).hidden = !k; };
  const doInstall = () => { if (canInstall() === 'prompt') install(); else { leaveCookie(); $('#inAppNote').hidden = !inApp; $('#installDlg').showModal(); } };
  for (const b of ['#bInstall', '#bInstall2', '#bInstall3']) click(b, doInstall);
  onInstallChange(offer); offer();
  if (document.fullscreenEnabled && !installed()) {
    $('#bFull').hidden = false;
    click('#bFull', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({navigationUI: 'hide'}).catch(() => {}));
    document.addEventListener('fullscreenchange', () => text($('#bFull'), document.fullscreenElement ? 'Leave full screen' : 'Full screen'));
  }
  if (touch) text($('#keys'), 'Drag to aim and let go to fire. Tap the pimkin on the cart to swap. Drag down to the grass to cancel a shot.');

  // ---- Main RAF loop driving Blood `app_frame` ----
  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    if (lost || !curLayout) { last = now; return; }
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    ex.app_frame(appH, dt, dayId(), dayId(-1));
    for (const [i, [c, id]] of guideOn.entries()) {
      const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0);
      powerDemo(x, c.width, c.height, id, now / 1000 + i * .55 - guideAt);
    }
    if (curMode === 'title' && !document.querySelector('dialog[open]')) applyUpdate();
  }

  text($('#ver'), 'Pimkin ' + VERSION);
  resize();
  ex.app_demo(appH, dayId());
  requestAnimationFrame(loop);
  register(); leaveCookie();
  (window.requestIdleCallback || setTimeout)(() => ex.app_prepare_audio(appH));

  const vs = readChallenge(query.get('vs'));
  if (vs) {
    history.replaceState(null, '', location.pathname + '?wasm=1');
    $('#vsScore').textContent = fmt(vs.score);
    text($('#vsNote'), `A friend scored this${vs.blitz ? ' in a 2-minute Blitz' : ''}. You get the same balloons in the same order.`);
    click('#bVsGo', () => { $('#vsDlg').close(); startRun({seed: vs.seed, rival: vs.score, blitz: vs.blitz}); });
    $('#vsDlg').showModal();
  } else if (query.get('go') === 'daily') {
    $('#bDaily').click();
  }

  window.pimkin = {
    version: VERSION,
    engine: 'blood-wasm',
    get mode() { return curMode; },
    get world() { return getWorldSnapshot(); },
    get layout() { return curLayout; },
    get calls() { return ex.app_get_calls(appH) >>> 0; },
    start: (fresh, o = {}) => startRun(o),
    gl,
    snd: audio,
    wasm: {exports: ex, handle: appH},
    posterFile: () => posterFile(getWorldSnapshot(), true),
  };
}
