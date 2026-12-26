'use strict';
/* The name shown in the app. It is also in index.html and manifest.webmanifest. */
const NAME = 'Ironhive';

/* ---------- storage ---------- */
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('lift.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lift.' + k, JSON.stringify(v)); } catch { /* full or blocked */ } }
};
let conn = LS.get('conn', null);      // {url, key}
let grid = LS.get('grid', []);        // the 4x tab as shown in the sheet
let cardio = LS.get('cardio', []);
let queue = LS.get('queue', []);      // entries not yet confirmed by the sheet
let S = LS.get('session', null);      // the workout in progress
let rests = LS.get('rests', { main: 180, aux: 120, acc: 90, warm: 45 });
let view = 'home', syncing = false, problem = '', past = [], wake = null, audio = null, ticker = 0, rang = false;
let dir = 'fwd', shown = '';
let form = LS.get('form', { kind: 'Run', effort: 'Easy' });

/* ---------- small helpers ---------- */
const app = document.getElementById('app'), sheetEl = document.getElementById('sheet');
const WEEKS = 21, DAYNAME = ['', 'Monday', 'Tuesday', 'Thursday', 'Friday'];
const BARBELL = /^(squat|bench press|deadlift|ohp|incline press|romanian deadlift|barbell rows)$/i;
const CORE = /^(squat|bench press|deadlift|ohp)$/i;
const PLATES = [[45, '#2b67cc', 100, 17], [25, '#2f8a50', 78, 14], [10, '#97908c', 56, 12], [5, '#e2314a', 44, 10], [2.5, '#e0ab1c', 34, 8]];
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'tap') e.addEventListener('click', v);
    else if (k === 'class') e.className = v;
    else if (k in e && typeof v !== 'object' && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
const s$ = (tag, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); return e; };
const num = s => { const n = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const each = name => /^DB |DB Curl|Hammer|Lateral Raise|DB Raise/i.test(name) ? 'lb each' : 'lb';

/* ---------- reading the plan ---------- */
const cell = (r, c) => String((grid[r - 1] || [])[c - 1] ?? '').trim();
function dayLifts(day) {
  const out = []; let d = 0;
  for (let r = 1; r <= grid.length; r++) {
    const n = cell(r, 1), m = n.match(/^Day (\d)$/);
    if (m) { d = +m[1]; continue; }
    if (d === day && n && n !== 'Accessories' && !/ TM$/.test(n)) out.push({ row: r, name: n, main: / TM$/.test(cell(r - 1, 1)) });
  }
  return out;
}
function lift(row, week) {
  const c = 2 + (week - 1) * 7, name = cell(row, 1), q = queue.find(o => o.type === 'lift' && o.row === row && o.week === week);
  const used = cell(row, c + 6).match(/^Used ([\d.]+) lb/), planned = num(cell(row, c));
  return {
    row, name, main: / TM$/.test(cell(row - 1, 1)), planned,
    weight: q ? q.weight : used ? +used[1] : planned,
    norm: num(cell(row, c + 1)) ?? 10, target: num(cell(row, c + 2)), sets: num(cell(row, c + 3)) ?? 3,
    done: q ? q.reps : num(cell(row, c + 4))
  };
}
const mains = (w, d) => dayLifts(d).filter(x => x.main).map(x => lift(x.row, w));
const complete = (w, d) => { const m = mains(w, d); return m.length > 0 && m.every(x => x.done != null); };
function nextUp() {
  let last = null;
  for (let w = 1; w <= WEEKS; w++) for (let d = 1; d <= 4; d++) if (mains(w, d).some(x => x.done != null)) last = [w, d];
  if (!last) return [1, 1];
  if (!complete(...last)) return last;
  if (last[1] < 4) return [last[0], last[1] + 1];
  return last[0] < WEEKS ? [last[0] + 1, 1] : null;
}
function verdict(L, reps) {
  if (L.target == null) return { ok: true, t: 'Deload done' };
  const d = reps - L.target;
  if (!L.main) return d >= 0 ? { ok: true, t: `${reps} reps. Go up in weight next time.`, up: true } : { ok: true, t: `${reps} reps logged` };
  const c = d <= -2 ? -5 : d === -1 ? -2 : d >= 5 ? 3 : d * 0.5;
  if (d === 0) return { ok: true, t: `${reps} reps. Right on target.` };
  return d > 0 ? { ok: true, t: `${reps} reps. Beat it by ${d}, max up ${c}%.` } : { ok: false, t: `${reps} reps. ${-d} short, max down ${-c}%.` };
}

/* ---------- talking to the sheet ---------- */
async function sync() {
  if (!conn || syncing) return;
  if (conn.demo) return demoSync();
  syncing = true; paintSync();
  const sent = queue.slice();
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
    let res;
    // No custom headers: Apps Script only accepts "simple" cross-site requests.
    try { res = await fetch(conn.url, { method: 'POST', body: JSON.stringify({ key: conn.key, ops: sent }), signal: ctl.signal }); }
    finally { clearTimeout(t); }
    const text = await res.text(); let j;
    try { j = JSON.parse(text); } catch { throw { code: 'deploy' }; }
    if (!j.ok) throw { code: j.code, message: j.message };
    const was = queue.length;
    queue = queue.filter(o => !sent.includes(o)); LS.set('queue', queue);
    grid = j.grid; cardio = j.cardio; LS.set('grid', grid); LS.set('cardio', cardio);
    problem = '';
    syncing = false;
    if (queue.length && queue.length !== was) return sync();
  } catch (e) {
    problem = e.code === 'key' ? 'The key does not match. Check it in Settings.'
      : e.code === 'deploy' ? 'Google did not accept the request. Check that the script is deployed with access set to Anyone.'
      : e.code === 'error' ? 'The sheet refused an entry: ' + e.message
      : 'offline';
  }
  syncing = false;
  if (view === 'home' || view === 'done') draw(); else paintSync();
}
/** Sample plan for people who have not connected a spreadsheet. Nothing leaves the phone. */
function demoGrid() {
  const G = Array.from({ length: 49 }, () => Array(148).fill('')), pct = [.7, .75, .8, .72, .78, .82, .6];
  const put = (r, name, max, sets, acc) => {
    G[r - 1][0] = name; if (!acc) G[r - 2][0] = name + ' TM';
    for (let w = 0; w < WEEKS; w++) {
      const c = 1 + w * 7, dl = w % 7 === 6, p = pct[w % 7] + (dl ? 0 : Math.floor(w / 7) * .04) - (sets === 4 ? .1 : 0), reps = acc ? 10 : Math.max(2, Math.round((.95 - p) * 22));
      G[r - 1][c] = String(acc ? max : Math.round(max * p / 5) * 5); G[r - 1][c + 1] = String(reps); G[r - 1][c + 2] = dl && !acc ? 'n/a' : String(acc ? 15 : reps * 2); G[r - 1][c + 3] = String(sets);
    }
  };
  [[3, 1], [16, 2], [29, 3], [40, 4]].forEach(([r, d]) => { G[r - 1][0] = 'Day ' + d; });
  put(5, 'Squat', 225, 5); put(7, 'DB Bench', 60, 4); put(10, 'Barbell rows', 95, 3, 1); put(12, 'Hammer Curls', 25, 3, 1);
  put(18, 'Bench Press', 185, 5); put(20, 'Leg Press', 300, 4); put(23, 'Pull-downs', 100, 3, 1); put(25, 'Calf Raises', 90, 3, 1);
  put(31, 'Deadlift', 275, 5); put(33, 'Incline Press', 145, 4); put(36, 'Leg Curls', 80, 3, 1); put(37, 'Tricep Pushdown', 50, 3, 1);
  put(42, 'OHP', 115, 5); put(44, 'Hack Squat', 180, 4); put(47, 'Face Pulls', 40, 3, 1); put(48, 'Leg Raises', 0, 3, 1);
  return G;
}
function demoSync() {
  if (!grid.length) grid = demoGrid();
  queue.forEach(o => {
    if (o.type === 'cardio') { cardio.push([o.date, o.kind, String(o.minutes)]); return; }
    const c = 1 + (o.week - 1) * 7, R = grid[o.row - 1]; R[c] = String(o.weight); R[c + 4] = String(o.reps);
  });
  queue = []; LS.set('queue', queue); LS.set('grid', grid); LS.set('cardio', cardio); problem = '';
  if (view === 'home' || view === 'done') draw(); else paintSync();
}
function save(op) {
  queue = queue.filter(o => !(op.type === 'lift' && o.type === 'lift' && o.row === op.row && o.week === op.week));
  queue.push(op); LS.set('queue', queue); sync();
}
const syncText = () => conn?.demo ? 'Demo. Nothing is saved to a sheet.' : syncing ? 'Saving to your sheet' : queue.length ? `${queue.length} saved on this phone, waiting for signal` : problem === 'offline' ? 'Offline. Your plan is ready to go.' : problem ? '' : 'Up to date with your sheet';
function paintSync() { const e = document.getElementById('sync'); if (e) e.textContent = syncText(); }

