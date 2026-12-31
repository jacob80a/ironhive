'use strict';
/* The name shown in the app. It is also in index.html and manifest.webmanifest. */
const NAME = 'Ironhive';
/* When this version was finished, shown in Settings. VERSION in sw.js has the same date and time: change both with every update. */
const RELEASED = '2026-12-31 09:46';
const version = () => h('p', { class: 'mute', id: 'version' }, 'Version: ' + new Date(RELEASED.replace(' ', 'T')).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }));

/* ---------- storage ---------- */
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('lift.' + k)) ?? d; } catch { return d; } },
  /** False when the phone refused to keep it (full or blocked). */
  set(k, v) { try { localStorage.setItem('lift.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};
/** Entries logged before the app knew about tabs all came from the 4x tab. */
function named(rows) { return rows.map(r => / /.test(r[0]) ? r : ['4x ' + r[0], ...r.slice(1)]); }
let conn = LS.get('conn', null);      // {url, key, tab}
let grid = LS.get('grid', []);        // the training tab as shown in the sheet
let tabs = LS.get('tabs', []);        // every training tab in the sheet: [{ name, days }]
let cardio = LS.get('cardio', []);
let strava = LS.get('strava', null);  // what the sheet says about sending to Strava: { step: off, ready or on, name, message, last }
let garmin = LS.get('garmin', null);  // null: not set up. Otherwise { on: true, at, message } from the last time it was asked
let log = LS.get('log', []);          // every logged lift with its date: [id, time, week, day, name, weight, 'reps, reps', instead of], id is 'tab week-row'
log = named(log);
let queue = LS.get('queue', []);      // entries not yet confirmed by the sheet
let S = LS.get('session', null);      // the workout in progress
if (S && S.v !== 2) S = null;         // kept by an older version of the app
if (S) { S.own ??= {}; S.off ??= {}; }
let prep = LS.get('prep', null);      // changes to a workout you have not started yet: { tab, week, day, off, own }
let script = LS.get('script', 0);     // what the script in the sheet can do. 2 keeps skipped, swapped and added exercises, and rest times. 3 sends reminders. 4 saves each set as you do it. 5 keeps the reminders it sent. 6 tells you when a rest is over
let checked = LS.get('checked', 0);   // when this phone last heard from the sheet
let alerts = LS.get('push', null);    // while this phone wants reminders: { told }, the last messages the sheet got
let inbox = LS.get('inbox', []), readTo = LS.get('readto', 0); // the reminders you did not clear yet, as [id, moment, title, message], and the newest one you looked at
let remindAt = { am: '07:00', pm: '20:30', off: 'on', rest: 'on', ...LS.get('remind', {}) }, pushKey = LS.get('pushkey', '');
let caller = LS.get('caller', { on: false }); // the announcer. Kept on this phone
let rests = LS.get('rests', { main: 180, aux: 120, acc: 90, warm: 45 });
let refused = [];                     // entries the sheet would not take: [{ op, message }]
let view = 'home', syncing = false, problem = '', past = LS.get('undo', []), wake = null, audio = null, ticker = 0, rang = false;
let dir = 'fwd', shown = '';
let form = LS.get('form', { kind: 'Run', effort: 'Easy' });

/* ---------- small helpers ---------- */
const app = document.getElementById('app'), sheetEl = document.getElementById('sheet');
const WEEKDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Which days to train, counted from Monday, for one to seven training days a week. */
const train = () => [[0], [0], [0, 3], [0, 2, 4], [0, 1, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5]][days().length] || [0, 1, 2, 3, 4, 5, 6];
/** Lifts done with a 45 lb bar, so the plates can be shown. */
const BARBELL = { test: n => /\b(squats?|bench|deadlifts?|ohp|press|rdl|(block|rack) pulls?|good ?mornings?|barbell)\b/i.test(n) && !/\b(db|dumbbells?|machine|cable|leg|hack|t-?bar|trap|goblet|split|smith|seated|supported|landmine|pendulum|belt|bulgarian)\b/i.test(n) };
const CORE = /^((barbell |back |sumo |conventional )?(squat|bench|bench press|deadlift)|ohp|overhead press|block pulls?)$/i;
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
/** Line drawings for buttons, made for this app. */
const ICONS = {
  sync: 'M20 10.500A8.200 8.200 0 0 0 5.300 7L3.500 9M3.500 4v5h5M4 13.500A8.200 8.200 0 0 0 18.700 17l1.800-2M20.500 20v-5h-5', get: 'M12 3.500v11.500M6.500 10l5.500 5.500 5.500-5.500M4.500 20.500h15', ok: 'M4 12.500l5.500 5.500L20 6.500',
  chart: 'M3.500 20.500h17M7 16v-4M12 16V4.500M17 16V8.500', heart: 'M12 20.500C5.800 16 3 12.800 3 9.200A4.700 4.700 0 0 1 12 7a4.700 4.700 0 0 1 9 2.200c0 3.600-2.800 6.800-9 11.300z', cal: 'M4 6h16v14.500H4zM4 11h16M8.500 3.500V8M15.500 3.500V8', bell: 'M5 17.500h14l-1.800-2.700V10a5.200 5.200 0 0 0-10.400 0v4.800zM10 20.500h4M12 4.800V3', dials: 'M3.500 7.500h8M16.500 7.500h4M3.500 16.500h4M12.500 16.500h8M11.500 7.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M7.500 16.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0'
};
const icon = k => { const v = s$('svg', { viewBox: '0 0 24 24', class: 'ico i-' + k, 'aria-hidden': 'true' }); v.append(s$('path', { d: ICONS[k] })); return v; };
/** A button that says how far it is, with a mark that turns while it works and a tick when it is done. */
const act = (id, mark, [state, words], tap) => h('button', { class: 'act', id, 'data-state': state, tap }, icon(mark), icon('ok'), h('span', {}, words));
function paintAct(id, [state, words]) { const e = document.getElementById(id); if (!e) return; if (e.dataset.state !== state) e.dataset.state = state; if (e.lastChild.textContent !== words) e.lastChild.textContent = words; }
const num = s => { const n = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monday = d => addDays(d, -((d.getDay() + 6) % 7));
const comma = n => Math.round(n).toLocaleString('en-US');
const each = name => /\b(db|dumbbells?)\b|hammer|lateral raise/i.test(name) ? 'lb each' : 'lb';
const some = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** A value for one set. Most lifts use the same one for every set; a set by set lift has a list. */
const nth = (v, i) => Array.isArray(v) ? v[i] : v;

/* ---------- reading the plan ---------- */
/* Every Stronger By Science template has the same skeleton: Week 1, Week 2 and so on across the top row, Day 1, Day 2 and so on
   down the first column, and headings that say what each column holds. Nothing here depends on a fixed column, row or number of
   weeks. What you write down after a lift comes from its headings:
     last   Reps on last set                      Strength reps to failure, Hypertrophy
     sets   Sets completed                        Strength
     rir    Sets completed + RIR on last set      Last set RIR, Linear Progression
     all    Were all sets completed successfully  Novice Hypertrophy
     good   Sets completed successfully           Program Builder
     total  Total reps completed                  Program Builder
     each   Reps completed, one row for each set  Program Builder */
const HEADS = {
  weight: /^weight$/i, norm: /^reps( per( normal)? set)?$/i, target: /^rep[ -]?out target$/i, aim: /^(last set )?RIR (cut-?off|target)$/i, goal: /^(set goal|sets)$/i, sum: /^total reps$/i, notes: /^notes$/i,
  last: /^reps on last set$/i, rir: /^RIR on last set$/i, all: /^were all sets/i, good: /^sets completed successfully$/i, total: /^total reps completed$/i, each: /^reps completed$/i, sets: /^sets completed$/i
};
const KINDS = ['rir', 'last', 'all', 'good', 'total', 'each', 'sets'];
const cell = (r, c) => String((grid[r - 1] || [])[c - 1] ?? '').trim();
let read = { of: null };
/** The shape of the training tab, worked out once for each copy of it. */
function plan() {
  if (read.of === grid) return read;
  const starts = [], list = [], byRow = new Map(), memo = new Map();
  (grid[0] || []).forEach((v, i) => { if (/^week \d+$/i.test(String(v).trim())) starts.push(i + 1); });
  /** Where each heading is in one week: { weight: 2, norm: 3, ... } */
  const cols = (head, w) => {
    const k = head + ' ' + w; if (memo.has(k)) return memo.get(k);
    const out = {}, end = starts[w] ?? (grid[0] || []).length + 1;
    for (let c = starts[w - 1]; c < end; c++) for (const n in HEADS) if (out[n] == null && HEADS[n].test(cell(head, c))) out[n] = c;
    memo.set(k, out); return out;
  };
  let day = null, head = 0, gap = 0, side = false;
  for (let r = 2; starts.length && r <= grid.length; r++) {
    const name = cell(r, 1), c = starts[0];
    if (HEADS.weight.test(cell(r, c))) { head = r; gap = 0; continue; }
    if (/^day \d+$/i.test(name)) { day = { lifts: [] }; list.push(day); side = false; gap = 0; continue; }
    // Program Builder keeps its unused lifts far below the days, so a long empty stretch ends a day.
    if (!name && !cell(r, c) && !cell(r, c + 1)) { if (++gap >= 10) day = null; continue; }
    gap = 0;
    if (/^accessor(y|ies)$/i.test(name)) { side = true; continue; }
    if (!day || !head || / TM$/i.test(name)) continue;
    const last = day.lifts.at(-1);
    if (!name) { if (last?.kind === 'each' && last.head === head && last.row + last.rows === r) last.rows++; continue; }
    const kind = KINDS.find(k => cols(head, 1)[k] != null); if (!kind) continue;
    const x = { row: r, name, head, kind, side, rows: 1, tm: / TM$/i.test(cell(r - 1, 1)) }; day.lifts.push(x); byRow.set(r, x);
  }
  // The lifts that count: those with a training max. A program without any counts everything above Accessories.
  list.forEach(d => { const tm = d.lifts.some(x => x.tm), top = d.lifts.some(x => !x.side); d.lifts.forEach(x => { x.main = tm ? x.tm : top ? !x.side : true; }); });
  return read = { of: grid, weeks: starts.length, days: list.filter(d => d.lifts.length), byRow, cols };
}
const days = () => plan().days.map((_, i) => i + 1);
const dayLifts = d => plan().days[d - 1]?.lifts || [];
const tab = () => conn?.tab || '4x';
/** One lift in one week: what the sheet asks for and what you logged, including anything still waiting to be sent. */
function lift(row, week) {
  const x = plan().byRow.get(row), c = plan().cols(x.head, week), v = (k, i = 0) => c[k] == null ? '' : cell(row + i, c[k]);
  const q = queue.find(o => o.type === 'lift' && o.row === row && o.week === week && (o.tab || tab()) === tab()), many = x.kind === 'each', sets = Array.from({ length: x.rows }, (_, i) => i);
  const used = v('notes').match(/^Used ([\d.]+) lb/), planned = many ? sets.map(i => num(v('weight', i))) : num(v('weight')), span = v('goal').match(/^(\d+)\s*[-\u2013]\s*(\d+)$/);
  const L = {
    ...x, planned, weight: q ? q.weight : used ? +used[1] : planned, body: /body ?weight/i.test(v('weight')), norm: many ? sets.map(i => num(v('norm', i))) : num(v('norm')) ?? (q ? q.norm : null),
    target: x.kind === 'total' ? num(v('sum')) : num(v('target')), aim: num(v('aim')), lo: many ? x.rows : span ? +span[1] : num(v('goal')) ?? 3, hi: many ? x.rows : span ? +span[2] : num(v('goal')) ?? 3
  };
  const yes = v('all'), n = k => num(v(k));
  L.got = q ? q.got || { last: q.reps } : { last: { last: n('last') }, sets: { sets: n('sets') }, rir: { sets: n('sets'), rir: n('rir') }, all: { all: /^y/i.test(yes) ? 'yes' : /^n/i.test(yes) ? 'no' : null }, good: { good: n('good') }, total: { total: n('total') }, each: { each: sets.map(i => num(v('each', i))) } }[x.kind];
  L.done = x.kind === 'each' ? !!L.got.each?.some(r => r != null) : L.got[x.kind === 'rir' ? 'sets' : x.kind] != null;
  L.off = !L.done && otherwise(logId(tab(), week, row)) || null; // the log line of what happened instead: skipped, or another exercise
  L.easy = x.tm && (x.kind === 'last' ? L.target : x.kind === 'sets' || x.kind === 'rir' ? L.aim : 0) == null; // a deload has no target
  return L;
}
const goalText = L => L.lo === L.hi ? String(L.lo) : `${L.lo}-${L.hi}`;
const weightText = L => L.body ? 'Body weight' : [L.weight].flat().every(w => w == null) ? 'Pick a weight' : `${[L.weight].flat().map(w => w ?? '?').join('/')} ${each(L.name)}`;
const setsText = (w, reps) => reps.length > 1 && reps.every(r => r === reps[0]) ? `${w} \u00d7 ${reps[0]}, ${some(reps.length, 'set')}` : `${w} \u00d7 ${reps.join(', ')}`;
/** What was logged, in a few words. */
function tally(L) {
  if (L.own) return setsText(L.body ? 'BW' : L.weight, L.got.own);
  const w = L.body ? 'BW' : L.weight ?? '?', g = L.got, x = `${w} \u00d7 ${L.norm ?? '?'}`;
  switch (L.kind) {
    case 'last': return `${w} \u00d7 ${g.last}`;
    case 'sets': return `${x}, ${some(g.sets, 'set')}`;
    case 'rir': return `${x}, ${some(g.sets, 'set')}${g.rir != null ? `, ${g.rir} left` : ''}`;
    case 'all': return `${x}, ${g.all === 'yes' ? 'all sets' : 'not all sets'}`;
    case 'good': return `${x}, ${g.good} of ${some(L.lo, 'set')}`;
    case 'total': return `${w}, ${some(g.total, 'rep')}`;
    default: return g.each.map((r, i) => `${nth(L.weight, i) ?? '?'} \u00d7 ${r ?? 0}`).join(', ');
  }
}
/** How far past the target (or short of it), counted the way this program counts. */
function margin(L) {
  const g = L.got;
  if (!L.done || L.easy) return null;
  if (L.kind === 'last') return L.target == null ? null : g.last - L.target;
  if (L.kind === 'rir') return L.aim == null || g.rir == null ? null : g.rir - L.aim;
  if (L.kind === 'sets') return L.aim == null ? null : g.sets < L.lo ? g.sets - L.lo : Math.max(0, g.sets - L.hi);
  if (L.kind === 'good') return g.good - L.lo;
  if (L.kind === 'total') return L.target == null ? null : g.total - L.target;
  return null;
}
const mains = (w, d) => dayLifts(d).filter(x => x.main).map(x => lift(x.row, w));
/** A main lift counts as dealt with when you did it, skipped it or did another exercise instead. */
const dealt = x => x.done || !!x.off;
const complete = (w, d) => { const m = mains(w, d); return m.length > 0 && m.every(dealt); };
const deload = w => days().some(d => mains(w, d).some(L => L.easy));
/** The week to do next for one training day: the one after its last, or that same one while it is unfinished. */
function weekOf(d) {
  const W = plan().weeks; let w = W; while (w && !mains(w, d).some(dealt)) w--;
  return w && !complete(w, d) ? w : w < W ? w + 1 : null;
}
/** When each finished workout began: Map of training day to dates. */
function trained() {
  const begun = new Map(), out = new Map(), T = tab() + ' ';
  logNow().forEach(r => { if (!(r[1] > 0) || !r[0].startsWith(T)) return; const k = r[2] + '-' + r[3], b = begun.get(k); if (!b || r[1] < b.t) begun.set(k, { w: r[2], d: r[3], t: r[1] }); });
  begun.forEach(b => { if (complete(b.w, b.d)) out.set(b.d, [...(out.get(b.d) || []), b.t]); });
  return out;
}
/**
 * Whether a planned date already had its workout. Any day of the same week counts, and so do the two days before,
 * so Monday's workout can be done on Sunday. A second one in a week counts for the week after.
 */
function served(times, date) {
  const from = monday(date), n = (a, b) => (times || []).filter(t => t >= +a && t < +b).length;
  return n(Math.min(from, addDays(date, -2)), addDays(from, 7)) > 0 || n(addDays(from, -7), from) > 1;
}
/** The next workout of every training day, with the date it belongs to: [{ d, w, date, why }]. */
function turns(on = new Date()) {
  const T = train(), done = trained(), mon = monday(on), now = iso(on), mine = logNow().filter(r => r[0].startsWith(tab() + ' ') && r[1] > 0), first = mine.length && iso(new Date(Math.min(...mine.map(r => r[1]))));
  return days().map(d => {
    const w = weekOf(d); if (!w) return null;
    const a = addDays(mon, T[d - 1]), b = addDays(a, 7), part = mine.filter(r => r[2] === w && r[3] === d && r[1] >= +mon).map(r => iso(new Date(r[1])));
    // Days before your very first workout were not missed.
    const gone = served(done.get(d), a) || first && !part.length && iso(a) < first && iso(a) < now, date = !gone ? a : !served(done.get(d), b) ? b : null;
    return { d, w, date, why: part.includes(now) ? 'begun' : !date ? 'extra' : iso(date) === now ? 'today' : iso(date) < now ? 'missed' : 'next' };
  }).filter(Boolean);
}
/** The workout to show: one begun today, then today's own, then the latest one missed this week, then the next one planned. */
function due(on = new Date()) {
  const rank = x => ['begun', 'today', 'missed', 'next', 'extra'].indexOf(x.why);
  return turns(on).sort((x, y) => rank(x) - rank(y) || (x.why === 'missed' ? y.date - x.date : x.why === 'next' ? x.date - y.date : x.w - y.w || x.d - y.d))[0] || null;
}
/**
 * Every workout still to come on the date it is planned for, up to the program's last week: Map of date to [{ w, d, near }].
 * A late workout, or one in progress, belongs to today, and the rest follow as if you finish it. near: the very next one of its training day.
 */
function coming() {
  const now = today(), mon = monday(new Date()), T = train(), done = trained(), up = due(), out = new Map(), add = (k, x) => out.set(k, [...(out.get(k) || []), x]);
  const here = S && S.phase !== 'end' ? { w: S.week, d: S.day } : up && (up.why === 'begun' || up.why === 'missed') ? up : null;
  if (here) add(now, { w: here.w, d: here.d, near: true });
  turns().forEach(({ w, d }) => {
    const mine = here?.d === d, times = [...(done.get(d) || []), ...(mine ? [Date.now()] : [])]; let n = mine ? Math.max(w, here.w + 1) : w;
    for (let day = addDays(mon, T[d - 1]); n <= plan().weeks; day = addDays(day, 7)) if (iso(day) >= now && !served(times, day)) { add(iso(day), { w: n, d, near: n === w }); n++; }
  });
  return out;
}
const nextUp = () => { const x = due(); return x && [x.w, x.d]; };
const dayName = d => WEEKDAY[(d.getDay() + 6) % 7];
const longDate = d => `${dayName(d)}, ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
const whenText = x => x.why === 'begun' ? 'Started today' : x.why === 'today' ? "Today's workout" : x.why === 'missed' ? `Still to do from ${dayName(x.date)}` : x.why === 'next' ? `Planned for ${longDate(x.date)}` : 'Ahead of schedule';
let want = null;                      // another day picked on the home screen: { d, on }, for that date only
const upNow = () => (want?.on === today() && turns().find(x => x.d === want.d)) || due();
/** What to say about a logged lift. The sheet does the math; this only says which way it will go. */
function verdict(L) {
  if (L.own) return { ok: true, t: L.instead ? `Instead of ${L.instead}. Your plan stays the same.` : 'Extra exercise logged.' };
  const d = margin(L), g = L.got, up = 'Your max goes up.', down = 'Your max comes down.';
  if (L.easy) return { ok: true, t: 'Deload done.' };
  if (L.kind === 'all') return g.all === 'yes' ? { ok: true, hit: true, t: 'All sets done. It gets harder next time.' } : { ok: false, t: 'Same again next time.' };
  if (L.kind === 'good') return d >= 0 ? { ok: true, hit: true, t: 'All sets done. More weight next time.' } : { ok: false, t: 'Same weight next time.' };
  if (L.kind === 'total') return d == null ? { ok: true, t: 'Logged.' } : d >= 0 ? { ok: true, hit: true, t: 'Goal met. More weight next time.' } : { ok: false, t: `${-d} short. Same weight next time.` };
  if (L.kind === 'each') { const n = g.each.filter((r, i) => r >= nth(L.norm, i)).length; return n === L.rows ? { ok: true, hit: true, t: 'Every set done. More weight next time.' } : { ok: n > 0, t: n ? `${n} of ${some(L.rows, 'set')} go up next time.` : 'Same weights next time.' }; }
  if (L.kind === 'rir' && L.tm && g.sets < L.lo) return { ok: false, t: `${some(L.lo - g.sets, 'set')} short. ${down}` };
  if (d == null) return { ok: true, t: 'Logged.' };
  if (!L.tm) return L.kind === 'last' && d >= 0 ? { ok: true, hit: true, t: 'Go up in weight next time.' } : { ok: true, t: 'Logged.' };
  if (L.kind === 'sets') return d < 0 ? { ok: false, t: `${some(-d, 'set')} short. ${down}` } : d ? { ok: true, hit: true, t: `${some(d, 'set')} past the goal. ${up}` } : { ok: true, hit: true, t: 'Right on goal.' };
  if (L.kind === 'rir') return d < 0 ? { ok: false, t: `Harder than planned. ${down}` } : d ? { ok: true, hit: true, t: `${d} more left than planned. ${up}` } : { ok: true, hit: true, t: 'Right on target.' };
  return d < 0 ? { ok: false, t: `${-d} short. ${down}` } : d ? { ok: true, hit: true, t: `Beat it by ${d}. ${up}` } : { ok: true, hit: true, t: 'Right on target.' };
}
/** Turns the reps of every set into what this program wants written in the sheet. */
function outcome(L, reps, left) {
  if (L.own) return { own: reps };
  const full = reps.filter((r, i) => r >= (nth(L.norm, i) ?? 0)).length;
  return { last: { last: reps.at(-1) }, sets: { sets: full }, rir: left == null ? { sets: full } : { sets: full, rir: left }, all: { all: full >= L.lo ? 'yes' : 'no' }, good: { good: full }, total: { total: reps.reduce((a, b) => a + b, 0) }, each: { each: Array.from({ length: L.rows }, (_, i) => reps[i] ?? 0) } }[L.kind];
}

/* ---------- the dated log ---------- */
const logId = (t, week, row) => `${t || '4x'} ${week}-${row}`;
const SKIPPED = 'Skipped', LOGGED = new Set(['lift', 'own', 'skip', 'drop']);
/** Adds one saved lift to the log. A correction keeps the day it was lifted. */
function putLog(rows, o) {
  const id = logId(o.tab, o.week, o.row), old = rows.find(r => r[0] === id), rest = rows.filter(r => r !== old), skip = o.type === 'skip';
  if (o.type === 'drop') return rest;
  return [...rest, [id, o.fix && old ? old[1] : o.at, o.week, o.day, o.name, skip ? '' : o.body ? 'BW' : Array.isArray(o.weight) ? o.weight.map(w => w ?? '?').join(', ') : o.weight ?? '', skip ? SKIPPED : o.sets.join(', '), o.type === 'own' && o.instead || '']];
}
const addLifts = (rows, ops) => ops.filter(o => LOGGED.has(o.type)).reduce((a, o) => putLog(a, o), rows);
const logNow = () => addLifts(log, queue);
/** Extra exercises have a day and a number where a lift from the plan has its row: '4x 1-d4-1'. */
const isExtra = id => / \d+-d\d-\d+$/.test(id), repsOf = r => r[6].split(',').map(Number).filter(Number.isFinite);
let aside = {};
/** The log line of what you did instead of a planned lift, or undefined. */
function otherwise(id) {
  if (aside.log !== log || aside.queue !== queue || aside.n !== queue.length) aside = { log, queue, n: queue.length, map: new Map(logNow().filter(r => r[6] === SKIPPED || r[7]).map(r => [r[0], r])) };
  return aside.map.get(id);
}

/* ---------- talking to the sheet ---------- */
/** An older script in the sheet does not know every kind of entry. Those wait on the phone until you paste in the new one. */
const sendable = o => o.type === 'clear' ? script >= 5 : o.type === 'remind' ? script >= 3 : script >= 2 || o.type === 'lift' || o.type === 'cardio';
const again = o => refused.some(b => b.op === o), waiting = () => queue.filter(o => sendable(o) && !again(o)).length;
/** One question to the script. No custom headers: Apps Script only accepts "simple" cross-site requests. */
async function ask(to, body, ctl = new AbortController()) {
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const text = await (await fetch(to.url, { method: 'POST', body: JSON.stringify({ key: to.key, ...body }), signal: ctl.signal })).text(); let j;
    try { j = JSON.parse(text); } catch { throw { code: 'deploy' }; }
    if (!j.ok) throw { code: j.code, message: j.message };
    return { j, text };
  } finally { clearTimeout(t); }
}
/* One request at a time. Each has a number: when the phone was locked or a request hangs, a new one takes over and the old answer no longer counts.
   Nothing is lost by that, because an entry sent twice lands in the same place. */
let turn = 0, line = null, tried = 0, misses = 0, hushed = false, heard = '';
/** Sends what is waiting and reads the plan. how === true is a routine check: it says nothing on screen unless something changed. */
async function sync(how) {
  if (!conn) return;
  if (conn.demo) return demoSync();
  if (syncing) { if (how !== true && hushed) { hushed = false; paintSync(); } return; }
  const me = ++turn; line = new AbortController(); syncing = true; hushed = how === true; tried = Date.now(); paintSync();
  // The script takes 100 entries at a time. The ones it refused before go last, so they never hold up the others.
  const list = queue.filter(sendable), sent = [...list.filter(o => !again(o)), ...list.filter(again)].slice(0, 100), asked = conn, before = problem;
  let same = false;
  try {
    const { j, text } = await ask(conn, { tab: conn.tab, ops: sent, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }, line);
    if (me !== turn) return;
    refused = [...refused.filter(b => !sent.includes(b.op)), ...(j.bad || []).map(b => ({ op: sent[b.i], message: b.message }))].filter(b => queue.includes(b.op));
    queue = queue.filter(o => !sent.includes(o) || again(o)); LS.set('queue', queue);
    if (conn !== asked) { syncing = false; return sync(); } // you picked another tab or sheet while this was on its way
    problem = ''; misses = 0; checked = Date.now(); LS.set('checked', checked);
    same = grid.length > 0 && text === heard && !sent.length && !before; heard = text; // nothing new: leave the screen alone
    if (!same) {
      tabs = j.tabs || []; LS.set('tabs', tabs);
      // With one training tab there is nothing to choose. With more, you are asked once.
      // On a new phone, the tab you logged in last says which one is yours.
      const newest = conn.tab ? '' : (j.log || []).reduce((a, r) => !a || r[1] > a[1] ? r : a, null)?.[0].replace(/ \S+$/, ''), mine = tabs.length === 1 ? tabs[0].name : [conn.tab, newest].find(n => tabs.some(t => t.name === n));
      if (mine !== conn.tab) { conn = { ...conn, tab: mine }; LS.set('conn', conn); if (mine) S = S && S.tab !== mine ? null : S; }
      // An older script does not send the log, so this phone keeps its own.
      const was = ahead();
      grid = j.grid || []; cardio = j.cardio; log = j.log ? named(j.log) : addLifts(log, sent); if (!j.tab || j.tab === S?.tab) follow(was); LS.set('grid', grid); LS.set('cardio', cardio); LS.set('log', log);
      garmin = j.garmin ? garmin || { on: true } : null; LS.set('garmin', garmin);
      script = j.can || 1; LS.set('script', script); pushKey = j.push || ''; LS.set('pushkey', pushKey); inbox = j.reminders || []; LS.set('inbox', inbox); gotStrava(j.strava);
      // The sheet keeps your rest and reminder times. The first time, it gets the ones from this phone.
      const settle = (op, theirs, take) => { if (!sendable(op) || queue.some(o => o.type === op.type)) return; if (theirs) take(theirs); else { queue = [...queue, op]; LS.set('queue', queue); } };
      settle(restsOp(), j.rests, x => { rests = { ...rests, ...x }; LS.set('rests', rests); });
      if (alerts || j.remind) settle(remindOp(), j.remind, x => { remindAt = { ...remindAt, ...x }; LS.set('remind', remindAt); });
      syncing = false;
      if (mine && j.tab && j.tab !== mine) return sync(); // another tab
    }
    syncing = false;
    if (queue.some(o => !sent.includes(o) && sendable(o) && !again(o))) return sync(); // saved while this was on its way
  } catch (e) {
    if (me !== turn) return;
    misses++;
    problem = e.code === 'key' ? 'The key does not match. Check it in Settings.'
      : e.code === 'deploy' ? 'Google did not accept the request. Check that the script is deployed with access set to Anyone.'
      : e.code === 'plan' ? e.message
      : e.code === 'error' ? 'The sheet refused an entry: ' + e.message
      : 'offline';
  }
  syncing = false;
  if (wanted && !problem) { pulled = Date.now(); setTimeout(paintSync, 3100); }
  wanted = false;
  if (same || problem && problem === before) paintSync(); else { loadMoves(); repaint(); }
  if (!problem) { askGarmin(how === true ? 9e5 : 18e4); keepAlerts(); plainIcon(); showTapped(); }
}
/** The lifts of this workout you have not begun, with what the plan asks for. */
const ahead = () => !S || S.phase === 'end' ? [] : S.order.filter((k, i) => !S.own[k] && plan().byRow.has(k) && (i > S.at || i === S.at && !S.step && !S.reps[k].length && (S.phase === 'set' || S.phase === 'rest'))).map(k => [k, lift(k, S.week)]);
/** A weight or rep count changed in the sheet also reaches the workout you are in, unless you changed it here yourself. */
function follow(was) {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b); let moved = false;
  for (const [k, old] of was) {
    if (!plan().byRow.has(k)) continue;
    const L = lift(k, S.week);
    if (!eq(L.weight, old.weight) && eq(S.wt[k], old.weight)) { S.wt[k] = L.weight; moved = true; }
    if (!eq(L.norm, old.norm) && eq(S.norm[k], old.norm)) { S.norm[k] = L.norm; moved = true; }
  }
  // An exercise you took out of the sheet also leaves the workout, with the steps you could undo. An empty answer never clears a workout.
  const gone = S && S.phase !== 'end' && dayLifts(S.day).length ? S.order.slice(S.at).filter(k => !S.own[k] && !plan().byRow.has(k)) : [];
  if (gone.length) {
    if (gone.includes(S.order[S.at])) { S.step = 0; if (S.phase !== 'rest') S.phase = 'set'; }
    S.order = S.order.filter((k, i) => i < S.at || !gone.includes(k)); S.all -= gone.length; past = []; moved = true;
    if (S.at >= S.order.length) return S.results.length ? finish() : closeSession();
  }
  if (moved) { keep(); if (view === 'session') draw(); }
}
/** Drops a request that hangs, usually because the phone was locked while it was on its way, and asks again. */
function fresh() { turn++; syncing = false; line?.abort(); sync(); }
/** The sync buttons. A check that has been running for a while may have read the sheet before your last edit, so it starts over. */
let wanted = false, pulled = 0;
function pull() { misses = 0; wanted = true; if (syncing && Date.now() - tried > 3000) fresh(); else sync(); }
/**
 * The heartbeat, every five seconds while the app is on screen. It keeps the line under the button true: it sends what is waiting, tries again
 * after a failure (sooner at first, then every two minutes), and looks once a minute whether the sheet changed. A workout is left alone.
 */
let date = today();
function beat() {
  if (document.visibilityState !== 'visible' || !conn || conn.demo) return;
  if (date !== today()) { date = today(); if (view === 'home' || view === 'progress') draw(); } // past midnight
  const since = Date.now() - tried;
  if (syncing) { if (since > 35000) fresh(); }
  else if (waiting() || problem) { if (since > Math.min(12e4, 5000 * 2 ** misses)) sync(!waiting()); }
  else if (since > 6e4 && view !== 'session') sync(true);
  if (Date.now() - told > Math.min(12e4, 5000 * 2 ** deaf)) share();
  paintSync();
}
/** Back on screen, or back online. */
function awake() {
  plainIcon();
  if (document.visibilityState !== 'visible') return;
  restBack();
  if (view === 'done' && longOver()) { S = null; past = []; LS.set('session', null); LS.set('undo', past); view = 'home'; }
  if (view === 'session' && S) { hold(); draw(); } else if (view === 'home') { date = today(); draw(); } // it may be another day by now
  misses = 0; if (syncing && Date.now() - tried > 4000) fresh(); else if (!syncing && Date.now() - tried > 2000 || problem) sync();
  share();
}

/* ---------- each set goes to the sheet as you do it ---------- */
/* A small message of its own, so the plan does not come back after every set. It only shows your sets in the sheet: your place in the workout is kept on the phone. */
let shared = LS.get('shared', ''), sharing = false, told = 0, deaf = 0;
/** The lift you are in the middle of, for its line in the Sets tab. Nothing before the first set and after the last. */
function half() {
  if (!S || S.phase === 'end') return null;
  const L = cur(), sets = S.reps[L.row];
  return sets?.length ? { tab: S.tab, week: S.week, day: S.day, row: L.row, name: L.name, instead: L.instead || '', body: !!L.body, weight: S.wt[L.row], sets } : null;
}
async function share() {
  if (!conn || conn.demo || script < 4 || sharing) return;
  const to = conn, line = half(), now = line ? JSON.stringify(line) : ''; if (now === shared) return;
  let ok = false; sharing = true; told = Date.now();
  try { await ask(to, { part: { at: told, line } }); ok = true; deaf = 0; } catch { deaf++; } // the heartbeat tries again
  sharing = false;
  if (ok && conn?.url === to.url) { shared = now; LS.set('shared', shared); share(); }
}
/** Has the sheet collect new cardio from Garmin. It has a request of its own, so lifts never wait for it. */
let asking = 0;
async function askGarmin(gap = 18e4) {
  if (!garmin || Date.now() - asking < gap) return;
  asking = Date.now(); const asked = conn;
  try {
    const { j } = await ask(conn, { garmin: true });
    if (!j.garmin || conn !== asked && conn?.url !== asked.url) return;
    garmin = j.garmin.error === 'off' ? null : { on: true, at: Date.now(), message: j.garmin.message || '' }; LS.set('garmin', garmin);
    cardio = j.cardio; LS.set('cardio', cardio);
    if (view === 'home' || view === 'progress' || view === 'settings' && !document.activeElement?.matches('input')) draw();
  } catch { asking = Date.now() - 12e4; /* no signal: ask again in a minute */ }
}
const restsOp = () => ({ type: 'rests', name: 'Rest times', rests: { ...rests } }), remindOp = () => ({ type: 'remind', name: 'Reminder times', remind: { ...remindAt } });
const garminText = () => !garmin ? '' : garmin.message || 'Cardio from your Garmin is added when you open the app.';
/** Settings can be drawn again without losing something you are typing or picking. */
const untouched = () => sheetEl.hidden && !document.activeElement?.matches('input') && ['url', 'key'].every(k => (document.getElementById(k[0])?.value ?? '') === (conn?.[k] || ''));
const repaint = () => { if (view === 'done' && settle()) return; if (view === 'home' || view === 'done' || view === 'progress' || view === 'today' || view === 'settings' && untouched()) draw(); else paintSync(); };
/** Sample plan and six weeks of made-up training up to yesterday, for people who have not connected a spreadsheet. Nothing leaves the phone. */
function demoStart() {
  const G = Array.from({ length: 49 }, () => Array(148).fill('')), over = [1, 2, 0, 3, -1, 2], WEEKS = 21, TRAIN = [0, 1, 3, 4];
  for (let w = 0; w < WEEKS; w++) { G[0][1 + w * 7] = 'Week ' + (w + 1); ['Weight', 'Reps per normal set', 'Rep out target', 'Set goal', 'Reps on last set', 'Video', 'Notes'].forEach((t, i) => { G[1][1 + w * 7 + i] = t; }); }
  // One seven-week block: share of the max, reps in normal sets, reps to beat. Each later block is heavier for fewer reps.
  const block = [[.7, 5, 10], [.75, 4, 8], [.8, 3, 6], [.725, 5, 9], [.775, 4, 7], [.825, 3, 5], [.6, 5, 0]], lighter = [[.6, 7, 14], [.65, 6, 12], [.7, 5, 10], [.625, 7, 13], [.675, 6, 11], [.725, 5, 9], [.5, 5, 0]];
  // Each training day on its own weekday from six weeks ago up to yesterday, with one of them missed.
  const from = addDays(monday(new Date()), -42), gone = d => iso(d) < today(), slots = TRAIN.map((n, i) => Array.from({ length: 7 }, (_, w) => addDays(from, w * 7 + n)).filter((d, w) => gone(d) && !(i === 2 && w === 2)));
  log = [];
  const put = (r, name, max, sets, acc) => {
    const day = r < 16 ? 1 : r < 29 ? 2 : r < 40 ? 3 : 4; let tm = max;
    G[r - 1][0] = name; if (!acc) G[r - 2][0] = name + ' TM';
    for (let w = 0; w < WEEKS; w++) {
      const c = 1 + w * 7, dl = w % 7 === 6, later = dl ? 0 : Math.floor(w / 7), [p, n, aim] = (sets === 4 ? lighter : block)[w % 7];
      const reps = acc ? 10 : Math.max(1, n - later), weight = acc ? max : Math.round(tm * (p + later * .05) / 5) * 5, target = acc ? 15 : Math.max(1, aim - later * 2), when = slots[day - 1][w];
      G[r - 1][c] = String(weight); G[r - 1][c + 1] = String(reps); G[r - 1][c + 2] = dl && !acc ? 'n/a' : String(target); G[r - 1][c + 3] = String(sets);
      if (!acc) G[r - 2][c] = tm.toFixed(2);
      if (!when) continue;
      const got = acc ? 11 + (w + r) % 4 : target + over[(w + r) % 6];
      G[r - 1][c + 4] = String(got);
      log.push([logId('4x', w + 1, r), when.getTime() + (17 * 60 + r) * 6e4, w + 1, day, name, weight, [...Array(sets - 1).fill(reps), got].join(', ')]);
      if (!acc) tm *= 1 + demoShift(got - target) / 100;
    }
  };
  [[3, 1], [16, 2], [29, 3], [40, 4]].forEach(([r, d]) => { G[r - 1][0] = 'Day ' + d; });
  put(5, 'Squat', 225, 5); put(7, 'DB Bench', 60, 4); put(10, 'Barbell rows', 95, 3, 1); put(12, 'Hammer Curls', 25, 3, 1);
  put(18, 'Bench Press', 185, 5); put(20, 'Leg Press', 300, 4); put(23, 'Pull-downs', 100, 3, 1); put(25, 'Calf Raises', 90, 3, 1);
  put(31, 'Deadlift', 275, 5); put(33, 'Incline Press', 145, 4); put(36, 'Leg Curls', 80, 3, 1); put(37, 'Tricep Pushdown', 50, 3, 1);
  put(42, 'OHP', 115, 5); put(44, 'Hack Squat', 180, 4); put(47, 'Face Pulls', 40, 3, 1); put(48, 'Leg Raises', 0, 3, 1);
  grid = G;
  cardio = [2, 5, 9, 12, 16, 23, 26, 30, 33, 37, 40, 44].filter(n => gone(addDays(from, n))).map((n, i) => [iso(addDays(from, n)), i % 3 === 2 ? 'Bike' : 'Run', String(22 + i * 3 % 11 + i), (2 + i % 4 * .4).toFixed(1)]);
}
/** The template's own percentages: how much a max moves for each rep past the target or short of it. */
const demoShift = d => d <= -2 ? -5 : d === -1 ? -2 : d >= 5 ? 3 : d * 0.5;
function demoSync() {
  if (!days().length || !log.length) demoStart();
  queue.forEach(o => {
    if (o.type === 'cardio') { cardio.push([o.date, o.kind, String(o.minutes)]); return; }
    if (o.type !== 'lift') return;
    const c = 1 + (o.week - 1) * 7, R = grid[o.row - 1], T = / TM$/.test(grid[o.row - 2][0]) && num(R[c + 2]) != null && grid[o.row - 2]; R[c] = String(o.weight); R[c + 4] = String(o.got.last);
    if (T && T[c + 7]) { const k = T[c] * (1 + demoShift(o.got.last - R[c + 2]) / 100) / T[c + 7]; for (let n = c + 7; n < T.length; n += 7) { T[n] = (T[n] * k).toFixed(2); R[n] = String(Math.round(R[n] * k / 5) * 5); } }
  });
  log = addLifts(log, queue); LS.set('log', log);
  queue = []; LS.set('queue', queue); LS.set('grid', grid); LS.set('cardio', cardio); problem = '';
  loadMoves(); repaint();
}
function save(op) {
  const mine = o => LOGGED.has(op.type) ? LOGGED.has(o.type) && o.row === op.row && o.week === op.week && o.tab === op.tab : (op.type === 'rests' || op.type === 'remind') && o.type === op.type, held = queue.find(mine);
  if (held && op.fix) op = { ...op, at: held.at, fix: held.fix }; // corrected before it ever reached the sheet
  queue = queue.filter(o => !mine(o));
  queue.push(op); LS.set('queue', queue); sync();
}
/** How long ago, in words: just now, 2 min ago, at 7:42 AM. */
function ago(t) {
  const m = Math.floor((Date.now() - t) / 6e4), d = new Date(t), at = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : iso(d) === today() ? `at ${at}` : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${at}`;
}
/** The line under the button, as [state, words]. It never claims more than the last answer from the sheet. */
function syncState() {
  const n = queue.length - refused.length, old = script < 3 ? queue.filter(o => !sendable(o)).length : 0;
  if (conn?.demo) return ['demo', 'Demo. Nothing is saved to a sheet.'];
  if (syncing && !hushed) return ['busy', waiting() ? `Saving ${some(waiting(), 'entry', 'entries')} to your sheet` : 'Checking your sheet'];
  if (old) return ['wait', `${old} saved here. Your sheet needs the new script.`];
  if (n > 0) return ['wait', `${n} saved on this phone, waiting for signal`];
  if (refused.length) return ['off', `${some(refused.length, 'entry', 'entries')} not saved to your sheet`];
  if (problem === 'offline') return ['off', checked ? `No connection. Last checked ${ago(checked)}` : 'Offline. Your plan is ready to go.'];
  if (problem) return ['off', 'Tap to try again'];
  return checked ? ['ok', `Up to date with your sheet, ${ago(checked)}`] : ['wait', 'Not checked yet'];
}
function syncLine() { const [state, words] = syncState(); return h('button', { class: 'sync', id: 'sync', 'data-state': state, tap: pull }, words); }
/** The sync button in Settings. */
const pullState = () => syncing && !hushed ? ['busy', 'Syncing'] : Date.now() - pulled < 3000 ? ['ok', 'Synced'] : ['idle', 'Sync spreadsheet'];
function paintSync() { paintAct('pull', pullState()); const e = document.getElementById('sync'); if (!e) return; const [state, words] = syncState(); if (e.dataset.state !== state) e.dataset.state = state; if (e.textContent !== words) e.textContent = words; }

/* ---------- session engine ---------- */
function start(week, day) {
  const P = prepFor(week, day), todo = dayLifts(day).map(x => lift(x.row, week)).filter(x => !dealt(x) && !P.off[x.row]).map(x => x.row), order = [...todo, ...Object.keys(P.own).filter(isAdded)], skips = Object.entries(P.off);
  if (!order.length && !skips.length) return;
  S = { v: 2, tab: tab(), week, day, began: Date.now(), order, at: 0, step: 0, phase: 'set', wt: {}, norm: {}, reps: {}, results: [], all: order.length, own: P.own, off: P.off };
  order.forEach(ready);
  past = []; want = null; setPrep(null); skips.forEach(([row, name]) => save({ type: 'skip', tab: S.tab, week, day, row: +row, name, at: Date.now() }));
  if (!order.length) return closeSession();
  unlockAudio(); keep(); view = 'session'; opening = [`Day ${day}`, `Week ${week} of ${plan().weeks}`]; draw(); callOut(false, 1100);
}
/** Sets out the weight and reps for one exercise of this workout. */
function ready(key) { const o = S.own[key], L = o || lift(key, S.week); S.wt[key] = o ? o.weight ?? null : L.weight; S.norm[key] = o ? o.reps : L.norm; S.reps[key] = []; }
/** Anything the sheet refused, with a way to let it go. */
const warning = () => refused.length ? h('div', { class: 'warn', role: 'alert' }, `The sheet did not take ${refused[0].op.name || refused[0].op.kind}. ${refused[0].message}.`, h('button', { class: 'link', tap: () => { const o = refused[0].op; really('Discard this entry?', `${o.name || o.kind} never reached your sheet, so this cannot be undone.`, 'Discard it', () => { refused = refused.filter(b => b.op !== o); queue = queue.filter(q => q !== o); LS.set('queue', queue); draw(); }, 'Keep it'); } }, 'Discard this entry'))
  : problem && problem !== 'offline' ? h('p', { class: 'warn', role: 'alert' }, problem) : null;
const keep = () => { LS.set('session', S); if (!past.length) LS.set('undo', past); share(); };
/** One exercise of this workout: a lift from the plan, or one of your own in its place or on top of it. */
function item(key) {
  const o = S.own[key]; if (!o) return lift(key, S.week);
  const weight = S.wt[key] || null, body = S.wt[key] === 0;
  return { row: key, name: o.name, own: true, instead: o.instead || '', big: !!o.big, kind: 'own', rows: 1, main: false, side: true, tm: false, planned: null, weight, body, norm: S.norm[key], target: null, aim: null, lo: o.sets, hi: o.sets, got: { own: S.reps[key] || [] }, done: false, easy: false };
}
const cur = () => item(S.order[S.at]);
function warmups(L) {
  const w = S.wt[L.row]; if (!CORE.test(L.name) || !L.tm || L.easy || typeof w !== 'number') return [];
  const r = x => Math.max(45, Math.round(x / 5) * 5);
  const list = [[45, 10], [r(w * .5), 5], [r(w * .7), 3], [r(w * .85), 1]];
  return list.filter((x, i) => x[0] < w && (i === 0 || x[0] > list[i - 1][0]));
}
/**
 * Everything the screen needs to know about one step of one lift. Kinds of set:
 * warm, work (a set number of reps), out (last set, as many as you can), open (keep doing sets until the RIR cutoff), fail (every set to failure)
 */
function stepOf(i, step) {
  const L = item(S.order[i]), warm = warmups(L), n = step - warm.length;
  if (n < 0) return { L, kind: 'warm', n: step + 1, of: warm.length, weight: warm[step][0], reps: warm[step][1] };
  const open = L.kind === 'sets' && L.aim != null, of = open ? Math.max(L.hi, n + 1) : L.lo, last = !open && n >= of - 1;
  const kind = open ? 'open' : L.kind === 'total' ? 'fail' : L.kind === 'last' && last && L.target != null ? 'out' : 'work';
  return { L, kind, n: n + 1, of, last, weight: nth(S.wt[L.row], n), reps: kind === 'out' ? L.target : kind === 'fail' ? Math.max(0, (L.target ?? 0) - S.reps[L.row].reduce((a, b) => a + b, 0)) : nth(S.norm[L.row], n) };
}
const now = () => stepOf(S.at, S.step);
function remember() { past.push(JSON.stringify(S)); if (past.length > 40) past.shift(); LS.set('undo', past.slice(-15)); }
function back() { hush(); if (past.length) { const off = S.off; S = JSON.parse(past.pop()); LS.set('undo', past.slice(-15)); for (const k in off) if (!S.off[k]) unskip(+k, off[k], S); if (S.phase === 'rest') S.phase = 'set'; keep(); dir = 'bak'; draw(); } }
function restFor(p) { return p.kind === 'warm' ? rests.warm : CORE.test(p.L.name) ? rests.main : p.L.main || p.L.big ? rests.aux : rests.acc; }
function rest(sec, msg) { S.phase = 'rest'; S.total = sec; S.until = Date.now() + sec * 1000; S.msg = msg || null; rang = false; callOut(); }
function doneSet(reps, stop) {
  remember(); unlockAudio(); tock();
  const p = now(), row = p.L.row; paced(p);
  if (p.kind === 'out' || p.kind === 'fail') { S.phase = 'count'; S.entry = p.kind === 'out' ? p.L.target : S.reps[row].at(-1) ?? Math.ceil((p.L.target ?? 30) / p.L.lo); keep(); return draw(); }
  if (p.kind !== 'warm') { S.reps[row].push(reps); strike(...(tapAt || middle()), 1.1); }
  if (p.last || stop) return endLift(p);
  S.step++; rest(restFor(p)); keep(); draw();
}
/** Some programs also ask how many reps you had left. */
function endLift(p) {
  if (p.L.kind === 'rir' && p.L.aim != null) { S.phase = 'left'; S.entry = p.L.aim; keep(); return draw(); }
  finishLift(p);
}
/** A number from the counting screen: reps of the last set, or reps you had left. */
function counted(p, n) {
  if (S.phase === 'left') return finishLift(p, n);
  S.reps[p.L.row].push(n);
  if (p.last) return finishLift(p);
  S.step++; rest(restFor(p)); keep(); draw();
}
function finishLift(p, left) {
  const row = p.L.row, sets = S.reps[row], L = { ...p.L, weight: S.wt[row], norm: S.norm[row], done: true };
  L.got = outcome(L, sets, left);
  const v = verdict(L);
  S.results = S.results.filter(r => r.row !== row); S.results.push({ row, name: L.name, say: tally(L), t: v.t, ok: v.ok });
  if (L.own) save({ type: 'own', tab: S.tab, body: L.body, week: S.week, day: S.day, row, name: L.name, instead: L.instead, weight: L.weight, sets, at: Date.now(), began: S.began });
  else save({ type: 'lift', tab: S.tab, body: L.body, week: S.week, day: S.day, row, name: L.name, weight: L.weight, norm: L.norm, goal: sets.length, got: L.got, reps: sets.at(-1), sets, at: Date.now(), began: S.began });
  S.at++; S.step = 0;
  if (S.at >= S.order.length) return finish();
  rest(restFor(p), v); keep(); draw();
  if (v.hit) soon(230, () => { strike(...middle(app.querySelector('.say')), L.main ? 2.6 : 1.6); blow(L.main ? 2 : 1.2); });
}
function finish() { hush(); S.phase = 'end'; S.ended = Date.now(); keep(); view = 'done'; opening = [`Day ${S.day} done`, some(S.results.length, 'lift')]; draw(); if (calm.matches) drum(); callResults(calm.matches ? 500 : 1700); }
function closeSession() { hush(); S = null; past = []; LS.set('session', null); LS.set('undo', past); view = 'home'; release(); draw(); sync(); share(); }

/* ---------- when you will be done ---------- */
/* Seconds for a set, for a warm-up, and to change to the next exercise. Measured in real workouts. The rests are your own. */
const SET = 40, WARM = 30, MOVE = 45;
/** How many sets it will be. A goal such as 4-6 counts as 5. */
const likely = L => L.kind === 'sets' && L.aim != null ? Math.round((L.lo + L.hi) / 2) : L.lo;
const work = (p, step) => (p.kind === 'warm' ? WARM : SET) + (step ? 0 : MOVE);
/** What comes after the set you are at, in seconds: every rest, set and change of exercise that is left. */
function after() {
  let t = 0;
  for (let i = S.at; i < S.order.length; i++) for (let k = i === S.at ? S.step : 0, end = false; !end && k < 100; k++) {
    const p = stepOf(i, k); end = p.last || p.kind === 'open' && p.n >= likely(p.L);
    if (i !== S.at || k !== S.step) t += work(p, k);
    if (!end || i < S.order.length - 1) t += restFor(p);
  }
  return t;
}
/** You did a set. How long it took against the plan, with the rest before it, makes your pace. A long break counts as twice the plan at most. */
function paced(p) {
  const t = Date.now(), from = S.mark || (S.at || S.step ? 0 : S.began), want = (S.mark ? S.total || 0 : 0) + work(p, S.step), [did, planned] = S.pace || [0, 0];
  if (from) S.pace = [did + Math.min((t - from) / 1000, want * 2), planned + want]; S.mark = t;
}
/** 1 is as planned, 1.2 takes a fifth longer. Your own pace counts for more as the workout goes on. */
const pace = () => { const [did, planned] = S.pace || [0, 0]; return Math.min(1.6, Math.max(.6, (600 + did) / (600 + planned))); };
/** The moment the last set will be done. rest: the seconds from after(). */
function doneAt(rest) {
  const k = pace() * 1000, own = work(now(), S.step) * k;
  return (S.phase === 'rest' ? Math.max(S.until, Date.now()) + own : Math.max(begun().at + own, Date.now() + 1e4)) + rest * k;
}
let toGo = 0;
function paintEnd() {
  const e = document.getElementById('eta'); if (!e || !S || view !== 'session') return;
  const t = new Date(doneAt(toGo) + 3e4).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); if (e.textContent !== t) e.textContent = t;
}

/* ---------- a rest that ends while you are somewhere else ---------- */
/* An iPhone stops the app moments after you leave it, and a web app cannot set an alarm. So on your way out the app tells the sheet how much of the rest is left,
   and the sheet sends the notification when it is over. If you are back before that, the app calls it off. */
let away = LS.get('away', null); // what the sheet is counting down for this phone: { id, until }
const LONGEST = 33e4; // a script in the sheet can run for six minutes at most
/** What to do next, for the lock screen. */
function nextWords(p) {
  const w = p.L.body && p.kind !== 'warm' ? 'Body weight' : p.weight == null ? '' : `${p.weight} ${p.kind === 'warm' ? 'lb' : each(p.L.name)}`, n = p.reps == null ? '' : p.kind === 'out' ? `${p.reps} to beat` : p.kind === 'fail' ? `${p.reps} to go` : some(p.reps, 'rep');
  return `${p.L.name}, ${setName(p).toLowerCase()}\n${[w, n].filter(Boolean).join(p.kind === 'out' || p.kind === 'fail' ? ', ' : ' \u00d7 ')}`.trim();
}
function restAway() {
  if (away || !S || S.phase !== 'rest' || !conn || conn.demo || !alerts || script < 6 || remindAt.rest === 'off' || !granted()) return;
  const t = Date.now(), ms = S.until - t; let to = ''; try { to = JSON.parse(alerts.told).sub.endpoint; } catch { /* the sheet does not know this phone yet */ }
  if (!to || ms < 1000 || ms > LONGEST) return;
  away = { id: t.toString(36) + Math.random().toString(36).slice(2, 8), until: S.until }; LS.set('away', away);
  // keepalive: it still goes out when the phone stops the app right after this. The answer only comes when the rest is over, and nobody waits for it.
  fetch(conn.url, { method: 'POST', keepalive: true, body: JSON.stringify({ key: conn.key, push: { rest: { id: away.id, ms, sent: t, to, title: '\u23f0 Rest is over', body: nextWords(now()) } } }) }).catch(() => {});
}
async function restBack() {
  const a = away; if (!a) return; away = null; LS.set('away', null);
  navigator.serviceWorker?.ready.then(sw => sw.getNotifications({ tag: 'rest' })).then(list => list.forEach(n => n.close())).catch(() => {}); // you have seen it
  for (let n = 0; n < 4 && conn && Date.now() < a.until; n++) try { await ask(conn, { push: { rest: { off: a.id } } }); return; } catch { await new Promise(r => setTimeout(r, 1500)); }
}

/* ---------- phone behaviour: screen stays on, timer chimes ---------- */
async function hold() { try { if (!wake && navigator.wakeLock && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* not supported */ } }
function release() { try { wake?.release(); } catch { /* gone */ } wake = null; }
function unlockAudio() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // mixes with music instead of stopping it
    audio ??= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume();
  } catch { /* silent */ }
  if (caller.on) loadVoice();
}
/** A soft tick for each of the last three seconds of a rest, much quieter than the chime that follows. */
function beep() {
  try { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.type = 'sine'; o.frequency.value = 660; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.12, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + .11); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .13); } catch { /* silent */ }
}
/** Two quick notes going up: your set is in. Lower and shorter than the chime at the end of a rest. */
function tock() {
  try { [[523, 0], [784, .075]].forEach(([f, d]) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + d; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.45, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + .13); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .15); }); } catch { /* silent */ }
}
function chime() {
  try { [0, .18, .36].forEach((d, i) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + d; o.frequency.value = i === 2 ? 1175 : 880; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.4, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .16); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .18); }); } catch { /* silent */ }
  try { navigator.vibrate?.([120, 80, 120]); } catch { /* unsupported */ }
}

