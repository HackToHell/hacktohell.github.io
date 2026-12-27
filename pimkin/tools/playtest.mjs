// Headless playtest: runs the engine from index.html with bots of different skill and reports the difficulty curve.
// Usage: node tools/playtest.mjs [games per bot] [max shots] [bot name, or all] [TUNE overrides as JSON]
// Games are seeded, so a run repeats exactly, and use 4 low-priority workers so the computer stays
// responsive (set PLAYTEST_WORKERS to change that).
import fs from 'node:fs';
import os from 'node:os';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1];
const {World, LINE, KING, W, TUNE} = new Function(src + ';return {World,LINE,KING,W,TUNE}')();

Object.assign(TUNE, JSON.parse(process.argv[5]||'{}'));
const WORKERS = Math.max(1, +process.env.PLAYTEST_WORKERS || 4);
if(isMainThread) os.setPriority(19);
const GAMES = +process.argv[2] || 20, CAP = +process.argv[3] || 700;
let rs = 1; const rand = () => { rs=(rs*1664525+1013904223)>>>0; return rs/4294967296; };
const gauss = () => Math.sqrt(-2*Math.log(1-rand()*.9999))*Math.cos(6.283*rand());

// Rate a shot from its predicted contact, the way a person eyeballs the dotted guide.
function rate(w, a){
  const t = w.trace(a), me = w.loaded; let s = -t.y*.06;
  if(t.hit && t.hit.t===me) s += 60;
  for(const b of w.bodies) if(b.t===me){ const gap = Math.hypot(b.x-t.x,b.y-t.y)-b.r-t.r; s += Math.max(0,22-gap*.5); }
  if(t.hit && t.hit.t>0) s -= Math.abs(t.hit.t-me)*1.5;
  return s;
}
const BOTS = {
  // fires anywhere
  masher:  {think:.7, choose: () => (rand()*2-1)*1.2},
  // aims at matches, wobbles, sometimes just shoots, forgets powers half the time
  casual:  {think:1.6, wobble:.07, lapse:.2, power:.5},
  // aims well and uses powers
  focused: {think:1.6, wobble:.015, lapse:.02, power:1, swap:true},
};
function best(w){ let b=-1e9, ba=0; for(let a=-1.3;a<=1.3;a+=.05){ const s=rate(w,a); if(s>b){b=s;ba=a} } return [b,ba]; }
function rescue(w){ // pile is low: spend something
  const low = w.bodies.filter(b=>b.landed&&typeof b.t==='number').sort((p,q)=>(q.y+q.r)-(p.y+p.r))[0]; if(!low) return false;
  if(w.inv.rocket){ w.arm('rocket'); w.setAim(Math.atan2(low.x-W/2, 660-low.y)); return w.fire(); }
  if(w.inv.sniper){ w.arm('sniper'); w.setAim(Math.atan2(low.x-W/2, 660-low.y)); return w.fire(); }
  if(w.inv.pin){ w.arm('pin'); return w.useAt(low.x,low.y); }
  if(w.inv.twister) { w.arm('twister'); return w.fire(); }
  if(w.inv.wild){ w.arm('wild'); w.setAim(Math.atan2(low.x-W/2, 660-low.y)); return w.fire(); }
  return false;
}
const pile = w => Math.max(0,...w.bodies.filter(b=>b.landed&&b.t>0).map(b=>b.y+b.r));
function play(bot, seed){
  rs = seed*7919>>>0; const w = new World(seed), log = {levels:[], uses:0, drops:0, fuse:0, goals:0, charms:0, saves:0, hot:0, banks:0, golds:0, catches:0, zaps:0, maxN:0, swirlMerges:0, swirls:0, nan:false}; let wait=.5, mark=0, markT=0;
  w.newGoal();
  while(!w.dead && w.shots<CAP){
    if(w.offer) w.choose(w.offer[Math.floor(rand()*w.offer.length)]);
    w.step();
    for(const e of w.ev){
      if(e.k==='level'){ log.levels.push({shots:w.shots-mark, secs:w.t-markT, low:pile(w)/w.line}); mark=w.shots; markT=w.t; }
      if(e.k==='use') log.uses++; if(e.k==='gain'||e.k==='catch') log.drops++; if(e.k==='fuse') log.fuse++; if(e.k==='goal') log.goals++; if(e.k==='charm') log.charms++; if(e.k==='saved') log.saves++; if(e.k==='hot') log.hot++;
      if(e.k==='bank') log.banks++; if(e.k==='gold') log.golds++; if(e.k==='catch') log.catches++; if(e.k==='zap') log.zaps++;
      if(e.k==='swirl') log.swirls++; if(e.k==='merge'&&w.swirl>0) log.swirlMerges++;
    }
    w.ev=[]; log.maxN=Math.max(log.maxN,w.bodies.length);
    if(w.bodies.some(b=>!Number.isFinite(b.x+b.y)||b.x<-5||b.x>W+5||b.y<-5)) { log.nan=true; break; }
    wait -= 1/120; if(!w.ready || wait>0) continue;
    wait = bot.think*(.7+rand()*.6);
    if(bot.power && pile(w)>w.line-45 && rand()<bot.power && rescue(w)) continue;
    if(bot.choose) w.setAim(bot.choose());
    else if(rand()<bot.lapse) w.setAim((rand()*2-1)*1.1);
    else { let [s,a]=best(w); if(bot.swap){ w.swap(); const [s2,a2]=best(w); if(s2>s+8) a=a2; else w.swap(); } w.setAim(a+gauss()*bot.wobble); }
    w.fire();
  }
  return {...log, level:w.level, score:w.score, shots:w.shots, top:w.top, mins:w.t/60, dead:w.dead};
}
const q=(a,p)=>{ a=[...a].sort((x,y)=>x-y); return a.length?a[Math.min(a.length-1,Math.floor(a.length*p))]:NaN; };
if(!isMainThread){ parentPort.on('message', ([name,seed]) => parentPort.postMessage(play(BOTS[name],seed))); }
else {
const jobs=[], out={}, names=Object.keys(BOTS).filter(n=>!process.argv[4]||process.argv[4]==='all'||n===process.argv[4]);
for(const n of names){ out[n]=[]; for(let i=0;i<GAMES;i++) jobs.push([n,1000+i*77,i]); }
jobs.sort((a,b)=>names.indexOf(b[0])-names.indexOf(a[0]));
await Promise.all(Array.from({length:Math.min(jobs.length, WORKERS)},()=>new Promise((ok,no)=>{
  const k=new Worker(new URL(import.meta.url),{argv:process.argv.slice(2)}); let job;
  const go=()=>{ job=jobs.shift(); if(job) k.postMessage(job); else k.terminate().then(ok); };
  k.on('message',r=>{ out[job[0]][job[2]]=r; go(); }); k.on('error',no); go();
})));
for(const name of names){
  const R=out[name];
  const m=k=>[.1,.5,.9].map(p=>+q(R.map(r=>r[k]),p).toFixed(1)).join(' / ');
  console.log(`\n${name}  (10% / median / 90% of ${GAMES} games)`);
  console.log(`  level ${m('level')}   minutes ${m('mins')}   shots ${m('shots')}   score ${m('score')}`);
  console.log(`  biggest ${m('top')} (king=${KING})   kings ${R.filter(r=>r.top>=KING).length}   survived cap ${R.filter(r=>!r.dead).length}   most on screen ${m('maxN')}   broken ${R.filter(r=>r.nan).length}`);
  console.log(`  powers gained ${m('drops')}   used ${m('uses')}   fuse shots ${m('fuse')}   merges per swirl ${(R.reduce((a,r)=>a+r.swirlMerges,0)/Math.max(1,R.reduce((a,r)=>a+r.swirls,0))).toFixed(1)}`);
  console.log(`  goals met ${m('goals')}   charms ${m('charms')}   hot streaks ${m('hot')}   saves ${m('saves')}`);
  console.log(`  bank shots ${m('banks')}   golden merges ${m('golds')}   air catches ${m('catches')}   lightning zaps ${m('zaps')}`);
  const n=Math.max(...R.map(r=>r.levels.length)); let s='  level: reached%, shots, secs, pile%  ';
  for(let i=0;i<Math.min(n,16);i++){ const L=R.map(r=>r.levels[i]).filter(Boolean); s+=`\n    ${String(i+1).padStart(2)}  ${String(Math.round(L.length/GAMES*100)).padStart(3)}%  ${q(L.map(l=>l.shots),.5)} shots  ${q(L.map(l=>l.secs),.5).toFixed(0)}s  pile ${Math.round(q(L.map(l=>l.low),.5)*100)}%`; }
  console.log(s);
}
}