/* ---------- session engine ---------- */
function start(week, day) {
  const L = dayLifts(day).map(x => lift(x.row, week));
  const todo = L.filter(x => x.done == null);
  if (!todo.length) return;
  S = { week, day, began: Date.now(), order: L.map(x => x.row).filter(r => todo.some(x => x.row === r)), at: 0, step: 0, phase: 'set', wt: {}, reps: {}, results: [], all: todo.length };
  todo.forEach(x => { S.wt[x.row] = x.weight; S.reps[x.row] = []; });
  past = []; unlockAudio(); keep(); view = 'session'; draw();
}
const keep = () => LS.set('session', S);
const cur = () => lift(S.order[S.at], S.week);
function warmups(L) {
  if (!CORE.test(L.name) || L.target == null) return [];
  const w = S.wt[L.row], r = x => Math.max(45, Math.round(x / 5) * 5);
  const list = [[45, 10], [r(w * .5), 5], [r(w * .7), 3], [r(w * .85), 1]];
  return list.filter((x, i) => x[0] < w && (i === 0 || x[0] > list[i - 1][0]));
}
/** Everything the screen needs to know about one step of one lift. */
function stepOf(i, step) {
  const L = lift(S.order[i], S.week), warm = warmups(L), n = step - warm.length;
  if (n < 0) return { L, kind: 'warm', n: step + 1, of: warm.length, weight: warm[step][0], reps: warm[step][1] };
  const last = n === L.sets - 1;
  return { L, kind: last && L.target != null ? 'out' : 'work', n: n + 1, of: L.sets, last, weight: S.wt[L.row], reps: last && L.target != null ? L.target : L.norm };
}
const now = () => stepOf(S.at, S.step);
function remember() { past.push(JSON.stringify(S)); if (past.length > 40) past.shift(); }
function back() { if (past.length) { S = JSON.parse(past.pop()); if (S.phase === 'rest') S.phase = 'set'; keep(); dir = 'bak'; draw(); } }
function restFor(p) { return p.kind === 'warm' ? rests.warm : CORE.test(p.L.name) ? rests.main : p.L.main ? rests.aux : rests.acc; }
function rest(sec, msg) { S.phase = 'rest'; S.total = sec; S.until = Date.now() + sec * 1000; S.msg = msg || null; rang = false; }
function doneSet(reps) {
  remember(); unlockAudio();
  const p = now();
  if (p.kind === 'out') { S.phase = 'count'; S.entry = p.L.target; keep(); return draw(); }
  if (p.kind === 'work') S.reps[p.L.row].push(reps);
  if (p.kind === 'work') hit();
  if (p.last) return finishLift(p, reps, true);
  S.step++; rest(restFor(p)); keep(); draw();
}
function finishLift(p, reps, already) {
  const L = p.L; if (!already) S.reps[L.row].push(reps);
  const v = verdict(L, reps);
  S.results = S.results.filter(r => r.row !== L.row); S.results.push({ row: L.row, name: L.name, weight: S.wt[L.row], reps, t: v.t, ok: v.ok });
  save({ type: 'lift', week: S.week, day: S.day, row: L.row, name: L.name, weight: S.wt[L.row], reps, sets: S.reps[L.row], at: Date.now() });
  if (L.target != null && reps >= L.target) sparks(L.main ? 90 : 40);
  S.at++; S.step = 0;
  if (S.at >= S.order.length) return finish();
  rest(restFor(p), v); keep(); draw();
}
function finish() { setTimeout(() => sparks(140), 200); S.phase = 'end'; S.ended = Date.now(); keep(); view = 'done'; draw(); }
function closeSession() { S = null; past = []; LS.set('session', null); view = 'home'; release(); draw(); sync(); }