/* ---------- the sound of iron ---------- */
/* Made on the spot from noise and the tones of struck steel: nothing to download, and no recording of anyone else's.
   They belong to the animations, so with Reduce Motion on there are none. The timer and the sound of a finished set do not depend on them. */
let effects = LS.get('effects', true), desk = null, barWas = '';
/** Where these sounds meet. A limiter keeps several at once from getting too loud. */
function mixer() {
  if (desk?.context === audio) return desk;
  const limit = audio.createDynamicsCompressor(), out = audio.createGain(); limit.threshold.value = -14; limit.knee.value = 6; limit.ratio.value = 12; limit.attack.value = .002; limit.release.value = .12;
  const b = audio.createBuffer(1, audio.sampleRate, audio.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  out.gain.value = .9; out.connect(limit).connect(audio.destination); out.noise = b; return desk = out;
}
/** Plays only while sound is running. A sound for a stopped app would wait and go off later, long after its picture. */
function iron(f) { if (effects && !calm.matches && audio?.state === 'running' && document.visibilityState === 'visible') try { f(mixer(), audio.currentTime + .005); } catch { /* silent */ } }
function swell(out, t, len, vol, rise = .003) { const g = audio.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + rise); g.gain.exponentialRampToValueAtTime(.0001, t + len); g.connect(out); return g; }
/** Noise through a moving filter: air, scraping, the crack of a blow. */
function grit(out, t, len, vol, type, from, to, q = .8, rise) {
  const n = audio.createBufferSource(), f = audio.createBiquadFilter(); n.buffer = out.noise; n.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
  n.connect(f).connect(swell(out, t, len, vol, rise)); n.start(t, Math.random()); n.stop(t + len + .02);
}
/** A tone that drops: the weight behind a blow. A triangle wave, because a phone's speaker cannot play the lowest part. */
function thud(out, t, len, vol, from, to) {
  const o = audio.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len * .6); o.connect(swell(out, t, len, vol)); o.start(t); o.stop(t + len + .02);
}
/** Struck steel: tones that do not fit together, and the high ones die first. */
function clang(out, t, len, vol, base) {
  [1, 1.53, 2.34, 3.07, 4.22, 5.51].forEach((k, i) => { const o = audio.createOscillator(), l = len / (1 + i * .55); o.frequency.value = base * k * (.985 + Math.random() * .03); o.connect(swell(out, t, l, vol / (1 + i * .6))); o.start(t); o.stop(t + l + .02); });
}
/** The gates: air as they come, the slam, and the scrape when they part. */
const air = () => iron((o, t) => grit(o, t, .15, .2, 'bandpass', 260, 1500, 1.1, .12));
const slam = () => iron((o, t) => { thud(o, t, .5, .8, 230, 55); grit(o, t, .28, .9, 'lowpass', 5200, 260); clang(o, t, 1, .3, 214); });
const pry = () => iron((o, t) => { grit(o, t, .34, .3, 'bandpass', 950, 260, 2.4, .06); clang(o, t, .3, .05, 240); });
/** Something lands on the screen. power as in strike(). */
const blow = power => iron((o, t) => { const v = Math.min(1, .35 + power * .3); thud(o, t, .22 + power * .1, .6 * v, 190, 60); grit(o, t, .12 + power * .05, .42 * v, 'lowpass', 2600, 240); clang(o, t, .3 + power * .3, .1 * v, 262); });
/** One plate after the other, as they land on the bar. A heavy plate sounds lower. */
const clank = (list, wait) => iron((o, t) => list.forEach((lb, i) => { const at = t + (wait + 455 + i * 85) / 1000, base = { 45: 430, 25: 520, 10: 690, 5: 830, 2.5: 990 }[lb] || 600; clang(o, at, .26, .17, base); grit(o, at, .03, .22, 'highpass', 2600, 2200); thud(o, at, .09, .28, base / 2.4, base / 5); }));
/** The totals run up like a ratchet, fast at first. */
const ratchet = ms => iron((o, t) => { for (let i = 0; i < 18; i++) { const at = t + ms / 1000 * (1 - (1 - i / 18) ** (1 / 3)); grit(o, at, .024, .6, 'bandpass', 2400 + i * 60, 1900, 2, .001); } });
/** The plates of this screen. You hear them when you load the bar for the next set, and otherwise only when the weight changed. */
function racked(el, wait, loading) {
  const list = [...el.querySelectorAll('.plate')].map(e => +e.dataset.lb), key = list.join(), other = key !== barWas; if (!key) return false; barWas = key;
  if (other || loading) clank(list, wait); return other;
}
/** The part of Settings about these sounds. */
const soundSwitch = () => [h('h2', { style: 'font-size:28px;margin-bottom:8px' }, 'Sound effects'),
  h('button', { class: 'opt', role: 'switch', id: 'effects', 'aria-checked': String(effects), tap: () => { effects = !effects; LS.set('effects', effects); draw(); if (effects) { unlockAudio(); setTimeout(slam, 120); } } }, h('span', {}, 'Gates, plates and impacts', h('small', {}, 'The timer and the sound of a finished set always stay on')), h('span', {}, effects ? 'On' : 'Off')), h('div', { style: 'height:18px' })];