/* ---------- phone behaviour: screen stays on, timer chimes ---------- */
async function hold() { try { if (!wake && navigator.wakeLock && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* not supported */ } }
function release() { try { wake?.release(); } catch { /* gone */ } wake = null; }
function unlockAudio() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // mixes with music instead of stopping it
    audio ??= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume();
  } catch { /* silent */ }
}
function chime() {
  try { [0, .18, .36].forEach((d, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + d; o.frequency.value = i === 2 ? 1175 : 880; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.4, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .16); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .18); }); } catch { /* silent */ }
  try { navigator.vibrate?.([120, 80, 120]); } catch { /* unsupported */ }
}

/* ---------- pieces ---------- */
function platesFor(w) { const out = []; let s = (w - 45) / 2; for (const p of PLATES) while (s >= p[0] - 1e-6) { out.push(p); s -= p[0]; } return out; }
function plateText(w) {
  const c = new Map(); platesFor(w).forEach(p => c.set(p[0], (c.get(p[0]) || 0) + 1));
  return c.size ? [...c].map(([k, n]) => n > 1 ? `${n} \u00d7 ${k}` : k).join(' + ') + ' per side' : 'Just the bar';
}
function barbell(name, w) {
  if (!BARBELL.test(name) || w == null || w < 45) return null;
  const ps = platesFor(w), width = ps.reduce((a, p) => a + p[3] + 2, 0), v = s$('svg', { viewBox: '0 0 300 110', 'aria-hidden': 'true' });
  const R = (x, y, ww, hh, f, r = 2) => v.append(s$('rect', { x, y, width: ww, height: hh, rx: r, fill: f }));
  const x0 = Math.round(120 - width / 2);
  R(0, 51, x0, 8, '#8f8883'); R(x0 - 10, 43, 10, 24, '#b7b0ab'); R(x0, 47, 300 - x0 - 20, 16, '#cfc9c4', 3);
  let x = x0 + 2;
  for (const p of ps) { R(x, 55 - p[2] / 2, p[3], p[2], p[1], 3); R(x + 2, 55 - p[2] / 2 + 5, 2, p[2] - 10, '#ffffff66', 1); x += p[3] + 2; }
  return h('div', { class: 'bar' }, v, h('p', {}, plateText(w)));
}
const setName = p => p.kind === 'warm' ? `Warm-up ${p.n} of ${p.of}` : p.kind === 'out' ? 'Last set, all out' : `Set ${p.n} of ${p.of}`;
function topBar() {
  const doneBefore = S.all - S.order.length, bars = h('div', { class: 'bars', role: 'img', 'aria-label': `Lift ${Math.min(S.at + 1 + doneBefore, S.all)} of ${S.all}` });
  S.order.forEach((r, i) => { const p = i === S.at ? now() : null, w = i < S.at ? 100 : p ? Math.round(S.step / (warmups(p.L).length + p.L.sets) * 100) : 0; bars.append(h('i', {}, h('b', { style: `width:${w}%` }))); });
  return h('div', { class: 'top' }, bars, h('button', { class: 'x', 'aria-label': 'Workout menu', tap: menu }, '\u2261'));
}

/* ---------- screens ---------- */
function draw() {
  clearInterval(ticker);
  if (S && S.phase === 'rest' && Date.now() >= S.until) { S.phase = 'set'; keep(); }
  const f = !conn ? connect : view === 'session' && S ? session : view === 'done' && S ? done : view === 'cardio' ? cardioView : view === 'settings' ? connect : home;
  const el = f(), p = f === session ? now() : null, out = p && S.phase === 'set' && p.kind === 'out';
  // Animate only when this is a different screen, not when the same one refreshes.
  const id = f === session ? [S.week, S.day, S.phase, S.order[S.at], S.step].join() : f.name + (conn ? '' : 'first') + (grid.length ? 1 : 0);
  if (id !== shown) { el.classList.add(dir === 'bak' ? 'bak' : out ? 'slam' : 'fwd'); if (S?.phase === 'rest' && S.msg) el.classList.add('stamp'); if (out && dir !== 'bak') hit(); }
  shown = id; dir = 'fwd';
  document.body.className = out ? 'out' : f === session && S.phase === 'rest' ? 'rest' : '';
  app.replaceChildren(el);
  if (f === session) hold();
}

/* ---------- impact effects ---------- */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function hit() { if (calm.matches) return; const e = h('div', { class: 'hit' }); document.body.append(e); setTimeout(() => e.remove(), 420); }
/** Grinder sparks when you match or beat a target. */
function sparks(n) {
  if (calm.matches) return;
  const c = document.getElementById('fx'), g = c.getContext('2d'), q = Math.min(2, devicePixelRatio || 1), W = c.width = innerWidth * q, H = c.height = innerHeight * q;
  const P = Array.from({ length: n }, () => { const a = -Math.PI / 2 + (Math.random() - .5) * 2.6, v = (5 + Math.random() * 15) * q; return { x: W / 2 + (Math.random() - .5) * W * .3, y: H * .3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, d: .012 + Math.random() * .022 }; });
  let last = performance.now();
  (function step(t) {
    const k = Math.min(3, (t - last) / 16.7) || 1; last = t; g.clearRect(0, 0, W, H); g.lineCap = 'round'; let live = 0;
    for (const p of P) { if (p.l <= 0) continue; live++; p.vy += .55 * q * k; const x = p.x, y = p.y; p.x += p.vx * k; p.y += p.vy * k; p.l -= p.d * k; g.globalAlpha = Math.max(0, p.l); g.strokeStyle = p.l > .6 ? '#fff3d6' : p.l > .3 ? '#ffb84d' : '#ff4a2e'; g.lineWidth = 2.4 * q; g.beginPath(); g.moveTo(x - p.vx, y - p.vy); g.lineTo(p.x, p.y); g.stroke(); }
    if (live) requestAnimationFrame(step); else g.clearRect(0, 0, W, H);
  })(last);
}