/* ---------- the announcer ---------- */
/* Says the next set out loud. Every phrase is a recording that comes with the app (see voice/CREDITS.md), played like the other sounds, so your music goes on.
   Never use the phone's own voice (speechSynthesis) here: an iPhone stops the music for it, does not start it again, and gives a web app no say in that. */
let pack = null, loading = null, calling = 0, saying = null, hall = null;
/** Fetches the recordings once. After that they are kept on the phone, so it works with no signal. */
function loadVoice() {
  return loading ??= fetch('voice/announcer.bin').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => {
    const n = new DataView(b).getUint32(0); pack = { b, from: 4 + n, at: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) };
  }).catch(() => { loading = null; });
}
const plainly = t => t.toLowerCase().replace(/&/g, ' and ').replace(/'/g, '').replace(/[^a-z0-9. ]+/g, ' ').replace(/\.(?!\d)/g, ' ').trim().replace(/ +/g, ' ');
const single = t => plainly(t).split(' ').map(w => w === 'ups' ? 'up' : w.length < 4 ? w : /(ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : w.replace(/([^s])s$/, '$1')).join(' ');
/** The recording of an exercise's name, also when yours is written a little differently. */
const nameClip = name => [name, name.replace(/\(.*?\)/g, '')].flatMap(n => [plainly(aloud(n)), single(aloud(n))]).find(k => k && k in pack.at);
/** 1242.5 = 1 thousand, 2 hundred, 42, point, 5 */
function digits(n) {
  const [w, f] = String(n).split('.'), i = +w, out = []; if (!(i < 1e4)) return null;
  if (i >= 1000) out.push(`${Math.floor(i / 1000)} thousand`); if (i % 1000 >= 100) out.push(`${Math.floor(i % 1000 / 100)} hundred`); if (i % 100 || !out.length) out.push(String(i % 100));
  return f ? [...out, 'point', ...f] : out;
}
/** The recordings that make up a line. Null if a word is missing: the announcer leaves that line out rather than say something else. */
function clipsFor(line) {
  const all = plainly(line), name = all in pack.at ? all : nameClip(line); if (name) return [name];
  const out = all.split(/(\d+(?:\.\d+)?)/).map(t => t.trim()).filter(Boolean).flatMap(t => /^\d/.test(t) ? digits(+t) : t in pack.at ? t : null); return out.length && !out.includes(null) ? out : null;
}
/** One recording, without the silence that every browser puts around an MP3. */
async function clip(key) {
  const [at, n] = pack.at[key], buf = await audio.decodeAudioData(pack.b.slice(pack.from + at, pack.from + at + n)), d = buf.getChannelData(0); let a = 0, z = d.length - 1;
  while (a < z && Math.abs(d[a]) < .008) a++; while (z > a && Math.abs(d[z]) < .004) z--;
  return { buf, from: Math.max(0, a / buf.sampleRate - .004), len: (z - a) / buf.sampleRate + .012 };
}
/** The hall the voice stands in: noise that dies away, darker than the voice. */
function room() {
  if (hall?.context === audio) return hall;
  const n = Math.round(audio.sampleRate * 1.3), ir = audio.createBuffer(2, n, audio.sampleRate), c = audio.createConvolver(), low = audio.createBiquadFilter(), wet = audio.createGain(), all = audio.createGain();
  for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 4; }
  c.buffer = ir; low.type = 'lowpass'; low.frequency.value = 2600; wet.gain.value = .3; all.connect(mixer()); all.connect(c).connect(low).connect(wet).connect(mixer()); return hall = all;
}
/** Says the lines one after the other. A line that is itself a list is said in one breath. */
async function speak(lines) {
  hush(); const me = saying = { end: Infinity }, asked = Date.now();
  try {
    await loadVoice(); if (saying !== me) return; if (Date.now() - asked > 3000) { saying = null; return; } // still on its way: too late for this set
    const list = pack ? lines.map(l => [l].flat().map(clipsFor)).filter(l => !l.includes(null)).map(l => l.flat()) : [], ready = await Promise.all(list.map(l => Promise.all(l.map(clip))));
    if (saying !== me) return; if (!ready.length || audio?.state !== 'running') { saying = null; return; }
    const out = audio.createGain(); out.gain.value = 1.15; out.connect(room()); let t = audio.currentTime + .02;
    me.out = out; me.said = list; me.nodes = ready.flatMap(l => { const all = l.map(c => { const n = audio.createBufferSource(); n.buffer = c.buf; n.connect(out); n.start(t, c.from, c.len); t += c.len + .015; return n; }); t += .13; return all; }); me.end = t;
  } catch { if (saying === me) saying = null; }
}
const talking = () => !!saying && (audio?.currentTime ?? 0) < saying.end;
function hush() {
  clearTimeout(calling); const { out, nodes } = saying || {}; saying = null; if (!nodes) return;
  try { const t = audio.currentTime; out.gain.setTargetAtTime(0, t, .015); nodes.forEach(n => n.stop(t + .1)); } catch { /* silent */ }
}
/** A deep drum with a little grit, right before the voice. */
function drum() {
  try {
    const t = audio.currentTime, out = audio.createGain(); out.gain.value = .7; out.connect(mixer());
    [[110, 38, .5, .9], [58, 30, .9, .6]].forEach(([from, to, len, vol]) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len * .6); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .006); g.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len + .02); });
    const n = audio.createBufferSource(), b = n.buffer = audio.createBuffer(1, audio.sampleRate * .12, audio.sampleRate), d = b.getChannelData(0), f = audio.createBiquadFilter(), g = audio.createGain(); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    f.type = 'lowpass'; f.frequency.value = 1500; g.gain.value = .9; n.connect(f).connect(g).connect(out); n.start(t);
  } catch { /* silent */ }
}
const SPOKEN = [[/\bohp\b/gi, 'overhead press'], [/\brdls?\b/gi, 'Romanian deadlift'], [/\bdbs?\b/gi, 'dumbbell'], [/\bbb\b/gi, 'barbell'], [/\bkb\b/gi, 'kettlebell'], [/\bez\b/gi, 'easy'], [/\s*[\/]\s*/g, ' or '], [/\s*[()]\s*/g, ', ']];
const aloud = name => SPOKEN.reduce((t, [a, b]) => t.replace(a, b), name).replace(/(, )+$/, '').trim();
/** What the announcer says about a set, line by line. brief: only what you need when the rest is over. */
function callFor(p, brief) {
  const { L } = p, warm = p.kind === 'warm', say = [], w = L.body && !warm ? 'Body weight' : p.weight == null ? 'Pick your weight' : some(p.weight, 'pound') + (!warm && each(L.name) !== 'lb' ? ' each' : ''), n = p.reps;
  const fail = p.kind === 'fail' || !warm && L.kind === 'rir' && L.aim === 0 && p.last || p.kind === 'open' && !L.aim;
  if (!brief && S.step === 0) say.push(!pack || clipsFor(L.name) ? L.name : S.at && 'Next lift');
  if (!brief) say.push(warm ? 'Warm-up' : p.last || p.kind === 'out' ? 'Last set' : `Set ${p.n}`);
  if (p.kind === 'out') say.push('All out'); else if (fail) say.push('Go to failure');
  say.push(w);
  if (p.kind === 'out') say.push(n ? `Beat ${some(n, 'rep')}` : 'As many reps as you can');
  else if (p.kind === 'fail') say.push('As many reps as you can', ...(n ? [`${n} to go`] : []));
  else say.push(n == null ? 'Pick your reps' : some(n, 'rep'));
  if (!brief && !warm && !fail && L.aim && (p.kind === 'open' || L.kind === 'rir' && p.last)) say.push(`Leave ${L.aim} in the tank`);
  return say.filter(Boolean);
}
/** Calls out the set that is up. The wait lets the sound of the button or the chime finish first. */
function callOut(brief, wait = 420) {
  clearTimeout(calling); if (!caller.on) return;
  const id = [S.order[S.at], S.step].join();
  calling = setTimeout(() => {
    if (!S || view !== 'session' || S.phase !== 'rest' && S.phase !== 'set' || [S.order[S.at], S.step].join() !== id || document.visibilityState !== 'visible' || brief && talking()) return;
    drum(); calling = setTimeout(() => speak(callFor(now(), brief)), 260);
  }, wait);
}
/** The part of Settings about the announcer. */
function announcer() {
  const flip = () => { caller = { on: !caller.on }; LS.set('caller', caller); draw(); if (caller.on) test(); else hush(); }, note = t => { const e = document.querySelector('#voice'); if (e) e.textContent = t; };
  const test = async () => { unlockAudio(); if (!pack) { note('Loading…'); await loadVoice(); note(pack ? '' : 'Needs a connection once'); } if (pack && caller.on) { drum(); calling = setTimeout(() => speak(['Last set', 'All out', '225 pounds', 'Beat 8 reps']), 260); } };
  return [h('h2', { style: 'font-size:28px;margin-bottom:8px' }, 'Announcer'),
    h('button', { class: 'opt', role: 'switch', id: 'caller', 'aria-checked': String(caller.on), tap: flip }, h('span', {}, 'Call out my next set', h('small', {}, 'Weight and reps when a rest starts and when it ends, and your results after the workout')), h('span', {}, caller.on ? 'On' : 'Off')),
    caller.on && h('button', { class: 'opt', tap: test }, h('span', {}, 'Hear it'), h('span', { id: 'voice', role: 'status' })), h('div', { style: 'height:18px' })];
}

/* ---------- how a lift is done ---------- */
/* Three drawn poses per exercise, side by side in one image. Art: Workout Guide by Bryl Lim, based on Everkinetic, CC BY-SA 4.0 (see moves/CREDITS.md).
   The first pattern that fits the name wins. A name that fits none gets no picture, which is better than a wrong one. */
const MOVES = [
  [/leg press.*calf|calf.*leg press/, 'leg-press-calf-raise'],
  [/seated calf/, 'seated-calf-raise'],
  [/donkey calf/, 'donkey-calf-raise'],
  [/(single|one) leg.*calf/, 'single-leg-calf-raise'],
  [/calf|calve/, 'standing-calf-raise'],
  [/front squat/, 'front-squat'],
  [/hack squat/, 'hack-squat'],
  [/belt squat/, 'belt-squat'],
  [/goblet/, 'goblet-squat'],
  [/bulgarian|rear foot elevated/, 'bulgarian-split-squat'],
  [/split squat/, 'split-squat'],
  [/smith.*squat/, 'smith-machine-squat'],
  [/sissy/, 'sissy-squat'],
  [/pistol/, 'pistol-squat'],
  [/^(?!.*(dumbbell|body ?weight|jump|zercher|overhead|landmine|kettlebell)).*squat/, 'squat'],
  [/(trap|hex) bar.*deadlift/, 'trap-bar-deadlift'],
  [/(single|one) leg.*deadlift/, 'single-leg-romanian-deadlift'],
  [/dumbbell.*(romanian|stiff)/, 'dumbbell-romanian-deadlift'],
  [/romanian|stiff leg/, 'romanian-deadlift'],
  [/sumo/, 'sumo-deadlift'],
  [/(block|rack) pull/, 'rack-pull'],
  [/^(?!.*(dumbbell|kettlebell)).*deadlift/, 'deadlift'],
  [/good ?morning/, 'good-morning'],
  [/hip thrust/, 'hip-thrust'],
  [/glute bridge/, 'barbell-glute-bridge'],
  [/pull through/, 'cable-pull-through'],
  [/reverse hyper/, 'reverse-hyperextension'],
  [/back extension|back raise|hyperextension/, 'back-extension'],
  [/nordic|glute ham/, 'nordic-hamstring-curl'],
  [/smith.*bench/, 'smith-machine-bench-press'],
  [/(close|narrow) grip.*(bench|press)/, 'close-grip-bench-press'],
  [/incline.*curl/, 'incline-dumbbell-curl'],
  [/incline.*cable.*fl(y|ie)/, 'incline-cable-fly'],
  [/^(?=.*dumbbell)(?=.*incline).*(press|bench)/, 'incline-dumbbell-press'],
  [/^(?=.*dumbbell)(?=.*decline).*(press|bench)/, 'decline-dumbbell-press'],
  [/^(?!.*(machine|smith)).*decline.*(press|bench)/, 'decline-bench-press'],
  [/^(?!.*(machine|smith)).*incline.*(press|bench)/, 'incline-bench-press'],
  [/dumbbell.*(bench|chest|floor)/, 'dumbbell-bench-press'],
  [/chest press/, 'machine-chest-press'],
  [/bench dip/, 'bench-dip'],
  [/bench|spoto|floor press|board press/, 'bench-press'],
  [/leg press/, 'leg-press'],
  [/landmine press/, 'landmine-press'],
  [/arnold/, 'arnold-press'],
  [/machine.*(shoulder|overhead) press|(shoulder|overhead) press.*machine/, 'machine-shoulder-press'],
  [/^(?=.*dumbbell)(?=.*seated).*press/, 'seated-dumbbell-press'],
  [/dumbbell.*(overhead|shoulder|military|push) press|standing dumbbell press/, 'standing-dumbbell-press'],
  [/push press/, 'push-press'],
  [/(overhead|shoulder|military|strict) press/, 'overhead-press'],
  [/upright row/, 'upright-row'],
  [/pendlay/, 'pendlay-row'],
  [/t ?bar/, 't-bar-row'],
  [/chest supported|seal row/, 'chest-supported-row'],
  [/meadow/, 'meadows-row'],
  [/inverted|body ?weight row/, 'inverted-row'],
  [/(single|one) arm.*cable.*row|cable.*(single|one) arm.*row/, 'single-arm-cable-row'],
  [/dumbbell.*bent.*row|bent.*dumbbell.*row/, 'dumbbell-bent-over-row'],
  [/dumbbell.*row|(single|one) arm.*row|kroc/, 'one-arm-dumbbell-row'],
  [/machine.*row|row.*machine/, 'machine-row'],
  [/(seated|cable).*row/, 'seated-row'],
  [/(barbell|bent over|yates).*row|^row$/, 'barbell-row'],
  [/weighted.*pull ?up/, 'weighted-pull-up'],
  [/weighted.*chin ?up/, 'weighted-chin-up'],
  [/assisted.*(pull|chin)/, 'assisted-pull-up'],
  [/neutral.*(pull|chin) ?up/, 'neutral-grip-pull-up'],
  [/chin ?up/, 'chin-up'],
  [/pull ?up/, 'pull-up'],
  [/straight arm|stiff arm/, 'straight-arm-pulldown'],
  [/(close|narrow|neutral).*pull ?down/, 'close-grip-lat-pulldown'],
  [/wide.*pull ?down/, 'wide-grip-lat-pulldown'],
  [/pull ?down/, 'lat-pulldown'],
  [/(rear delt|reverse).*(machine|pec)|machine.*rear delt/, 'reverse-pec-deck'],
  [/cable.*rear delt|rear delt.*cable/, 'cable-rear-delt-fly'],
  [/face ?pull/, 'face-pull'],
  [/rear delt|rear raise|reverse fl(y|ie)/, 'bent-over-rear-delt-raise'],
  [/cable.*(lateral|side)/, 'cable-lateral-raise'],
  [/machine.*lateral|lateral.*machine/, 'machine-lateral-raise'],
  [/(lateral|side)( delt)? raise/, 'lateral-raise'],
  [/front raise/, 'front-raise'],
  [/pec deck|machine fl(y|ie)|fl(y|ie)e? machine/, 'pec-deck'],
  [/cable.*(fl(y|ie)|crossover)/, 'cable-fly'],
  [/\bfl(y|ie)/, 'dumbbell-fly'],
  [/push ?up/, 'push-up'],
  [/weighted dip/, 'weighted-dip'],
  [/\bdip\b/, 'dip'],
  [/seated.*(leg|hamstring) curl/, 'seated-leg-curl'],
  [/(leg|hamstring) curl/, 'lying-leg-curl'],
  [/leg extension/, 'leg-extension'],
  [/walking lunge/, 'walking-lunge'],
  [/reverse lunge/, 'reverse-lunge'],
  [/lunge/, 'forward-lunge'],
  [/step ?up/, 'step-up'],
  [/abduct/, 'hip-abduction-machine'],
  [/adduct/, 'hip-adduction-machine'],
  [/(rope|cable).*hammer/, 'rope-hammer-curl'],
  [/hammer curl/, 'hammer-curl'],
  [/preacher/, 'preacher-curl'],
  [/concentration/, 'concentration-curl'],
  [/spider/, 'spider-curl'],
  [/wrist extension/, 'wrist-extension'],
  [/wrist curl|forearm curl/, 'wrist-curl'],
  [/reverse.*curl/, 'reverse-curl'],
  [/cable.*curl/, 'cable-curl'],
  [/(ez|barbell|bar).*curl/, 'ez-bar-curl'],
  [/^(?!.*neck).*curl/, 'bicep-curl'],
  [/dumbbell.*skull ?crusher/, 'dumbbell-skull-crusher'],
  [/skull ?crusher|lying tricep|french press/, 'skull-crusher'],
  [/rope.*(push|press) ?down/, 'rope-tricep-pushdown'],
  [/(push|press) ?down/, 'tricep-pushdown'],
  [/tricep.*kick ?back/, 'tricep-kickback'],
  [/dumbbell.*(overhead|tricep).*extension/, 'dumbbell-overhead-tricep-extension'],
  [/(overhead|tricep).*extension/, 'overhead-tricep-extension'],
  [/dumbbell.*shrug/, 'dumbbell-shrug'],
  [/shrug/, 'shrug'],
  [/farmer/, 'farmer-carry'],
  [/kettlebell swing/, 'kettlebell-swing'],
  [/decline.*(sit ?up|crunch)/, 'decline-sit-up'],
  [/cable crunch/, 'cable-crunch'],
  [/ab wheel|roll ?out/, 'ab-wheel'],
  [/hanging.*knee/, 'hanging-knee-raise'],
  [/hanging.*(leg|raise)|toe to bar/, 'hanging-leg-raise'],
  [/captain/, 'captains-chair-knee-raise'],
  [/leg raise/, 'lying-leg-raise'],
  [/reverse crunch/, 'reverse-crunch'],
  [/crunch|sit ?up/, 'crunch'],
  [/side plank/, 'side-plank'],
  [/plank/, 'plank'],
  [/russian twist/, 'russian-twist'],
  [/pallof/, 'pallof-press'],
  [/wood ?chop/, 'cable-woodchop'],
  [/dead ?bug/, 'dead-bug']
];
const plainName = n => n.toLowerCase().replace(/[-_/,.]+/g, ' ').replace(/([^s])s\b/g, '$1').replace(/\bdb\b/g, 'dumbbell').replace(/\bbb\b/g, 'barbell').replace(/\bkb\b/g, 'kettlebell').replace(/\brdl\b/g, 'romanian deadlift').replace(/\bohp\b/g, 'overhead press').trim();
const known = new Map(), moveOf = name => { if (!known.has(name)) known.set(name, MOVES.find(m => m[0].test(plainName(name)))?.[1] ?? null); return known.get(name); };
/** The moving picture for a lift, or null when there is none. Where there is room, a clip of the same lift plays beside it. */
const figure = (name, where) => {
  const m = moveOf(name), pic = m && h('div', { class: 'move ' + where, role: 'img', 'aria-label': `${m.replace(/-/g, ' ')}, drawn in three poses`, style: `background-image:url(moves/${m}.webp)` });
  const film = pic && FILMED.has(where) && footage(name, where); return film ? h('div', { class: `reel ${where}${rolling && !reels.get(where).bad ? ' on' : ''}` }, pic, film) : pic;
};
function showMove(name) {
  const m = moveOf(name); if (!m) return;
  openSheet(name, figure(name, 'large'), h('p', { class: 'mute by' }, `Pictured: ${m.replace(/-/g, ' ')}. ${madeBy(name)}`), h('button', { class: 'big', tap: closeSheet }, 'Got it'));
}
/** Loads the pictures for every lift in your plan, so they are there without signal. */
const loaded = new Set();
function loadMoves() { if (days().length) { plan().days.forEach(d => d.lifts.forEach(x => { const m = moveOf(x.name); if (m && !loaded.has(m)) { loaded.add(m); new Image().src = `moves/${m}.webp`; } })); clearTimeout(fetching); fetching = setTimeout(loadClips, 5000); } }

/* ---------- the same lifts, filmed ---------- */
/* Short silent loops of real people, beside the drawings. Video: Goulart, from wger.de, CC BY-SA 4.0 (see clips/CREDITS.md).
   The number says how many there are: squat-1.mp4, squat-2.mp4 and so on. A lift that is not here has its drawing only. */
const CLIPS = { 'barbell-row': 2, 'bench-press': 3, deadlift: 1, 'dumbbell-bench-press': 3, 'dumbbell-romanian-deadlift': 2, 'face-pull': 2, 'hack-squat': 1, 'hammer-curl': 1, 'incline-bench-press': 1, 'lat-pulldown': 2, 'lateral-raise': 2, 'leg-press': 3, 'lying-leg-curl': 2, 'one-arm-dumbbell-row': 1, 'overhead-press': 2, 'reverse-pec-deck': 2, 'romanian-deadlift': 1, 'rope-tricep-pushdown': 2, 'seated-calf-raise': 1, 'seated-dumbbell-press': 3, 'seated-leg-curl': 1, squat: 3, 'standing-calf-raise': 2, 'tricep-pushdown': 2 };
/** The clips for a lift. A dumbbell overhead press is filmed seated, which will do unless its name says standing. */
const clipsOf = name => { let m = moveOf(name); if (m === 'standing-dumbbell-press' && !/stand/i.test(name)) m = 'seated-dumbbell-press'; return Array.from({ length: CLIPS[m] || 0 }, (_, i) => `${m}-${i + 1}`); };
const madeBy = name => `Drawing: Workout Guide by Bryl Lim, based on Everkinetic. ${clipsOf(name).length ? 'Video: Goulart, wger.de. Both' : 'License:'} CC BY-SA 4.0.`;
const FILMED = new Set(['mid', 'large', 'some', 'top3']); // big enough to see what the lifter does
const films = new Map(), reels = new Map(); let rolling = false, fetching;
/** The address of one clip on this phone. Safari asks for a video in pieces, which files kept for use without signal cannot answer, so it is read whole. */
function film(n) {
  if (!films.has(n)) films.set(n, fetch(`clips/${n}.mp4`).then(r => r.ok ? r.blob() : Promise.reject(r.status)).then(b => URL.createObjectURL(b)).catch(() => { films.delete(n); return null; }));
  return films.get(n);
}
/** Keeps the clips for your plan on the phone, one after the other, once the app is up. */
async function loadClips() {
  if (!navigator.serviceWorker?.controller || calm.matches || !days().length) return;
  for (const n of new Set(plan().days.flatMap(d => d.lifts.flatMap(x => clipsOf(x.name))))) try { if (!await caches.match(`clips/${n}.mp4`)) await (await fetch(`clips/${n}.mp4`)).blob(); } catch { return; }
}
/**
 * The clips of one lift, taking turns; a tap goes to the next one. Until one really plays, only the drawing shows: an iPhone in Low Power Mode does not start videos.
 * There is one per place, kept when the screen is drawn again, so it plays on instead of starting over.
 */
function footage(name, where) {
  const list = calm.matches ? [] : clipsOf(name); if (!list.length) return null;
  requestAnimationFrame(rollAll);
  const was = reels.get(where); if (was?.name === name) return was.box;
  was?.end();
  let at = 0, v = null, turns = 0, last = 0, busy = false, over = false;
  const many = list.length > 1, count = h('span', { class: 'of' }), step = () => show((at + 1) % list.length);
  const reel = { name, bad: false }, off = () => { reel.bad = true; box.parentElement?.classList.remove('on'); }; // off: the drawing alone again
  const box = h(many ? 'button' : 'div', many ? { class: 'clip', tap: step } : { class: 'clip', role: 'img' }, many && count);
  const label = () => { count.textContent = `${at + 1} / ${list.length}`; box.setAttribute('aria-label', many ? `Video ${at + 1} of ${list.length}. Tap for the next one` : 'Video of the lift'); };
  const drop = x => { x.pause(); x.removeAttribute('src'); x.load(); x.remove(); };
  async function show(i) {
    if (busy || over) return; busy = true;
    const src = await film(list[i]); if (over || !box.isConnected) { busy = false; return; }
    const x = src && h('video', { muted: true, loop: true, playsinline: '', disablepictureinpicture: '', disableremoteplayback: '', 'x-webkit-airplay': 'deny', 'aria-hidden': 'true', tabindex: '-1', src });
    if (x) try {
      x.setAttribute('muted', ''); box.append(x); await x.play(); if (over) throw 0;
      const old = v; v = x; at = i; turns = last = 0; label(); rolling = true; reel.bad = false; box.parentElement?.classList.add('on');
      x.addEventListener('timeupdate', () => { if (x !== v) return; if (x.currentTime < last) turns++; last = x.currentTime; if (many && turns * x.duration > 8) step(); }); // about 8 seconds each
      if (old) setTimeout(drop, 300, old);
    } catch { drop(x); }
    if (!v) off();
    busy = false;
  }
  const roll = () => { if (!box.isConnected || !box.parentElement.offsetParent) v?.pause(); else if (!v) show(at); else if (v.paused) v.play().catch(e => { if (e.name === 'NotAllowedError' && document.visibilityState === 'visible') { drop(v); v = null; off(); } }); };
  label(); reels.set(where, Object.assign(reel, { box, roll, end() { over = true; if (v) drop(v); } }));
  return box;
}
/** Starts the clips you can see and stops the others. */
const rollAll = () => reels.forEach(r => r.roll());

/* ---------- skipping, swapping and adding exercises ---------- */
/* These never touch the plan. They are lines of their own in the Sets tab: a skipped lift says Skipped, another exercise says
   which lift it was instead of, and an extra one has a number of its own. Changes made before a workout starts wait in prep. */
const isAdded = key => /^d/.test(key);
const prepFor = (w, d) => prep && prep.tab === tab() && prep.week === w && prep.day === d ? prep : { tab: tab(), week: w, day: d, off: {}, own: {} };
function setPrep(P) { prep = P && (Object.keys(P.off).length || Object.keys(P.own).length) ? P : null; LS.set('prep', prep); }
const unskip = (row, name, { tab, week, day }) => save({ type: 'drop', tab, week, day, row, name });
/** A free number for an extra exercise on this day. */
function newKey(w, d, own) { let n = 1; while (own[`d${d}-${n}`] || logNow().some(r => r[0] === logId(tab(), w, `d${d}-${n}`))) n++; return `d${d}-${n}`; }
/** Everything there is to do on one day, as it stands: [{ key, name, say, was, state, L }]. state is done, off or empty. */
function agenda(w, d, { own = {}, off = {} } = {}) {
  const amount = o => o.weight ? `${o.weight} ${each(o.name)}` : o.weight === 0 ? 'Body weight' : 'Pick a weight', did = r => ({ name: r[4], say: r[6] === SKIPPED ? SKIPPED : setsText(r[5], repsOf(r)), state: r[6] === SKIPPED ? 'off' : 'done', r });
  const list = dayLifts(d).map(x => {
    const L = lift(x.row, w), base = { key: x.row, L, was: '' };
    if (L.done) return { ...base, name: L.name, say: tally(L), state: 'done' };
    if (L.off) return { ...base, ...did(L.off), was: L.off[7] };
    if (off[x.row]) return { ...base, name: L.name, say: SKIPPED, state: 'off' };
    if (own[x.row]) return { ...base, name: own[x.row].name, say: amount(own[x.row]), was: L.name, state: '' };
    return { ...base, name: L.name, say: weightText(L), state: '' };
  });
  const extra = logNow().filter(r => r[0].startsWith(`${tab()} ${w}-d${d}-`)).map(r => ({ key: r[0].split('-').slice(1).join('-'), was: '', ...did(r) })), have = new Set(extra.map(x => x.key));
  return [...list, ...extra, ...Object.keys(own).filter(k => isAdded(k) && !have.has(k)).map(k => ({ key: k, name: own[k].name, say: amount(own[k]), was: '', state: '' }))];
}
const called = x => x.was ? [x.name, h('small', {}, `Instead of ${x.was}`)] : x.name;

/** Every exercise with a picture, by body part. */
const PARTS = [['Legs', /squat|lunge|step-up|leg-press$|leg-ext|leg-curl|nordic|deadlift|good-morning|hip-|glute|pull-through|calf|kettlebell|rack-pull/], ['Back', /^(?!upright).*row$|pull-?up|chin-up|pulldown|back-ext|hyperext|shrug|farmer/], ['Shoulders', /delt|lateral|front-raise|face-pull|shoulder|upright|overhead-press|push-press|arnold|landmine|(seated|standing)-dumbbell-press|reverse-pec/], ['Chest', /bench-press|chest|fly|pec-deck|push-up|(incline|decline)-dumbbell-press|dip$/], ['Arms', /curl|tricep|skull|wrist/], ['Core', /./]];
const partOf = m => PARTS.find(p => p[1].test(m))[0];
/** Needs a gym machine or a cable station. The rest works with a bar, dumbbells or nothing at all. */
const GYM = /machine|cable|smith|leg-press|hack|belt-squat|pulldown|leg-curl|leg-ext|pec-deck|t-bar|seated-row|rope|tricep-pushdown|captains|assisted|hyperext|back-ext|face-pull|pallof|woodchop|seated-calf|donkey/;
const pretty = m => { const t = m.replace(/-/g, ' ').replace(/\b(pull|push|chin|sit|step) up\b/, '$1-up').replace(/\bt bar\b/, 'T-bar').replace(/\bez bar\b/, 'EZ-bar'); return t[0].toUpperCase() + t.slice(1); };
/** Exercises that work the same way, so a swap can offer the closest ones first. */
const KIN = [/squat|lunge|step-?up|leg press$|leg ext/i, /deadlift|good ?morning|hip thrust|glute|leg curl|nordic|pull through|swing|rack pull|rdl/i, /calf|calves/i, /bench|chest press|push-?up|(incline|decline).*press|\bdips?$/i, /fly|flies|pec deck/i, /row/i, /pull-?up|chin-?up|pull-?down/i, /lateral|delt|face pull/i, /press|ohp/i, /curl/i, /tricep|skull|push-?down/i];
const kin = name => { const i = KIN.findIndex(k => k.test(name)); return i < 0 ? KIN.length : i; };
const CATALOG = [...[...new Set(MOVES.map(m => m[1]))].map(m => ({ name: pretty(m), part: partOf(m), gym: GYM.test(m) })),
  ...['Dumbbell lunge', 'Dumbbell reverse lunge', 'Dumbbell split squat', 'Dumbbell step-up', 'Dumbbell squat', 'Body weight squat'].map(name => ({ name, part: 'Legs', gym: false }))].sort((a, b) => kin(a.name) - kin(b.name));