/* ---------- screens ---------- */
/** 21 weeks as a honeycomb: three blocks of seven. */
function hive(week) {
  const v = s$('svg', { viewBox: '0 0 330 132', 'aria-hidden': 'true' }), H = 22;
  for (let w = 1; w <= WEEKS; w++) {
    const row = Math.floor((w - 1) / 7), i = (w - 1) % 7, x = 24 + i * 43 + (row % 2) * 21.5, y = 26 + row * 38, dn = [1, 2, 3, 4].filter(d => complete(w, d)).length;
    const pts = [0, 1, 2, 3, 4, 5].map(k => { const a = Math.PI / 3 * k - Math.PI / 2; return `${(x + H * Math.cos(a)).toFixed(1)},${(y + H * Math.sin(a)).toFixed(1)}`; }).join(' ');
    const full = dn === 4; v.append(s$('polygon', { points: pts, fill: full ? '#f6f1ed' : w === week ? '#d3152e' : '#1a1513', stroke: w === week ? '#ff6a4d' : '#5a504a', 'stroke-width': w === week ? 2.5 : 1.2, class: w === week ? 'now' : '' }));
    const t = s$('text', { x, y: y + 6, 'text-anchor': 'middle', 'font-family': 'Num,Impact,sans-serif', 'font-weight': 800, 'font-size': 17, fill: full ? '#15110f' : w === week ? '#fff' : '#a39892' }); t.textContent = w; v.append(t);
  }
  return h('button', { class: 'hive', 'aria-label': `Week ${week} of ${WEEKS}. See all days`, tap: pick }, v);
}
function home() {
  if (!grid.length) return h('div', { class: 'scr' }, h('div', { class: 'fill set' }, h('h1', {}, problem ? 'Not connected yet' : 'Getting your plan'), h('p', { class: 'mute', style: 'margin:14px 0' }, problem === 'offline' ? 'No connection. Try again when you have signal.' : problem)), problem && h('button', { class: 'big', tap: sync }, 'Try again'), h('button', { class: 'link', tap: () => { view = 'settings'; draw(); } }, 'Settings'));
  const live = S && S.phase !== 'end', n = live ? [S.week, S.day] : nextUp();
  const foot = h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'cardio'; draw(); } }, 'Log cardio'), h('button', { class: 'link', tap: pick }, 'Other days'), h('button', { class: 'link', tap: () => { view = 'settings'; draw(); } }, 'Settings'));
  const warn = problem && problem !== 'offline' ? h('p', { class: 'warn', role: 'alert' }, problem) : null;
  if (!n) return h('div', { class: 'scr home' }, h('div', { class: 'fill' }, h('h1', {}, 'Program done'), h('p', { class: 'mute' }, 'All 21 weeks are logged.')), warn, foot);
  const [w, d] = n, L = dayLifts(d).map(x => lift(x.row, w));
  return h('div', { class: 'scr home' },
    h('div', { class: 'fill scroll', style: 'justify-content:flex-start' },
      hive(w), h('p', { class: 'mute', style: 'font-weight:600' }, `Week ${w} of ${WEEKS}${w % 7 === 0 ? ', deload' : ''}`),
      h('h1', { class: 'wear' }, `Day ${d}`),
      h('ul', { class: 'lifts' }, L.map(x => h('li', { class: x.done != null ? 'k' : '' }, h('span', {}, x.name), h('span', {}, x.done != null ? `${x.weight} \u00d7 ${x.done}` : `${x.weight ?? ''} ${each(x.name)}`))))),
    warn,
    h('button', { class: 'big', tap: () => { if (live) { unlockAudio(); view = 'session'; draw(); } else start(w, d); } }, live ? 'Resume workout' : L.some(x => x.done != null) ? 'Continue workout' : 'Start workout'),
    foot, h('button', { class: 'sync', id: 'sync', tap: sync, 'aria-live': 'polite' }, syncText()));
}
function session() { return S.phase === 'rest' ? restView() : S.phase === 'count' ? countView() : setView(); }
function setView() {
  const p = now(), { L } = p, out = p.kind === 'out'; let reps = p.reps;
  if (out) document.body.className = 'out';
  const prev = S.week > 1 ? lift(L.row, S.week - 1) : null;
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: p.of }, (_, i) => h('i', { class: i < p.n - 1 ? 'd' : i === p.n - 1 ? 'c' : '' })));
  const repBox = p.kind === 'work'
    ? h('button', { class: 'tap', 'aria-label': `${reps} reps. Tap to change`, tap: () => adjust('Reps you got', reps, 1, v => { reps = v; repBox.firstChild.textContent = v; go.textContent = `Done, ${v} reps`; }) }, h('b', { class: 'n wear' }, String(reps)), h('span', {}, 'reps'))
    : h('div', {}, h('b', { class: 'n wear' }, String(reps)), h('span', {}, out ? 'to beat' : reps === 1 ? 'rep' : 'reps'));
  const wBox = p.kind === 'warm'
    ? h('div', {}, h('b', { class: 'n wear' }, String(p.weight)), h('span', {}, 'lb'))
    : h('button', { class: 'tap', 'aria-label': `${p.weight} pounds. Tap to change`, tap: () => adjust('Weight', S.wt[L.row] ?? 0, 5, v => { S.wt[L.row] = v; keep(); draw(); }) }, h('b', { class: 'n wear' }, String(p.weight ?? '')), h('span', {}, each(L.name)));
  const go = h('button', { class: 'big', tap: () => doneSet(reps) }, out ? 'Set done' : p.kind === 'warm' ? 'Done' : `Done, ${reps} reps`);
  return h('div', { class: 'scr' + (out ? ' out' : '') }, topBar(),
    h('div', { class: 'fill set' }, h('h1', { class: 'wear' }, L.name), h('p', { class: 'which' }, setName(p)),
      h('div', { class: 'pair' }, wBox, repBox), barbell(L.name, p.weight), dots,
      out && prev?.done != null ? h('p', { class: 'which' }, `Last week: ${prev.weight} \u00d7 ${prev.done}`) : null),
    go,
    h('div', { class: 'foot' }, h('button', { class: 'link', disabled: !past.length, tap: back }, 'Undo'),
      p.kind === 'warm' ? h('button', { class: 'link', tap: () => { remember(); S.step = warmups(L).length; keep(); draw(); } }, 'Skip warm-up') : null));
}
function countView() {
  const p = now(), n = h('b', { class: 'n wear', 'aria-live': 'polite' }, String(S.entry)), hint = h('p', { class: 'which' }), btn = h('button', { class: 'big' });
  const paint = () => { n.textContent = S.entry; hint.textContent = verdict(p.L, S.entry).t.replace(/^\d+ reps\. ?/, '').replace(/^\d+ reps logged$/, `Target was ${p.L.target}`); btn.textContent = `Save ${S.entry} ${S.entry === 1 ? 'rep' : 'reps'}`; keep(); };
  const bump = d => () => { S.entry = Math.min(60, Math.max(0, S.entry + d)); paint(); };
  btn.addEventListener('click', () => { remember(); finishLift(p, S.entry); }); paint();
  return h('div', { class: 'scr' }, topBar(), h('div', { class: 'fill set' }, h('h1', {}, 'How many did you get?'), h('p', { class: 'which' }, `${p.L.name}, ${p.weight} ${each(p.L.name)}`),
    h('div', { class: 'adj' }, h('button', { 'aria-label': 'One less', tap: bump(-1) }, '\u2212'), n, h('button', { 'aria-label': 'One more', tap: bump(1) }, '+')), hint), btn,
    h('div', { class: 'foot' }, h('button', { class: 'link', tap: back }, 'Undo')));
}
function restView() {
  const p = now(), t = h('div', { class: 'n', role: 'timer' }), v = s$('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }), D = 'M50 3 90.7 26.5v47L50 97 9.3 73.5v-47z';
  v.append(s$('path', { d: D, fill: '#0b0908b0', stroke: '#ffffff22', 'stroke-width': 5, 'stroke-linejoin': 'round' }));
  const arc = s$('path', { d: D, pathLength: 100, fill: 'none', stroke: '#ffb84d', 'stroke-width': 5, 'stroke-linejoin': 'round', 'stroke-dasharray': '100 100' }); v.append(arc);
  const go = () => { S.phase = 'set'; keep(); draw(); };
  const paint = () => {
    const ms = Math.max(0, S.until - Date.now()), left = Math.ceil(ms / 1000), k = 100 * Math.min(1, ms / (S.total * 1000));
    if (t.textContent !== clock(left)) t.textContent = clock(left);
    arc.style.strokeDasharray = `${k} 100`; arc.style.stroke = left <= 10 ? '#ff4a2e' : ''; return left;
  };
  const tick = () => { if (paint() <= 0 && document.visibilityState === 'visible') { if (!rang) { rang = true; if (Date.now() - S.until < 5000) chime(); } go(); } };
  ticker = setInterval(tick, 200); paint();
  const plates = BARBELL.test(p.L.name) ? plateText(p.weight) : null;
  return h('div', { class: 'scr' }, topBar(), h('div', { class: 'fill' }, h('p', { class: 'say' + (S.msg && !S.msg.ok ? ' miss' : ''), 'aria-live': 'polite' }, S.msg ? S.msg.t.replace(/^\d+ reps\. /, '').replace(', max', '. Max') : ''), h('div', { class: 'ring' }, v, t)),
    h('div', { class: 'next' }, h('p', { class: 'mute' }, `Next: ${setName(p).toLowerCase()}`), h('h2', {}, p.L.name), h('p', {}, `${p.weight ?? ''} ${each(p.L.name)}, ${p.kind === 'out' ? `beat ${p.reps}` : p.reps + (p.reps === 1 ? ' rep' : ' reps')}`), plates && h('p', { class: 'mute' }, plates)),
    h('div', { class: 'two' }, h('button', { class: 'q', tap: () => { S.until = Math.max(S.until, Date.now()) + 30000; S.total += 30; keep(); paint(); } }, '+30 s'), h('button', { class: 'big alt', tap: () => { unlockAudio(); go(); } }, 'Start now')),
    h('div', { class: 'foot' }, h('button', { class: 'link', tap: back }, 'Undo')));
}
function done() {
  const min = Math.max(1, Math.round(((S.ended || Date.now()) - S.began) / 60000)), n = nextUp();
  return h('div', { class: 'scr home' }, h('div', { class: 'fill scroll', style: 'justify-content:flex-start' }, h('h1', { class: 'wear', style: 'margin-top:24px;flex:none' }, `Day ${S.day} done`), h('p', { class: 'mute', style: 'font-weight:600;margin-top:6px' }, `${min} min, ${S.results.length} ${S.results.length === 1 ? 'lift' : 'lifts'}`),
    h('ul', { class: 'lifts' }, S.results.map(r => h('li', { style: 'display:block' }, h('div', { style: 'display:flex;justify-content:space-between' }, h('span', {}, r.name), h('span', {}, `${r.weight} \u00d7 ${r.reps}`)), h('p', { class: 'mute', style: 'font-weight:500;font-size:16px' }, r.t.replace(/^\d+ reps\. ?/, '').replace(/^\d+ reps logged$/, 'Logged'))))),
    n && h('p', { class: 'mute' }, `Next: week ${n[0]}, day ${n[1]}, ${DAYNAME[n[1]]}`)),
    problem && problem !== 'offline' ? h('p', { class: 'warn', role: 'alert' }, problem) : null,
    h('button', { class: 'big', tap: closeSession }, 'Finish'), h('button', { class: 'sync', id: 'sync', tap: sync, 'aria-live': 'polite' }, syncText()));
}

/* ---------- sheets that slide over a screen ---------- */
function openSheet(title, ...kids) {
  sheetEl.replaceChildren(h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), ...kids)); sheetEl.hidden = false;
  sheetEl.onclick = e => { if (e.target === sheetEl) shut(); };
}
const shut = () => { sheetEl.hidden = true; sheetEl.replaceChildren(); };
addEventListener('keydown', e => { if (e.key === 'Escape') shut(); });
function adjust(title, val, by, cb) {
  let v = val; const n = h('b', { class: 'n', 'aria-live': 'polite', style: 'font-size:104px;min-width:3ch' }, String(v)), b = d => () => { v = Math.max(0, v + d); n.textContent = v; };
  openSheet(title, h('div', { class: 'adj' }, h('button', { 'aria-label': 'Less', tap: b(-by) }, '\u2212'), n, h('button', { 'aria-label': 'More', tap: b(by) }, '+')), h('button', { class: 'big', style: 'margin-top:16px', tap: () => { shut(); cb(v); } }, 'Set'));
}
function menu() {
  const later = S.order.slice(S.at + 1).map(r => lift(r, S.week)), fresh = S.step === 0 && !S.reps[S.order[S.at]].length, opts = [];
  const go = f => () => { shut(); f(); };
  if (fresh) later.forEach(x => opts.push(h('button', { class: 'opt', tap: go(() => { remember(); const i = S.order.indexOf(x.row); S.order.splice(i, 1); S.order.splice(S.at, 0, x.row); S.phase = 'set'; keep(); draw(); }) }, h('span', {}, `Do ${x.name} now`), h('span', {}, `${S.wt[x.row]} ${each(x.name)}`))));
  opts.push(h('button', { class: 'opt', tap: go(() => { remember(); S.order.splice(S.at, 1); S.step = 0; S.phase = 'set'; if (S.at >= S.order.length) return finish(); keep(); draw(); }) }, `Skip ${cur().name}`));
  opts.push(h('button', { class: 'opt', tap: go(() => { view = 'home'; keep(); release(); draw(); }) }, 'Pause and go home'));
  opts.push(h('button', { class: 'opt', tap: go(() => S.results.length ? finish() : closeSession()) }, S.results.length ? 'End workout here' : 'Cancel workout'));
  openSheet('Workout', ...opts);
}
function pick() {
  const n = nextUp() || [WEEKS, 4], rows = [];
  for (let w = 1; w <= WEEKS; w++) rows.push(h('div', { class: 'days', id: 'w' + w }, h('span', { class: 'mute' }, 'Wk ' + w), [1, 2, 3, 4].map(d => { const k = complete(w, d); return h('button', { class: k ? 'k' : '', 'aria-label': `Week ${w}, day ${d}${k ? ', done' : ''}`, tap: () => { shut(); if (k) review(w, d); else if (S && S.phase !== 'end' && S.results.length + S.step > 0) openSheet('Finish your current workout first', h('button', { class: 'big', tap: () => { shut(); view = 'session'; draw(); } }, 'Resume it')); else start(w, d); } }, (k ? '\u2713 ' : '') + d); })));
  openSheet('Pick a day', ...rows); document.getElementById('w' + n[0])?.scrollIntoView({ block: 'center' });
}
function review(w, d) {
  openSheet(`Week ${w}, day ${d}`, ...dayLifts(d).map(x => { const L = lift(x.row, w); return h('button', { class: 'opt', tap: () => adjust(`${L.name}, last set`, L.done ?? L.target ?? L.norm, 1, v => { save({ type: 'lift', week: w, day: d, row: L.row, name: L.name, weight: L.weight, reps: v, sets: [v], at: Date.now() }); review(w, d); }) }, h('span', {}, L.name), h('span', {}, L.done != null ? `${L.weight} \u00d7 ${L.done}` : 'Not logged')); }), h('p', { class: 'mute', style: 'margin-top:12px' }, 'Tap a lift to fix its reps.'));
}

/* ---------- cardio ---------- */
function cardioView() {
  const saveForm = () => LS.set('form', form);
  const seg = (k, opts) => { const b = opts.map(o => h('button', { 'aria-pressed': String(form[k] === o), tap: () => { form[k] = o; saveForm(); b.forEach(x => x.setAttribute('aria-pressed', String(x.textContent === o))); } }, o)); return h('div', { class: 'seg' }, b); };
  const f = (k, label, mode) => { const i = h('input', { id: 'c' + k, inputMode: mode || 'text', value: form[k] ?? '', autocomplete: 'off' }); i.addEventListener('input', () => { form[k] = i.value; saveForm(); }); return h('div', {}, h('label', { for: 'c' + k }, label), i); };
  const err = h('p', { class: 'err', role: 'alert' });
  return h('div', { class: 'scr' }, h('div', { class: 'fill scroll', style: 'justify-content:flex-start' }, h('h1', { style: 'font-size:48px;margin:10px 0 18px' }, 'Cardio'), seg('kind', ['Run', 'Bike']), h('div', { class: 'g2' }, f('minutes', 'Minutes', 'decimal'), f('miles', 'Miles', 'decimal')), h('label', {}, 'Effort'), seg('effort', ['Easy', 'Steady', 'Hard']), h('div', { class: 'g2' }, f('hr', 'Avg heart rate', 'numeric'), f('note', 'Note')),
    h('ul', { class: 'lifts' }, [...cardio.map(r => [r[0], r[1], r[2]]), ...queue.filter(o => o.type === 'cardio').map(o => [o.date, o.kind, o.minutes])].slice(-4).reverse().map(r => h('li', {}, h('span', {}, `${r[1]}, ${r[2]} min`), h('span', {}, r[0]))))), err,
    h('button', { class: 'big', tap: () => {
      const m = num(form.minutes), mi = num(form.miles), hr = num(form.hr);
      if (!m || m < 1 || m > 1000) { err.textContent = 'Enter the minutes.'; return; }
      if ((mi ?? 0) > 500 || mi < 0 || (hr ?? 0) > 250 || hr < 0) { err.textContent = 'Check the miles and heart rate.'; return; }
      save({ type: 'cardio', id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), date: today(), kind: form.kind, minutes: m, miles: mi ?? '', hr: hr ?? '', effort: form.effort, note: (form.note || '').trim() });
      form = { kind: form.kind, effort: form.effort }; saveForm(); view = 'home'; draw();
    } }, 'Save'), h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'home'; dir = 'bak'; draw(); } }, 'Back')));
}