/** The last time you did an exercise, whatever it was for: its log line, or undefined. */
const lastDone = name => logNow().filter(r => r[6] !== SKIPPED && plainName(r[4]) === plainName(name)).sort((a, b) => b[1] - a[1])[0];
/** Done with nothing but yourself, unless you say otherwise. */
const BODY = /push-?up|pull-?up|chin-?up|\bdips?$|plank|sit-?up|crunch|leg raise|knee raise|burpee|nordic|body ?weight|hyperextension|back extension|mountain climber|hollow|v-?up|bird dog|dead bug|superman/i;
/** Choose an exercise: one tap on the list, or type a name of your own. was: the lift it replaces, if there is one. back: puts that lift back. */
function choose(was, cb, back) {
  const find = h('input', { id: 'find', type: 'search', placeholder: 'Search, or type your own', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Search exercises, or type your own' }), mine = h('div', { class: 'mine' }), list = h('div', { class: 'picks' }), first = was && moveOf(was) ? partOf(moveOf(was)) : '';
  const parts = [first, ...PARTS.map(p => p[0]).filter(n => n !== first)].filter(Boolean), done = new Map();
  logNow().filter(r => (r[7] || isExtra(r[0])) && r[6] !== SKIPPED).sort((a, b) => (b[7] === was) - (a[7] === was) || b[1] - a[1]).forEach(r => { if (!done.has(plainName(r[4]))) done.set(plainName(r[4]), { name: r[4] }); });
  const take = name => { shut(); cb(name); };
  const row = x => { const r = lastDone(x.name); return h('button', { class: 'opt', tap: () => take(x.name) }, h('span', {}, x.name), r ? h('span', {}, r[5] === 'BW' ? 'Body weight' : `${r[5]} ${each(x.name)}`) : null); };
  const paint = () => {
    const q = plainName(find.value), hit = x => plainName(x.name) !== plainName(was) && q.split(' ').every(t => plainName(x.name).includes(t)), used = [...done.values()].filter(hit).slice(0, q ? 99 : 6), names = new Set(used.map(x => plainName(x.name))), out = [];
    const own = find.value.trim().replace(/\s+/g, ' ').slice(0, 40), same = [...CATALOG, ...done.values()].some(x => plainName(x.name) === q);
    if (back && !q) out.push(h('button', { class: 'opt plan', tap: () => { shut(); back(); } }, h('span', {}, was), h('span', {}, 'Back to your plan')));
    if (used.length) out.push(h('h3', {}, 'You did these before'), ...used.map(row));
    parts.forEach(p => { const L = CATALOG.filter(x => x.part === p && !(form.home && x.gym) && hit(x) && !names.has(plainName(x.name))).sort((a, b) => (kin(b.name) === kin(was)) - (kin(a.name) === kin(was))); if (L.length) out.push(h('h3', {}, p), ...L.map(row)); });
    // Your own exercise has a fixed place under the search field, so the keyboard never covers it.
    mine.replaceChildren(...own && !same ? [h('button', { class: 'opt', tap: () => take(own[0].toUpperCase() + own.slice(1)) }, h('span', {}, `Use \u201c${own}\u201d`), h('span', {}, 'My own'))] : []);
    list.replaceChildren(...out); list.scrollTop = 0;
  };
  const seg = ['All exercises', 'No machines'].map((t, i) => h('button', { 'aria-pressed': String(!!form.home === !!i), tap: () => { form.home = !!i; LS.set('form', form); seg.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); paint(); } }, t));
  find.addEventListener('input', paint); find.addEventListener('keydown', e => { if (e.key === 'Enter') find.blur(); }); paint(); // the keyboard goes away and the list stays
  openSheet(was ? `Instead of ${was}` : 'Add an exercise', find, mine, h('div', { class: 'seg', style: 'margin:10px 0 4px' }, seg), list, h('button', { class: 'link', tap: closeSheet }, 'Cancel'));
  sheetEl.firstChild.classList.add('tall');
}
/** Sets, reps and weight on one sheet. Filled in from the last time you did it. */
function amounts(name, start, cta, cb, ...more) {
  const v = { ...start }, row = (k, label, by, min, max) => {
    const n = h('input', { id: 'a' + k, inputMode: 'decimal', autocomplete: 'off', value: v[k], 'aria-label': label }), set = x => { v[k] = Math.min(max, Math.max(min, k === 'weight' ? x : Math.round(x))); }, step = d => () => { set((num(n.value) ?? 0) + d); n.value = v[k]; };
    n.addEventListener('focus', () => n.select()); n.addEventListener('input', () => { if (num(n.value) != null) set(num(n.value)); }); n.addEventListener('change', () => { n.value = v[k]; });
    return h('div', { class: 'amt' }, h('label', { for: 'a' + k }, label, k === 'weight' ? h('small', {}, '0 for body weight') : null), h('button', { 'aria-label': `${label}, less`, tap: step(-by) }, '\u2212'), n, h('button', { 'aria-label': `${label}, more`, tap: step(by) }, '+'));
  };
  openSheet(name, start.done ? null : figure(name, 'some'), row('sets', 'Sets', 1, 1, 20), row('reps', 'Reps', 1, 1, 200), row('weight', `Weight, ${each(name)}`, 5, 0, 2000), h('button', { class: 'big', tap: () => { shut(); cb(v); } }, cta), ...more);
}
/**
 * Picks an exercise, then hands over { name, sets, reps, weight, instead, big }. That is one tap: sets, reps and weight come from the last time you did it,
 * else the sets and reps from the lift it replaces. A weight nobody knows yet is asked for at the first set. ask: also show how much, for something you already did.
 */
function another(was, L, cb, { back, ask } = {}) {
  choose(was, name => {
    const r = lastDone(name), reps = r ? repsOf(r) : [], norm = [L?.norm].flat().find(x => typeof x === 'number');
    const v = { sets: r?.[7] || r && isExtra(r[0]) ? reps.length : L?.lo || 3, reps: reps[0] || norm || 10, weight: r ? r[5] === 'BW' ? 0 : num(r[5]) ?? null : BODY.test(name) ? 0 : null }, give = v => cb({ name, ...v, instead: was || '', big: !!(L?.main || L?.big) });
    if (ask) amounts(name, { ...v, weight: v.weight ?? 0 }, 'Save', give, h('button', { class: 'link', tap: () => another(was, L, cb, { back, ask }) }, 'Pick another')); else give(v);
  }, back);
}
let flash = ''; // the line that just changed lights up once
/** Swap, straight from the line on the home screen or the briefing. */
function swapLift(x, w, d) {
  const P = prepFor(w, d), was = x.L?.name || '', put = o => { delete P.off[x.key]; if (o) P.own[x.key] = o; else delete P.own[x.key]; setPrep(P); flash = String(x.key); draw(); };
  another(was, x.L || P.own[x.key], put, { back: was && P.own[x.key] ? () => put(null) : null });
}
const swapButton = (x, w, d) => h('button', { class: 'swap', 'aria-label': `Swap ${x.name}`, tap: () => swapLift(x, w, d) }, 'Swap');
/** What you can do with one lift before the workout starts. */
function liftSheet(x, w, d) {
  const P = prepFor(w, d), change = f => () => { shut(); f(P); setPrep(P); draw(); }, was = x.L?.name || '', opts = [], opt = (t, f) => opts.push(h('button', { class: 'opt', tap: f }, t));
  const o = P.own[x.key], much = () => amounts(o.name, { sets: o.sets, reps: o.reps, weight: o.weight ?? 0 }, 'Save', v => { P.own[x.key] = { ...o, ...v }; setPrep(P); flash = String(x.key); draw(); });
  if (x.r) { // already in the sheet
    if (x.state === 'off') opt(`Do ${was} after all`, () => { shut(); unskip(x.key, was, P); draw(); });
    else return fixOther(x, w, d, draw);
  } else if (isAdded(x.key)) { opt('Change sets, reps or weight', much); opt('Remove it', change(() => { delete P.own[x.key]; })); }
  else if (!x.state || P.off[x.key]) {
    if (P.off[x.key] || P.own[x.key]) opt(`Do ${was} after all`, change(() => { delete P.off[x.key]; delete P.own[x.key]; }));
    if (o) opt('Change sets, reps or weight', much);
    opt('Swap for another exercise', () => swapLift(x, w, d));
    if (!P.off[x.key]) opt('Skip it this time', change(() => { delete P.own[x.key]; P.off[x.key] = was; }));
  }
  if (!opts.length) return showMove(x.name);
  openSheet(x.name, figure(x.name, 'some'), ...opts, moveOf(x.name) ? h('p', { class: 'mute by' }, madeBy(x.name)) : null, h('button', { class: 'big', tap: closeSheet }, 'Got it'));
}
function addTo(w, d) { another('', null, o => { const P = prepFor(w, d), key = newKey(w, d, P.own); P.own[key] = o; setPrep(P); flash = key; draw(); }); }
/** The same choices during a workout. */
function swapNow(key = S.order[S.at]) {
  const L = item(key), was = L.own ? L.instead : L.name, n = S.reps[key]?.length || 0;
  const put = o => {
    remember(); S.own = { ...S.own }; if (o) S.own[key] = o; else delete S.own[key];
    ready(key); if (key === S.order[S.at]) { S.step = 0; S.live = null; if (S.phase !== 'rest') S.phase = 'set'; } // a rest that runs goes on
    flash = String(key); keep(); draw();
  };
  const list = () => another(was, L, put, { back: L.instead ? () => put(null) : null });
  n ? really(`Swap ${L.name}?`, `You did ${some(n, 'set')} of it. ${n === 1 ? 'It' : 'They'} will not be saved.`, 'Swap it', list, 'Keep lifting') : list();
}
function addNow() {
  another('', null, o => {
    remember(); const key = newKey(S.week, S.day, S.own); S.own = { ...S.own, [key]: o }; S.order.push(key); S.all++; ready(key);
    if (S.phase === 'end') { S.phase = 'set'; S.step = 0; S.at = S.order.length - 1; view = 'session'; }
    keep(); draw();
  });
}
function skipNow() {
  remember(); const L = cur(), name = L.own ? L.instead : L.name;
  S.order.splice(S.at, 1); S.step = 0; S.phase = 'set';
  if (name) { S.off = { ...S.off, [L.row]: name }; save({ type: 'skip', tab: S.tab, week: S.week, day: S.day, row: L.row, name, at: Date.now() }); }
  else if (logNow().some(r => r[0] === logId(S.tab, S.week, L.row))) unskip(L.row, L.name, S); // done once, then undone
  if (S.at >= S.order.length) return S.results.length ? finish() : closeSession();
  keep(); draw();
}
/** Corrects something that is not in the plan, after the fact. */
function fixOther(x, w, d, then) {
  const r = x.r, old = repsOf(r), was = x.was, base = { tab: tab(), week: w, day: d, row: x.key };
  amounts(r[4], { sets: old.length, reps: old[0] ?? 10, weight: r[5] === 'BW' ? 0 : num(r[5]) ?? 0, done: true }, 'Save', v => {
    save({ ...base, type: 'own', name: r[4], instead: was, body: !v.weight, weight: v.weight, sets: v.sets === old.length && v.reps === old[0] ? old : Array(v.sets).fill(v.reps), at: r[1], fix: true }); then();
  }, h('button', { class: 'link', tap: () => really(`Take out ${r[4]}?`, 'Its line in the Sets tab of your spreadsheet will be deleted.', 'Take it out', () => { unskip(x.key, r[4], base); then(); }, 'Keep it') }, was ? `Take it out. ${was} is still to do` : 'Take it out'));
}

/* ---------- pieces ---------- */
function platesFor(w) { const out = []; let s = (w - 45) / 2; for (const p of PLATES) while (s >= p[0] - 1e-6) { out.push(p); s -= p[0]; } return out; }
function plateText(w) {
  const c = new Map(); platesFor(w).forEach(p => c.set(p[0], (c.get(p[0]) || 0) + 1));
  return c.size ? [...c].map(([k, n]) => n > 1 ? `${n} \u00d7 ${k}` : k).join(' + ') + ' per side' : 'Just the bar';
}
/** Writes the weight on a plate. Light plates get dark figures. */
function stamp(svg, p, x, y, size) { const t = s$('text', { x, y, 'font-size': size, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'n', fill: p[0] === 10 || p[0] === 2.5 ? '#15110f' : '#fff' }); t.textContent = p[0]; svg.append(t); }
const drawing = (svg, x, y, width, height, fill, rx = 2) => svg.append(s$('rect', { x, y, width, height, rx, fill }));
/** The bar to load: one end of it, heaviest plate first, with the weight on every plate. Large on the set screen, smaller on the rest screen. */
function loadBar(name, w, where = 'load') {
  if (!BARBELL.test(name) || w == null || w < 45) return null;
  const ps = platesFor(w), tall = { 45: 60, 25: 54, 10: 47, 5: 42, 2.5: 37 }, W = Math.max(150, 24 + ps.length * 42 + 14), v = s$('svg', { viewBox: `0 0 ${W} 60`, preserveAspectRatio: 'xMinYMid meet', 'aria-hidden': 'true' }), R = (...a) => drawing(v, ...a);
  R(-80, 26, 96, 8, '#8f8883'); R(12, 19, 8, 22, '#b7b0ab'); R(20, 23, W - 22, 14, '#cfc9c4', 3);
  ps.forEach((p, i) => { const x = 24 + i * 42, H = tall[p[0]], g = s$('g', { class: 'plate', style: `--i:${i}`, 'data-lb': p[0] }); v.append(g); drawing(g, x, 30 - H / 2, 40, H, p[1], 5); drawing(g, x + 2.5, 35 - H / 2, 1.5, H - 10, '#ffffff66', 1); stamp(g, p, x + 21, 31, p[0] === 2.5 ? 27 : 34); });
  return h('div', { class: where, role: 'img', 'aria-label': `Load ${plateText(w)}` }, v, h('span', {}, ps.length ? 'each side' : 'just the\u00a0bar'));
}
/** When the set on screen began. Kept with the workout, so it goes on counting after the app was closed. */
function begun() { const id = [S.order[S.at], S.step].join(); if (S.live?.id !== id) { S.live = { id, at: Date.now() }; keep(); } return S.live; }
/** A set to failure: nothing is held back. */
const allOut = p => p.kind === 'out' || p.kind === 'fail';
/** The sign that you are lifting right now. The time runs until you tap the button; after fifteen minutes it no longer means anything. */
function liveSign(p) {
  const at = begun().at, time = h('b', {}), hard = allOut(p); let pace = 0;
  const run = () => {
    const s = Math.max(0, Math.floor((Date.now() - at) / 1000)), t = s < 900 ? clock(s) : ''; if (time.textContent !== t) time.textContent = t;
    // The pulse climbs from 120 to 168 beats a minute over the first 40 seconds, just under the three flashes a second that are safe for everyone. Everything that beats gets the new pace at once, so it stays together.
    const want = hard ? 1 + Math.min(8, Math.floor(s / 5)) / 20 : 0;
    if (want && want !== pace && document.getAnimations) { const list = document.getAnimations().filter(a => /^pulse/.test(a.animationName)); if (list.length) { list.forEach(a => { if (!pace) a.currentTime = 0; a.updatePlaybackRate(want); }); pace = want; } }
  };
  run(); ticker = setInterval(run, 250);
  return h('p', { class: 'live' + (p.kind === 'warm' ? ' warm' : hard ? ' hard' : '') }, h('i', { 'aria-hidden': 'true' }), h('span', {}, p.kind === 'warm' ? 'Warming up' : hard ? 'All out' : 'Lifting now'), time);
}
/** A heart monitor behind the numbers of a set to failure. Four heartbeats wide; the bright point crosses it in the time of four beats. */
function heartLine() {
  const v = s$('svg', { class: 'pulse', viewBox: '0 0 400 160', 'aria-hidden': 'true' }), one = 'h26 q6 -16 12 0 h10 l5 9 l9 -77 l10 128 l8 -60 h7 q6 -22 13 0', D = 'M-50 80' + ` ${one}`.repeat(5);
  for (const c of ['rest', 'glow', 'tail', 'head']) v.append(s$('path', { d: D, class: c, pathLength: 500, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  return v;
}
const setName = p => p.kind === 'warm' ? `Warm-up ${p.n} of ${p.of}` : p.kind === 'out' ? 'Last set, all out' : p.kind === 'open' ? `Set ${p.n}, goal ${goalText(p.L)}` : `Set ${p.n} of ${p.of}`;
/** Shrinks text that would not fit at full size. */
const fit = (t, most) => String(t).length > most ? h('small', { class: 'long' }, String(t)) : String(t);
function topBar() {
  const doneBefore = S.all - S.order.length, bars = h('div', { class: 'bars', role: 'img', 'aria-label': `Lift ${Math.min(S.at + 1 + doneBefore, S.all)} of ${S.all}` });
  S.order.forEach((r, i) => { const p = i === S.at ? now() : null, w = i < S.at ? 100 : p ? Math.min(100, Math.round(S.step / (warmups(p.L).length + (p.kind === 'warm' ? p.L.hi : p.of)) * 100)) : 0; bars.append(h('i', { class: p && S.phase !== 'rest' ? 'on' : null }, h('b', { style: `width:${w}%` }))); });
  toGo = after();
  return h('div', { class: 'top' }, bars, h('p', { class: 'eta' }, h('span', {}, 'Finish about'), ' ', h('b', { id: 'eta' })), h('button', { class: 'x', 'aria-label': 'Workout menu', tap: menu }, '\u2261'));
}

/* ---------- screens ---------- */
function draw() {
  clearInterval(ticker);
  if (S && S.phase === 'rest' && Date.now() >= S.until) { S.phase = 'set'; keep(); }
  if (view !== 'settings' && !renewing) { news = ''; stage = 'idle'; }
  const f = !conn ? connect : view === 'session' && S ? session : view === 'done' && S ? done : view === 'cardio' ? cardioView : view === 'progress' ? progress : view === 'today' ? briefing : view === 'settings' ? connect : home;
  const el = f(), p = f === session ? now() : null, out = p && S.phase === 'set' && allOut(p);
  // Animate only when this is a different screen, not when the same one refreshes.
  const id = f === session ? [S.week, S.day, S.phase, S.order[S.at], S.step].join() : f.name + (conn ? '' : 'first') + (grid.length ? 1 : 0);
  const same = id === shown, tops = same ? [...app.querySelectorAll('.scroll,.col')].map(e => e.scrollTop) : [], focus = same && document.activeElement?.id;
  if (!same) { el.classList.add(dir === 'bak' ? 'bak' : out ? 'slam' : 'fwd'); if (S?.phase === 'rest' && S.msg) el.classList.add('stamp'); }
  const back = dir === 'bak', fresh = p && !same && !back && S.phase === 'set' && S.step === 0 && shown.split(',').length > 4; let wait = 0; // fresh: the next exercise of a workout that is running
  shown = id; dir = 'fwd';
  document.body.className = out ? 'out' : f === session && S.phase === 'rest' ? 'rest' : '';
  embers = out ? .3 : 0; if (embers) burn();
  if (!same && opening) wait = gates(...opening); else if (fresh) wait = gates(p.L.name, setName(p));
  opening = '';
  app.replaceChildren(el); paintEnd();
  if (!same) arrive(el, back, wait); else if (f === session && racked(el, 0)) el.classList.add('rerack'); if (f === session) growBars(el); else filled = {};
  if (same) el.querySelectorAll('.scroll,.col').forEach((e, i) => { if (tops[i]) e.scrollTop = tops[i]; });
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  flash = '';
  if (f === session) hold();
}

/* ---------- motion ---------- */
/* One idea everywhere: iron that is struck. Things land hard, glow, and cool down. Every hit answers something you did or something that just ended.
   Nothing here changes what a screen says, and with Reduce Motion on in the iPhone's settings none of it runs. */
const calm = matchMedia('(prefers-reduced-motion: reduce)'), EASE = 'cubic-bezier(.16,1,.3,1)';
const fx = document.getElementById('fx'), brush = fx.getContext('2d'), bits = [], rings = [];
let frameId = 0, lastFrame = 0, embers = 0, tapAt = null, opening = '', filled = {};
const rnd = (a, b) => a + Math.random() * (b - a);
function burn() { if (!frameId && !calm.matches) { lastFrame = performance.now(); frameId = requestAnimationFrame(frame); } }
/** Draws everything that flies: sparks, chips of steel, embers and shock waves. Stops by itself when nothing is left. */
function frame(t) {
  const q = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight, k = Math.min(3, (t - lastFrame) / 16.7) || 1, g = brush; lastFrame = t;
  if (fx.width !== Math.round(W * q) || fx.height !== Math.round(H * q)) { fx.width = Math.round(W * q); fx.height = Math.round(H * q); }
  g.setTransform(q, 0, 0, q, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, W, H); g.lineCap = 'round';
  if (embers && bits.length < 90 && Math.random() < embers * k) bits.push({ kind: 'ember', x: rnd(0, W), y: H + 6, vx: rnd(-.4, .4), vy: rnd(-2.6, -1.1), l: 1, d: rnd(.004, .009), r: rnd(1, 2.6), s: rnd(0, 6) });
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.t += k / r.life; if (r.t >= 1) { rings.splice(i, 1); continue; } if (r.t < 0) continue;
    const out = 1 - (1 - r.t) ** 3, R = r.from + (r.to - r.from) * out; g.globalAlpha = (1 - r.t) ** 1.6 * r.a; g.strokeStyle = r.t < .25 ? '#fff3d6' : '#ff7a3c'; g.lineWidth = r.w * (1 - r.t) + .5; g.lineJoin = 'round'; g.beginPath();
    for (let n = 0; n < 6; n++) { const v = Math.PI / 3 * n - Math.PI / 2; g[n ? 'lineTo' : 'moveTo'](r.x + R * Math.cos(v), r.y + R * Math.sin(v)); } g.closePath(); g.stroke();
  }
  for (let i = bits.length - 1; i >= 0; i--) {
    const p = bits[i]; p.l -= p.d * k; if (p.l <= 0 || p.y > H + 30) { bits.splice(i, 1); continue; }
    if (p.kind === 'ember') { p.s += .08 * k; p.x += (p.vx + Math.sin(p.s) * .5) * k; p.y += p.vy * k; g.globalAlpha = Math.min(1, p.l * 1.4) * (.55 + .45 * Math.sin(p.s * 3)); g.fillStyle = p.l > .6 ? '#ffd9a0' : '#ff6a35'; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill(); continue; }
    const f = p.kind === 'chip' ? .985 : .97; p.vx *= f ** k; p.vy = p.vy * f ** k + (p.kind === 'chip' ? .5 : .38) * k; p.x += p.vx * k; p.y += p.vy * k; g.globalAlpha = Math.min(1, p.l * 1.6);
    if (p.kind === 'chip') { p.s += p.spin * k; const co = Math.cos(p.s) * p.r, si = Math.sin(p.s) * p.r; g.fillStyle = p.l > .75 ? '#ff8a4a' : '#5d534d'; g.beginPath(); g.moveTo(p.x + co, p.y + si); g.lineTo(p.x - si * .6, p.y + co * .6); g.lineTo(p.x - co, p.y - si); g.fill(); }
    else { g.strokeStyle = p.l > .6 ? '#fff3d6' : p.l > .3 ? '#ffb84d' : '#ff4a2e'; g.lineWidth = p.r; g.beginPath(); g.moveTo(p.x - p.vx * 1.6, p.y - p.vy * 1.6); g.lineTo(p.x, p.y); g.stroke(); }
  }
  if (bits.length || rings.length || embers) frameId = requestAnimationFrame(frame); else { frameId = 0; g.clearRect(0, 0, W, H); }
}
/** The whole screen takes the blow. */
function shake(px) { if (!calm.matches) app.animate([[0, 0], [-1, .5], [.85, -.45], [-.55, .3], [.3, -.15], [0, 0]].map(([x, y]) => ({ transform: `translate3d(${x * px}px,${y * px}px,0)` })), { duration: 170 + px * 14, easing: 'linear' }); }
/** Iron on iron at one spot. power: about .5 for a tap, 1 for a set, 2 and up for something to be proud of. */
function strike(x, y, power = 1) {
  if (calm.matches || document.visibilityState !== 'visible') return;
  for (let n = Math.round(26 * power); n--;) { const a = rnd(0, 2 * Math.PI), v = rnd(3, 9 + 5 * power); bits.push({ kind: 'spark', x, y, vx: Math.cos(a) * v * 1.25, vy: Math.sin(a) * v - 2.5, l: 1, d: rnd(.018, .045), r: rnd(1.2, 2.6) }); }
  if (power >= 1) for (let n = Math.round(6 * power); n--;) { const a = rnd(-Math.PI, 0), v = rnd(4, 11); bits.push({ kind: 'chip', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, d: rnd(.012, .02), r: rnd(2.5, 6), s: rnd(0, 6), spin: rnd(-.3, .3) }); }
  const reach = Math.max(innerWidth, innerHeight) * Math.min(.75, .16 + power * .18);
  rings.push({ x, y, from: 14, to: reach, t: 0, life: 26 + power * 6, w: 3 + power * 4, a: .9 }); if (power >= 2) rings.push({ x, y, from: 8, to: reach * .7, t: -.18, life: 34, w: 5, a: .6 });
  if (power >= 1) shake(2.5 + power * 2.5); if (power >= 1.5) { const e = h('div', { class: 'flash', style: `--x:${x}px;--y:${y}px` }); document.body.append(e); setTimeout(() => e.remove(), 460); }
  burn();
}
const middle = e => { const r = e?.getBoundingClientRect(); return r?.width ? [r.left + r.width / 2, r.top + r.height / 2] : [innerWidth / 2, innerHeight / 2]; };
/** Later, but only while the same screen is still there. */
const soon = (ms, f) => { const at = shown; setTimeout(() => { if (shown === at) f(); }, ms); };
/** Two slabs of steel slam shut over the screen, carry a few words, and pull apart. A tap opens them at once and presses nothing behind them. Returns how long they cover the screen. */
function gates(words, small) {
  document.querySelector('.gates')?.remove(); if (calm.matches || document.visibilityState !== 'visible') return 0;
  const e = h('div', { class: 'gates', 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('u', {}), h('p', {}, h('b', { class: words.length > 22 ? 'longer' : words.length > 10 ? 'long' : null }, words), small && h('span', {}, small)));
  e.addEventListener('pointerdown', () => e.remove()); document.body.append(e);
  setTimeout(air, 50); setTimeout(() => { if (e.isConnected) { strike(innerWidth / 2, innerHeight / 2, 2); slam(); } }, 200); setTimeout(() => e.isConnected && pry(), 640); setTimeout(() => e.remove(), 1000); return 640;
}
/** Rows come in one after the other, the way plates go on a bar. */
function rows(list, wait = 0, back = false, step = 32) {
  if (calm.matches) return;
  list.filter(e => { const r = e.getBoundingClientRect(); return r.height && r.top < innerHeight && r.bottom > 0; }).slice(0, 16).forEach((e, i) => e.animate([{ opacity: 0, transform: `translateX(${back ? -38 : 38}px) skewX(${back ? 5 : -5}deg)` }, { opacity: 1, transform: 'none' }], { duration: 380, delay: wait + i * step, easing: EASE, fill: 'backwards' }));
}
/** A card of the Progress screen comes alive: lines are drawn, bars rise, days turn over. */
function light(card) {
  if (!card || calm.matches) return; card.classList.remove('wait', 'lit'); card.offsetWidth; card.classList.add('lit');
  card.querySelectorAll('.cal .day').forEach((d, i) => d.animate([{ opacity: 0, transform: 'perspective(200px) rotateX(-90deg)', filter: 'brightness(2.4)' }, { opacity: 1, transform: 'none', filter: 'brightness(1.5)', offset: .6 }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: 420, delay: i * 13, easing: 'ease-out', fill: 'backwards' }));
}
/** What a screen does when it appears. */
function arrive(el, back, wait) {
  if (calm.matches) return;
  if (wait) el.style.setProperty('--wait', wait + 'ms');
  const $ = q => [...el.querySelectorAll(q)];
  if (view === 'session' && S) {
    if (!back && S.phase === 'set') soon(wait + 210, () => { const power = document.body.className === 'out' ? 1.7 : .7; strike(...middle(el.querySelector('.pair')), power); blow(power); });
    if (!back) racked(el, wait, S.phase === 'rest');
  } else {
    if (!wait) { const s = h('i', { class: 'seam' + (back ? ' back' : ''), 'aria-hidden': 'true' }); document.body.append(s); setTimeout(() => s.remove(), 520); }
    rows($('.lifts li,.opt,.act,.cards>li,.seg,.g2>div,.tiles>div'), wait + 50, back); if (el.matches('.results')) parade(el, wait);
  }
  $('.hive polygon').forEach((p, i) => { for (const e of [p, p.nextElementSibling]) e?.animate([{ opacity: 0, transform: 'scale(.2) rotate(-40deg)' }, { opacity: 1, transform: 'scale(1.14)', offset: .65 }, { opacity: 1, transform: 'none' }], { duration: 380, delay: wait + 30 + i * 22, easing: 'ease-out', fill: 'backwards' }); });
  const cards = $('.prog .card'); if (cards.length && window.IntersectionObserver) {
    const see = new IntersectionObserver(list => list.forEach(x => { if (x.isIntersecting) { see.unobserve(x.target); light(x.target); } }), { threshold: .12 });
    cards.forEach(x => { x.classList.add('wait'); see.observe(x); });
  }
}
/** The bars at the top grow from where they were. */
function growBars(el) {
  const now = {}; el.querySelectorAll('.bars b').forEach((b, i) => { now[i] = b.style.width; if (filled[i] && filled[i] !== now[i] && !calm.matches) b.animate([{ width: filled[i], filter: 'brightness(2)' }, { width: now[i], filter: 'none' }], { duration: 520, easing: EASE }); }); filled = now;
}
const pop = (e, by = 1.22, ms = 260) => { if (e && !calm.matches) e.animate([{ transform: `scale(${by})`, color: '#fff3d6' }, { transform: 'none' }], { duration: ms, easing: EASE }); };
addEventListener('pointerdown', e => { tapAt = [e.clientX, e.clientY]; }, true);
/** Large buttons answer with a spark, switches slide over, choices light up. */
document.addEventListener('click', e => {
  const b = e.target.closest?.('button'); if (!b || calm.matches || !e.detail) return;
  if (b.matches('.big') && !b.closest('.sess')) strike(e.clientX, e.clientY, .4);
  if (b.matches('.seg button')) b.animate([{ filter: 'brightness(2)' }, { filter: 'none' }], { duration: 320 });
  if (b.matches('[role=switch]')) { const words = b.firstChild.textContent; requestAnimationFrame(() => { const n = [...document.querySelectorAll('[role=switch]')].find(x => x.firstChild.textContent === words), on = n?.getAttribute('aria-checked') === 'true'; n?.lastChild.animate([{ transform: on ? 'translateX(0)' : 'translateX(24px)' }, { transform: on ? 'translateX(24px)' : 'translateX(0)' }], { pseudoElement: '::after', duration: 200, easing: EASE }); if (on) strike(e.clientX, e.clientY, .3); }); }
}, true);

/* ---------- screens ---------- */
/** The weeks as a honeycomb, seven to a row. A long program shows the three rows around this week. */
function hive(week) {
  const W = plan().weeks, D = days(), rows = Math.ceil(W / 7), from = Math.max(0, Math.min(Math.floor((week - 1) / 7) - 1, rows - 3)), n = Math.min(3, rows);
  const v = s$('svg', { viewBox: `0 0 330 ${18 + n * 38}`, 'aria-hidden': 'true' }), H = 22;
  for (let w = from * 7 + 1; w <= Math.min(W, (from + 3) * 7); w++) {
    const row = Math.floor((w - 1) / 7) - from, i = (w - 1) % 7, x = 24 + i * 43 + (row % 2) * 21.5, y = 26 + row * 38;
    const pts = [0, 1, 2, 3, 4, 5].map(k => { const a = Math.PI / 3 * k - Math.PI / 2; return `${(x + H * Math.cos(a)).toFixed(1)},${(y + H * Math.sin(a)).toFixed(1)}`; }).join(' ');
    const full = D.every(d => complete(w, d)); v.append(s$('polygon', { points: pts, fill: full ? '#f6f1ed' : w === week ? '#d3152e' : '#1a1513', stroke: w === week ? '#ff6a4d' : '#5a504a', 'stroke-width': w === week ? 2.5 : 1.2, class: w === week ? 'now' : '' }));
    const t = s$('text', { x, y: y + 6, 'text-anchor': 'middle', 'font-family': 'Num,Impact,sans-serif', 'font-weight': 800, 'font-size': 17, fill: full ? '#15110f' : w === week ? '#fff' : '#a39892' }); t.textContent = w; v.append(t);
  }
  return h('button', { class: 'hive', 'aria-label': `Week ${week} of ${W}. See all days`, tap: pick }, v);
}
/** An untouched template has a tab for each number of days a week, so the app asks once which one you train from. */
const tabName = t => /^\dx$/i.test(t.name) ? `${t.days} days a week` : t.name;
function chooseTab(name, yes) {
  shut(); if (name === conn.tab) return draw();
  if (S && S.phase !== 'end' && !yes) return really('Switch plans?', 'You are in the middle of a workout. Sets that are not saved yet will be lost.', 'Switch', () => chooseTab(name, true), 'Stay here');
  conn = { ...conn, tab: name }; LS.set('conn', conn); S = null; past = []; want = null; LS.set('session', null); grid = []; LS.set('grid', grid); month = 0; view = 'home'; draw(); sync();
}
const tabList = () => tabs.map(t => h('button', { class: 'opt', tap: () => chooseTab(t.name) }, h('span', {}, tabName(t)), h('span', {}, t.name === conn.tab ? 'In use' : tabName(t) === t.name ? some(t.days, 'day') + ' a week' : t.name + ' tab')));
function home() {
  if (tabs.length > 1 && !conn.tab) return h('div', { class: 'scr split' }, h('div', { class: 'fill scroll both', style: 'justify-content:flex-start' }, h('div', { class: 'lead' }, h('h1', { style: 'font-size:56px;margin:18px 0 10px' }, 'Which plan?'), h('p', { class: 'mute', style: 'margin-bottom:16px' }, 'Your spreadsheet has more than one. Pick the one you train from. You can change it in Settings.')), h('div', { class: 'aside' }, tabList())), h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'settings'; draw(); } }, 'Settings')));
  if (!days().length) return h('div', { class: 'scr' }, h('div', { class: 'fill set' }, h('h1', {}, problem ? 'Could not load your plan' : syncing || !grid.length ? 'Getting your plan' : 'No plan in this tab'), h('p', { class: 'mute', style: 'margin:14px 0' }, problem === 'offline' ? 'No connection. Try again when you have signal.' : problem), problem && !/^The key/.test(problem) ? h('p', { class: 'mute' }, 'Your web app URL and key are saved. You do not need to enter them again.') : null), problem && h('button', { class: 'big', tap: sync }, 'Try again'), h('button', { class: 'link', tap: () => { view = 'settings'; draw(); } }, 'Settings'));
  const W = plan().weeks, live = S && S.phase !== 'end', up = live ? null : upNow(), n = live ? [S.week, S.day] : up && [up.w, up.d];
  const nav = (mark, words, tap) => h('button', { class: 'link', tap }, icon(mark), words), show = v => () => { month = 0; view = v; draw(); };
  const foot = h('div', { class: 'foot nav' }, nav('chart', 'Progress', show('progress')), nav('heart', 'Cardio', show('cardio')), nav('cal', 'All days', pick), nav('dials', 'Settings', show('settings')));
  const warn = warning(), note = live ? null : noteCard();
  if (!n) return h('div', { class: 'scr split home' }, h('div', { class: 'fill lead' }, note, h('h1', {}, 'Program done'), h('p', { class: 'mute' }, `All ${W} weeks are logged. For another round, make a fresh copy of the spreadsheet and connect it in Settings.`)), warn, foot);
  const [w, d] = n, L = agenda(w, d, live ? S : prepFor(w, d)), open = key => S.order.slice(S.at).find(k => k == key);
  return h('div', { class: 'scr home split' },
    h('div', { class: 'fill scroll both', style: 'justify-content:flex-start' },
      h('div', { class: 'lead' }, note, hive(w), h('div', { class: 'weekrow' }, h('p', { class: 'mute' }, `Week ${w} of ${W}${deload(w) ? ', deload' : ''}`), note ? null : noteButton()),
        h('h1', { class: 'wear' }, `Day ${d}`), live && h('p', { class: 'live', style: 'margin:10px 0 0;align-self:flex-start' }, h('i', { 'aria-hidden': 'true' }), h('span', {}, 'Workout in progress'), h('b', {}, `${Math.max(1, Math.round((Date.now() - S.began) / 6e4))} min`)), up && h('button', { class: 'when', id: 'when', tap: whichDay }, h('span', {}, whenText(up)), h('u', {}, 'Change'))),
      h('ul', { class: 'lifts aside' }, L.map(x => h('li', { class: [x.state === 'done' ? 'k' : x.state === 'off' ? 'no' : '', String(x.key) === flash ? 'fresh' : ''].join(' ').trim() }, live && !moveOf(x.name) ? h('span', {}, called(x)) : h('button', { class: 'see', 'aria-label': live ? `${x.name}, how to` : `${x.name}, how to, swap or skip`, tap: () => live ? showMove(x.name) : liftSheet(x, w, d) }, called(x)), h('span', { class: 'end' }, x.say, live ? open(x.key) && h('button', { class: 'swap', 'aria-label': `Swap ${x.name}`, tap: () => swapNow(open(x.key)) }, 'Swap') : x.state && x.r || x.state === 'done' ? null : swapButton(x, w, d)))),
        live ? null : h('li', { class: 'more' }, h('button', { class: 'see', tap: () => addTo(w, d) }, 'Add an exercise')))),
    warn,
    h('button', { class: 'big', tap: () => { if (live) { unlockAudio(); view = 'session'; draw(); } else start(w, d); } }, live ? 'Resume workout' : L.some(x => x.state === 'done') ? 'Continue workout' : 'Start workout'),
    foot, syncLine());
}
const swapLink = () => h('button', { class: 'link', 'aria-label': `Swap ${cur().name}`, tap: () => swapNow() }, 'Swap');
function session() { return S.phase === 'rest' ? restView() : S.phase === 'count' || S.phase === 'left' ? countView() : setView(); }
/** Today's lifts beside the current one. Only shown where there is room for two columns. */
function lineup() {
  return h('div', { class: 'aside beside' }, S.phase === 'rest' ? null : figure(cur().name, 'top3'), h('h2', {}, `Week ${S.week}, day ${S.day}`), h('ul', { class: 'lifts' }, agenda(S.week, S.day, S).map(x => {
    const i = S.order.findIndex(k => k == x.key), here = i === S.at && !x.state, L = i < 0 ? null : item(S.order[i]);
    const say = x.state || !L ? x.state ? x.say : SKIPPED : `${weightText({ ...L, weight: S.wt[x.key] })}, ${goalText(L)} sets`;
    return h('li', { class: x.state === 'done' ? 'k' : x.state === 'off' ? 'no' : here ? 'here' : '', 'aria-current': here ? 'step' : null }, h('span', {}, called(x)), h('span', {}, say));
  })));
}
/** Puts a weight or a number of reps on the current set. A set by set lift fills the sets after it that are still empty. */
function put(k, row, n, v) { if (Array.isArray(S[k][row])) S[k][row] = S[k][row].map((x, i) => i === n || (i > n && x == null) ? v : x); else S[k][row] = v; if (k === 'wt' && S.own[row]) S.own = { ...S.own, [row]: { ...S.own[row], weight: v } }; keep(); draw(); app.querySelector('.bar,.load')?.classList.add('rerack'); app.querySelectorAll('.pair .n').forEach((n, i) => { if (!i === (k === 'wt')) pop(n); }); }
function setView() {
  const p = now(), { L } = p, out = p.kind === 'out', free = p.kind === 'work' || p.kind === 'open'; let reps = free ? begun().reps ?? p.reps : p.reps;
  const hard = allOut(p); if (hard) document.body.className = 'out';
  const prev = S.week > 1 && (out || p.kind === 'fail') ? lift(L.row, S.week - 1) : null, needW = p.weight == null && !L.body, needR = free && reps == null;
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: p.of }, (_, i) => h('i', { class: i < p.n - 1 ? 'd' : i === p.n - 1 ? 'c' : '' })));
  const askW = () => adjust(`Weight, ${each(L.name)}${L.own ? '. 0 is body weight' : ''}`, p.weight, 5, v => put('wt', L.row, p.n - 1, v), 2000), askR = () => adjust('Reps in each set', null, 1, v => put('norm', L.row, p.n - 1, v), 200);
  const said = () => `Done, ${some(reps, 'rep')}`, big = h('b', { class: 'n wear' }, fit(reps ?? '?', 3));
  const repBox = needR ? h('button', { class: 'tap', 'aria-label': 'Reps. Tap to enter', tap: askR }, big, h('span', {}, 'reps'))
    : free ? h('button', { class: 'tap', 'aria-label': `${reps} reps. Tap to change`, tap: () => adjust('Reps you got', reps, 1, v => { reps = S.live.reps = v; keep(); big.replaceChildren(fit(v, 3)); go.textContent = said(); }, 200) }, big, h('span', {}, reps === 1 ? 'rep' : 'reps'))
    : h('div', {}, big, h('span', {}, out ? 'to beat' : p.kind === 'fail' ? 'reps to go' : reps === 1 ? 'rep' : 'reps'));
  const wBox = p.kind === 'warm' ? h('div', {}, h('b', { class: 'n wear' }, String(p.weight)), h('span', {}, 'lb'))
    : L.body ? h(L.own ? 'button' : 'div', L.own ? { class: 'tap', 'aria-label': 'Body weight. Tap to add weight', tap: askW } : {}, h('b', { class: 'n wear' }, 'BW'), h('span', {}, 'body weight'))
    : h('button', { class: 'tap', 'aria-label': needW ? 'Weight. Tap to enter' : `${p.weight} pounds. Tap to change`, tap: askW }, h('b', { class: 'n wear' }, fit(p.weight ?? '?', 3)), h('span', {}, each(L.name)));
  const go = h('button', { class: 'big', tap: () => needW ? askW() : needR ? askR() : doneSet(reps) }, needW ? 'Enter weight' : needR ? 'Enter reps' : out || p.kind === 'fail' ? 'Set done' : p.kind === 'warm' ? 'Done' : said());
  // Sets until you are close enough to failure: you decide after each one whether it was the last.
  const open = p.kind === 'open' && !needW && !needR;
  const stop = p.kind === 'open' ? (L.aim ? `Stop with ${L.aim} or fewer reps left` : 'Stop with no reps left') : p.kind === 'fail' ? 'As many as you can' : p.last && L.kind === 'rir' && L.aim != null ? `Aim to have ${some(L.aim, 'rep')} left` : null;
  return h('div', { class: 'scr split sess' + (hard ? ' out tip' : stop ? ' tip' : '') }, topBar(),
    h('div', { class: 'fill set lead' }, liveSign(p), h('h1', { class: 'wear' + (L.name.length > 16 ? ' long' : '') + (L.name.length > 30 ? ' longer' : '') }, L.name), h('p', { class: 'which' }, out ? 'Last set' : setName(p)),
      h('div', { class: 'pair' }, hard && heartLine(), wBox, repBox), (typeof p.weight === 'number' ? loadBar(L.name, p.weight, 'bar') : null) || figure(L.name, 'mid'), dots,
      stop && h('p', { class: 'which stop' }, stop),
      prev?.done ? h('p', { class: 'which ago' }, `Last week: ${tally(prev)}`) : null),
    open ? h('div', { class: 'two even' }, h('button', { class: 'q', tap: () => doneSet(reps, true) }, 'Last set'), go) : go, lineup(),
    h('div', { class: 'foot' }, h('button', { class: 'link', disabled: !past.length, tap: back }, 'Undo'), swapLink(), moveOf(L.name) && h('button', { class: 'link', tap: () => showMove(L.name) }, 'How to'),
      p.kind === 'warm' ? h('button', { class: 'link', tap: () => { remember(); S.step = warmups(L).length; keep(); draw(); unlockAudio(); callOut(); } }, 'Skip warm-up') : null));
}
function countView() {
  const p = now(), { L } = p, left = S.phase === 'left', sets = S.reps[L.row], top = left ? 20 : L.kind === 'total' ? 100 : 60;
  const n = h('b', { class: 'n wear', 'aria-live': 'polite' }, String(S.entry)), hint = h('p', { class: 'which' }), btn = h('button', { class: 'big' });
  const paint = () => {
    const all = left ? sets : [...sets, S.entry], end = left || p.last, sum = all.reduce((a, b) => a + b, 0), K = { ...L, weight: S.wt[L.row], norm: S.norm[L.row], done: true };
    n.textContent = S.entry; btn.textContent = left ? `Save, ${S.entry} left` : `Save ${some(S.entry, 'rep')}`;
    if (end) K.got = outcome(K, all, left ? S.entry : null);
    hint.textContent = (L.kind === 'total' && L.target != null ? `${sum} of ${L.target} reps. ` : '') + (end ? verdict(K).t.replace(/^Logged\.$/, L.target != null && L.kind === 'last' ? `Target was ${L.target}` : '') : ''); keep();
  };
  const bump = d => () => { S.entry = Math.min(top, Math.max(0, S.entry + d)); paint(); pop(n, d > 0 ? 1.16 : .86, 220); };
  btn.addEventListener('click', () => { remember(); unlockAudio(); tock(); counted(p, S.entry); }); paint();
  return h('div', { class: 'scr split sess' }, topBar(), h('div', { class: 'fill set lead' }, h('h1', {}, left ? 'How many reps did you have left?' : 'How many did you get?'), h('p', { class: 'which' }, `${L.name}, ${weightText({ ...L, weight: p.weight }).toLowerCase()}`),
    h('div', { class: 'adj' }, h('button', { 'aria-label': 'One less', tap: bump(-1) }, '\u2212'), n, h('button', { 'aria-label': 'One more', tap: bump(1) }, '+')), hint), btn, lineup(),
    h('div', { class: 'foot' }, h('button', { class: 'link', tap: back }, 'Undo')));
}
function restView() {
  const p = now(), t = h('div', { class: 'n', role: 'timer' }), v = s$('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }), D = 'M50 3 90.7 26.5v47L50 97 9.3 73.5v-47z';
  v.append(s$('path', { d: D, fill: '#0b0908b0', stroke: '#ffffff22', 'stroke-width': 5, 'stroke-linejoin': 'round' }));
  const arc = s$('path', { d: D, pathLength: 100, fill: 'none', stroke: '#ffb84d', 'stroke-width': 5, 'stroke-linejoin': 'round', 'stroke-dasharray': '100 100' }); v.append(arc);
  const go = () => { S.phase = 'set'; keep(); draw(); };
  const paint = () => {
    const ms = Math.max(0, S.until - Date.now()), left = Math.ceil(ms / 1000), k = 100 * Math.min(1, ms / (S.total * 1000));
    if (t.textContent !== clock(left)) { t.textContent = clock(left); if (left > 0 && left <= 10 && S.total > 10) pop(t, left <= 3 ? 1.42 : 1.12, left <= 3 ? 420 : 240); }
    arc.style.strokeDasharray = `${k} 100`; arc.style.stroke = left <= 10 ? '#ff4a2e' : ''; return left;
  };
  let beeped = 4;
  const tick = () => {
    const left = paint(); if (left > 3) beeped = 4;
    if (left > 0 && left < beeped) { beeped = left; if (document.visibilityState === 'visible') { beep(); strike(...middle(v), .25); shake(4 - left); } }
    if (left <= 0 && document.visibilityState === 'visible') { if (!rang) { rang = true; if (Date.now() - S.until < 5000) { chime(); callOut(true, 650); strike(...middle(v), 1.8); } } go(); }
  };
  ticker = setInterval(tick, 200); paint();
  // What to load and how many: big enough to read while you catch your breath.
  const fact = (n, unit) => h('span', { style: `--len:${n === 'BW' ? 2.8 : String(n).replace('.', '').length + (/\./.test(n) ? .5 : 0)}` }, h('b', { class: 'n' }, String(n)), ' ', h('small', {}, unit)), todo = words => h('span', { class: 'todo' }, words);
  const load = p.L.body && p.kind !== 'warm' ? fact('BW', 'body weight') : p.weight == null ? todo('Pick a weight') : fact(p.weight, p.kind === 'warm' ? 'lb' : each(p.L.name));
  const reps = p.reps == null ? todo('Pick your reps') : fact(p.reps, p.kind === 'out' ? 'to beat' : p.kind === 'fail' ? 'to go' : p.reps === 1 ? 'rep' : 'reps');
  return h('div', { class: 'scr split sess resting' }, topBar(), h('div', { class: 'fill lead' }, h('p', { class: 'say' + (S.msg && !S.msg.ok ? ' miss' : ''), 'aria-live': 'polite' }, S.msg ? S.msg.t : ''), h('div', { class: 'ring' }, v, t)), lineup(),
    h('div', { class: 'next' }, h('div', { class: moveOf(p.L.name) ? 'pic' : null }, figure(p.L.name, 'side'), h('p', { class: 'mute' }, `Next: ${setName(p).toLowerCase()}`), h('h2', { class: p.L.name.length > 14 ? 'long' : null }, p.L.name)), h('p', { class: 'goal' }, load, ' ', reps), typeof p.weight === 'number' ? loadBar(p.L.name, p.weight) : null),
    h('button', { class: 'big alt go', tap: () => { unlockAudio(); go(); } }, 'Start next set'),
    h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { S.until = Math.max(S.until, Date.now()) + 30000; S.total += 30; keep(); paint(); paintEnd(); } }, '+30 s'), h('button', { class: 'link', tap: back }, 'Undo'), swapLink()));
}

/* ---------- the results after a workout ---------- */
/* Every number comes from what you logged or from the sheet. A new max is the one the sheet worked out, so it appears once the sheet has answered. */
const one = n => (Math.round(n * 10) / 10).toLocaleString('en-US');
/** Whether the plan sets a bar for this lift that you can reach or miss. */
const aims = L => !L.own && !L.easy && (['all', 'good', 'each'].includes(L.kind) || (L.kind === 'last' || L.kind === 'total' ? L.target : L.tm ? L.aim : null) != null);
/** The most this lift showed before this week and what it shows now, or null when it is no record. The first time there is nothing to beat. */
function record(row, w) {
  const t = story(row), v = t.weeks[w - 1].value, was = Math.max(0, ...t.weeks.slice(0, w - 1).map(x => x.value ?? 0));
  return t.mode === 'max' || t.body || !was || v == null || Math.round(v) <= Math.round(was) ? null : { v, was, est: t.mode === 'est' };
}
/** Everything there is to say about each exercise of the workout that just ended. */
function scores() {
  return S.results.map(r => {
    const x = S.own[r.row] ? null : plan().byRow.get(+r.row), L = x && lift(x.row, S.week), out = { ...r, aim: false, hit: false, top: false, best: null, max: null, next: null }; if (!L?.done) return out;
    const v = verdict(L), waits = queue.some(o => o.type === 'lift' && o.row === x.row && o.week === S.week && (o.tab || tab()) === tab()), more = S.week < plan().weeks, at = w => num(cell(x.row - 1, plan().cols(x.head, w).weight));
    out.aim = aims(L); out.hit = !!v.hit; out.top = out.hit && (margin(L) > 0 || ['all', 'good', 'each'].includes(L.kind)); out.best = record(x.row, S.week);
    if (x.tm && at(S.week)) out.max = { from: at(S.week), to: waits ? null : more && at(S.week + 1) || at(S.week), waits, unit: each(L.name) };
    else if (!x.tm && v.hit && more && !waits && typeof L.planned === 'number') { const to = lift(x.row, S.week + 1).planned; if (typeof to === 'number' && to > L.planned) out.next = { to, by: to - L.planned, unit: each(L.name) }; }
    return out;
  });
}
/** S: every target reached and at least half of them beaten. A: every target reached. B: at least half. C: fewer. Lifts you left open count, lifts you skipped do not. */
function rank(list) {
  const left = S.order.slice(S.at).filter(k => !S.own[k] && plan().byRow.has(+k) && aims(lift(+k, S.week))).length, aimed = list.filter(r => r.aim), hit = aimed.filter(r => r.hit).length, top = aimed.filter(r => r.top).length, of = aimed.length + left;
  return { hit, of, over: aimed.filter(r => r.hit && margin(lift(+r.row, S.week)) > 0).length, mark: !of ? '' : hit < of ? hit * 2 >= of ? 'B' : 'C' : top * 2 >= of ? 'S' : 'A' };
}
/** The rank as a forged badge. A workout without targets gets a check mark. */
function badge(mark) {
  const v = s$('svg', { viewBox: '0 0 120 132', class: 'badge r' + (mark || 0), role: 'img', 'aria-label': mark ? 'Rank ' + mark : 'Done' }), hex = r => 'M' + [0, 1, 2, 3, 4, 5].map(k => { const a = Math.PI / 3 * k - Math.PI / 2; return (60 + r * Math.cos(a)).toFixed(1) + ' ' + (66 + r * Math.sin(a)).toFixed(1); }).join('L') + 'z';
  v.append(s$('path', { d: hex(62), class: 'rim' }), s$('path', { d: hex(54), class: 'face' }), s$('path', { d: hex(46), class: 'line' }));
  for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k - Math.PI / 2; v.append(s$('circle', { cx: 60 + 56.5 * Math.cos(a), cy: 66 + 56.5 * Math.sin(a), r: 2.2, class: 'bolt' })); }
  if (mark) { const t = s$('text', { x: 58, y: 95, 'text-anchor': 'middle' }); t.textContent = mark; v.append(t); } else v.append(s$('path', { d: 'M37 68 53 84 85 48', class: 'tick' }));
  return v;
}
/** A number that runs up, or down, to its value. */
function roll(e, from, to, ms, say = comma) {
  const t0 = performance.now(), f = t => { const k = Math.min(1, Math.max(0, (t - t0) / ms)); e.textContent = say(k < 1 ? from + (to - from) * (1 - (1 - k) ** 3) : to); if (k < 1 && e.isConnected) requestAnimationFrame(f); }; f(t0);
}
/** The training max as a power bar toward the next round number. ready() shows it as it was, play() lets the change happen. */
function meter(M) {
  const { from } = M, to = M.to ?? from, size = Math.max(from, to) >= 150 ? 25 : 10, lo = Math.floor(to / size) * size, share = v => Math.min(100, Math.max(0, (v - lo) / size * 100)), by = Math.round((to - from) * 10) / 10, up = by > 0, past = up && from < lo;
  const a = share(Math.min(from, to)), b = share(Math.max(from, to)), base = h('i', { style: `width:${a}%` }), move = h('i', { class: up ? 'up' : 'down', style: `left:${a}%;width:${by ? b - a : 0}%` }), n = h('b', { class: 'n' }, one(to));
  const tag = by ? h('em', { class: up ? 'up' : 'down' }, `${up ? '+' : '\u2212'}${one(Math.abs(by))} lb`) : null;
  const e = h('div', { class: 'max' + (M.waits ? ' waits' : '') }, h('div', { class: 'track', 'aria-hidden': 'true' }, base, move), h('p', {}, h('span', {}, n, ` ${M.unit} max `, tag), h('span', { class: 'mute' }, M.waits ? 'New max on its way' : past ? `Past ${lo}!` : `${one(lo + size - to)} lb below ${lo + size}`)));
  const began = past ? 100 - Math.min(100, (lo - from) / size * 100) : a; // where the bar stood before a round number was passed
  if (by) e.ready = () => { n.textContent = one(from); base.style.width = began + '%'; };
  if (by) e.play = () => {
    base.style.width = a + '%';
    const ms = past ? 1300 : 850, t = { duration: ms, easing: 'cubic-bezier(.3,0,.1,1)' }; roll(n, from, to, ms, one);
    if (past) { base.animate([{ width: began + '%' }, { width: '100%', filter: 'none', offset: .5 }, { width: '100%', filter: 'brightness(2.4)', offset: .6 }, { width: '0%', offset: .61 }, { width: '0%' }], { duration: ms }); move.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(0)', offset: .61 }, { transform: 'none' }], { duration: ms }); }
    else if (up) move.animate([{ transform: 'scaleX(0)', filter: 'brightness(2.4)' }, { transform: 'none', filter: 'none' }], t);
    else move.animate([{ filter: 'brightness(2.4)' }, { filter: 'none' }], t);
    tag.animate([{ opacity: 0, transform: 'scale(2.2)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: ms - 120, easing: EASE, fill: 'backwards' });
    if (up) setTimeout(() => { if (!e.isConnected) return; const r = move.getBoundingClientRect(); if (r.top < innerHeight) { strike(r.right, r.top + r.height / 2, past ? 1.5 : .8); tock(); } }, ms - 60);
  };
  return e;
}
/** One exercise on the results screen. */
function score(r) {
  const m = r.max && meter(r.max), li = h('li', { 'data-row': r.row }, h('div', {}, h('span', {}, r.name), h('span', {}, r.say.replace(/ \u00d7 /g, '\u00a0\u00d7\u00a0'))), h('p', { class: 'mute' }, r.t), m,
    r.next ? h('p', { class: 'gain' }, h('em', { class: 'up' }, `+${one(r.next.by)} lb`), ` Next time ${one(r.next.to)} ${r.next.unit}`) : null,
    r.best ? h('p', { class: 'gain' }, h('em', { class: 'new' }, 'New best'), r.best.est ? ` Est. 1-rep max ${comma(r.best.v)} lb, was ${comma(r.best.was)}` : ` ${one(r.best.v)} lb, was ${one(r.best.was)}`) : null);
  li.play = m?.play; li.ready = m?.ready; li.sign = JSON.stringify([r.max, r.next]); return li;
}
/** What is on the results screen apart from the numbers the sheet still has to work out. */
const resultSign = list => JSON.stringify([list.map(r => [r.row, r.say, r.t, r.best]), refused.length, problem === 'offline' ? '' : problem, upAfter()?.w, upAfter()?.d]);
const upAfter = () => due(addDays(new Date(), 1));
function done() {
  const list = scores(), R = rank(list), min = Math.max(1, Math.round(((S.ended || Date.now()) - S.began) / 60000)), n = upAfter(), rows = logNow(), sum = pounds(S.week, S.day, rows), before = Array.from({ length: S.week - 1 }, (_, i) => pounds(i + 1, S.day, rows)), most = sum && Math.max(0, ...before) && sum > Math.max(...before);
  const sets = S.results.flatMap(r => S.reps[r.row] || []), reps = sets.reduce((a, b) => a + b, 0), week = days().map(d => complete(S.week, d)), full = week.every(Boolean), tile = (v, word, extra) => h('div', { class: extra || null }, h('b', { class: 'n', 'data-n': v }, comma(v)), h('span', {}, word));
  const el = h('div', { class: 'scr home split results' }, h('div', { class: 'fill scroll both', style: 'justify-content:flex-start' }, h('div', { class: 'lead' },
    h('div', { class: 'head' }, h('div', {}, h('h1', { class: 'wear' }, `Day ${S.day} done`), h('p', {}, R.of ? `${R.hit} of ${some(R.of, 'target')} hit${R.over ? `, ${R.over} beaten` : ''}` : some(list.length, 'lift'))), badge(R.mark)),
    h('div', { class: 'tiles' }, sum ? tile(sum, most ? `lb, a day ${S.day} record` : 'lb lifted', most ? 'wide most' : 'wide') : null, tile(reps, `reps, ${some(sets.length, 'set')}`), tile(min, 'min', 'slim')),
    h('div', { class: 'week' }, week.map((ok, i) => h('i', { class: (ok ? 'on' : '') + (i + 1 === S.day ? ' now' : ''), 'aria-hidden': 'true' }, String(i + 1))), h('b', {}, full ? `Week ${S.week} complete` : `${week.filter(Boolean).length} of ${week.length} this week`)),
    h('p', { class: 'mute then' }, !n ? nextUp() ? null : 'That was the last workout of the program.' : n.why === 'missed' ? `Still to do this week: week ${n.w}, day ${n.d}` : `Next: week ${n.w}, day ${n.d}${n.date ? ', ' + dayName(n.date) : ''}`)),
  h('ul', { class: 'lifts aside' }, list.map(score), h('li', { class: 'more' }, h('button', { class: 'see', tap: addNow }, 'Add an exercise')))),
  warning(), h('button', { class: 'big', tap: closeSession }, 'Finish'), syncLine());
  el.sign = resultSign(list); return el;
}
/** The sheet has answered while the results are on screen. Only the lifts with a new number change, so nothing that is still moving starts over. False: something else changed too. */
function settle() {
  const el = app.firstElementChild, list = S && plan().days.length ? scores() : []; if (view !== 'done' || !el?.sign || el.sign !== resultSign(list)) return false;
  const came = list.map(r => { const old = el.querySelector(`[data-row="${r.row}"]`), li = score(r); if (!old || old.sign === li.sign) return null; old.replaceWith(li); return li; }).filter(li => li?.play);
  if (!calm.matches) inTurn(came, performance.now() + 100);
  paintSync(); return true;
}
/** The results come in one blow at a time: the badge, the totals, the week, then every max. */
function parade(el, wait) {
  const b = el.querySelector('.badge'), mark = /rS/.test(b.getAttribute('class')) ? 3 : 2.2, start = performance.now() + wait;
  b.animate([{ opacity: 0, transform: 'scale(3.4) rotate(-14deg)' }, { opacity: 1, transform: 'scale(.93)', offset: .62 }, { transform: 'scale(1.03)', offset: .8 }, { opacity: 1, transform: 'none' }], { duration: 420, delay: wait + 260, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'backwards' });
  soon(wait + 520, () => { strike(...middle(b), mark); drum(); blow(2); }); soon(wait + 620, () => ratchet(1000));
  el.querySelectorAll('.tiles .n').forEach((e, i) => { const v = +e.dataset.n; e.textContent = '0'; soon(wait + 620 + i * 110, () => roll(e, 0, v, 900)); });
  el.querySelectorAll('.week i').forEach((e, i) => { const today = e.matches('.now'); e.animate([{ opacity: 0, transform: 'scale(.2) rotate(-60deg)' }, { opacity: 1, transform: `scale(${today ? 1.5 : 1.12})`, filter: 'brightness(2)', offset: .6 }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: today ? 620 : 380, delay: wait + 760 + i * 70 + (today ? 260 : 0), easing: 'ease-out', fill: 'backwards' }); });
  inTurn([...el.querySelectorAll('li')].filter(li => li.play), start + 1250);
}
/** Each max waits for its turn, and those further down for you to scroll to them. */
function inTurn(list, from) {
  if (!list.length || !window.IntersectionObserver) return;
  const see = new IntersectionObserver(all => all.forEach(x => { if (!x.isIntersecting) return; see.unobserve(x.target); const li = x.target, go = () => { li.classList.remove('hold'); if (li.isConnected) li.play(); }; setTimeout(go, Math.max(0, from + list.indexOf(li) * 420 - performance.now())); }), { threshold: .6 });
  list.forEach(li => { li.classList.add('hold'); li.ready(); see.observe(li); });
}
/** The announcer reads out how it went. */
function callResults(wait) {
  clearTimeout(calling); if (!caller.on) return;
  calling = setTimeout(async () => {
    await loadVoice(); if (!pack || S?.phase !== 'end' || view !== 'done' || document.visibilityState !== 'visible') return;
    const list = scores(), R = rank(list), best = list.filter(r => r.best).map(r => r.name), known = best.filter(clipsFor);
    speak([`Day ${S.day} done`, R.mark && `Rank ${R.mark}`, R.of && (R.hit === R.of ? R.of === 1 ? 'Target hit' : `All ${R.of} targets hit` : `${R.hit} of ${some(R.of, 'target')} hit`),
      best.length && (known.length ? ['New best on', ...known.flatMap((n, i) => i && i === best.length - 1 ? ['and', n] : n), known.length < best.length && 'and more'].filter(Boolean) : 'New best')].filter(Boolean));
  }, wait);
}

/* ---------- sheets that slide over a screen ---------- */
function openSheet(title, ...kids) {
  sheetEl.replaceChildren(h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'grip' }, h('button', { 'aria-label': 'Close', tap: closeSheet })), h('h2', { class: title.length > 24 ? 'long' : null }, title), ...kids));
  sheetEl.hidden = false; sheetEl.className = ''; sheetEl.style.cssText = '';
  sheetEl.onclick = e => { if (e.target === sheetEl) closeSheet(); };
  rows([...sheetEl.querySelectorAll('.opt,.cards>li,.lifts li,.memo-lifts>li,.memo-older>li,.days,tbody tr')], 70, false, 22);
}
const shut = () => { sheetEl.hidden = true; sheetEl.replaceChildren(); rollAll(); };
/** Closes a sheet by sliding it down. speed: how fast the finger left it, in pixels per millisecond. */
function slideOff(speed = 0) {
  const el = sheetEl.firstChild; if (!el || sheetEl.className === 'gone') return;
  const left = el.offsetHeight - pulledBy(el), ms = calm.matches ? 0 : Math.round(Math.min(240, Math.max(110, left / Math.max(speed, 1.8))));
  glide(el, el.offsetHeight, ms); sheetEl.className = 'gone';
  setTimeout(() => { if (sheetEl.firstChild === el) shut(); }, ms); // another sheet may have taken its place
}
const closeSheet = () => slideOff();
/** How far down a sheet is right now, also halfway through a movement. */
const pulledBy = el => new DOMMatrix(getComputedStyle(el).transform).m42;
/** Puts a sheet y pixels down, and lets the screen behind it brighten along. */
function glide(el, y, ms = 0) {
  if (ms) { glide(el, pulledBy(el)); el.offsetHeight; } // start from where it is
  el.style.animation = 'none'; el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.25,.6,.4,1)` : 'none'; el.style.transform = `translateY(${y}px)`;
  sheetEl.style.transition = ms ? `background-color ${ms}ms` : 'none'; sheetEl.style.backgroundColor = `rgba(0,0,0,${(.72 * (1 - Math.min(1, y / el.offsetHeight))).toFixed(3)})`;
}
/* Swipe down to close, as in iPhone apps. A list that is scrolled down scrolls back up first; the bar at the top always pulls. */
let drag = null;
sheetEl.addEventListener('touchstart', e => {
  const el = sheetEl.firstChild, t = e.touches[0]; if (drag?.on) return letGo(false); // a second finger
  drag = null; if (!el || e.touches.length > 1 || !el.contains(e.target) || sheetEl.className === 'gone') return;
  if (!e.target.closest('.grip')) for (let n = e.target; n !== sheetEl; n = n.parentElement) if (n.scrollTop > 0 || n === document.activeElement && n.matches('input')) return;
  drag = { el, x: t.clientX, y: t.clientY, on: false, trail: [] };
}, { passive: true });
sheetEl.addEventListener('touchmove', e => {
  if (!drag) return; const t = e.touches[0], down = t.clientY - drag.y, side = Math.abs(t.clientX - drag.x);
  if (!drag.on) {
    if (Math.max(Math.abs(down), side) < 5) return;
    if (down <= side || !e.cancelable) { drag = null; return; } // scrolling up, or sideways
    drag.on = true; drag.y = t.clientY - Math.max(0, pulledBy(drag.el)); sheetEl.className = 'held';
  }
  e.preventDefault(); const y = Math.max(0, t.clientY - drag.y);
  glide(drag.el, y); drag.trail.push([e.timeStamp, y]); drag.trail = drag.trail.filter(p => e.timeStamp - p[0] < 90);
}, { passive: false });
/** The finger is off the sheet: it closes when it would have slid far enough, and otherwise goes back up. */
function letGo(may, at = 0) {
  const p = drag; drag = null; if (!p?.on || sheetEl.firstChild !== p.el) return;
  const [a, b] = [p.trail[0], p.trail.at(-1)], speed = b && b[0] > a[0] && at - b[0] < 60 ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
  if (may && b && b[1] + speed * 400 > Math.min(p.el.offsetHeight * .4, 200)) return slideOff(speed);
  sheetEl.className = ''; glide(p.el, 0, 220);
}
sheetEl.addEventListener('touchend', e => letGo(true, e.timeStamp));
sheetEl.addEventListener('touchcancel', () => letGo(false));
addEventListener('keydown', e => { if (e.key === 'Escape') shut(); });
/** Asks first. Only for what Undo cannot bring back. The safe answer is at the bottom, where a hasty second tap lands. */
function really(title, text, yes, act, no) {
  openSheet(title, h('p', { style: 'font-size:18px;margin-bottom:18px' }, text), h('button', { class: 'big', tap: () => { shut(); act(); } }, yes), h('button', { class: 'big alt', style: 'margin-top:12px', tap: closeSheet }, no));
}
/** Leaving a workout early. */
function leave() {
  const L = cur(), n = S.reps[L.row]?.length || 0, lost = n ? ` The ${some(n, 'set')} of ${L.name} you just did will not be saved.` : '', open = S.order.slice(S.at).map(k => item(k).name);
  if (!S.results.length) return really('Cancel this workout?', S.step || n ? 'The sets you did will not be saved.' : 'Nothing has been saved yet.', 'Cancel workout', closeSession, 'Keep lifting');
  really('End workout here?', `${some(S.results.length, 'lift')} saved. Still open: ${all(open)}.${lost}`, 'End workout', finish, 'Keep lifting');
}
/** A number you can type or step up and down. With nothing to start from, the keyboard opens right away. */
function adjust(title, val, by, cb, most = 1000) {
  const n = h('input', { class: 'n ask', id: 'ask', inputMode: 'decimal', autocomplete: 'off', value: val ?? '', placeholder: '0', 'aria-label': title }), read = () => num(n.value);
  const b = d => () => { n.value = Math.min(most, Math.max(0, (read() ?? 0) + d)); pop(n, d > 0 ? 1.12 : .9, 220); };
  const set = () => { const v = read(); if (v == null || v < 0 || v > most) { n.focus(); return; } shut(); cb(by === 1 ? Math.round(v) : v); };
  n.addEventListener('focus', () => n.select()); n.addEventListener('keydown', e => { if (e.key === 'Enter') set(); });
  openSheet(title, h('div', { class: 'adj' }, h('button', { 'aria-label': 'Less', tap: b(-by) }, '\u2212'), n, h('button', { 'aria-label': 'More', tap: b(by) }, '+')), h('button', { class: 'big', style: 'margin-top:16px', tap: set }, 'Set'));
  if (val == null) n.focus();
}
function menu() {
  const L = cur(), later = S.order.slice(S.at + 1).map(item), fresh = S.step === 0 && !S.reps[S.order[S.at]].length, opts = [];
  const go = f => () => { shut(); f(); };
  if (fresh) later.forEach(x => opts.push(h('button', { class: 'opt', tap: go(() => { remember(); const i = S.order.indexOf(x.row); S.order.splice(i, 1); S.order.splice(S.at, 0, x.row); S.phase = 'set'; keep(); draw(); }) }, h('span', {}, `Do ${x.name} now`), h('span', {}, weightText({ ...x, weight: S.wt[x.row] })))));
  opts.push(h('button', { class: 'opt', tap: go(() => swapNow()) }, `Swap ${L.name}`));
  if (L.own && S.reps[L.row].length && S.phase !== 'count') opts.push(h('button', { class: 'opt', tap: go(() => { remember(); finishLift(now()); }) }, `Save ${some(S.reps[L.row].length, 'set')} and move on`));
  opts.push(h('button', { class: 'opt', tap: go(() => { const n = S.reps[L.row].length; n ? really(`Skip ${L.name}?`, `You did ${some(n, 'set')} of it. ${n === 1 ? 'It' : 'They'} will not be saved.`, 'Skip it', skipNow, 'Keep lifting') : skipNow(); }) }, `Skip ${L.name}`), h('button', { class: 'opt', tap: go(addNow) }, 'Add an exercise'));
  opts.push(h('button', { class: 'opt', tap: go(() => { hush(); view = 'home'; keep(); release(); draw(); }) }, 'Pause and go home'));
  opts.push(h('button', { class: 'opt', tap: go(leave) }, S.results.length ? 'End workout here' : 'Cancel workout'));
  openSheet('Workout', ...opts);
}
/** True, with a way back to it, when a workout is half done. */
function busy() {
  if (!S || S.phase === 'end' || S.results.length + S.step === 0) return false;
  openSheet('Finish your current workout first', h('button', { class: 'big', tap: () => { shut(); view = 'session'; draw(); } }, 'Resume it')); return true;
}
function whichDay() {
  openSheet('Which workout?', ...turns().map(x => h('button', { class: 'opt', tap: () => { want = { d: x.d, on: today() }; shut(); draw(); } }, h('span', {}, `Day ${x.d}: ${(mains(x.w, x.d)[0] || dayLifts(x.d)[0]).name}`, h('small', {}, whenText(x))), h('span', { style: 'flex:none' }, 'Week ' + x.w))), h('p', { class: 'mute', style: 'margin-top:12px' }, 'To go back or jump ahead, use All days on the home screen.'));
}
function pick() {
  if (!days().length) return;
  const D = days(), W = plan().weeks, n = nextUp() || [W, D.length], rows = [];
  for (let w = 1; w <= W; w++) rows.push(h('div', { class: 'days', id: 'w' + w, style: `grid-template-columns:52px repeat(${D.length},1fr)` }, h('span', { class: 'mute' }, 'Wk ' + w), D.map(d => { const k = complete(w, d); return h('button', { class: k ? 'k' : '', 'aria-label': `Week ${w}, day ${d}${k ? ', done' : ''}`, tap: () => { shut(); if (k) review(w, d); else if (!busy()) start(w, d); } }, (k ? '\u2713 ' : '') + d); })));
  openSheet('Pick a day', ...rows); document.getElementById('w' + n[0])?.scrollIntoView({ block: 'center' });
}
function review(w, d) {
  const again = () => review(w, d), when = Math.max(0, ...logNow().filter(r => r[0].startsWith(tab() + ' ') && r[2] === w && r[3] === d).map(r => r[1])) || Date.now(), base = { tab: tab(), week: w, day: d };
  const own = (key, o, fix) => { save({ ...base, type: 'own', row: key, name: o.name, instead: o.instead, body: !o.weight, weight: o.weight, sets: Array(o.sets).fill(o.reps), at: when, fix }); again(); };
  const skipped = x => openSheet(x.L.name, h('button', { class: 'opt', tap: () => fix(x.L, w, d) }, 'I did it'), h('button', { class: 'opt', tap: () => another(x.L.name, x.L, o => own(x.key, o, true), { ask: true }) }, 'I did something else instead'), h('button', { class: 'opt', tap: () => { shut(); unskip(x.key, x.L.name, base); again(); } }, 'It is still to do'), h('button', { class: 'link', tap: again }, 'Back'));
  openSheet(`Week ${w}, day ${d}`, ...agenda(w, d).map(x => h('button', { class: 'opt', tap: () => x.state === 'off' ? skipped(x) : x.r ? fixOther(x, w, d, again) : fix(x.L, w, d) }, h('span', {}, called(x)), h('span', {}, x.state ? x.say : 'Not logged'))),
    h('button', { class: 'opt', tap: () => another('', null, o => own(newKey(w, d, {}), o), { ask: true }) }, 'Add an exercise'), h('p', { class: 'mute', style: 'margin-top:12px' }, 'Tap a lift to fix it.'));
}
/** Changes what was logged for one lift, asking for exactly what this program writes down. */
function fix(L, w, d) {
  const line = logNow().find(r => r[0] === logId(tab(), w, L.row)), old = line && !L.off ? repsOf(line) : [], g = L.got, again = () => review(w, d);
  const send = (got, sets) => { save({ type: 'lift', tab: tab(), body: L.body, week: w, day: d, row: L.row, name: L.name, weight: L.weight, norm: L.norm, goal: L.lo, got, reps: sets.at(-1) ?? 0, sets, at: Date.now(), fix: dealt(L) }); again(); };
  const done = n => Array.from({ length: n }, (_, i) => old[i] ?? nth(L.norm, i) ?? 0);
  if (L.kind === 'last') return adjust(`${L.name}, last set`, g.last ?? L.target ?? L.norm, 1, v => send({ last: v }, [...old.slice(0, -1), v]), 100);
  if (L.kind === 'sets' || L.kind === 'good') return adjust(`${L.name}, sets done`, g[L.kind] ?? L.lo, 1, v => send({ [L.kind]: v }, done(v)), 40);
  if (L.kind === 'rir' && L.aim == null) return adjust(`${L.name}, sets done`, g.sets ?? L.lo, 1, v => send({ sets: v }, done(v)), 40);
  if (L.kind === 'rir') return adjust(`${L.name}, sets done`, g.sets ?? L.lo, 1, v => adjust(`${L.name}, reps you had left`, g.rir ?? L.aim ?? 0, 1, r => send({ sets: v, rir: r }, done(v)), 20), 40);
  if (L.kind === 'total') return adjust(`${L.name}, total reps`, g.total ?? L.target ?? 0, 1, v => send({ total: v }, old.reduce((a, b) => a + b, 0) === v ? old : [v]), 1000);
  if (L.kind === 'all') return openSheet(`${L.name}: all sets done?`, h('button', { class: 'opt', tap: () => { shut(); send({ all: 'yes' }, done(L.lo)); } }, 'Yes, every set'), h('button', { class: 'opt', tap: () => { shut(); send({ all: 'no' }, old.length ? old : done(L.lo)); } }, 'No, I missed some'));
  const reps = Array.from({ length: L.rows }, (_, i) => g.each[i] ?? nth(L.norm, i) ?? 0), ask = i => i < L.rows ? adjust(`${L.name}, set ${i + 1} of ${L.rows}`, reps[i], 1, v => { reps[i] = v; ask(i + 1); }, 100) : send({ each: reps }, reps);
  ask(0);
}

/* ---------- cardio ---------- */
function cardioView() {
  const saveForm = () => LS.set('form', form);
  const seg = (k, opts) => { const b = opts.map(o => h('button', { 'aria-pressed': String(form[k] === o), tap: () => { form[k] = o; saveForm(); b.forEach(x => x.setAttribute('aria-pressed', String(x.textContent === o))); } }, o)); return h('div', { class: 'seg' }, b); };
  const f = (k, label, mode) => { const i = h('input', { id: 'c' + k, inputMode: mode || 'text', value: form[k] ?? '', autocomplete: 'off' }); i.addEventListener('input', () => { form[k] = i.value; saveForm(); }); return h('div', {}, h('label', { for: 'c' + k }, label), i); };
  const err = h('p', { class: 'err', role: 'alert' });
  const recent = [...cardio.map(r => [r[0], r[1], r[2]]), ...queue.filter(o => o.type === 'cardio').map(o => [o.date, o.kind, o.minutes])].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).slice(-12).reverse();
  return h('div', { class: 'scr' + (recent.length ? ' split' : '') }, h('div', { class: 'fill scroll' + (recent.length ? ' both' : ''), style: 'justify-content:flex-start' }, h('div', { class: 'lead' }, h('h1', { style: `font-size:48px;margin:10px 0 ${garmin ? 6 : 18}px` }, 'Cardio'), garmin && h('p', { class: 'mute by', style: 'margin-top:0' }, garminText()), seg('kind', ['Run', 'Bike']), h('div', { class: 'g2' }, f('minutes', 'Minutes', 'decimal'), f('miles', 'Miles', 'decimal')), h('label', {}, 'Effort'), seg('effort', ['Easy', 'Steady', 'Hard']), h('div', { class: 'g2' }, f('hr', 'Avg heart rate', 'numeric'), f('note', 'Note'))),
    h('ul', { class: 'lifts aside few' }, recent.map(r => h('li', {}, h('span', {}, `${r[1]}, ${r[2]} min`), h('span', {}, r[0]))))), err,
    h('button', { class: 'big', tap: () => {
      const m = num(form.minutes), mi = num(form.miles), hr = num(form.hr);
      if (!m || m < 1 || m > 1000) { err.textContent = 'Enter the minutes.'; return; }
      if ((mi ?? 0) > 500 || mi < 0 || (hr ?? 0) > 250 || hr < 0) { err.textContent = 'Check the miles and heart rate.'; return; }
      save({ type: 'cardio', id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), date: today(), kind: form.kind, minutes: m, miles: mi ?? '', hr: hr ?? '', effort: form.effort, note: (form.note || '').trim() });
      form = { kind: form.kind, effort: form.effort }; saveForm(); view = 'home'; draw();
    } }, 'Save'), h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'home'; dir = 'bak'; draw(); } }, 'Back')));
}

/* ---------- progress: calendar ---------- */
let month = 0;                        // months away from this one
let chosen = LS.get('chart', null);   // row of the lift in the strength charts
const lb = (name, n) => `${comma(n)} ${each(name)}`;

/** What happened on each date, plus the counts at the top of the screen. */
function ledger() {
  const days = new Map(), at = k => days.get(k) || days.set(k, { workouts: [], cardio: [] }).get(k), groups = new Map(), perWeek = new Map();
  const TRAIN = train(), full = plan().days.length, done = trained();
  logNow().filter(r => r[1] > 0).sort((a, b) => a[1] - b[1]).forEach(r => { const k = [r[0].replace(/ \S+$/, ''), r[2], r[3]].join(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  // A workout belongs to the day it began, even when it runs past midnight.
  groups.forEach(rows => {
    if (rows.every(r => r[6] === SKIPPED)) return;
    const d = new Date(rows[0][1]), wk = iso(monday(d));
    at(iso(d)).workouts.push({ week: rows[0][2], day: rows[0][3], rows }); perWeek.set(wk, (perWeek.get(wk) || 0) + 1);
  });
  [...cardio.map(r => ({ date: r[0], kind: r[1], minutes: r[2], miles: r[3] })), ...queue.filter(o => o.type === 'cardio')]
    .forEach(c => { if (/^\d{4}-\d\d-\d\d$/.test(c.date)) at(c.date).cardio.push(c); });
  const lifted = k => !!days.get(k)?.workouts.length, dates = [...days.keys()].filter(lifted).sort(), first = dates[0], missed = new Set(), now = monday(new Date());
  const last = dates.length && !nextUp() ? monday(new Date(dates.at(-1) + 'T12:00')) : now; // nothing is missed once the program is over
  let streak = 0;
  if (first) for (let m = monday(new Date(first + 'T12:00')); m <= last; m = addDays(m, 7)) {
    const due = TRAIN.map(n => iso(addDays(m, n))).filter(k => k >= first), did = perWeek.get(iso(m)) || 0, made = k => served(done.get(TRAIN.indexOf((new Date(k + 'T12:00').getDay() + 6) % 7) + 1), new Date(k + 'T00:00')), left = due.filter(k => !made(k)).length;
    // One workout can take another's place that week, so the cross goes on a day without any workout.
    const short = Math.min(left, Math.max(0, due.length - did)), open = due.filter(k => !lifted(k)).sort((a, b) => made(b) - made(a) || (a < b ? -1 : 1));
    if (+m === +now) { if (did >= full) streak++; continue; }
    // Training on another day that week, or just before it, makes up for a planned one.
    if (short) open.slice(-short).forEach(k => missed.add(k));
    streak = short ? 0 : streak + 1;
  }
  return { days, missed, streak, first, week: perWeek.get(iso(now)) || 0 };
}
function calendar(D) {
  const t = new Date(), base = new Date(t.getFullYear(), t.getMonth() + month, 1), end = new Date(base.getFullYear(), base.getMonth() + 1, 1), now = today(), next = coming(), last = [...next.keys()].sort().at(-1) || '', box = h('div', { class: 'cal' });
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach(n => box.append(h('span', { class: 'dow' }, n)));
  for (let d = monday(base); d < end; d = addDays(d, 1)) {
    if (d < base) { box.append(h('span', {})); continue; }
    const k = iso(d), on = D.days.get(k), lifted = on?.workouts.length;
    const state = lifted ? 'lifted' : D.missed.has(k) ? 'missed' : next.has(k) ? 'planned' : '', words = [lifted && 'lifted', on?.cardio.length && 'cardio', state === 'missed' && 'missed', state === 'planned' && 'planned'].filter(Boolean).join(', ');
    const kids = [h('b', {}, String(d.getDate())), h('i', { 'aria-hidden': 'true' }, state === 'missed' ? '\u00d7' : on?.cardio.length ? '\u25cf' : ''), k === now && h('em', {}, 'Today')], cls = 'day ' + state + (k === now ? ' now' : '');
    const label = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + (words ? ', ' + words : '');
    box.append(h('button', { class: cls, id: 'd' + k, 'aria-label': label, 'aria-current': k === now ? 'date' : null, tap: () => dayDetail(d) }, kids));
  }
  const go = n => () => { month += n; draw(); light(app.querySelector('.cal').parentNode); }, back = D.first && iso(base) > D.first;
  const key = (cls, mark, word) => h('span', {}, h('span', { class: 'day ' + cls, 'aria-hidden': 'true' }, h('i', {}, mark)), word);
  return h('section', { class: 'card' },
    h('div', { class: 'mon' }, h('button', { id: 'mprev', class: 'x', 'aria-label': 'Earlier month', disabled: !back, tap: go(-1) }, '\u2039'), h('h2', { 'aria-live': 'polite' }, base.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })), h('button', { id: 'mnext', class: 'x', 'aria-label': 'Later month', disabled: month >= 0 && iso(end) > last, tap: go(1) }, '\u203a')),
    box, h('div', { class: 'keys' }, key('lifted', '', 'Lifted'), key('', '\u25cf', 'Cardio'), key('missed', '\u00d7', 'Missed'), key('planned', '', 'Planned')));
}
/** One date on the calendar: what you did, what is planned, or when the next workout is. */
function dayDetail(d) {
  const k = iso(d), now = today(), D = ledger(), on = D.days.get(k) || { workouts: [], cardio: [] }, next = coming(), plans = next.get(k) || [], head = (w, n, more = '') => h('p', { class: 'mute', style: 'font-weight:600' }, `Week ${w} of ${plan().weeks}, day ${n}${deload(w) ? ', deload' : ''}${more}`);
  const did = on.workouts.flatMap(w => [head(w.week, w.day), h('ul', { class: 'lifts' }, w.rows.map(r => h('li', { class: r[6] === SKIPPED ? 'no' : '' }, h('span', {}, called({ name: r[4], was: r[7] })), h('span', {}, `${r[5]} \u00d7 ${r[6]}`.replace(/^ \u00d7 /, '')))))]);
  const cardio = on.cardio.length ? h('ul', { class: 'lifts' }, on.cardio.map(c => h('li', {}, h('span', {}, c.kind), h('span', {}, `${c.minutes} min${c.miles ? `, ${c.miles} mi` : ''}`)))) : null;
  const todo = plans.map(x => [x, brief(x.w, x.d)]).filter(([, B]) => B.items.length).flatMap(([x, B]) => [did.length ? h('h3', {}, 'Still to do') : null, head(x.w, x.d, `. ${some(B.items.length, 'lift')}, about ${B.minutes}\u00a0min`),
    h('ul', { class: 'cards' }, B.items.map(i => h('li', { class: i.main ? 'main' : '' }, figure(i.name, 'mini') || h('div', { class: 'move mini none' }), h('div', {}, h('h2', {}, i.name), h('p', {}, h('b', { class: 'n' }, i.say), ' ', h('span', {}, i.plan)), i.was ? h('p', { class: 'mute' }, `Instead of ${i.was}`) : null)))),
    x.near ? null : h('p', { class: 'mute' }, 'These weights can still change with the workouts you do before this one.')]);
  // Nothing on this date: say why, and offer the workout that comes next, or the one that was left open here.
  const open = turns().find(x => x.why === 'missed' && iso(x.date) === k), after = (open || k >= now || D.missed.has(k)) && [...next.keys()].sort().find(q => open ? next.get(q).some(x => x.d === open.d && x.w === open.w) : q > k && q >= now), x = after && next.get(after).find(x => !open || x.d === open.d), day = after && new Date(after + 'T00:00');
  const none = did.length || todo.length ? null : [h('p', { style: 'font-size:18px' }, open ? `Day ${open.d} was planned. It is still to do.` : D.missed.has(k) ? 'A workout was planned, but none was logged.' : k < now ? cardio ? 'No lifting.' : 'Nothing logged.' : `No workout planned${k === now ? ' today' : ''}.`),
    x ? [h('p', { class: 'mute', style: 'margin-top:16px;font-weight:600' }, open ? 'Planned again' : 'Next workout'), h('button', { class: 'opt', tap: () => dayDetail(day) }, h('span', {}, `Day ${x.d}: ${(mains(x.w, x.d)[0] || dayLifts(x.d)[0]).name}`, h('small', {}, after === now ? 'Today' : longDate(day))), h('span', { style: 'flex:none' }, 'Week ' + x.w))] : null];
  const go = k === now && todo.length; // the home screen has the same workout, ready to start
  openSheet(longDate(d), ...[did, cardio, todo, none].flat(2).filter(Boolean), h('button', { class: 'big' + (go ? '' : ' alt'), style: 'margin-top:18px', tap: () => { if (!go) return closeSheet(); shut(); want = { d: plans[0].d, on: now }; view = 'home'; dir = 'bak'; draw(); } }, go ? 'Go to workout' : 'Close'));
}

/* ---------- progress: are you on track? ---------- */
const MARKS = { up: '\u25b2', ok: '\u25cf', down: '\u25bc', hold: '\u2013', new: '\u25cb' };
/** One main lift: its training max (or weight) so far, and how its last three hard weeks went against their targets. */
function standing(x) {
  const t = story(x.row), logged = t.weeks.filter(w => w.L.done), line = (x.tm ? t.weeks.slice(0, t.last + 1) : logged).map(w => [w.w, x.tm ? w.max : w.value]).filter(p => p[1] != null), now = line.at(-1)?.[1], gain = line.length ? (now - line[0][1]) / line[0][1] * 100 || 0 : 0;
  const latest = t.weeks.filter(w => dealt(w.L)).slice(-2), recent = t.weeks.filter(w => w.over != null).slice(-3).map(w => w.over), sum = recent.reduce((a, b) => a + b, 0), aims = recent.length > 0;
  const state = latest.length && latest.every(w => w.L.off) ? 'hold' : logged.length < 2 ? 'new' : aims ? (sum <= -2 || recent.filter(n => n < 0).length > 1 ? 'down' : sum >= recent.length ? 'up' : 'ok') : gain > 0 ? 'up' : gain < 0 ? 'down' : 'ok';
  const words = { up: aims ? 'Beating targets' : 'Going up', ok: aims ? 'On target' : 'Steady', down: aims ? 'Missing targets' : 'Going down', hold: 'On hold', new: logged.length ? 'Just started' : 'Not logged yet' };
  return { x, line, now, gain, state, say: words[state], body: t.body };
}
/** Workouts against the calendar: how many are done, how many were due before today, and when the program ends. */
function schedule(D) {
  const per = days().length, W = plan().weeks, total = W * per, now = today(), day0 = new Date(now + 'T00:00'), times = [...trained().values()].flat(), done = days().reduce((n, d) => n + Array.from({ length: W }, (_, i) => complete(i + 1, d)).filter(Boolean).length, 0);
  const next = turns(), end = next.length ? new Date(Math.max(...next.map(x => +addDays(x.date && iso(x.date) >= now ? x.date : day0, (W - x.w) * 7)))) : null, out = { per, total, done, end, behind: 0, slipping: false, late: null };
  if (!D.first) return out;
  const first = new Date(D.first + 'T00:00'), slot = addDays(monday(first), train()[D.days.get(D.first).workouts[0].day - 1]), start = slot < first ? slot : first, recent = addDays(day0, -28);
  let due = 0, due4 = 0; // a workout planned for today is due once you have done it
  for (let d = start; iso(d) <= now; d = addDays(d, 1)) if (train().includes((d.getDay() + 6) % 7) && (iso(d) < now || D.days.get(now)?.workouts.length)) { due++; if (d >= recent) due4++; }
  const done4 = times.filter(t => t >= +recent).length, since = Math.min(28, Math.round((day0 - start) / 864e5)), pace = done4 / since * 7;
  out.behind = Math.min(due, total) - times.length; out.slipping = due4 - done4 > 1;
  if (since >= 14 && pace > 0 && pace < per * .9 && done < total) out.late = addDays(day0, Math.ceil((total - done) / pace * 7));
  return out;
}
const list = names => names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ');
const dateText = d => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
function onTrack(D, all) {
  const s = schedule(D), rated = all.filter(l => ['up', 'ok', 'down'].includes(l.state)), low = rated.filter(l => l.state === 'down'), high = rated.filter(l => l.state === 'up'), weak = low.length > 1 && low.length > rated.length / 3, over = s.done >= s.total;
  const [state, title] = over ? ['up', 'Program done'] : !D.first ? ['new', 'Ready to start'] : s.slipping && weak ? ['down', 'Falling behind'] : s.slipping ? ['down', 'Behind on workouts'] : weak ? ['down', 'Strength is slipping'] : !low.length && high.length && high.length >= rated.length / 2 && s.behind <= 0 ? ['up', 'Ahead of plan'] : ['ok', 'On track'];
  const strong = !rated.length ? '' : low.length ? ` ${list(low.map(l => l.x.name))} ${low.length > 1 ? 'are missing their' : 'is missing its'} targets.` : high.length ? ` ${high.length} of ${some(rated.length, 'main lift')} ${high.length > 1 ? 'are' : 'is'} going better than planned.` : ' Your main lifts are on target.';
  const time = !D.first || over ? '' : s.behind > 0 ? ` You are ${some(s.behind, 'workout')} behind the calendar.` : s.behind < 0 ? ` You are ${some(-s.behind, 'workout')} ahead of the calendar.` : ' You are right on schedule.';
  const share = n => `${Math.min(100, n / s.total * 100).toFixed(1)}%`;
  return h('section', { class: 'card track ' + state }, h('h2', {}, h('i', { 'aria-hidden': 'true' }, MARKS[state]), title), h('p', {}, (time + strong).trim() || `${s.total} workouts over ${some(plan().weeks, 'week')}.`),
    h('div', { class: 'road', role: 'img', 'aria-label': `${s.done} of ${s.total} workouts done` + (s.behind > 0 ? `, ${s.done + s.behind} planned by now` : '') }, h('i', { style: `width:${share(s.done)}` }), D.first && !over && s.behind > 0 ? h('b', { style: `left:${share(s.done + s.behind)}` }) : null),
    h('div', { class: 'ends' }, h('span', {}, h('b', {}, String(s.done)), ` of ${s.total} workouts`), D.first && !over && s.behind > 0 ? h('span', { class: 'mark' }, 'planned by now') : null),
    s.end && !over ? h('p', { class: 'mute' }, `Keep to ${s.per} a week and you finish ${dateText(s.end)}.${s.late && s.late > addDays(s.end, 6) ? ` At your pace of the last four weeks, ${dateText(s.late)}.` : ''}`) : null,
    h('button', { class: 'link more', tap: () => openSheet('How this is worked out',
      h('p', {}, 'Workouts: what you have done against the days your plan had, counted from your first workout. Two or more missed in the last four weeks counts as behind.'),
      h('p', {}, 'Lifts: the last three hard weeks against their targets. Beating them by one or more on average is ahead. Missing two of the three, or falling two or more short in total, is behind. Easy weeks do not count.'),
      h('p', {}, 'A lift you skipped or swapped the last two times is on hold.'), h('button', { class: 'big', tap: closeSheet }, 'Got it')) }, 'How this is worked out'));
}
/** A small line without a scale, to compare shapes at a glance. */
function spark(pts) {
  const W = 92, H = 34, v = s$('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark', 'aria-hidden': 'true' }); if (!pts.length) return v;
  const ys = pts.map(p => p[1]), mid = (Math.max(...ys) + Math.min(...ys)) / 2, half = Math.max((Math.max(...ys) - Math.min(...ys)) / 2, mid * .02) || 1, a = pts[0][0], b = Math.max(pts.at(-1)[0], a + 3);
  const P = pts.map(([w, y]) => [6 + (w - a) / (b - a) * (W - 12), H / 2 - (y - mid) / half * (H / 2 - 6)]), d = 'M' + P.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L');
  if (P.length > 1) { soft(v, `${d}L${P.at(-1)[0].toFixed(1)} ${H}L${P[0][0].toFixed(1)} ${H}Z`, YOU, 0, H); v.append(s$('path', { d, class: 'trace', pathLength: 1, fill: 'none', stroke: YOU, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })); }
  v.append(s$('circle', { cx: P.at(-1)[0], cy: P.at(-1)[1], r: 4, fill: YOU, stroke: '#15110f', 'stroke-width': 2 })); return v;
}
/** Every main lift on one card. Tap one to see its chart. */
function board(all) {
  if (!all.length) return null;
  const tm = all.some(l => l.x.tm);
  return h('section', { class: 'card' }, h('h2', {}, 'Your lifts'), h('p', { class: 'mute' }, tm ? 'Training max and how it has changed since the start.' : 'Weight and how it has changed since the start.'),
    all.map(l => h('button', { class: 'lane', 'aria-label': `${l.x.name}: ${l.say}. Show its chart`, tap: () => { chosen = l.x.row; LS.set('chart', chosen); draw(); light(document.getElementById('strength')); document.getElementById('strength')?.scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' }); } },
      h('span', {}, l.x.name, h('small', { class: l.state }, h('i', { 'aria-hidden': 'true' }, MARKS[l.state]), l.say)), spark(l.line), h('span', {}, l.now == null ? '\u2013' : comma(l.now), h('small', {}, l.line.length > 1 ? (Math.round(l.gain) ? signed(l.gain) + '%' : 'No change') : l.body ? 'reps' : each(l.x.name))))));
}
/** Cardio minutes for each of the last twelve calendar weeks. */
function cardioCard(D) {
  const now = monday(new Date()), N = 12, wk = n => addDays(now, (n - N) * 7), by = new Map();
  D.days.forEach((on, k) => on.cardio.forEach(c => { const n = N - Math.round((now - monday(new Date(k + 'T12:00'))) / 6048e5), b = by.get(n) || { min: 0, mi: 0, n: 0 }; b.min += num(c.minutes) || 0; b.mi += num(c.miles) || 0; b.n++; by.set(n, b); }));
  const pts = Array.from({ length: N }, (_, i) => [i + 1, by.get(i + 1)?.min || 0]), used = pts.findIndex(p => p[1]); if (used < 0) return null;
  const short = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), get = n => by.get(n) || { min: 0, mi: 0, n: 0 };
  return h('section', { class: 'card' }, h('h2', {}, 'Cardio'), h('p', { class: 'mute' }, 'Minutes each week.'),
    plot({ title: 'Cardio minutes by week', bar: true, room: 30, span: N, axis: 'Week starting', tick: n => short(wk(n)), when: n => `Week of ${short(wk(n))}`, marks: [{ color: YOU, pts: pts.slice(used) }], read: n => [[null, comma(get(n).min), 'min'], [null, String(get(n).n), get(n).n === 1 ? 'session' : 'sessions'], ...(get(n).mi ? [[null, get(n).mi.toFixed(1), 'mi']] : [])] }));
}

/* ---------- progress: charts ---------- */
const YOU = '#d9891a', PLAN = '#4f86e8'; // checked together for color blindness on the card color
/** Epley formula: the usual way to turn a set of several reps into a one-rep max. */
const oneRep = (w, r) => !w || !r ? null : r === 1 ? w : w * (1 + r / 30);
/**
 * One lift, week by week. The line to follow depends on what the program tells us:
 * est (estimated 1-rep max, from sets taken to a known distance from failure), max (training max), load (weight, or reps for a body weight lift)
 */
function story(row) {
  const x = plan().byRow.get(row), mode = !x.tm ? 'load' : x.kind === 'sets' ? 'max' : 'est', weeks = []; let last = 0;
  for (let w = 1; w <= plan().weeks; w++) {
    const L = lift(row, w), g = L.got, max = x.tm ? num(cell(row - 1, plan().cols(x.head, w).weight)) : null; if (L.done) last = w;
    const est = !L.done || L.easy ? null : x.kind === 'last' ? oneRep(L.weight, g.last) : x.kind === 'rir' && g.sets && g.rir != null ? oneRep(L.weight, L.norm + g.rir) : null;
    const load = !L.done ? null : L.body ? L.norm : Math.max(0, ...[L.weight].flat()) || null;
    weeks.push({ w, L, max, over: margin(L), value: mode === 'est' ? est : mode === 'max' ? (L.done ? max : null) : load });
  }
  return { mode, weeks, last, body: weeks[0].L.body };
}
/** Each point as the average of itself and the two before it. One good or bad day hardly moves it. */
const smooth = pts => pts.map((p, i) => { const last = pts.slice(Math.max(0, i - 2), i + 1); return [p[0], last.reduce((a, b) => a + b[1], 0) / last.length]; });
/** Pounds moved in a week, or on one day of it: weight times every rep, counting both dumbbells. */
function pounds(w, day, rows = logNow()) {
  const by = new Map(rows.map(r => [r[0], r[6].split(',').map(Number)])); let sum = 0;
  for (const d of day ? [day] : days()) dayLifts(d).forEach(x => {
    const L = lift(x.row, w), g = L.got, s = by.get(logId(tab(), w, x.row)); if (!L.done || !L.weight) return;
    const n = g.sets ?? g.good ?? L.lo, reps = s?.length && (x.kind !== 'last' || s.length > 1) ? s : x.kind === 'last' ? [...Array(Math.max(0, L.lo - 1)).fill(L.norm ?? 0), g.last] : x.kind === 'total' ? [g.total] : x.kind === 'each' ? g.each : Array(n).fill(L.norm ?? 0);
    sum += reps.reduce((a, r, i) => a + (r || 0) * (nth(L.weight, i) || 0), 0) * (each(L.name) === 'lb each' ? 2 : 1);
  });
  rows.forEach(r => { if (r[2] === w && (!day || r[3] === day) && r[0].startsWith(tab() + ' ') && (r[7] || isExtra(r[0])) && num(r[5])) sum += num(r[5]) * repsOf(r).reduce((a, b) => a + b, 0) * (each(r[4]) === 'lb each' ? 2 : 1); });
  return sum;
}
function volumes() {
  const rows = logNow(); return Array.from({ length: plan().weeks }, (_, i) => [i + 1, pounds(i + 1, 0, rows)]).filter(p => p[1]);
}
const nice = x => { const p = 10 ** Math.floor(Math.log10(x)); return [1, 2, 5, 10].find(k => k * p >= x - 1e-9) * p; };
/**
 * One chart by program week. Slide a finger or use the arrow keys to read a week.
 * o: title, marks [{ color, dots, only (dots without a line), area, pts: [[week, value]] }], bar, room (least height of the scale), read(week) -> lines of [color, value, label, true for a dot]
 * For a chart that does not follow the program: span (how many weeks), tick(n) and when(n) for its labels, axis for the line below.
 */
function drawPlot(o, W) {
  const H = 176, L = 38, R = 10, T = 10, B = 24, all = o.marks.flatMap(m => m.pts.map(p => p[1])), known = [...new Set(o.marks.flatMap(m => m.pts.map(p => p[0])))].sort((a, b) => a - b);
  const span = o.span || Math.min(plan().weeks, Math.ceil(known.at(-1) / 7) * 7), skip = span > 28 ? 14 : 7, band = (W - L - R) / span, X = w => L + (w - .5) * band;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (o.bar) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (hi - lo < o.room) { const gap = o.room - (hi - lo); hi += o.bar ? gap : gap / 2; if (!o.bar) lo -= gap / 2; }
  const step = Math.max(1, nice((hi - lo) / 3)), y0 = Math.floor(lo / step + 1e-9) * step, y1 = Math.ceil(hi / step - 1e-9) * step, Y = v => T + (y1 - v) / (y1 - y0) * (H - T - B);
  const v = s$('svg', { viewBox: `0 0 ${W} ${H}`, tabindex: 0, role: 'img', 'aria-label': `${o.title}. Use the left and right arrow keys to read each week.` }), add = (tag, a, to = v) => { const e = s$(tag, a); to.append(e); return e; };
  const label = (x, y, t, anchor) => { add('text', { x, y, 'text-anchor': anchor, class: 'tick' }).textContent = t; };
  for (let y = y0; y <= y1 + 1e-9; y += step) { add('line', { x1: L, x2: W - R, y1: Y(y), y2: Y(y), stroke: y === 0 && o.bar ? '#6b605a' : '#ffffff1f' }); label(L - 6, Y(y) + 4, y1 >= 10000 && y ? (y / 1000) + 'K' : (o.signed && y > 0 ? '+' : '') + comma(y).replace('-', '\u2212'), 'end'); }
  Array.from({ length: span }, (_, i) => i + 1).filter(w => o.tick ? (span - w) % 3 === 0 : span <= 7 || w === 1 || w % skip === 0).forEach(w => label(X(w), H - 6, o.tick ? o.tick(w) : w, 'middle'));
  const hair = add('line', { y1: T, y2: H - B, stroke: '#ffffff66' }), bars = new Map();
  for (const m of o.marks) {
    if (o.bar) {
      const w = Math.min(24, band * .62), z = Y(0);
      m.pts.forEach(([wk, val]) => {
        const x = X(wk) - w / 2, y = Y(val), r = Math.min(4, w / 2, Math.abs(y - z)), s = val < 0 ? -1 : 1;
        bars.set(wk, val === 0 ? add('circle', { cx: X(wk), cy: z, r: 4, fill: m.color, stroke: '#15110f', 'stroke-width': 2 }) : add('path', { d: `M${x} ${z}V${y + r * s}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r * s}V${z}Z`, fill: m.color, class: 'rise', style: `transform-origin:0 ${z}px;--i:${bars.size}` }));
      });
    } else {
      const d = 'M' + m.pts.map(([wk, val]) => `${X(wk).toFixed(1)} ${Y(val).toFixed(1)}`).join('L');
      if (m.area && m.pts.length > 1) soft(v, `${d}L${X(m.pts.at(-1)[0]).toFixed(1)} ${H - B}L${X(m.pts[0][0]).toFixed(1)} ${H - B}Z`, m.color, T, H - B);
      if (!m.only) add('path', { d, class: 'trace', pathLength: 1, fill: 'none', stroke: m.color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
      (m.dots || m.only ? m.pts : m.pts.slice(-1)).forEach(([wk, val]) => add('circle', { class: 'dotted', cx: X(wk), cy: Y(val), r: m.only ? 4 : 5, fill: m.only ? '#15110f' : m.color, stroke: m.only ? m.color : '#15110f', 'stroke-width': m.only ? 1.75 : 2 }));
    }
  }
  const read = h('div', { class: 'read', 'aria-live': 'polite' }), rest = o.rest ?? known.at(-1); let sel = 0;
  const show = w => {
    if (w === sel) return; sel = w; hair.setAttribute('x1', X(w)); hair.setAttribute('x2', X(w)); hair.setAttribute('visibility', o.bar ? 'hidden' : 'visible');
    bars.forEach((e, k) => e.setAttribute('opacity', k === w ? 1 : .55));
    read.replaceChildren(h('span', { class: 'wk' }, o.when ? o.when(w) : 'Week ' + w), ...o.read(w).map(([color, value, name, dot]) => h('span', {}, color ? h('i', { class: dot ? 'dot' : null, style: dot ? `border-color:${color}` : `background:${color}` }) : null, h('b', {}, value), ' ' + name)));
  };
  const near = e => { const r = v.getBoundingClientRect(), w = ((e.clientX - r.left) / r.width * W - L) / band + .5; show(known.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a)); };
  v.addEventListener('pointerdown', near); v.addEventListener('pointermove', near);
  v.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') show(rest); });
  v.addEventListener('keydown', e => { const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (n) { e.preventDefault(); show(known[Math.min(known.length - 1, Math.max(0, known.indexOf(sel) + n))]); } });
  show(rest);
  return [read, v, h('p', { class: 'axis' }, o.axis || 'Program week')];
}
/** A soft fill below a line, fading out towards the bottom. */
let fades = 0;
function soft(v, d, color, y1, y2) {
  const id = 'fade' + ++fades, g = s$('linearGradient', { id, x1: 0, x2: 0, y1, y2, gradientUnits: 'userSpaceOnUse' });
  g.append(s$('stop', { offset: 0, 'stop-color': color, 'stop-opacity': .38 }), s$('stop', { offset: 1, 'stop-color': color, 'stop-opacity': 0 })); v.append(g, s$('path', { d, class: 'haze', fill: `url(#${id})` }));
}
/** Draws a chart at the width it really has, and again when that changes, such as when the phone folds or turns. */
function plot(o) {
  const box = h('div', { class: 'plot' }); let W = 0;
  const fit = w => { if (w && Math.abs(w - W) > 3) { W = w; box.replaceChildren(...drawPlot(o, W)); } };
  fit(307); new ResizeObserver(e => fit(e[0].contentRect.width)).observe(box);
  return box;
}
const table = (heads, rows) => h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(x => h('td', {}, x))))));
const numbers = (title, heads, rows) => h('button', { class: 'link more', tap: () => openSheet(title, table(heads, rows)) }, 'Show the numbers');
const signed = n => (n > 0 ? '+' : n < 0 ? '\u2212' : '') + comma(Math.abs(n));