/* ---------- settings and first connection ---------- */
function connect() {
  const first = !conn, demo = conn?.demo, u = h('input', { id: 'u', type: 'url', value: conn?.url || '', placeholder: 'https://script.google.com/macros/s/.../exec', autocomplete: 'off', autocapitalize: 'off', spellcheck: false }), k = h('input', { id: 'k', type: 'password', value: conn?.key || '', autocomplete: 'off' }), err = h('p', { class: 'err', role: 'alert', style: 'font-size:17px;margin-top:12px' });
  const R = [['main', 'Squat, bench, deadlift, OHP'], ['aux', 'Other big lifts'], ['acc', 'Accessories']].map(([id, label]) => { const val = h('span', {}, clock(rests[id])); return h('button', { class: 'opt', tap: () => adjust(label + ', seconds', rests[id], 15, v => { rests[id] = Math.max(15, v); LS.set('rests', rests); val.textContent = clock(rests[id]); }) }, h('span', {}, label), val); });
  return h('div', { class: 'scr' }, h('div', { class: 'fill scroll', style: 'justify-content:flex-start' }, h('h1', { class: 'wear', style: first ? 'margin:18px 0 10px;font-size:clamp(64px,21vw,92px);flex:none' : 'font-size:56px;margin:10px 0;flex:none' }, first ? NAME : 'Settings'), first ? h('p', { class: 'mute' }, 'Guided lifting that runs on your own strength spreadsheet. Connect once on this phone, or try the demo first.') : demo ? h('p', { class: 'mute' }, 'You are in the demo. Connect a spreadsheet to use your own plan.') : null,
    h('label', { for: 'u' }, 'Web app URL'), u, h('label', { for: 'k' }, 'Key'), k, err, first ? null : h('div', { style: 'margin-top:14px' }, h('h2', { style: 'font-size:28px;margin-bottom:8px' }, 'Rest times'), R)),
    h('button', { class: 'big', tap: () => {
      const url = u.value.trim(), key = k.value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) { err.textContent = 'The URL should start with https://script.google.com/macros/s/ and end in /exec.'; return; }
      if (key.length < 20) { err.textContent = 'Paste the whole key from the Execution log.'; return; }
      if (demo) { grid = []; cardio = []; queue = []; S = null; past = []; ['grid', 'cardio', 'queue', 'session'].forEach(k => localStorage.removeItem('lift.' + k)); }
      conn = { url, key }; LS.set('conn', conn); problem = ''; view = 'home'; draw(); sync();
    } }, first || demo ? 'Connect' : 'Save'), first ? h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { conn = { demo: true }; LS.set('conn', conn); view = 'home'; sync(); } }, 'Try the demo')) : h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'home'; dir = 'bak'; draw(); } }, 'Back'), navigator.share && h('button', { class: 'link', tap: () => navigator.share({ title: NAME, url: location.href.split('#')[0] }).catch(() => {}) }, 'Share app')));
}

/* ---------- boot ---------- */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (view === 'session' && S) { hold(); draw(); }
  sync();
});
addEventListener('online', sync);
if (S) view = S.phase === 'end' ? 'done' : 'session';
draw(); sync();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
navigator.storage?.persist?.().catch(() => {});