const mainLifts = () => days().flatMap(d => dayLifts(d).filter(x => x.main));
const OVER = { last: ['Last set against its target', 'rep'], rir: ['Reps left against the target', 'rep'], sets: ['Sets against the goal', 'set'], good: ['Sets against the plan', 'set'], total: ['Total reps against the goal', 'rep'] };
function strength() {
  const big = mainLifts(), x = big.find(b => b.row === chosen) || big[0]; if (!x) return null;
  const { mode, weeks, last, body } = story(x.row), pts = weeks.filter(w => w.value != null), at = w => weeks[w - 1], top = pts.at(-1), first = pts[0];
  const unit = body ? 'reps' : each(x.name), what = mode !== 'load' ? `${unit} training max` : body ? 'reps in each set' : unit;
  const now = b => { const t = story(b.row), e = t.weeks.filter(w => w.value != null).at(-1); return e ? (t.body ? some(e.value, 'rep') : lb(b.name, e.value)) : 'Not logged'; };
  const choose = h('button', { class: 'choose', id: 'lift', 'aria-haspopup': 'dialog', tap: () => openSheet('Pick a lift', ...big.map(b => h('button', { class: 'opt', tap: () => { shut(); chosen = b.row; LS.set('chart', chosen); draw(); light(document.getElementById('strength')); } }, h('span', {}, b.name), h('span', {}, now(b))))) }, h('h2', {}, x.name), h('span', {}, 'Change lift'));
  if (!top) return h('section', { class: 'card' }, choose, h('p', { class: 'mute' }, at(1).max != null ? `Your training max is ${lb(x.name, at(1).max)}. The charts start with your first logged week.` : 'The charts start with your first logged week.'));
  const maxes = weeks.slice(0, last + 1).filter(w => w.max != null).map(w => [w.w, w.max]), overs = weeks.filter(w => w.over != null).map(w => [w.w, w.over]), shown = mode === 'load' ? pts.map(w => [w.w, w.value]) : maxes, head = shown.at(-1)[1], gain = Math.round(head) - Math.round(shown[0][1]), best = mode === 'est' ? pts.reduce((a, b) => b.value > a.value ? b : a) : null, calm3 = mode === 'est' ? smooth(pts.map(w => [w.w, w.value])) : [], avg = new Map(calm3), val = v => v != null ? comma(v) : '\u2013';
  const [title, one] = OVER[x.kind] || [];
  const line = mode === 'est' ? { title: `${x.name} estimated 1-rep max and training max by week`, marks: [{ color: YOU, area: true, pts: calm3 }, { color: PLAN, pts: maxes }, { color: YOU, only: true, pts: pts.map(w => [w.w, w.value]) }], read: w => [[YOU, val(at(w).value), 'est. 1-rep max', true], ...(avg.has(w) ? [[YOU, val(avg.get(w)), '3-week average']] : []), [PLAN, val(at(w).max), 'training max']] }
    : mode === 'max' ? { title: `${x.name} training max by week`, marks: [{ color: YOU, dots: true, area: true, pts: maxes }], read: w => [[null, val(at(w).max), `${unit} training max`]] }
      : { title: `${x.name} ${body ? 'reps' : 'weight'} by week`, marks: [{ color: YOU, dots: true, area: true, pts: pts.map(w => [w.w, w.value]) }], read: w => [[null, val(at(w).value), unit]] };
  const rows = weeks.filter(w => w.L.done).reverse(), extra = mode === 'load' ? [] : mode === 'max' ? ['Training max'] : ['Est. max', 'Training max'];
  return h('section', { class: 'card', id: 'strength' }, choose,
    h('p', { class: 'hero' }, h('b', { class: 'n' }, comma(head)), h('span', {}, what, shown.length > 1 ? h('br') : null, shown.length > 1 ? `${gain ? signed(gain) : 'No change'} since week ${shown[0][0]}` : null)),
    best && pts.length > 1 ? h('p', { class: 'mute' }, `Best estimated 1-rep max: ${lb(x.name, best.value)}, week ${best.w}.`) : null,
    h('h3', {}, mode === 'est' ? 'Strength' : mode === 'max' ? 'Training max' : body ? 'Reps' : 'Weight'), plot({ ...line, room: body ? 4 : 20, rest: top.w }),
    title && overs.length ? h('h3', {}, title) : null,
    title && overs.length ? plot({ title: `${x.name}: ${title.toLowerCase()} by week`, bar: true, signed: true, room: 3, marks: [{ color: YOU, pts: overs }], read: w => { const d = at(w).over; return [[null, d ? signed(d) : 'On target', d ? (Math.abs(d) === 1 ? one : one + 's') : ''], [null, tally(at(w).L), '']]; } }) : null,
    numbers(x.name, ['Week', 'Logged', ...extra], rows.map(w => [String(w.w), tally(w.L), ...(mode === 'est' ? [w.L.easy ? 'Deload' : val(w.value)] : []), ...(mode === 'load' ? [] : [val(w.max)])])));
}
function volume() {
  const v = volumes(), easy = Array.from({ length: plan().weeks }, (_, i) => i + 1).filter(deload); if (!v.length) return null;
  return h('section', { class: 'card' }, h('h2', {}, 'Weekly volume'), h('p', { class: 'mute' }, 'Total pounds lifted, all lifts.' + (easy.length > 1 ? ` Weeks ${easy.slice(0, -1).join(', ')} and ${easy.at(-1)} are deloads, so they drop.` : easy.length ? ` Week ${easy[0]} is a deload, so it drops.` : '')),
    plot({ title: 'Pounds lifted by week', bar: true, room: 3, marks: [{ color: YOU, pts: v }], read: w => [[null, comma(v.find(p => p[0] === w)[1]), 'lb lifted']] }),
    numbers('Weekly volume', ['Week', 'Pounds lifted'], v.slice().reverse().map(([w, n]) => [String(w), comma(n)])));
}
function records() {
  const best = mainLifts().map(x => [x, story(x.row).weeks.filter(w => w.value != null).reduce((a, b) => !a || b.value > a.value ? b : a, null)]).filter(r => r[1]);
  return best.length ? h('section', { class: 'card' }, h('h2', {}, 'Best sets'), h('ul', { class: 'lifts' }, best.map(([x, b]) => h('li', {}, h('span', {}, x.name), h('span', {}, `${tally(b.L)}, week ${b.w}`, b.w > 1 && b.w === story(x.row).last ? h('em', {}, 'New') : null))))) : null;
}
function progress() {
  const D = ledger(), all = days().length ? mainLifts().map(standing) : [], tile = (n, of, word) => h('div', {}, h('b', { class: 'n' }, String(n), of ? h('small', {}, of) : null), h('span', {}, word));
  return h('div', { class: 'scr roomy' }, h('div', { class: 'fill scroll prog', style: 'justify-content:flex-start' }, h('div', { class: 'col' }, h('h1', { class: 'wear' }, 'Progress'),
    conn?.demo ? h('p', { class: 'mute', style: 'margin-bottom:12px' }, 'Sample data. Connect your spreadsheet to see your own.') : null,
    days().length ? onTrack(D, all) : null,
    h('div', { class: 'tiles' }, tile(D.week, ` of ${days().length}`, 'this week'), tile(D.streak, '', D.streak === 1 ? 'full week in a row' : 'full weeks in a row'), tile(D.missed.size, '', 'missed before this week')),
    calendar(D)), h('div', { class: 'col' }, days().length ? [board(all), strength(), volume(), cardioCard(D), records()] : null)),
    h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'home'; dir = 'bak'; draw(); } }, 'Back')));
}

/* ---------- reminders ---------- */
/* This phone writes the messages, because it knows every template, your weights and your swaps. The sheet keeps them, checks at the time you set
   whether the workout is still open, and sends the right one. iPhone shows no pictures in a web app's notifications, so a tap opens the briefing. */
const all = names => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '';
/** Sets and reps in a few characters: 5 x 5, last set 10+ */
function scheme(L) {
  const n = Array.isArray(L.norm) ? L.norm.map(x => x ?? '?').join('/') : L.norm, sets = goalText(L);
  if (L.kind === 'total') return some(L.lo, 'set') + (L.target ? `, ${L.target} reps in all` : '');
  if (L.kind === 'each') return `${n} reps`;
  return (n == null ? `${sets} sets` : `${sets} \u00d7 ${n}`) + (L.kind === 'last' && L.target != null ? `, last set ${L.target}+` : L.kind === 'rir' && L.aim != null ? L.aim ? `, stop with ${L.aim} left` : ', last set all out' : '');
}
/** What is still to do in one workout, with the changes you already made to it, and about how long it takes. */
function brief(w, d) {
  const P = prepFor(w, d), list = agenda(w, d, P), items = list.filter(x => !x.state).map(x => { const o = P.own[x.key], L = x.L; return { ...x, main: o ? !!o.big : !!L.main, plan: o ? `${o.sets} \u00d7 ${o.reps}` : scheme(L), sets: o ? o.sets : likely(L), core: !o && CORE.test(x.name), warm: !o && L.tm && !L.easy }; });
  const time = items.reduce((t, x) => t + MOVE + x.sets * (SET + (x.core ? rests.main : x.main ? rests.aux : rests.acc)) + (x.core && x.warm ? 4 * (WARM + rests.warm) : 0), 0);
  return { items, whole: list.filter(x => x.state !== 'off').length, minutes: Math.max(5, Math.round(time / 300) * 5) };
}
/** The message for each training day, for the next time it comes around. */
function notes() {
  const T = train(), W = plan().weeks, fresh = !logNow().some(r => r[0].startsWith(tab() + ' '));
  return turns().filter(x => x.date).map(x => {
    const B = brief(x.w, x.d), top = B.items.filter(i => i.main), first = (top.length ? top : B.items).slice(0, 4), more = B.items.filter(i => !first.includes(i)); if (!B.items.length) return null;
    const long = `About ${B.minutes} min. Week ${x.w} of ${W}${deload(x.w) ? ', a deload: go easy' : ''}.`, cols = L => plan().cols(L.head, x.w)[L.kind === 'rir' ? 'sets' : L.kind];
    return {
      d: x.d, w: x.w, wd: T[x.d - 1], on: iso(fresh && x.why === 'missed' ? addDays(x.date, 7) : x.date), all: B.whole, // days before your very first workout were not missed
      title: `\ud83c\udfcb\ufe0f Day ${x.d}: ${list(first.map(i => i.name))}`, body: [...first.map(i => `${i.name}: ${i.say}, ${i.plan}`), more.length ? `Plus ${all(more.map(i => i.name))}` : '', long].filter(Boolean).join('\n'),
      late: `\u23f0 Day ${x.d} is still waiting`, short: `${all(B.items.map(i => i.name))}. About ${B.minutes} min.`, miss: `\u21a9\ufe0f ${WEEKDAY[T[x.d - 1]]}'s workout is still open`,
      lifts: B.items.filter(i => i.L).map(i => [i.key, cols(i.L), i.name])
    };
  }).filter(Boolean);
}
const canPush = () => 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator, granted = () => canPush() && Notification.permission === 'granted';
const fromKey = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
/** The address this phone gets its notifications at. Made again when it is gone, or when it belongs to another sheet. */
async function address() {
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('The app is not ready yet. Close it, open it again and retry.')), 8000))]), key = fromKey(pushKey);
  let sub = await reg.pushManager.getSubscription(); const was = sub?.options?.applicationServerKey;
  if (sub && was && String(new Uint8Array(was)) !== String(key)) { await sub.unsubscribe(); sub = null; }
  return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}
/** Leaves the newest messages with the sheet. With test, the sheet also sends one right away. */
let telling = false;
async function tell(test) {
  const sub = (await address()).toJSON(), times = [...trained().values()].flat(), body = { sub: { endpoint: sub.endpoint, keys: sub.keys }, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, app: location.origin + location.pathname.replace(/[^/]*$/, ''), tab: tab(), done: times.length ? iso(new Date(Math.max(...times))) : '', days: notes() }, told = JSON.stringify(body);
  if (!test && alerts?.told === told) return null;
  const { j } = await ask(conn, { push: { ...body, test } });
  alerts = j.push.on ? { told } : null; LS.set('push', alerts); return j.push;
}
/** After every answer from the sheet. Sends nothing while the messages are still the same. */
async function keepAlerts() {
  if (!alerts || telling || conn.demo || script < 3 || !pushKey || !days().length) return;
  if (!granted()) { if (canPush()) { alerts = null; LS.set('push', null); } return; } // switched off in the iPhone's settings
  telling = true; try { await tell(); } catch { /* the next check tries again */ } telling = false;
}
/** A reminder puts a red 1 on the app's icon. Opening the app takes it off. */
function plainIcon() { if (!conn?.demo) navigator.clearAppBadge?.().catch(() => {}); }

/* ---------- the reminders you got ---------- */
/* An iPhone forgets a notification once you tap it, and often opens the app without saying which one it was. So the sheet keeps every reminder it sent,
   and the app shows a new one on the home screen, however you got there. */
const notesNow = () => { const off = new Set(queue.filter(o => o.type === 'clear').flatMap(o => o.ids)); return inbox.filter(r => !off.has(r[0])).sort((a, b) => b[1] - a[1]); };
/** The ones from today that you did not look at. Training answers a reminder too. */
const newNotes = () => { const last = Math.max(0, ...logNow().map(r => r[1])); return notesNow().filter(r => r[1] > readTo && r[1] > last && iso(new Date(r[1])) === today()); };
const longOver = () => S?.phase === 'end' && Date.now() - (S.ended || 0) > 6 * 36e5;
function noteTime(t) {
  const d = new Date(t), at = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${iso(d) === today() ? 'Today' : iso(d) === iso(addDays(new Date(), -1)) ? 'Yesterday' : longDate(d)}, ${at}`;
}
function clearNotes(list) {
  if (list.length) save({ type: 'clear', name: 'the reminders you cleared', ids: list.map(r => r[0]) });
  tidy(); if (view === 'home') draw();
}
/** You saw them, so they also leave the iPhone's own list. */
async function tidy() {
  const top = Math.max(readTo, ...inbox.map(r => r[1])); if (top > readTo) { readTo = top; LS.set('readto', readTo); }
  plainIcon(); try { for (const n of await (await navigator.serviceWorker.ready).getNotifications()) n.close(); } catch { /* this browser keeps no list */ }
}
/** The names in "A, B and C". A name can hold a comma or an "and" itself, so the names of that day are tried first. */
function namesIn(text, known) {
  const out = []; let left = text.trim();
  while (left) { const n = known.find(k => left.startsWith(k) && /^($|, | and )/.test(left.slice(k.length))) || /^.+?(?=$|, | and )/.exec(left)[0]; out.push(n); left = left.slice(n.length).replace(/^(, | and )/, ''); }
  return out;
}
/** A reminder taken apart, so it can be shown as a plan instead of a text. While its workout is still open, the plan comes from your sheet as it is now.
    What this does not know stays in said, word for word. */
function readNote([id, at, title, text]) {
  const head = title.replace(/^[^\p{L}\p{N}]+/u, ''), d = +(/\bDay (\d)\b/.exec(head) || / off (\d)$/.exec(id) || /^Next is Day (\d)\b/.exec(text) || [])[1] || 0, N = { d, w: 0, of: 0, head: /^Day \d:/.test(head) ? `Day ${d}` : head, min: 0, easy: false, main: [], more: [], said: [], open: null, done: false };
  const now = d && weekOf(d) || 1, known = agenda(now, d, prepFor(now, d)).flatMap(x => [x.name, x.was]).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const line of text.split('\n')) {
    const l = line.replace(/ ?\bAbout (\d+) min\./, (_, m) => { N.min = +m; return ''; }).replace(/ ?\bWeek (\d+) of (\d+)(, a deload: go easy)?\./, (_, w, of, easy) => { N.w = +w; N.of = +of; N.easy = !!easy; return ''; }).trim(), m = /^(.+): ([^,]+), (.+)$/.exec(l);
    if (!l) continue;
    if (m) N.main.push({ name: m[1], say: m[2], plan: m[3] });
    else if (/^Plus /.test(l)) N.more.push(...namesIn(l.slice(5), known));
    else if (/ is still waiting$|^\d+ lifts? left on /.test(head)) { const [, names, after] = /^(.+?)\.?(?: (You are .+))?$/.exec(l); N.more.push(...namesIn(names, known)); if (after) N.said.push(after); }
    else N.said.push(l);
  }
  const x = turns().find(t => t.d === d && t.date && iso(t.date) <= iso(new Date(at)) && (!N.w || N.w === t.w)), B = x ? brief(x.w, d) : { items: [] };
  if (B.items.length) {
    const top = B.items.filter(i => i.main), first = (top.length ? top : B.items).slice(0, 4);
    Object.assign(N, { open: x, w: x.w, of: plan().weeks, easy: deload(x.w), min: B.minutes, main: first, more: B.items.filter(i => !first.includes(i)).map(i => i.name), left: B.items.length < B.whole });
  } else N.done = N.w > 0 && N.w <= plan().weeks && dayLifts(d).length > 0 && !brief(N.w, d).items.length;
  return N;
}
/** One lift of a reminder: a picture, the name, the sets, and the weight large enough to read from a step away. */
function noteLift({ name, say, plan }) {
  const [, n, unit] = /^([\d./?]+) (.+)$/.exec(say) || [], [sets, ...goal] = plan.split(', ');
  return h('li', {}, figure(name, 'mini') || h('div', { class: 'move mini none' }), h('div', {}, h('h3', {}, name), h('p', {}, sets, goal.length ? h('b', {}, goal.join(', ')) : null)), h('div', { class: n ? 'lb' : 'lb word' }, n ? [h('b', { class: n.length > 5 ? 'n long' : 'n' }, n), unit] : say));
}
/** The reminder you picked, or the newest, as a plan. The others wait below it. */
function openNotes(pick) {
  const list = notesNow(); if (!list.length) return closeSheet();
  const r = list.find(x => x[0] === pick) || list[0], N = readNote(r), rest = list.filter(x => x !== r), many = rest.length > 0, live = S && S.phase !== 'end', count = N.main.length + N.more.length, go = f => () => { shut(); f(); };
  const again = id => { openNotes(id); if (sheetEl.firstChild) sheetEl.firstChild.style.animation = 'none'; }, x = (q, id) => h('button', { class: 'swap', 'aria-label': `Clear ${q[2]}`, tap: () => { clearNotes([q]); again(id); } }, 'Clear');
  openSheet(N.head, h('div', { class: 'sent' }, icon('bell'), h('p', {}, noteTime(r[1]), many && h('small', {}, `${some(rest.length, 'other')} below`)), many && x(r)),
    (N.min > 0 || N.w > 0) && h('div', { class: 'facts' }, N.min > 0 && h('p', {}, h('b', { class: 'n' }, N.min), ' min'), count > 0 && h('p', {}, h('b', { class: 'n' }, count), ` ${count === 1 ? 'lift' : 'lifts'}${N.left ? ' left' : ''}`), N.w > 0 && h('p', {}, 'Week ', h('b', { class: 'n' }, N.w), ` of ${N.of}`)),
    N.done && h('p', { class: 'sign' }, 'This workout is done'), N.easy && h('p', { class: 'sign' }, 'Deload week: go easy'), N.said.map(t => h('p', { class: 'said' }, t)),
    N.main.length > 0 && h('ul', { class: 'memo-lifts' }, N.main.map(noteLift)), N.more.length > 0 && h('div', { class: 'also' }, N.main.length > 0 && h('p', {}, 'Then'), N.more.map(t => h('span', {}, t))),
    many && h('ul', { class: 'memo-older' }, rest.map(q => h('li', {}, h('button', { class: 'peek', tap: () => again(q[0]) }, h('b', {}, readNote(q).head), h('small', {}, noteTime(q[1]))), x(q, r[0])))),
    h('div', { class: 'memo-foot' }, h('button', { class: 'link', tap: () => { clearNotes(notesNow()); closeSheet(); } }, many ? 'Clear all' : 'Clear'),
      N.open && (!live ? h('button', { class: 'big', tap: go(() => start(N.open.w, N.d)) }, 'Start workout') : S.day === N.d && S.week === N.open.w ? h('button', { class: 'big', tap: go(() => { unlockAudio(); view = 'session'; draw(); }) }, 'Resume workout') : null)));
  sheetEl.firstChild.classList.add('memo'); if (/^Day \d$/.test(N.head)) sheetEl.firstChild.classList.add('memo-day');
  if (list[0][1] > readTo) { tidy(); if (view === 'home') draw(); }
}
/** A new reminder, on top of the home screen until you open or clear it. */
function noteCard() {
  const list = newNotes(); if (!list.length) return null;
  return h('div', { class: 'note' }, h('button', { class: 'peek', tap: () => openNotes() }, icon('bell'), h('span', {}, h('b', {}, list[0][2]), h('small', {}, noteTime(list[0][1]) + (list.length > 1 ? `, and ${list.length - 1} more` : '')))), h('button', { class: 'swap', 'aria-label': 'Clear reminder', tap: () => clearNotes(list) }, 'Clear'));
}
const noteButton = () => notesNow().length ? h('button', { class: 'swap bell', id: 'bell', tap: () => openNotes() }, icon('bell'), 'Reminders') : null;
let tapped = 0;
/** You tapped a notification, and its message is here now. */
function showTapped() {
  if (!tapped || Date.now() - tapped > 3e4) { tapped = 0; return; }
  if (!sheetEl.hidden || view !== 'today' && view !== 'home' || !notesNow().some(r => r[1] > readTo)) return;
  tapped = 0; openNotes();
}
let said = '';
async function alertsOn() {
  said = '';
  try {
    if (await Notification.requestPermission() !== 'granted') { said = Notification.permission === 'denied' ? '' : 'Notifications were not allowed, so reminders are off.'; return draw(); }
    said = 'Turning on'; telling = true; draw(); const x = due(), n = x && notes().find(n => n.d === x.d);
    alerts = { told: '' }; const got = await tell({ title: '\ud83d\udd14 Reminders are on', body: n ? `Next is Day ${n.d}${x.date ? ' on ' + dayName(x.date) : ''}.\n${n.body}` : 'You will hear from your next workout.' });
    said = got.sent ? 'A test is on its way to this phone.' : got.message || 'The test could not be sent.';
    if (!queue.some(o => o.type === 'remind')) save(remindOp());
  } catch (e) { if (!alerts?.told) alerts = null; said = e.message && e.name !== 'AbortError' && e.name !== 'TypeError' ? e.message : e.code === 'key' ? 'The key does not match.' : 'No connection. Try again when you have signal.'; }
  telling = false; LS.set('push', alerts); if (view === 'settings') draw();
}
async function alertsOff() {
  alerts = null; LS.set('push', null); said = ''; plainIcon(); draw();
  try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (sub) { const off = sub.endpoint; await sub.unsubscribe(); await ask(conn, { push: { off } }); } } catch { /* the push service tells the sheet that this phone is gone */ }
}
const hour = t => t === 'off' ? 'Off' : new Date('2000-01-01T' + t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
/** The part of Settings about reminders. */
function reminders() {
  const say = t => h('p', { class: 'mute', role: 'status', style: 'margin:0 0 14px' }, t), put = (k, v) => { remindAt = { ...remindAt, [k]: v }; LS.set('remind', remindAt); save(remindOp()); draw(); };
  const when = (k, label, about) => h('button', { class: 'opt', tap: () => {
    const t = h('input', { type: 'time', id: 'time', 'aria-label': label, value: remindAt[k] === 'off' ? { am: '07:00', pm: '20:30' }[k] : remindAt[k] });
    openSheet(label, h('p', { class: 'mute', style: 'margin-bottom:12px' }, about), t, h('button', { class: 'big', style: 'margin-top:16px', tap: () => { if (/^\d\d:\d\d/.test(t.value)) { shut(); put(k, t.value.slice(0, 5)); } } }, 'Set'), remindAt[k] !== 'off' && h('button', { class: 'link', tap: () => { shut(); put(k, 'off'); } }, 'Turn this one off'));
  } }, h('span', {}, label), h('span', {}, hour(remindAt[k])));
  const kids = !canPush() ? [say(navigator.standalone === false ? 'Add the app to your Home Screen to get reminders.' : 'This browser cannot show reminders.')]
    : script < 3 || !pushKey ? [say('Reminders need the new script in your spreadsheet. Paste it in, run setup, and deploy a new version.')]
    : Notification.permission === 'denied' ? [say(`Notifications are off for ${NAME}. Turn them on in your iPhone's Settings, under Notifications.`)]
    : !alerts || said === 'Turning on' ? [h('button', { class: 'opt', disabled: telling, tap: alertsOn }, h('span', {}, 'Turn on reminders', h('small', {}, 'Your workout in the morning, and a nudge if it is not done')), h('span', {}, telling ? 'One moment' : 'Off')), said && said !== 'Turning on' && say(said)]
    : [when('am', 'Workout today', 'On training days: what you will lift, with weights, sets and reps. Not sent when it is already done.'), when('pm', 'Not done yet', 'On training days, only when lifts are still open.'),
      h('button', { class: 'opt', role: 'switch', 'aria-checked': String(remindAt.off === 'on'), tap: () => put('off', remindAt.off === 'on' ? 'off' : 'on') }, h('span', {}, 'Make-up on a day off', h('small', {}, 'Once, for a workout you missed this week')), h('span', {}, remindAt.off === 'on' ? 'On' : 'Off')),
      script >= 6 && h('button', { class: 'opt', role: 'switch', id: 'restcall', 'aria-checked': String(remindAt.rest !== 'off'), tap: () => put('rest', remindAt.rest === 'off' ? 'on' : 'off') }, h('span', {}, 'Rest is over', h('small', {}, 'When the app is not on your screen')), h('span', {}, remindAt.rest === 'off' ? 'Off' : 'On')),
      h('button', { class: 'opt', tap: alertsOn }, h('span', {}, 'Send a test')), h('button', { class: 'opt', tap: alertsOff }, h('span', {}, 'Turn off reminders')), said && say(said)];
  return [h('h2', { style: 'font-size:28px;margin-bottom:8px' }, 'Reminders'), ...kids, h('div', { style: 'height:18px' })];
}
/** What a reminder opens: the workout at a glance, with every exercise moving. */
function briefing() {
  const up = S && S.phase !== 'end' || !days().length ? null : upNow(); if (!up) { view = 'home'; return home(); }
  const { w, d } = up, B = brief(w, d), P = prepFor(w, d); if (!B.items.length) { view = 'home'; return home(); }
  return h('div', { class: 'scr roomy glance' }, h('div', { class: 'fill scroll', style: 'justify-content:flex-start' },
      h('p', { class: 'mute', style: 'font-weight:600;margin-top:10px' }, `Week ${w} of ${plan().weeks}${deload(w) ? ', deload' : ''}`), h('h1', { class: 'wear brief' }, `Day ${d}`), h('p', { class: 'mute', style: 'font-weight:600' }, `${whenText(up)}. ${some(B.items.length, 'lift')}, about ${B.minutes} min`),
      h('ul', { class: 'cards' }, B.items.map(x => {
        const was = w > 1 && x.L && !P.own[x.key] ? lift(x.key, w - 1) : null;
        return h('li', { class: [x.main ? 'main' : '', String(x.key) === flash ? 'fresh' : ''].join(' ').trim() }, figure(x.name, 'mini') || h('div', { class: 'move mini none' }), h('div', {}, h('h2', {}, x.name), h('p', {}, h('b', { class: 'n' }, x.say), ' ', h('span', {}, x.plan)), x.was ? h('p', { class: 'mute' }, `Instead of ${x.was}`) : was?.done ? h('p', { class: 'mute' }, `Last week: ${tally(was)}`) : null), swapButton(x, w, d));
      }))), warning(),
    h('button', { class: 'big', tap: () => start(w, d) }, 'Start workout'),
    h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'home'; dir = 'bak'; draw(); } }, 'Home')));
}
/** A tapped reminder opens the app at ...?go=4, the training day it was about. */
function opened(url) {
  const q = new URL(url, location.href).searchParams, d = +(q.get('go') || 0); if (!d && !q.has('note')) return false;
  if (S && S.phase !== 'end') return true; // a workout in progress comes first
  if (q.has('note')) tapped = Date.now();
  if (!d) { view = 'home'; return true; }
  if (turns().some(x => x.d === d)) want = { d, on: today() };
  view = 'today'; return true;
}

/* ---------- Strava ---------- */
/* The sheet does the sending, also while this phone is in your pocket. Here you connect it once, and see what went out. */
let garminTry = null, stravaSaid = '', atStrava = false; // garminTry: whether Garmin's files can be read, asked once before the last step
function gotStrava(x) {
  strava = x || null; LS.set('strava', strava);
  if (atStrava && strava && strava.step !== 'off' && !strava.message) { atStrava = false; if (!sheetEl.hidden) shut(); } // you allowed it
}
/** Asks the sheet something about Strava. Returns its answer, or null after saying what went wrong. */
async function askStrava(x, say) {
  const to = conn;
  try { const { j } = await ask(to, { strava: x }); if (conn?.url !== to.url) return null; gotStrava(j.strava); return j; }
  catch (e) { say(e.code === 'error' ? e.message : e.code === 'key' ? 'The key does not match.' : 'No connection. Try again when you have signal.'); return null; }
}
const outside = (href, ...kids) => h('a', { href, target: '_blank', rel: 'noopener' }, ...kids);
/** First your own Strava app, then Strava's own page where you allow it. */
function stravaKeys() {
  const id = h('input', { id: 'sid', inputmode: 'numeric', autocomplete: 'off', autocapitalize: 'off', spellcheck: false }), secret = h('input', { id: 'ssecret', type: 'password', autocomplete: 'off' }), err = h('p', { class: 'err', role: 'alert' });
  const next = h('button', { class: 'big', tap: async () => {
    err.textContent = ''; next.disabled = true; next.textContent = 'One moment';
    const j = await askStrava({ id: id.value.trim(), secret: secret.value.trim(), url: conn.url }, t => { err.textContent = t; });
    if (j?.go) return stravaAllow(j.go); next.disabled = false; next.textContent = 'Next';
  } }, 'Next');
  openSheet('Connect Strava', h('ol', { class: 'steps' }, h('li', {}, 'Open ', outside('https://www.strava.com/settings/api', 'strava.com/settings/api'), ' and sign in.'), h('li', {}, 'Create an app. Pick any name and website. For Authorization Callback Domain, enter ', h('b', {}, 'script.google.com')), h('li', {}, 'Copy its Client ID and Client Secret here. They are kept in your spreadsheet\u2019s script, not on this phone.')),
    h('label', { for: 'sid' }, 'Client ID'), id, h('label', { for: 'ssecret' }, 'Client Secret'), secret, err, next);
}
function stravaAllow(go) {
  atStrava = true; const err = h('p', { class: 'err', role: 'status' });
  openSheet('Allow it on Strava', h('p', {}, 'Strava opens and asks whether Ironhive may upload for you. Leave every box ticked, then come back here.'), h('a', { class: 'big', href: go, target: '_blank', rel: 'noopener' }, 'Open Strava'), err,
    h('button', { class: 'link', style: 'width:100%', tap: async () => { err.textContent = 'Looking'; const j = await askStrava({ look: true }, t => { err.textContent = t; }); if (j && atStrava) err.textContent = 'Strava has not said yes yet.'; else if (j) draw(); } }, 'I allowed it'));
}
async function stravaAgain() { stravaSaid = 'One moment'; draw(); const j = await askStrava({ again: true, url: conn.url }, t => { stravaSaid = t; }); if (j?.go) { stravaSaid = ''; stravaAllow(j.go); } else if (view === 'settings') draw(); }
async function stravaTry() { garminTry = { busy: true }; const j = await askStrava({ check: true }, t => { garminTry = { ok: false, message: t }; }); if (j) garminTry = j.garmin; if (view === 'settings' && sheetEl.hidden) draw(); }
async function stravaDo(x) { stravaSaid = 'One moment'; draw(); if (await askStrava(x, t => { stravaSaid = t; })) stravaSaid = ''; if (view === 'settings') draw(); }
/** The part of Settings about Strava. */
function stravaPart() {
  if (script < 7 || !strava) return null;
  const say = t => t && h('p', { class: 'mute', role: 'status', style: 'margin:8px 0 0' }, t), { step, name, message, last } = strava, stop = h('button', { class: 'opt', tap: () => really('Stop sending to Strava?', 'New workouts stay in your spreadsheet only. What is on Strava already stays there. Garmin does not send anything either until you turn its sharing back on.', 'Stop sending', () => { garminTry = null; stravaDo({ off: true }); }, 'Keep sending') }, h('span', {}, 'Stop sending to Strava'));
  if (step === 'ready' && !garminTry) stravaTry();
  const kids = step === 'off' ? [h('button', { class: 'opt', id: 'strava', tap: stravaKeys }, h('span', {}, 'Send workouts to Strava', h('small', {}, 'Lifts with every set and your heart rate, and the rest of your Garmin')), h('span', {}, 'Off'))]
    : step === 'ready' ? [h('p', {}, `Connected${name ? ' as ' + name : ''}. Nothing is sent yet.`), garminTry.busy ? say('Checking your Garmin') : garminTry.ok || garminTry.off ? null : say(garminTry.message),
      garminTry.ok ? [say(garminTry.message), h('p', { style: 'margin-top:8px' }, h('b', {}, 'Last step: '), 'in Garmin Connect, find Strava under your connected apps and turn off Activities. Otherwise every workout shows up twice.'), h('button', { class: 'opt', id: 'strava', tap: () => stravaDo({ start: true }) }, h('span', {}, 'I turned it off, start sending'))]
        : garminTry.off ? [say('No Garmin is connected to your spreadsheet, so only your lifts are sent.'), h('button', { class: 'opt', id: 'strava', tap: () => stravaDo({ start: true }) }, h('span', {}, 'Start sending'))]
        : garminTry.busy ? null : h('button', { class: 'opt', tap: () => { stravaTry(); draw(); } }, h('span', {}, 'Check again')), h('button', { class: 'opt', tap: () => { garminTry = null; stravaDo({ off: true }); } }, h('span', {}, 'Disconnect Strava'))]
    : [message ? h('p', { class: 'err', role: 'status', style: 'margin:0' }, message) : null, message && /connect again/.test(message) ? h('button', { class: 'opt', id: 'strava', tap: stravaAgain }, h('span', {}, 'Connect again')) : null,
      last.length ? last.slice(0, 3).map(([at, what, status, link]) => { const kids = [h('span', {}, what, h('small', {}, `${noteTime(at)}. ${/^Sending/.test(status) ? 'On its way' : status}`)), link && h('span', {}, 'View')]; return link ? h('a', { class: 'opt', href: link, target: '_blank', rel: 'noopener' }, ...kids) : h('div', { class: 'opt' }, ...kids); }) : message ? null : h('p', { class: 'mute' }, 'On. Your next workout goes to Strava within half an hour after your watch has synced.'), stop];
  return [h('h2', { style: 'font-size:28px;margin-bottom:8px' }, 'Strava'), ...kids.flat(2), say(stravaSaid), h('div', { style: 'height:18px' })];
}

/* ---------- updates ---------- */
/* The phone keeps its own copy of the app (sw.js). It looks for a newer one each time the app opens, but what is on screen stays the old one until the next time.
   This looks right away, waits until the new copy is complete and starts the app again with it. A workout is kept, as it is when you close the app. */
let news = '', stage = 'idle', settled = 0, renewing = false;
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
const renewState = () => [{ look: 'busy', get: 'busy', new: 'ok' }[stage] || stage, { idle: 'Check for updates', look: 'Checking', get: 'Updating', ok: 'Up to date', new: 'Updated' }[stage]];
/** What the update button says, and a line under it when something is in the way. */
function tellNews(s, text = '') {
  stage = s; news = text; clearTimeout(settled); if (s === 'ok' || s === 'new') settled = setTimeout(() => tellNews('idle'), 4000);
  paintAct('renew', renewState()); const e = document.getElementById('news'); if (e) e.textContent = text;
}
/** Waits until the newest copy is on the phone and in use. */
async function fetchNew() {
  const sw = navigator.serviceWorker, end = Date.now() + 9e4; if (!sw) return;
  const reg = await sw.getRegistration() || await sw.register('sw.js'); await reg.update();
  const next = reg.installing || reg.waiting; // neither: it came in earlier, and only this screen is still the old one
  while (next && next.state !== 'activated' && Date.now() < end) { if (next.state === 'redundant') throw new Error('broken off'); await new Promise(r => setTimeout(r, 250)); }
}
async function renew() {
  if (renewing) return;
  renewing = true; tellNews('look'); let newest;
  try {
    // Half a second at least, so you see that it looked.
    const [page] = await Promise.all([within(fetch('sw.js', { cache: 'no-store' }).then(r => r.text()), 2e4), new Promise(r => setTimeout(r, 500))]);
    newest = /VERSION = 'lift-([^']+)'/.exec(page)?.[1];
    if (newest > RELEASED) {
      tellNews('get'); await within(fetchNew(), 9e4);
      if (view === 'settings') { LS.set('renewed', RELEASED); return location.reload(); }
      tellNews('idle'); // you went on with something else: it is there the next time the app opens
    } else if (newest) tellNews('ok'); else tellNews('idle', 'Could not check. Try again later.');
  } catch { tellNews('idle', newest ? 'The new version did not come through. Try again.' : 'No connection. Try again when you have signal.'); }
  renewing = false;
}

/* ---------- settings and first connection ---------- */
function connect() {
  const first = !conn, demo = conn?.demo, u = h('input', { id: 'u', type: 'url', value: conn?.url || '', placeholder: 'https://script.google.com/macros/s/.../exec', autocomplete: 'off', autocapitalize: 'off', spellcheck: false }), k = h('input', { id: 'k', type: 'password', value: conn?.key || '', autocomplete: 'off' }), err = h('p', { class: 'err', role: 'alert', style: 'font-size:17px;margin-top:12px' });
  const R = [['main', 'Squat, bench, deadlift, OHP'], ['aux', 'Other big lifts'], ['acc', 'Accessories'], ['warm', 'Warm-ups']].map(([id, label]) => { const val = h('span', {}, clock(rests[id])); return h('button', { class: 'opt', tap: () => adjust(label + ', seconds', rests[id], 15, v => { rests[id] = Math.max(15, v); LS.set('rests', rests); val.textContent = clock(rests[id]); save(restsOp()); }) }, h('span', {}, label), val); });
  const mine = tabs.find(t => t.name === conn?.tab), using = tabs.length > 1 ? h('button', { class: 'opt', style: 'margin-bottom:14px', tap: () => busy() || openSheet('Which plan?', ...tabList()) }, h('span', {}, 'Training plan'), h('span', {}, mine ? tabName(mine) : 'Pick one'))
    : conn && !demo && grid.length && !tabs.length ? h('p', { class: 'mute', style: 'margin-bottom:14px' }, 'Your spreadsheet still runs an older Ironhive script. Paste in the new one to use other templates.') : null;
  const behind = conn && !demo && tabs.length && script < 6 ? h('p', { class: 'mute', style: 'margin-bottom:14px' }, script < 4 ? 'Paste the new script into your spreadsheet, so every set is saved there as you do it.' : script < 5 ? 'Paste the new script into your spreadsheet, so you can read and clear your reminders here.' : 'Paste the new script into your spreadsheet, so your phone tells you when a rest is over.') : null;
  const [state, words] = syncState(), syncs = h('div', { class: 'acts' },
    demo ? null : [act('pull', 'sync', pullState(), pull), h('p', { class: 'mute', id: 'sync', 'data-state': state }, words), warning()],
    act('renew', 'get', renewState(), renew), version(), h('p', { id: 'news', role: 'status' }, news));
  let sure = false, save1;
  return h('div', { class: 'scr' + (first ? '' : ' split') }, h('div', { class: 'fill scroll' + (first ? '' : ' both'), style: 'justify-content:flex-start' }, h('div', { class: 'lead' }, h('h1', { class: 'wear', style: first ? 'margin:18px 0 10px;font-size:clamp(64px,21vw,92px);flex:none' : 'font-size:56px;margin:10px 0;flex:none' }, first ? NAME : 'Settings'), first ? null : syncs, first ? h('p', { class: 'mute' }, 'Guided lifting that runs on your own copy of any Stronger By Science spreadsheet. Connect once on this phone, or try the demo first.') : demo ? h('p', { class: 'mute' }, 'You are in the demo. Connect a spreadsheet to use your own plan.') : null,
    // iPhone keeps Safari's storage and the Home Screen app's storage apart, so connecting in Safari does not carry over.
    first && navigator.standalone === false ? h('p', { class: 'mute', style: 'margin-top:12px' }, 'You are in the browser. Tap Share, then Add to Home Screen, and connect in that app instead. It will remember you. A connection made here does not carry over.') : null,
    h('label', { for: 'u' }, 'Web app URL'), u, h('label', { for: 'k' }, 'Key'), k, err, first ? version() : null), first ? null : h('div', { class: 'aside', style: 'margin-top:14px' }, behind, using, demo ? null : reminders(), demo ? null : stravaPart(), announcer(), soundSwitch(), h('h2', { style: 'font-size:28px;margin-bottom:8px' }, 'Rest times'), R, garmin && h('p', { class: 'mute by', style: 'margin-bottom:0' }, garminText()), h('p', { class: 'mute by' }, 'Exercise drawings: Workout Guide by Bryl Lim, based on Everkinetic, CC BY-SA 4.0.'))),
    save1 = h('button', { class: 'big', tap: () => {
      const url = u.value.trim(), key = k.value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) { err.textContent = 'The URL should start with https://script.google.com/macros/s/ and end in /exec.'; return; }
      if (key.length < 20) { err.textContent = 'Paste the whole key from the Execution log.'; return; }
      const other = !!conn && (demo || url !== conn.url), next = other || !conn?.tab ? { url, key } : { url, key, tab: conn.tab };
      const lost = other && !demo ? [queue.length && `${some(queue.length, 'entry has', 'entries have')} not reached your current spreadsheet yet`, S && S.phase !== 'end' && 'you are in the middle of a workout'].filter(Boolean).join(', and ') : '';
      if (lost && !sure) return really('Switch spreadsheets?', `${lost[0].toUpperCase() + lost.slice(1)}. That will be lost.`, 'Switch', () => { sure = true; save1.click(); }, 'Stay here');
      if (!LS.set('conn', next)) { err.textContent = 'This phone would not save the connection, so you would have to enter it every time. Turn off Private Browsing, or allow cookies for this site, then try again.'; return; }
      if (other) { grid = []; tabs = []; cardio = []; log = []; queue = []; refused = []; S = null; past = []; want = null; chosen = null; month = 0; garmin = null; strava = null; garminTry = null; script = 0; prep = null; checked = 0; heard = ''; alerts = null; pushKey = ''; shared = ''; inbox = []; readTo = 0; ['grid', 'tabs', 'cardio', 'log', 'queue', 'session', 'chart', 'garmin', 'strava', 'script', 'prep', 'checked', 'push', 'pushkey', 'undo', 'shared', 'inbox', 'readto'].forEach(k => localStorage.removeItem('lift.' + k)); }
      conn = next; problem = ''; view = 'home'; draw(); sync();
    } }, first || demo ? 'Connect' : 'Save'), first ? h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { conn = { demo: true }; LS.set('conn', conn); view = 'home'; sync(); } }, 'Try the demo')) : h('div', { class: 'foot' }, h('button', { class: 'link', tap: () => { view = 'home'; dir = 'bak'; draw(); } }, 'Back'), navigator.share && h('button', { class: 'link', tap: () => navigator.share({ title: NAME, url: location.href.split('#')[0] }).catch(() => {}) }, 'Share app')));
}

/* ---------- boot ---------- */
document.addEventListener('visibilitychange', awake);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') restAway(); });
addEventListener('pagehide', restAway);
for (const e of ['pageshow', 'focus', 'online']) addEventListener(e, awake);
for (const e of ['pageshow', 'focus', 'resize']) addEventListener(e, rollAll);
document.addEventListener('visibilitychange', rollAll);
addEventListener('offline', () => { if (conn && !conn.demo) { problem ||= 'offline'; tried = Date.now(); paintSync(); } });
addEventListener('pointerdown', () => { if (S && audio?.state !== 'running') unlockAudio(); }); // after the app was closed, sound needs a touch before it works again
setInterval(beat, 5000); setInterval(paintEnd, 1000);
if (longOver()) { S = null; past = []; LS.set('session', null); LS.set('undo', past); }
if (S) view = S.phase === 'end' ? 'done' : 'session';
const renewed = LS.get('renewed', '');
if (renewed) { localStorage.removeItem('lift.renewed'); if (conn) { view = 'settings'; if (renewed !== RELEASED) tellNews('new'); else news = 'The new version is not ready yet. Try again in a few minutes.'; } }
if (location.search) { opened(location.href); history.replaceState(null, '', location.pathname); }
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.go && opened(e.data.go)) { draw(); sync(); } });
if (caller.on) loadVoice();
plainIcon(); draw(); loadMoves(); sync(); restBack();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
navigator.storage?.persist?.().catch(() => {});
