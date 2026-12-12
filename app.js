'use strict';

// ---------------------------------------------------------------------------
// Data model (full description and examples: docs/data-model.md)
//
// Workout   { id, name, items: Item[] }
//           (every run starts with a fixed PREP_SEC "Get ready"; it's not part of the plan)
// Item      = Step | Intervals
// Step      = Work | Rest
// Work      { id, type: 'work', name, dur, reps?, toFailure?, weight?, unit? }
//             with reps (or toFailure: as many reps as possible, no fixed count)
//             it's done when the user taps Done; its dur is then only the
//             expected time, used to estimate the workout length.
//             With weight (up to 2 decimals, e.g. 7.5) and unit ('kg' | 'lb') it's a
//             "weighted work" step: same fields, its own icon and a weight
//             pill in the editor. Inside Intervals every round uses that weight.
// Rest      { id, type: 'rest', dur }
// Intervals { id, type: 'intervals', name, rounds, restBetween, steps: Step[] }
//             repeats its steps for N rounds, resting restBetween sec between them
// LogEntry  { id, type, name, startedAt, endedAt, createdAt, editedAt?, ...fields of its type }
//   type 'timer'    + workoutId, status, planned, dur, segs: LogSeg[]
//                     what actually happened in one run of the timer (see logEntry)
//   type 'workout'  + workoutId?, dur, sets: LogSet[]   entered by hand (no rests)
//   type 'run'      + dur, distance?, distUnit?          entered by hand
//   type 'surf'     + dur                                entered by hand
//             Times in ms. A hand-entered dur may be null: not known.
//             The types entered by hand are listed in MANUAL_TYPES.
//
// Plan durations are in seconds; everything in the log is in milliseconds.
// Every item and step has a stable id; log segments point back to it (stepId).
// ---------------------------------------------------------------------------

const uid = () => Math.random().toString(36).slice(2, 10);
const work = (name, dur) => ({ id: uid(), type: 'work', name, dur });
const rest = (dur) => ({ id: uid(), type: 'rest', dur }); // rests have no name: they're always "Rest"
const intervals = (name, rounds, restBetween, steps) =>
  ({ id: uid(), type: 'intervals', name, rounds, restBetween, steps });

const isStep = (it) => it.type === 'work' || it.type === 'rest';
/** A rep-based work step (or run segment): a fixed count, or to failure. */
const isReps = (s) => s.type === 'work' && (s.reps > 0 || s.toFailure === true);
const repsText = (n) => `${n} rep${n === 1 ? '' : 's'}`;
/** "15 reps", or "to failure". */
const repsAmount = (s) => (s.toFailure ? 'to failure' : repsText(s.reps));

const MAX_WEIGHT = 500;
const UNITS = ['kg', 'lb'];
/** A weighted work step (or a segment / log segment of one). */
const isWeighted = (s) => s.type === 'work' && s.weight !== undefined;
/** A weight that has been set: weighted steps start at 0, "not set yet". */
const hasWeight = (s) => isWeighted(s) && s.weight > 0;
/** "60 kg", or '' without a weight. */
const weightText = (s) => (hasWeight(s) ? `${s.weight} ${s.unit}` : '');
/** A step's weight fields, to copy onto a segment or a log segment. */
const weightOf = (s) => (hasWeight(s) ? { weight: s.weight, unit: s.unit } : {});
/** What kind of step it is in the editor: 'work', 'weighted' or 'rest'. */
const kindOf = (s) => (s.type === 'rest' ? 'rest' : isWeighted(s) ? 'weighted' : 'work');
const KIND_NAMES = { work: 'Work', weighted: 'Weighted work', rest: 'Rest' };

/** Names that say nothing beyond what the background colour already shows. */
const isGenericName = (n) => !n || /^(work|rest|block \d+|interval \d+)$/i.test(n.trim());

const PREP_SEC = 5;
const DEFAULT_REPS = 10;
const MAX_REPS = 200;
const FAILURE = 'failure'; // first value of the reps wheel: no fixed count

/**
 * Log entry types entered by hand (every type but 'timer'), in the order the
 * Log tab's + menu offers them. To add one: an entry here, its fields in
 * validLogEntry() and saveDraft(), and docs/data-model.md.
 *   label     shown in the + menu and as the name field's placeholder
 *   name      what a new one is called (editable)
 *   sets      it has sets (`sets: LogSet[]`)
 *   distance  it has a distance (`distance` + `distUnit`)
 */
const MANUAL_TYPES = {
  workout: { label: 'Workout', name: '', sets: true },
  run: { label: 'Run', name: 'Run', distance: true },
  surf: { label: 'Surf', name: 'Surf' },
};
const DIST_UNITS = ['km', 'mi'];

function seedWorkouts() {
  return [
    {
      id: uid(), name: 'Intervals',
      items: [intervals('Short', 5, 15, [work('', 30)]), rest(60), intervals('Long', 3, 30, [work('', 120)])],
    },
    {
      id: uid(), name: 'Tabata',
      items: [intervals('Tabata', 8, 10, [work('', 20)])],
    },
    {
      id: uid(), name: 'Circuit',
      items: [
        work('Jumping jacks', 120),
        rest(30),
        intervals('Circuit', 3, 60, [work('Squats', 40), rest(20), work('Push-ups', 40), rest(20), work('Plank', 40)]),
      ],
    },
  ];
}

function newWorkout() {
  return { id: uid(), name: 'New workout', items: [intervals('Interval 1', 5, 15, [work('', 0)])] };
}

/** "Interval N" with the first N that is not taken yet. */
function nextIntervalName(items) {
  const used = new Set(items.map((i) => (i.name || '').trim().toLowerCase()));
  let n = items.filter((i) => i.type === 'intervals' && i.name.trim()).length + 1;
  while (used.has(`interval ${n}`)) n++;
  return `Interval ${n}`;
}

// ---------------------------------------------------------------------------
// Storage (localStorage)
//
// Three keys, so editing a workout doesn't rewrite the whole history:
//   workout-timer.version   schema version of the two below (a number)
//   workout-timer.workouts  Workout[]
//   workout-timer.log       LogEntry[]
// On load, MIGRATIONS bring older data up to SCHEMA_VERSION.
// ---------------------------------------------------------------------------

const SCHEMA_VERSION = 2;
const KEYS = {
  version: 'workout-timer.version',
  workouts: 'workout-timer.workouts',
  log: 'workout-timer.log',
};

/**
 * MIGRATIONS[n] upgrades { workouts, log } from version n to n + 1, in place
 * (it may replace either list). Used both on load and on import of an older
 * file, so a file from version 1 runs 1 → 2 → … → SCHEMA_VERSION.
 * To change the stored shape: bump SCHEMA_VERSION, add the step here, and log
 * it in docs/decisions.md. Never edit a step that has shipped.
 */
const MIGRATIONS = {
  // 1 → 2: entries have a type (all earlier ones were runs of the timer) and
  // say when they were saved (for these, when the run ended)
  1: (data) => {
    data.log = data.log.map((e) => ({ id: e.id, type: 'timer', ...e, createdAt: e.endedAt })); // type right after id
  },
};

/**
 * Data saved before versioning (one 'workout-timer-v2' object). Workouts are
 * kept, brought to version 1 (rests lose name/reps, Intervals rest →
 * restBetween; workouts in even older formats are dropped). The history is
 * dropped: its entries can't be rebuilt in the new shape.
 */
const LEGACY_KEYS = ['workout-timer-v2', 'workout-timer-plan-v1', 'workout-timer-ui'];

function fromUnversioned() {
  let workouts = null;
  try {
    const old = JSON.parse(localStorage.getItem('workout-timer-v2'));
    if (old && Array.isArray(old.workouts)) {
      workouts = old.workouts.filter((w) => Array.isArray(w.items));
      const toStep = (st) => (st.type === 'rest' ? { id: st.id, type: 'rest', dur: st.dur } : st);
      for (const w of workouts) {
        w.items = w.items.filter((it) => it.type === 'work' || it.type === 'rest' || Array.isArray(it.steps)).map((it) => {
          if (it.type !== 'intervals' && it.type !== 'circuit') return toStep(it);
          const { rest: oldRest = 0, ...others } = it;
          return { ...others, type: 'intervals', restBetween: it.restBetween ?? oldRest, steps: it.steps.map(toStep) };
        });
      }
    }
  } catch (_) { /* unreadable: start fresh */ }
  return { workouts: workouts || seedWorkouts(), log: [] };
}

function readKey(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
}

function writeKey(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* ignore: full or blocked */ }
}

function loadStore() {
  const version = readKey(KEYS.version);
  if (typeof version !== 'number') {
    const data = fromUnversioned();
    writeKey(KEYS.workouts, data.workouts);
    writeKey(KEYS.log, data.log);
    writeKey(KEYS.version, SCHEMA_VERSION);
    try { LEGACY_KEYS.forEach((k) => localStorage.removeItem(k)); } catch (_) { /* ignore */ }
    return data;
  }
  const data = {
    workouts: Array.isArray(readKey(KEYS.workouts)) ? readKey(KEYS.workouts) : [],
    log: Array.isArray(readKey(KEYS.log)) ? readKey(KEYS.log) : [],
  };
  if (version < SCHEMA_VERSION) {
    for (let v = version; v < SCHEMA_VERSION; v++) MIGRATIONS[v](data);
    writeKey(KEYS.workouts, data.workouts);
    writeKey(KEYS.log, data.log);
    writeKey(KEYS.version, SCHEMA_VERSION);
  }
  return data;
}

const store = loadStore();

/** Save the workouts (cheap: the log is stored separately). */
function save() { writeKey(KEYS.workouts, store.workouts); }
function saveLog() { writeKey(KEYS.log, store.log); }

const findWorkout = (id) => store.workouts.find((w) => w.id === id);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function fmt(totalSec) {
  totalSec = Math.max(0, Math.round(totalSec));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = String(totalSec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const clone = (tplId) => $(tplId).content.firstElementChild.cloneNode(true);

/** First meaningful name, else the plain kind ("Work" / "Rest"). */
function labelOf(kind, ...names) {
  for (const n of names) if (!isGenericName(n)) return n.trim();
  return kind === 'rest' ? 'Rest' : 'Work';
}

function stepSegs(s, parentName) {
  if (!(s.dur > 0) && !isReps(s)) return [];
  const seg = { type: s.type, label: s.type === 'rest' ? 'Rest' : labelOf('work', s.name, parentName), dur: s.dur, stepId: s.id };
  if (s.toFailure) seg.toFailure = true;
  else if (isReps(s)) seg.reps = s.reps;
  Object.assign(seg, weightOf(s));
  return [seg];
}

/** How a step's amount reads in summaries: "15 reps", "to failure" or "0:30". */
const amountText = (s) => (isReps(s) ? repsAmount(s) : fmt(s.dur));

/** Flatten one item into timed segments. */
function itemSegs(it) {
  if (isStep(it)) return stepSegs(it);
  const segs = [];
  const round = it.steps.flatMap((s) => stepSegs(s, it.name));
  if (!round.length) return segs;
  for (let r = 1; r <= it.rounds; r++) {
    segs.push(...round.map((s) => ({ ...s, round: r })));
    if (r < it.rounds && it.restBetween > 0) segs.push({ type: 'rest', label: 'Rest', dur: it.restBetween });
  }
  return segs;
}

/** Flatten a workout into a linear list of timed segments. */
function buildSegments(w) {
  const segs = [];
  segs.push({ type: 'prep', label: 'Get ready', dur: PREP_SEC });
  for (const it of w.items) {
    for (const s of itemSegs(it)) {
      const prev = segs[segs.length - 1];
      // Back-to-back rests (e.g. intervals ending in rest, then a Rest item) become
      // one, which then no longer belongs to a single step or round
      if (s.type === 'rest' && prev?.type === 'rest') {
        prev.dur += s.dur;
        delete prev.stepId;
        delete prev.round;
      } else segs.push(s);
    }
  }
  // A rest at the very end is pointless
  while (segs.length && segs[segs.length - 1].type === 'rest') segs.pop();
  return segs;
}

const totalOf = (segs) => segs.reduce((a, s) => a + s.dur, 0);
/** Length of the plan itself, without the fixed "Get ready". */
const planDuration = (w) => totalOf(buildSegments(w).filter((s) => s.type !== 'prep'));
const hasWork = (segs) => segs.some((s) => s.type === 'work');
const itemDuration = (it) => totalOf(itemSegs(it));

/** Short summary for cards, e.g. "Jumping jacks · 5×0:30 · 3× Circuit". */
function describeWorkout(w) {
  const tokens = [];
  for (const it of w.items) {
    if (it.type === 'work') tokens.push(isGenericName(it.name) ? amountText(it) : it.name.trim());
    else if (it.type === 'intervals') {
      const works = it.steps.filter((s) => s.type === 'work');
      const amount = works.length === 1 && amountText(works[0]);
      tokens.push(amount ? `${it.rounds}×${works[0].toFailure ? ' ' : ''}${amount}` : `${it.rounds}× ${it.name.trim() || 'intervals'}`);
    }
  }
  // Collapse runs of identical single steps: 0:30 · 0:30 · 0:30 → 3×0:30
  const out = [];
  for (let i = 0; i < tokens.length;) {
    let j = i;
    while (j < tokens.length && tokens[j] === tokens[i]) j++;
    out.push(j - i > 1 && !tokens[i].includes('×') ? `${j - i}×${tokens[i]}` : tokens[i]);
    i = j;
  }
  return out.join(' · ');
}

// ---------------------------------------------------------------------------
// Audio (Web Audio API: generated tones, no files needed)
// ---------------------------------------------------------------------------

let audioCtx = null;
let master = null;

function unlockAudio() {
  // iOS 17+: play through the silent switch like a media app
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) { /* ignore */ }
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    // Gentle compressor so overlapping chimes stay loud but never clip
    const comp = audioCtx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    master = audioCtx.createGain();
    master.gain.value = 0.9;
    master.connect(comp).connect(audioCtx.destination);
  }
  resumeAudio();
  chime(440, 0, 0.05, 0.0001); // silent blip so mobile browsers treat audio as started by a gesture
}

/**
 * When the app goes to the background, iOS suspends the AudioContext (state
 * "interrupted" or "suspended") and never resumes it on its own, so every
 * later chime is silent. Kick it back to "running" whenever we can.
 */
function resumeAudio() {
  if (audioCtx && audioCtx.state !== 'running' && audioCtx.state !== 'closed') {
    audioCtx.resume().catch(() => {});
  }
}

// Coming back to the app: try straight away (works on most browsers)...
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') resumeAudio();
});
window.addEventListener('pageshow', resumeAudio);
window.addEventListener('focus', resumeAudio);
// ...and on the next touch, since iOS may only allow resuming from a gesture.
for (const ev of ['pointerdown', 'touchend', 'keydown']) {
  document.addEventListener(ev, () => {
    if (audioCtx && audioCtx.state !== 'running') unlockAudio();
  }, { capture: true, passive: true });
}

/**
 * Bell-like chime: a sine fundamental plus a few soft overtones, with a quick
 * attack and a natural exponential decay (no harsh square waves).
 */
function chime(freq, delay, decay, vol = 0.5) {
  if (!audioCtx) return;
  resumeAudio();
  const t = audioCtx.currentTime + delay;
  const partials = [
    [1, 1],        // fundamental
    [2, 0.35],     // octave
    [3, 0.12],     // twelfth
    [4.2, 0.06],   // slightly inharmonic shimmer, bell-like
  ];
  for (const [mult, amp] of partials) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * mult;
    const peak = Math.max(0.0002, vol * amp);
    const d = decay / Math.sqrt(mult); // higher partials fade faster
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + d + 0.05);
  }
}

/**
 * Start beep: the same A5 ping as the countdown, but ringing out longer
 * (~0.9s). Cut short so it always fades before the first countdown ping,
 * which comes at (firstSegDur - 3) seconds.
 */
function startBeep(firstSegDur) {
  chime(880, 0, Math.min(0.9, firstSegDur - 3 - 0.05), 0.55);
}

/** Soft ping for each of the last 3 seconds. */
const countdownBeep = () => chime(880, 0, 0.35);          // A5

/** Brighter, longer chime when a new interval starts. */
const goBeep = () => chime(1318.5, 0, 0.9, 0.6);          // E6

/** "Finish" chime: rising major arpeggio ending on a long ringing note. */
function finishBeep() {
  chime(1046.5, 0.0, 0.8);        // C6
  chime(1318.5, 0.16, 0.8);       // E6
  chime(1568.0, 0.32, 0.8);       // G6
  chime(2093.0, 0.48, 2.2, 0.6);  // C7 (rings out)
  chime(1046.5, 0.48, 2.2, 0.3);  // C6 underneath for warmth
}

// ---------------------------------------------------------------------------
// Screen wake lock (keep the screen on while the timer runs)
// ---------------------------------------------------------------------------

let wakeLock = null;

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch (_) { /* ignore */ }
}

function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && timer.running && !timer.paused) requestWakeLock();
});

// ---------------------------------------------------------------------------
// Timer engine
// ---------------------------------------------------------------------------

const timer = {
  running: false,
  paused: false,
  workout: null,
  segs: [],
  idx: 0,
  segStart: 0,      // performance.now() timestamp when current segment started
  segEnd: 0,        // ...and when it ends (for reps: when it's expected to end)
  pausedLeft: 0,    // ms left in segment when paused
  lastBeepSec: null,
  interval: null,
  asking: false,    // a set to failure is over and the reps sheet is open
};

function startWorkout(w) {
  const segs = buildSegments(w);
  if (!hasWork(segs)) return;
  numberWorkRounds(segs);
  unlockAudio();
  requestWakeLock();

  Object.assign(timer, {
    running: true,
    paused: false,
    workout: w,
    segs,
    idx: 0,
    segStart: performance.now(),
    segEnd: performance.now() + segs[0].dur * 1000,
    pausedAt: 0,
    lastBeepSec: null,
    asking: false,
  });

  // Confirm the start with a long beep, unless the first segment is so short
  // that the 3-2-1 countdown is already due: then a countdown ping starts it.
  if (segs[0].dur > 3) startBeep(segs[0].dur);
  else countdownBeep();

  segs[0].startedAt = wallAt(timer.segStart);
  show('run');
  renderRun();
  clearInterval(timer.interval);
  timer.interval = setInterval(tick, 50);
}

/**
 * Count rounds across the whole workout, where each work interval is a round.
 * Prep and rest segments show the round that comes next.
 */
function numberWorkRounds(segs) {
  const total = segs.filter((s) => s.type === 'work').length;
  let n = 0;
  for (const s of segs) if (s.type === 'work') s.workNo = ++n;
  let upcoming = total;
  for (let i = segs.length - 1; i >= 0; i--) {
    if (segs[i].type === 'work') upcoming = segs[i].workNo;
    else segs[i].workNo = upcoming;
  }
  segs.workTotal = total;
}

/** Wall-clock time (ms since epoch) of a performance.now() timestamp. */
const wallAt = (perf) => Math.round(Date.now() - performance.now() + perf);

/**
 * Close the current segment for the log. activeEnd: when it stopped counting
 * (performance.now() time; segStart is pushed forward by pauses, so this
 * excludes them); wallEnd: when it actually ended.
 */
function endSegment(activeEnd, wallEnd = activeEnd, skipped = false) {
  const seg = timer.segs[timer.idx];
  seg.took = Math.max(0, Math.round(activeEnd - timer.segStart));
  seg.endedAt = wallAt(wallEnd);
  if (skipped) seg.skipped = true;
}

function enterNextSegment(at) {
  timer.idx++;
  timer.segStart = at;
  timer.segs[timer.idx].startedAt = wallAt(at);
  timer.lastBeepSec = null;
}

function tick() {
  if (!timer.running || timer.paused) return;
  const now = performance.now();

  // Advance through any segments that have elapsed (handles throttled tabs too).
  // A rep segment never elapses: it waits for the user to tap Done.
  while (!isReps(timer.segs[timer.idx]) && now >= timer.segEnd) {
    endSegment(timer.segEnd);
    if (timer.idx >= timer.segs.length - 1) return finishWorkout();
    enterNextSegment(timer.segEnd);
    timer.segEnd += timer.segs[timer.idx].dur * 1000;
    goBeep();
  }

  const leftMs = timer.segEnd - now;
  const secLeft = Math.ceil(leftMs / 1000);
  const seg = timer.segs[timer.idx];
  if (!isReps(seg) && secLeft >= 1 && secLeft <= 3 && secLeft < seg.dur && secLeft !== timer.lastBeepSec) {
    timer.lastBeepSec = secLeft;
    countdownBeep();
  }

  renderRun(leftMs);
}

function togglePause() {
  if (!timer.running) return;
  if (timer.paused) {
    unlockAudio();
    const now = performance.now();
    timer.segStart += now - timer.pausedAt;
    timer.segEnd = now + timer.pausedLeft;
    timer.paused = false;
    requestWakeLock();
  } else {
    timer.pausedAt = performance.now();
    timer.pausedLeft = timer.segEnd - timer.pausedAt;
    timer.paused = true;
  }
  renderRun();
}

/** Move on to the next segment: Skip, or (done) Done on a rep segment. */
function skipSegment({ done = false } = {}) {
  if (!timer.running || timer.asking) return;
  const now = performance.now();
  const seg = timer.segs[timer.idx];
  endSegment(timer.paused ? timer.pausedAt : now, now, !(done && isReps(seg)));
  advance(now);
}

/** Start the segment after the current (already ended) one, or finish. */
function advance(now) {
  if (timer.idx >= timer.segs.length - 1) return finishWorkout();
  enterNextSegment(now);
  const next = timer.segs[timer.idx];
  // Reps have no clock to hold, so landing on one while paused resumes
  if (timer.paused && isReps(next)) { timer.paused = false; unlockAudio(); requestWakeLock(); }
  timer.pausedAt = now;
  if (timer.paused) timer.pausedLeft = next.dur * 1000;
  else { timer.segEnd = now + next.dur * 1000; goBeep(); }
  renderRun();
}

/**
 * Done on a set to failure: the set ends now, then a wheel asks how many reps
 * it was. The next segment starts only once that's answered (Done, or a tap
 * outside the sheet, keeps the wheel's value).
 */
function finishFailureSet() {
  const now = performance.now();
  const seg = timer.segs[timer.idx];
  endSegment(now);
  timer.asking = true;
  let reps = lastRepsDone(seg);
  openPicker({
    title: 'How many reps?',
    columns: [{ values: range(1, MAX_REPS), index: clamp(reps, 1, MAX_REPS) - 1, unit: 'reps', group: seg.label }],
    onChange: ([n]) => { reps = n; },
    onClose: () => {
      seg.repsDone = reps;
      timer.asking = false;
      if (timer.running) advance(performance.now());
    },
  });
}

/**
 * Where the reps wheel starts after a set to failure: what was done in the
 * same step earlier in this run (a previous round), else last time it was
 * logged, else DEFAULT_REPS.
 */
function lastRepsDone(seg) {
  if (seg.stepId) {
    for (let i = timer.idx - 1; i >= 0; i--) {
      const s = timer.segs[i];
      if (s.stepId === seg.stepId && s.repsDone) return s.repsDone;
    }
    const logged = lastLoggedReps(seg.stepId);
    if (logged) return logged;
  }
  return DEFAULT_REPS;
}

/** The exercises in an entry: a timer run's segments, or a hand-entered workout's sets. */
const workDone = (e) => e.segs || e.sets || [];

/** Reps done the last time a set to failure of this step was logged (timer or by hand), else 0. */
function lastLoggedReps(stepId) {
  for (let i = store.log.length - 1; i >= 0; i--) {
    const s = workDone(store.log[i]).findLast((x) => x.stepId === stepId && x.toFailure && x.reps > 0);
    if (s) return s.reps;
  }
  return 0;
}

/** The big middle button: Done on a rep segment, Pause / Resume otherwise. */
function mainAction() {
  if (timer.asking) return;
  const seg = timer.segs[timer.idx];
  if (seg && isReps(seg) && !timer.paused) {
    if (seg.toFailure) finishFailureSet();
    else skipSegment({ done: true });
  } else togglePause();
}

function stopTimer() {
  resetStopButton();
  timer.running = false;
  timer.asking = false;
  clearInterval(timer.interval);
  releaseWakeLock();
}

// Stop needs a second tap within 3 seconds, so a stray tap mid-workout
// doesn't throw away the session. The timer keeps running meanwhile.
let stopArmed = null;
function resetStopButton() {
  clearTimeout(stopArmed);
  stopArmed = null;
  $('stop').textContent = 'Cancel';
  $('stop').classList.remove('armed');
}

function stopWorkout() {
  if (!stopArmed) {
    $('stop').textContent = 'Confirm';
    $('stop').classList.add('armed');
    stopArmed = setTimeout(resetStopButton, 3000);
    return;
  }
  resetStopButton();
  stopTimer();
  goBack();
}

function finishWorkout() {
  stopTimer();
  finishBeep();
  if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
  const w = timer.workout;
  const entry = logEntry(w, timer.segs);
  store.log.push(entry);
  saveLog();

  const week = workoutsThisWeek();
  $('done-name').textContent = w.name;
  $('done-time').textContent = fmt(entry.dur / 1000);
  $('done-week').textContent = week === 1 ? 'First workout this week' : `That's ${week} this week`;
  show('done');
}

/**
 * What actually happened in a run, independent of later edits to the workout.
 * "Get ready" is left out. All times are in ms. Per segment: planned = planned
 * length (or the estimate, for reps); reps = the count planned, or for a set
 * to failure (toFailure) the count entered after it; took = time spent, without pauses;
 * startedAt / endedAt = wall clock, so endedAt - startedAt - took = time paused.
 */
function logEntry(w, segs) {
  const ran = segs.filter((s) => s.type !== 'prep');
  return {
    id: uid(),
    type: 'timer',
    workoutId: w.id,
    name: w.name || 'Untitled',
    status: 'done',
    createdAt: Date.now(),
    startedAt: ran[0].startedAt,
    endedAt: ran[ran.length - 1].endedAt,
    planned: totalOf(ran) * 1000,
    dur: ran.reduce((a, s) => a + s.took, 0),
    segs: ran.map((s) => ({
      type: s.type,
      label: s.label,
      ...(s.stepId && { stepId: s.stepId }),
      ...(s.round && { round: s.round }),
      planned: s.dur * 1000,
      ...(s.reps && { reps: s.reps }),
      ...(s.toFailure && { toFailure: true, ...(s.repsDone && { reps: s.repsDone }) }),
      ...weightOf(s),
      took: s.took,
      ...(s.skipped && { skipped: true }),
      startedAt: s.startedAt,
      endedAt: s.endedAt,
    })),
  };
}

function goBack() {
  openHome();
}

function renderRun(leftMs) {
  const seg = timer.segs[timer.idx];
  if (!seg) return;
  if (leftMs === undefined) leftMs = timer.paused ? timer.pausedLeft : timer.segEnd - performance.now();
  leftMs = Math.max(0, leftMs);

  const run = $('run');
  run.dataset.phase = seg.type;
  run.classList.toggle('paused', timer.paused);

  $('run-label').textContent = timer.paused ? 'Paused' : seg.label;
  $('run-weight').textContent = weightText(seg);
  $('run-weight').classList.toggle('hidden', !hasWeight(seg));
  $('run-time').classList.toggle('word', !!seg.toFailure);
  if (seg.toFailure) $('run-time').replaceChildren('To failure');
  else if (seg.reps) $('run-time').replaceChildren(String(seg.reps), el('span', 'run-unit', seg.reps === 1 ? 'rep' : 'reps'));
  else $('run-time').textContent = fmt(Math.ceil(leftMs / 1000));
  $('run-round').style.visibility = timer.segs.workTotal < 2 ? 'hidden' : ''; // keep its space so "left" stays put
  $('run-round-num').textContent = seg.workNo;
  $('run-round-total').textContent = timer.segs.workTotal;
  // Reps have no clock, so no bar; it's only hidden (not removed) so nothing below moves
  $('run-progress').parentElement.style.visibility = isReps(seg) ? 'hidden' : '';
  if (!isReps(seg)) $('run-progress').style.width = `${(1 - leftMs / (seg.dur * 1000)) * 100}%`;

  const next = timer.segs[timer.idx + 1];
  $('run-next').textContent = next ? `Next: ${next.label} ${[weightText(next), amountText(next)].filter(Boolean).join(' · ')}` : 'Last interval!';

  const remainingSec = Math.ceil(leftMs / 1000) + totalOf(timer.segs.slice(timer.idx + 1));
  $('run-total').textContent = fmt(remainingSec);
  const endsAt = new Date(Date.now() + remainingSec * 1000);
  $('run-eta').textContent = `Ends at ${endsAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const done = isReps(seg) && !timer.paused;
  $('pause').textContent = done ? 'Done' : timer.paused ? 'Resume' : 'Pause';
  $('pause').classList.toggle('done', done);
}

// ---------------------------------------------------------------------------
// Wheel picker (iOS-style scroll wheels in a bottom sheet)
// ---------------------------------------------------------------------------

let sheet = null; // { anchor, wheels }

function itemHeight() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--wheel-item')) || 38;
}

/**
 * One scrolling wheel column.
 * col = { values: any[], index: number, format?: v => string, unit?: string, wide?: boolean, label?: string }
 * unit: a word to the right of the wheel; label: a word above it (time
 * pickers: "hours", "min", "sec"), which leaves room for wider wheels.
 * onSettle(index) is called when the wheel comes to rest on a new value.
 */
function createWheel(col, onSettle) {
  const wrap = el('div', `wheel${col.wide ? ' wide' : ''}${col.label ? ' labelled' : ''}`);
  const scroller = el('div', 'wheel-scroll');
  const h = itemHeight();
  const items = col.values.map((v, i) => {
    const it = el('div', 'wheel-item', col.format ? col.format(v) : String(v));
    it.addEventListener('click', () => scroller.scrollTo({ top: i * h, behavior: 'smooth' }));
    scroller.appendChild(it);
    return it;
  });
  wrap.appendChild(scroller);
  if (col.unit) wrap.appendChild(el('span', 'wheel-unit', col.unit));

  let index = col.index;
  let settleTimer = null;
  let frame = null;

  // Curve the items like a drum: rotate and fade with distance from the centre
  const paint = () => {
    frame = null;
    const center = scroller.scrollTop / h;
    const lo = Math.max(0, Math.floor(center) - 4);
    const hi = Math.min(items.length - 1, Math.ceil(center) + 4);
    for (let i = lo; i <= hi; i++) {
      const off = i - center;
      const angle = clamp(off * 22, -80, 80);
      items[i].style.transform = `perspective(500px) rotateX(${-angle}deg)`;
      items[i].style.opacity = String(Math.max(0.15, 1 - Math.abs(off) * 0.28));
    }
  };

  const settle = () => {
    clearTimeout(settleTimer);
    const i = clamp(Math.round(scroller.scrollTop / h), 0, items.length - 1);
    if (i !== index) {
      index = i;
      onSettle(i);
    }
  };

  scroller.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(paint);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 120);
  }, { passive: true });

  return {
    el: wrap,
    init() { scroller.scrollTop = index * h; paint(); },
    flush: settle,
  };
}

/**
 * Open the picker sheet.
 * columns: wheel column specs (see createWheel, plus an optional `group` label
 * shown above a run of columns); onChange(values[]) fires live. A view may
 * also have a `title`, replacing the sheet's while it's shown.
 * footer (optional): a quiet link under the wheels that swaps in another view,
 *   { text, onClick() => view }, where a view is { columns, onChange, footer? }
 * modes (optional): a segmented switch above the wheels,
 *   { options: { key: label }, current: key, onSelect(key) => view }
 * onClose (optional): called once the sheet is closed, after the last onChange
 */
function openPicker({ title, anchor, columns, onChange, footer, modes, onClose }) {
  showSheet({ title, anchor, modes, onClose });

  const seg = $('sheet-modes');
  seg.classList.toggle('hidden', !modes);
  seg.replaceChildren();
  if (modes) {
    for (const [key, label] of Object.entries(modes.options)) {
      const b = el('button', key === modes.current ? 'on' : '', label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(key === modes.current));
      b.addEventListener('click', () => {
        if (key === modes.current) return;
        modes.current = key;
        seg.querySelectorAll('button').forEach((x) => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        setWheels(modes.onSelect(key));
      });
      seg.appendChild(b);
    }
  }
  setWheels({ columns, onChange, footer });
}

/**
 * Show the (empty) sheet. number: it holds a typed number (#sheet-number)
 * instead of wheels.
 */
function showSheet({ title, anchor, modes, onClose, number = false }) {
  closePicker();
  $('sheet-title').textContent = title;
  anchor?.classList.add('active');
  $('sheet').classList.remove('hidden');
  $('sheet').classList.toggle('number', number);
  $('sheet').setAttribute('aria-hidden', 'false');
  sheet = { anchor, wheels: [], modes, onClose };
  fitSheet();
}

/**
 * Keep the sheet above the on-screen keyboard: iOS doesn't shrink the page
 * for it, so the panel would sit behind it. The visual viewport does shrink.
 */
function fitSheet() {
  const vv = window.visualViewport;
  const covered = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
  document.querySelector('.sheet-panel').style.bottom = covered ? `${covered}px` : '';
}
window.visualViewport?.addEventListener('resize', fitSheet);
window.visualViewport?.addEventListener('scroll', fitSheet);

/** Fill the (visible) sheet with a view's wheels and footer, replacing what's there. */
function setWheels({ columns, onChange, footer, title }) {
  if (title) $('sheet-title').textContent = title;
  const row = $('wheels-row');
  row.classList.toggle('labelled', columns.some((c) => c.label)); // time wheels: closer together
  row.replaceChildren();
  const current = columns.map((c) => c.index);
  sheet.wheels = columns.map((col, ci) => {
    const wheel = createWheel(col, (i) => {
      current[ci] = i;
      onChange(current.map((idx, k) => columns[k].values[idx]));
    });
    row.appendChild(wheel.el);
    return wheel;
  });
  sheet.wheels.forEach((w) => w.init());

  // Labels above the wheels: each column's own ("min"), or one centred over
  // a group of columns ("Weight"). The row stays (empty) when switching
  // modes, so the sheet doesn't jump in height.
  const labels = $('wheel-labels');
  labels.replaceChildren();
  const groups = [...new Set(columns.map((c) => c.group).filter(Boolean))];
  const own = columns.some((c) => c.label);
  labels.classList.toggle('hidden', !groups.length && !own && !sheet.modes);
  const base = labels.getBoundingClientRect().left;
  const place = (text, rects) => {
    const label = el('span', 'wheel-label', text);
    label.style.left = `${rects[0].left - base}px`;
    label.style.width = `${rects[rects.length - 1].right - rects[0].left}px`;
    labels.appendChild(label);
  };
  for (const g of groups) place(g, sheet.wheels.filter((_, i) => columns[i].group === g).map((w) => w.el.getBoundingClientRect()));
  columns.forEach((c, i) => c.label && place(c.label, [sheet.wheels[i].el.getBoundingClientRect()]));

  // With a mode switch the footer keeps its space even when empty, so
  // switching modes doesn't make the sheet jump in height
  const foot = $('sheet-footer');
  foot.classList.toggle('hidden', !footer && !sheet.modes);
  foot.style.visibility = footer ? '' : 'hidden';
  foot.textContent = footer?.text ?? '';
  foot.onclick = footer && (() => {
    sheet.wheels.forEach((w) => w.flush()); // keep a value that is still settling
    setWheels(footer.onClick());
  });
}

function closePicker() {
  if (!sheet) return;
  sheet.wheels.forEach((w) => w.flush()); // commit a value that is still settling
  $('sheet-input').blur(); // put the keyboard away
  sheet.anchor?.classList.remove('active');
  $('sheet').classList.add('hidden');
  $('sheet').setAttribute('aria-hidden', 'true');
  const { onClose } = sheet;
  sheet = null;
  onClose?.();
}

$('sheet-done').addEventListener('click', closePicker);
document.querySelector('.sheet-backdrop').addEventListener('click', closePicker);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const pad2 = (v) => String(v).padStart(2, '0');

/** Seconds wheel: 0, 5, … 55. A stored value off the 5s grid opens on the nearest step below. */
const SEC_STEP = 5;
const secColumn = (dur, extra = {}) => ({
  values: range(0, 60 / SEC_STEP - 1).map((i) => i * SEC_STEP),
  index: Math.floor((dur % 60) / SEC_STEP),
  format: pad2,
  label: 'sec',
  ...extra,
});

/**
 * Bind a button to a duration (seconds) with a minutes/seconds wheel picker.
 * opts.render(value): shows the value (default: the button's text).
 */
function bindDuration(btn, title, get, set, maxSec = 3600, { render = (v) => { btn.textContent = fmt(v); } } = {}) {
  render(get());
  btn.addEventListener('click', () => {
    const v = get();
    openPicker({
      title,
      anchor: btn,
      columns: [
        { values: range(0, Math.floor(maxSec / 60)), index: Math.floor(v / 60), label: 'min' },
        secColumn(v),
      ],
      onChange: ([m, s]) => {
        const next = clamp(m * 60 + s, 0, maxSec);
        set(next);
        render(next);
        edited();
      },
    });
  });
}

/**
 * The amount of a Work/Rest step: a duration, or (work only) a number of reps
 * plus the time they're expected to take. Returns a function that repaints
 * the button, e.g. after the step switched between work and rest.
 */
function bindStepAmount(btn, s) {
  const render = () => {
    btn.classList.toggle('reps', isReps(s));
    btn.classList.toggle('failure', !!s.toFailure);
    // A new step has no amount yet (a 0:00 timed step, which a run skips)
    const unset = s.type === 'work' && !isReps(s) && !(s.dur > 0);
    btn.classList.toggle('unset', unset);
    if (unset) btn.textContent = 'Set';
    else if (s.toFailure) btn.textContent = 'Failure';
    else if (isReps(s)) btn.replaceChildren(String(s.reps), el('span', 'pill-unit', s.reps === 1 ? 'rep' : 'reps'));
    else btn.textContent = fmt(s.dur);
  };
  render();

  const durColumns = () => [
    { values: range(0, 60), index: Math.floor(s.dur / 60), label: 'min' },
    secColumn(s.dur),
  ];
  const setDur = (m, sec) => { s.dur = clamp(m * 60 + sec, 0, 3600); };
  const commit = () => { render(); edited(); };
  // Reps lead; the time they take only feeds the workout's estimated length,
  // so it sits behind a quiet link under the reps wheel
  const estimate = () => ({
    title: `${labelOf('work', s.name)}: takes about`,
    columns: durColumns(),
    onChange: ([m, sec]) => { setDur(m, sec); commit(); },
    footer: { text: `‹ Back to ${repsAmount(s)}`, onClick: modes.reps },
  });
  const modes = {
    time: () => ({ title: labelOf('work', s.name), columns: durColumns(), onChange: ([m, sec]) => { setDur(m, sec); commit(); } }),
    // "Failure" first: as many reps as possible, counted after the set
    reps: () => ({
      title: labelOf('work', s.name),
      columns: [{
        values: [FAILURE, ...range(1, MAX_REPS)],
        index: s.toFailure ? 0 : clamp(s.reps, 1, MAX_REPS),
        format: (v) => (v === FAILURE ? 'Failure' : String(v)),
        group: 'Reps',
        wide: true,
      }],
      onChange: ([n]) => {
        if (n === FAILURE) { s.toFailure = true; delete s.reps; } else { s.reps = n; delete s.toFailure; }
        commit();
      },
      footer: { text: `Takes about ${fmt(s.dur)} ›`, onClick: estimate },
    }),
  };

  btn.addEventListener('click', () => {
    if (s.type === 'rest') return openPicker({ title: 'Rest', anchor: btn, ...modes.time() });
    const current = isReps(s) ? 'reps' : 'time';
    openPicker({
      title: labelOf('work', s.name),
      anchor: btn,
      ...modes[current](),
      modes: {
        options: { time: 'Time', reps: 'Reps' },
        current,
        onSelect: (key) => {
          if (key === 'reps') s.reps = DEFAULT_REPS;
          else delete s.reps;
          delete s.toFailure;
          commit();
          return modes[key]();
        },
      },
    });
  });
  return render;
}

/** The unit a new weight starts in: the one used last in any workout, else kg. */
function defaultUnit() {
  for (const w of store.workouts) {
    for (const it of w.items) for (const s of [it, ...(it.steps || [])]) if (s.unit) return s.unit;
  }
  return UNITS[0];
}

/**
 * The weight sheet: a number typed on the decimal keyboard ("7.5" or "7,5")
 * and a kg / lb switch beside it. onChange({ weight, unit }) fires live;
 * clearing the number makes the weight 0, "not set". Enter closes the sheet.
 */
function openWeightPicker({ title, anchor, weight, unit, onChange }) {
  showSheet({ title, anchor, number: true });
  const current = { weight, unit };
  const input = $('sheet-input');
  input.value = weight > 0 ? String(weight) : '';
  input.classList.remove('invalid');
  input.oninput = () => {
    const v = parseDecimal(input.value) ?? 0;
    const ok = !Number.isNaN(v) && v <= MAX_WEIGHT;
    input.classList.toggle('invalid', !ok);
    if (!ok || v === current.weight) return;
    current.weight = v;
    onChange({ ...current });
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') closePicker(); };

  const seg = $('sheet-units');
  seg.replaceChildren(...UNITS.map((u) => {
    const b = el('button', u === unit ? 'on' : '', u);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(u === unit));
    // Keep the keyboard up: a tap on the switch would otherwise blur the input
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (u === current.unit) return;
      current.unit = u;
      seg.querySelectorAll('button').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      onChange({ ...current });
    });
    return b;
  }));

  input.focus(); // in the tap's handler, so iOS opens the keyboard
  input.select();
}

/**
 * The weight of a weighted work step: typed in a sheet (see
 * openWeightPicker). Returns a function that repaints the button.
 */
function bindStepWeight(btn, s) {
  const render = () => {
    btn.classList.toggle('hidden', !isWeighted(s));
    btn.classList.toggle('unset', isWeighted(s) && !hasWeight(s));
    if (isWeighted(s)) btn.replaceChildren(hasWeight(s) ? String(s.weight) : '–', el('span', 'pill-unit', s.unit));
  };
  render();
  btn.addEventListener('click', () => {
    openWeightPicker({
      title: labelOf('work', s.name),
      anchor: btn,
      weight: s.weight,
      unit: s.unit,
      onChange: ({ weight, unit }) => {
        Object.assign(s, { weight, unit });
        render();
        edited();
      },
    });
  });
  return render;
}

/** Bind a button to an integer count with a single wheel (opts as in bindDuration). */
function bindCount(btn, title, get, set, min = 1, max = 99, { render = (n) => { btn.textContent = n; } } = {}) {
  render(get());
  btn.addEventListener('click', () => {
    openPicker({
      title,
      anchor: btn,
      columns: [{ values: range(min, max), index: get() - min, unit: '' }],
      onChange: ([n]) => {
        set(n);
        render(n);
        edited();
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Views & tab bar
// ---------------------------------------------------------------------------

const VIEWS = ['home', 'workouts', 'log', 'entry', 'logedit', 'edit', 'preview', 'run', 'done'];
const TAB_VIEWS = ['home', 'workouts', 'log'];

function show(view) {
  closeMenu();
  for (const id of VIEWS) $(id).classList.toggle('hidden', id !== view);
  const tabbed = TAB_VIEWS.includes(view);
  $('tabbar').classList.toggle('hidden', !tabbed);
  if (tabbed) {
    document.querySelectorAll('#tabbar [data-tab]').forEach((b) => {
      const on = b.dataset.tab === view;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  }
  window.scrollTo(0, 0);
}

document.querySelectorAll('#tabbar [data-tab]').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.tab === 'home') openHome();
    else if (b.dataset.tab === 'workouts') openWorkouts();
    else openLog();
  });
});

/** Fill a workout card (shared by the home row and the workouts grid). */
function fillCard(card, w) {
  card.querySelector('.wo-title').textContent = w.name || 'Untitled';
  card.querySelector('.wo-total').textContent = fmt(planDuration(w));
  card.querySelector('.wo-meta').textContent = describeWorkout(w);
  return card;
}

function onActivate(card, fn) {
  card.addEventListener('click', fn);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
}

// ----- Log by day: streaks and stats (Home, Log) -----

const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const plural = (n) => `${n} workout${n === 1 ? '' : 's'}`;
/** Number of completed workouts since Monday 00:00 of the current week. */
function workoutsThisWeek() {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return store.log.filter((e) => e.endedAt >= monday.getTime()).length;
}

function workoutsInMonth(year, month) {
  return store.log.filter((e) => {
    const d = new Date(e.endedAt);
    return d.getFullYear() === year && d.getMonth() === month;
  }).length;
}

/** Midnight `n` days before `d`'s day. */
const daysBefore = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);
const DAY_MS = 864e5;

/**
 * The log by day: dayKey → { n: workouts, ms: known time }, plus `first`,
 * the midnight of the first workout's day (null with an empty log).
 */
function logDays() {
  const days = new Map();
  let first = null;
  for (const e of store.log) {
    const at = new Date(e.endedAt);
    const k = dayKey(at);
    const d = days.get(k) || { n: 0, ms: 0 };
    d.n++;
    d.ms += e.dur > 0 ? e.dur : 0;
    days.set(k, d);
    const mid = daysBefore(at, 0);
    if (!first || mid < first) first = mid;
  }
  return { days, first };
}

/**
 * Days in a row with a workout, up to today, allowing `k` days without one
 * (0: the plain streak; 1: "with 1 day off"). The span runs from the oldest
 * workout day it reaches to today. No workout yet today doesn't count as a
 * missed day: until there is one the streak counts from yesterday.
 */
function streakAllowing(k, { days, first } = logDays()) {
  if (!first) return 0;
  const now = new Date();
  const from = days.has(dayKey(now)) ? 0 : 1;
  let misses = 0, last = -1;
  for (let i = from; daysBefore(now, i) >= first; i++) {
    if (days.has(dayKey(daysBefore(now, i)))) last = i;
    else if (++misses > k) break;
  }
  return last < 0 ? 0 : last - from + 1;
}

// ----- Home: stats -----

/** Minutes as "45m", "6h 7m", "19h" (whole hours from 100h on). */
function hoursText(ms) {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60), m = min % 60;
  return h >= 100 || !m ? `${h}h` : `${h}h ${m}m`;
}
const countText = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Stats over the days in the log. A window ("last 7 days") ends today if
 * today has a workout, else yesterday, so a morning before training doesn't
 * lower the score; it never reaches back past the first workout, so 20 days
 * in, 20 of 20 is 100%.
 */
function logStats() {
  const log = logDays();
  const { days, first } = log;
  const now = new Date();
  const from = days.has(dayKey(now)) ? 0 : 1;
  const elapsed = first ? Math.round((daysBefore(now, 0) - first) / DAY_MS) + 1 : 0; // calendar days, today included
  const window = (n) => {
    const len = Math.max(1, Math.min(n, elapsed - from));
    let active = 0, workouts = 0, ms = 0;
    for (let i = from; i < from + len; i++) {
      const d = days.get(dayKey(daysBefore(now, i)));
      if (!d) continue;
      active++;
      workouts += d.n;
      ms += d.ms;
    }
    return { len, active, workouts, ms, score: Math.round((100 * active) / len) };
  };
  return {
    ...log,
    elapsed, // calendar days since the first workout's, today included
    streak: streakAllowing(0, log),
    streakOff: streakAllowing(1, log),
    w7: window(7),
    w30: window(30),
    life: window(Infinity),
  };
}

/** A progress ring, `pct` of the way round, with `inner` (HTML) in the middle. */
function ringSvg(pct, inner) {
  const size = 56, stroke = 6, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const wrap = el('div', 'ring');
  wrap.innerHTML = `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-track" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-fill" stroke-width="${stroke}" stroke-dasharray="${(c * pct) / 100} ${c}"/></svg>
    <b>${inner}</b>`;
  return wrap;
}

/** Time logged on a day → heatmap shade 1–4 (a day with no known time: 2). */
function activityLevel(d) {
  if (!d.ms) return 2;
  const min = d.ms / 60000;
  return min < 30 ? 1 : min < 45 ? 2 : min < 65 ? 3 : 4;
}

function renderStats() {
  const S = logStats();
  $('stats').classList.toggle('hidden', !S.first);
  $('activity-section').classList.toggle('hidden', !S.first);
  if (!S.first) return;

  $('stats-streak').textContent = S.streak;
  $('stats-streak').dataset.digits = String(S.streak).length; // long streaks get a smaller number, to fit the column
  $('stats-streak-unit').textContent = 'day streak';
  $('stats-streak-off').textContent = `${S.streakOff} with 1 day off`;
  $('stats-streak-since').textContent = `${S.elapsed} since start`;
  document.querySelector('.stats-streak-box').setAttribute('aria-label', `${countText(S.streak, 'day')} streak, ${countText(S.streakOff, 'day')} with 1 day off, ${countText(S.elapsed, 'day')} since the first workout`);

  const sameYear = S.first.getFullYear() === new Date().getFullYear();
  const since = `Since ${S.first.toLocaleDateString([], { day: 'numeric', month: 'short', ...(!sameYear && { year: 'numeric' }) })}`;
  // The windows and "since the first workout" read the same: a ring for the
  // % of days with a workout, then workouts and time
  for (const [id, title, w] of [['stats-w7', 'Last 7 days', S.w7], ['stats-w30', 'Last 30 days', S.w30], ['stats-life', since, S.life]]) {
    const box = $(id);
    const text = el('div', 'stats-window-text');
    const count = el('div', 'stats-window-count');
    count.append(el('b', '', String(w.workouts)), ` ${w.workouts === 1 ? 'workout' : 'workouts'}`);
    text.append(el('div', 'stats-window-title', title), count, el('div', 'stats-muted', hoursText(w.ms)));
    box.replaceChildren(ringSvg(w.score, `${w.score}<small>%</small>`), text);
    box.setAttribute('aria-label', `${title}: ${countText(w.workouts, 'workout')}, ${hoursText(w.ms)}, a workout on ${w.score}% of ${countText(w.len, 'day')}`);
  }

  $('activity-count').textContent = `${S.life.active} of ${countText(S.life.len, 'day')}`;
  renderActivity(S);
}

/**
 * The activity heatmap: a column per week, Monday on top, oldest on the
 * left. At least a year of columns, so it fills the width from day one;
 * days before the first workout are drawn faintly.
 */
function renderActivity({ days, first }) {
  const now = new Date();
  const monday = daysBefore(now, (now.getDay() + 6) % 7);
  const firstMonday = daysBefore(first, (first.getDay() + 6) % 7);
  const weeks = Math.max(53, Math.round((monday - firstMonday) / (7 * DAY_MS)) + 1);
  const grid = $('activity-grid');
  const cells = [];
  let prevMonth = null;
  for (let w = 0; w < weeks; w++) {
    const start = daysBefore(monday, (weeks - 1 - w) * 7);
    // Month names over the week a month starts in (not in the last two
    // columns, where they'd be cut off)
    const month = start.getMonth();
    const label = el('span', 'activity-month', w > 0 && w < weeks - 2 && month !== prevMonth ? start.toLocaleDateString([], { month: 'short' }) : '');
    prevMonth = month;
    cells.push(label);
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d);
      const k = dayKey(day);
      const cell = el('i');
      if (day > now) cell.className = 'future';
      else if (day < first) cell.className = 'before';
      else if (days.has(k)) {
        const info = days.get(k);
        cell.className = `l${activityLevel(info)}`;
        cell.dataset.day = k;
        cell.title = `${day.toLocaleDateString([], { day: 'numeric', month: 'short' })}: ${plural(info.n)}${info.ms ? `, ${hoursText(info.ms)}` : ''}`;
      }
      if (k === dayKey(now)) cell.classList.add('today');
      cells.push(cell);
    }
  }
  grid.replaceChildren(...cells);
}

// A day with a workout opens it in the log
$('activity-grid').addEventListener('click', (e) => {
  const k = e.target.dataset?.day;
  if (k) openLog(k);
});

// ----- Home: stats, row of workouts (tap to preview, ▶ to start now), activity -----

function openHome() {
  editing = null;
  renderStats();

  const row = $('quick-row');
  row.replaceChildren();
  for (const w of store.workouts) {
    if (!hasWork(buildSegments(w))) continue;
    const card = fillCard(clone('card-tpl'), w);
    card.classList.add('quick');
    card.setAttribute('aria-label', `Preview ${w.name || 'workout'}`);
    onActivate(card, () => openPreview(w, { back: openHome }));
    const start = card.querySelector('.wo-start');
    start.setAttribute('aria-label', `Start ${w.name || 'workout'} now`);
    start.addEventListener('click', (e) => { e.stopPropagation(); startWorkout(w); });
    start.addEventListener('keydown', (e) => e.stopPropagation()); // keep Enter/Space from also opening the preview
    row.appendChild(card);
  }
  if (!row.children.length) {
    const empty = el('button', 'empty-state', 'No workouts yet. Create one in Workouts.');
    empty.type = 'button';
    empty.addEventListener('click', openWorkouts);
    row.appendChild(empty);
  }

  show('home');
  $('activity-scroll').scrollLeft = $('activity-scroll').scrollWidth; // open at today
}

// ----- Workouts tab: grid of workouts (tap to edit) -----

function createWorkout() {
  const w = newWorkout();
  store.workouts.push(w);
  save();
  openEditor(w.id, { collapse: false }); // a brand-new workout opens ready to edit
  $('wo-name').focus();
  $('wo-name').select();
}

function openWorkouts() {
  editing = null;
  const list = $('workout-list');
  list.replaceChildren();

  for (const w of store.workouts) {
    const item = el('div', 'list-item');
    item.dataset.id = w.id;
    const row = el('button', 'list-row');
    row.type = 'button';
    const text = el('span', 'list-text');
    text.append(el('span', 'list-title', w.name || 'Untitled'), el('span', 'list-sub', describeWorkout(w)));
    row.append(text, el('span', 'list-value', fmt(planDuration(w))));
    row.setAttribute('aria-label', `Edit ${w.name || 'workout'}`);
    row.addEventListener('click', () => openEditor(w.id));

    const handle = el('button', 'drag-handle');
    handle.type = 'button';
    handle.setAttribute('aria-label', `Reorder ${w.name || 'workout'} (drag, or use arrow keys)`);
    handle.innerHTML = HANDLE_SVG;
    bindDragHandle(handle, item, (from, to) => { moveItem(store.workouts, from, to); save(); });

    const more = el('button', 'icon-btn more');
    more.type = 'button';
    more.setAttribute('aria-label', `More actions for ${w.name || 'workout'}`);
    more.setAttribute('aria-haspopup', 'menu');
    more.innerHTML = MORE_SVG;
    more.addEventListener('click', () => (menuOpenFor === more ? closeMenu() : openMenu(more, [
      { label: 'Preview', action: () => openPreview(w) },
      { label: 'Duplicate', action: () => duplicateWorkout(w) },
      { label: 'Export', action: () => exportWorkout(w) },
    ])));

    const del = el('button', 'icon-btn trash');
    del.type = 'button';
    del.setAttribute('aria-label', `Delete ${w.name || 'workout'}`);
    del.innerHTML = TRASH_SVG;
    armToConfirm(del, () => {
      store.workouts = store.workouts.filter((x) => x !== w);
      save();
      openWorkouts();
    });

    item.append(handle, row, more, del);
    list.appendChild(item);
  }

  if (!store.workouts.length) {
    const empty = el('button', 'empty-state', 'No workouts yet. Tap + to create one.');
    empty.type = 'button';
    empty.addEventListener('click', createWorkout);
    list.appendChild(empty);
  }

  show('workouts');
}

$('add-workout').addEventListener('click', createWorkout);

const MORE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
const TRASH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';

/** Copy a workout (new ids, so the copy's history stays its own) right after the original. */
function duplicateWorkout(w) {
  const copy = reId({ ...structuredClone(w), name: `${w.name} (copy)` });
  store.workouts.splice(store.workouts.indexOf(w) + 1, 0, copy);
  save();
  openWorkouts();
  const row = $('workout-list').querySelector(`[data-id="${copy.id}"]`);
  row?.classList.add('flash');
  setTimeout(() => row?.classList.remove('flash'), 900);
}

// ----- Preview: the workout rolled out as the run will go -----

/** Right-hand side of a preview row: "60 kg · 10 reps" (the weight a bit quieter). */
function amountEl(s, text = amountText(s)) {
  const span = el('span', 'preview-amount');
  if (hasWeight(s)) span.append(el('span', 'preview-weight', `${weightText(s)} · `));
  span.append(text);
  return span;
}

let previewing = null;
let previewBack = openWorkouts; // where the back button goes: the screen that opened the preview

/**
 * List every segment the run will go through (without "Get ready"), with the
 * time it starts at. After a reps step, times are estimates, so they get a "~".
 */
function openPreview(w, { back = openWorkouts } = {}) {
  previewing = w;
  previewBack = back;
  $('preview-back').setAttribute('aria-label', back === openHome ? 'Back to home' : 'Back to workouts');
  const segs = buildSegments(w).filter((s) => s.type !== 'prep');
  // Which intervals block a step belongs to, to say "Round 2 of 3 · Circuit"
  const blockOf = new Map();
  for (const it of w.items) if (it.type === 'intervals') for (const s of it.steps) blockOf.set(s.id, it);

  $('preview-name').textContent = w.name || 'Untitled';
  const works = segs.filter((s) => s.type === 'work').length;
  const rests = segs.length - works;
  const approx = segs.some(isReps) ? '~' : '';
  $('preview-summary').textContent =
    `${works} work · ${rests} rest${rests === 1 ? '' : 's'} · ${approx}${fmt(totalOf(segs))}`;

  const list = $('preview-list');
  list.replaceChildren();
  let at = 0;
  let estimated = false;
  for (const s of segs) {
    const row = el('li', `preview-row is-${s.type}`);
    const text = el('span', 'list-text');
    text.appendChild(el('span', 'preview-label', s.label));
    const block = blockOf.get(s.stepId);
    if (block && s.round) {
      const name = isGenericName(block.name) ? '' : ` · ${block.name.trim()}`;
      text.appendChild(el('span', 'list-sub', `Round ${s.round} of ${block.rounds}${name}`));
    }
    row.append(
      el('span', 'preview-at', `${estimated ? '~' : ''}${fmt(at)}`),
      text,
      amountEl(s),
    );
    list.appendChild(row);
    at += s.dur;
    if (isReps(s)) estimated = true;
  }
  if (!segs.length) list.appendChild(el('li', 'empty-state', 'Nothing to do yet: this workout has no steps.'));
  $('preview-start').disabled = !hasWork(segs);
  $('preview-log').disabled = !hasWork(segs);
  show('preview');
}

$('preview-back').addEventListener('click', () => previewBack());
$('preview-start').addEventListener('click', () => previewing && startWorkout(previewing));
$('preview-log').addEventListener('click', () => {
  if (!previewing) return;
  const w = previewing;
  const back = previewBack;
  openDraft({ type: 'workout', plan: w, back: () => openPreview(w, { back }) });
});

// ----- Small popover menu (e.g. the ⋯ on a workout row) -----

let menuOpenFor = null;

function openMenu(anchor, entries) {
  closeMenu();
  const menu = $('menu');
  menu.replaceChildren(...entries.map(({ label, action }) => {
    const b = el('button', 'menu-item', label);
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.addEventListener('click', () => { closeMenu(); action(); });
    return b;
  }));
  menu.classList.remove('hidden');
  // Below the button, right-aligned with it (above it if there's no room below)
  const r = anchor.getBoundingClientRect();
  const m = menu.getBoundingClientRect();
  const below = r.bottom + 4 + m.height < window.innerHeight;
  menu.style.top = `${(below ? r.bottom + 4 : r.top - 4 - m.height) + window.scrollY}px`;
  menu.style.left = `${Math.max(8, r.right - m.width) + window.scrollX}px`;
  anchor.classList.add('active');
  anchor.setAttribute('aria-expanded', 'true');
  menuOpenFor = anchor;
  menu.firstElementChild?.focus({ preventScroll: true });
}

function closeMenu() {
  if (!menuOpenFor) return;
  $('menu').classList.add('hidden');
  menuOpenFor.classList.remove('active');
  menuOpenFor.setAttribute('aria-expanded', 'false');
  menuOpenFor = null;
}

document.addEventListener('pointerdown', (e) => {
  if (menuOpenFor && !$('menu').contains(e.target) && !menuOpenFor.contains(e.target)) closeMenu();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('scroll', closeMenu, { passive: true });

/** Move one array element from index `from` to index `to`. */
const moveItem = (arr, from, to) => arr.splice(to, 0, arr.splice(from, 1)[0]);

const HANDLE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg>';

/**
 * Drag a row by its handle: the row follows the finger and its siblings slide
 * out of the way. On release the DOM is reordered and onMove(from, to) called.
 * Rows may differ in height and be separated by a gap.
 *
 * The drag only starts once the finger has moved a few pixels, so the handle
 * can also be a normal button (a tap still fires "click"; after a drag the
 * click is swallowed).
 * collapse: while dragging, add .reordering to the list so items shrink to
 * one line (CSS); the page scrolls so the handle stays under the finger.
 */
const DRAG_THRESHOLD = 6;

function bindDragHandle(handle, item, onMove, { collapse = false } = {}) {
  handle.addEventListener('keydown', (e) => {
    const sib = e.key === 'ArrowUp' ? item.previousElementSibling : e.key === 'ArrowDown' ? item.nextElementSibling : null;
    if (!sib) return;
    e.preventDefault();
    const from = [...item.parentElement.children].indexOf(item);
    if (e.key === 'ArrowUp') sib.before(item); else sib.after(item);
    handle.focus();
    onMove(from, from + (e.key === 'ArrowUp' ? -1 : 1));
  });

  // Swallow the click that follows a drag, so a dragged chevron doesn't also toggle
  let draggedAt = 0;
  handle.addEventListener('click', (e) => {
    if (performance.now() - draggedAt < 400) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging (a tap still fires "click")
    e.stopPropagation(); // a step's handle inside intervals shouldn't drag the whole block
    handle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const list = item.parentElement;
    let started = false;
    let items, from, rects, gap, h, to, offset = 0;

    const begin = () => {
      started = true;
      if (collapse) {
        const before = handle.getBoundingClientRect().top;
        list.classList.add('reordering');
        window.scrollBy(0, handle.getBoundingClientRect().top - before);
        offset = before - handle.getBoundingClientRect().top; // what scrolling couldn't undo
      }
      items = [...list.children];
      from = to = items.indexOf(item);
      rects = items.map((n) => n.getBoundingClientRect());
      gap = items.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 0;
      h = rects[from].height + gap; // how far the others move to make room
      item.classList.add('dragging');
      items.forEach((n) => { if (n !== item) n.classList.add('shifting'); });
    };

    const move = (ev) => {
      if (!started) {
        if (Math.abs(ev.clientY - startY) < DRAG_THRESHOLD) return;
        begin();
      }
      const last = items.length - 1;
      const dy = Math.max(rects[0].top - rects[from].top,
        Math.min(rects[last].bottom - rects[from].bottom, ev.clientY - startY + offset));
      item.style.transform = `translateY(${dy}px)`;
      const center = rects[from].top + rects[from].height / 2 + dy;
      to = rects.findIndex((r) => center < r.bottom + gap / 2);
      if (to === -1) to = last;
      items.forEach((n, i) => {
        if (n === item) return;
        const shift = from < to && i > from && i <= to ? -h : to < from && i >= to && i < from ? h : 0;
        n.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };

    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (!started) return; // a tap: let the click through
      draggedAt = performance.now();
      items.forEach((n) => { n.classList.remove('dragging', 'shifting'); n.style.transform = ''; });
      if (to !== from) { if (to > from) items[to].after(item); else items[to].before(item); }
      if (collapse) {
        // Expand again, keeping the dropped item where the finger left it
        const before = handle.getBoundingClientRect().top;
        list.classList.remove('reordering');
        window.scrollBy(0, handle.getBoundingClientRect().top - before);
      }
      if (to !== from) onMove(from, to);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
}

// ----- Log tab: every completed workout, newest first, one row each, under its year -----

function openLog(focusDay) {
  editing = null;
  const now = new Date();
  $('log-stats').textContent =
    `${plural(workoutsThisWeek())} this week · ${workoutsInMonth(now.getFullYear(), now.getMonth())} this month · ${store.log.length} total`;

  const list = $('log-list');
  list.replaceChildren();
  if (!store.log.length) list.appendChild(el('div', 'empty-state', 'Finish a workout and it will show up here, or tap + to add one by hand.'));

  const seen = new Set(); // days that already have a row with their id (the calendar jumps to it)
  let year = null; // a heading starts each year's rows
  for (const e of [...store.log].sort((a, b) => b.endedAt - a.endedAt)) {
    const d = new Date(e.endedAt);
    if (d.getFullYear() !== year) {
      year = d.getFullYear();
      list.appendChild(el('h2', 'log-year', String(year)));
    }
    const k = dayKey(d);
    const open = el('button', 'log-entry');
    open.type = 'button';
    if (!seen.has(k)) { seen.add(k); open.id = `day-${k}`; }
    open.append(
      shortDate(e.endedAt),
      el('span', 'log-name', e.name),
      el('span', 'log-dur', durText(e.dur)),
      el('span', 'chev', '›'),
    );
    open.addEventListener('click', () => { entryScroll = window.scrollY; openEntry(e); });
    list.appendChild(open);
  }

  show('log');

  if (focusDay) {
    const target = $(`day-${focusDay}`);
    if (target) {
      target.scrollIntoView({ block: 'start' });
      target.classList.add('flash');
      setTimeout(() => target.classList.remove('flash'), 1200);
    }
  }
}

/** "5 Dec": a log row's date (the year is in the heading above it). */
const shortDate = (ms) => {
  const d = new Date(ms);
  return el('span', 'log-date', `${d.getDate()} ${d.toLocaleDateString('en', { month: 'short' })}`);
};
const clockTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** A log duration (ms), or "–" when it isn't known (a manual entry's dur: null). */
const durText = (ms) => (ms === null || ms === undefined ? '–' : fmt(ms / 1000));
/** "6 Dec, 14:05" (with the year when it isn't this one). */
const dateTimeText = (ms) => {
  const d = new Date(ms);
  return d.toLocaleString([], {
    day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
    hour: '2-digit', minute: '2-digit',
  });
};

// ----- One log entry: a run segment by segment, or what was entered by hand -----

let entryScroll = 0; // where the Log tab was scrolled to, to come back to it
let viewing = null; // the entry on screen

/**
 * A timer entry: every segment (all times in the log are ms), when it started
 * into the run, what it was, and how it went: time taken, reps done, skipped,
 * time paused in it. Above them, totals: active, planned, paused, reps.
 * A manual entry: what was entered (time, distance and pace, or the sets).
 * Under it, muted: when it was created and last modified.
 */
function openEntry(e) {
  viewing = e;
  const sec = (ms) => fmt(ms / 1000);
  const manual = e.type !== 'timer';
  const start = new Date(e.startedAt);
  const now = new Date();
  const known = e.dur !== null;
  $('entry-name').textContent = e.name;
  $('entry-when').textContent = `${start.toLocaleDateString([], {
    weekday: 'long', day: 'numeric', month: 'long', ...(start.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  })} · ${clockTime(e.startedAt)}${known ? ` – ${clockTime(e.endedAt)}` : ''}`;

  const segs = workDone(e);
  const reps = segs.reduce((a, s) => a + (s.type === 'work' && !s.skipped && s.reps > 0 ? s.reps : 0), 0);
  const stat = (value, label) => {
    const d = el('div', 'entry-stat');
    d.append(el('b', '', value), el('span', '', label));
    return d;
  };
  const stats = [];
  if (manual) {
    if (known) stats.push(stat(sec(e.dur), 'time'));
    if (e.distance !== undefined) stats.push(stat(`${e.distance} ${e.distUnit}`, 'distance'));
    if (known && e.dur > 0 && e.distance > 0) stats.push(stat(`${sec(e.dur / e.distance)}`, `per ${e.distUnit}`));
    if (e.type === 'workout') stats.push(stat(String(segs.length), segs.length === 1 ? 'set' : 'sets'));
  } else {
    const paused = e.endedAt - e.startedAt - e.dur;
    stats.push(stat(sec(e.dur), 'active'), stat(sec(e.planned), 'planned'));
    if (paused >= 1000) stats.push(stat(sec(paused), 'paused'));
  }
  if (reps) stats.push(stat(String(reps), 'reps'));
  $('entry-stats').replaceChildren(...stats);
  $('entry-stats').classList.toggle('hidden', !stats.length);

  // Rounds per step, to say "Round 2 of 3"
  const rounds = new Map();
  for (const s of segs) if (s.stepId && s.round) rounds.set(s.stepId, Math.max(rounds.get(s.stepId) || 0, s.round));

  const list = $('entry-list');
  list.replaceChildren();
  list.classList.toggle('hidden', e.type !== 'timer' && e.type !== 'workout');
  for (const s of segs) {
    const row = el('li', `preview-row is-${s.type}${s.skipped ? ' is-skipped' : ''}`);
    const text = el('span', 'list-text');
    text.appendChild(el('span', 'preview-label', s.label));
    const isRepSeg = s.type === 'work' && (s.reps > 0 || s.toFailure);
    const notes = [];
    if (s.round && rounds.get(s.stepId) > 1) notes.push(`Round ${s.round} of ${rounds.get(s.stepId)}`);
    if (s.toFailure) notes.push('To failure');
    if (s.skipped) notes.push(isRepSeg ? 'Skipped' : `Skipped · planned ${sec(s.planned)}`);
    const pausedIn = s.endedAt - s.startedAt - s.took;
    if (pausedIn >= 1000) notes.push(`Paused ${sec(pausedIn)}`);
    if (notes.length) text.appendChild(el('span', 'list-sub', notes.join(' · ')));

    // Rep steps lead with the reps (after the weight); the time they took goes underneath
    const amount = el('span', 'entry-amount');
    amount.appendChild(amountEl(s, isRepSeg ? (s.reps > 0 ? repsText(s.reps) : '–') : durText(s.took)));
    if (isRepSeg && s.took !== undefined) amount.appendChild(el('span', 'list-sub', sec(s.took)));

    // Manual sets have no times into the run
    row.append(...(manual ? [] : [el('span', 'preview-at', sec(s.startedAt - e.startedAt))]), text, amount);
    list.appendChild(row);
  }
  if (!segs.length) list.appendChild(el('li', 'empty-state', manual ? 'No sets logged.' : 'No step-by-step details for this run.'));

  $('entry-meta').textContent = [
    `Created ${dateTimeText(e.createdAt)}`,
    ...(e.editedAt ? [`Last modified ${dateTimeText(e.editedAt)}`] : []),
  ].join(' · ');
  show('entry');
}

$('entry-back').addEventListener('click', () => {
  openLog();
  window.scrollTo(0, entryScroll);
});
$('entry-edit').addEventListener('click', () => viewing && openDraft({ entry: viewing, back: () => openEntry(viewing) }));
armToConfirm($('entry-delete'), () => {
  if (!viewing) return;
  store.log = store.log.filter((x) => x.id !== viewing.id);
  saveLog();
  viewing = null;
  openLog();
  window.scrollTo(0, entryScroll);
}, 'Tap again to delete');

// ----- Adding and editing log entries -----
//
// One editor for both. A draft holds the values being edited; nothing is
// stored until Save. Manual entries: everything can change but the kind.
// Timer entries: only what was entered or assumed (names, reps, weights);
// times were measured, and which sets there were can't change either.
//
// A row of the editor ("set"):
//   { label, stepId?, round?, mode: 'time' | 'reps', secs, reps?, toFailure,
//     weighted, weight, unit, seg? }
// seg: for a timer entry, the log segment it corrects.

let draft = null;
let discardTimer = null; // the back button is armed to discard changes

/** The unit a new distance starts in: the one in the latest run that has one, else km. */
function defaultDistUnit() {
  return store.log.findLast((e) => e.distUnit)?.distUnit || DIST_UNITS[0];
}

/** A plan's work steps as sets, the way a run would go through them (rests dropped). */
function setsFromPlan(w) {
  return buildSegments(w).filter((s) => s.type === 'work').map((s) => ({
    label: s.label,
    ...(s.stepId && { stepId: s.stepId }),
    ...(s.round && { round: s.round }),
    mode: isReps(s) ? 'reps' : 'time',
    secs: isReps(s) ? 0 : s.dur,
    ...(s.reps && { reps: s.reps }), // a set to failure starts blank: there's no count to assume
    toFailure: !!s.toFailure,
    weighted: s.weight !== undefined,
    weight: s.weight || 0,
    unit: s.unit || defaultUnit(),
  }));
}

/** A logged work segment (timer or manual) as a set. */
function setFromSeg(g, { keepSeg = false } = {}) {
  const reps = g.reps > 0 || g.toFailure;
  return {
    label: g.label,
    ...(g.stepId && { stepId: g.stepId }),
    ...(g.round && { round: g.round }),
    mode: reps ? 'reps' : 'time',
    secs: g.took ? Math.round(g.took / 1000) : 0,
    ...(g.reps > 0 && { reps: g.reps }),
    toFailure: !!g.toFailure,
    weighted: g.weight !== undefined,
    weight: g.weight || 0,
    unit: g.unit || defaultUnit(),
    ...(keepSeg && { seg: g }),
  };
}

/** An editor row as a LogSet (a hand-entered workout's set): took only for a timed set. */
function setToLog(r) {
  return {
    type: 'work',
    label: r.label.trim() || 'Work',
    ...(r.stepId && { stepId: r.stepId }),
    ...(r.round && { round: r.round }),
    ...(r.mode === 'reps'
      ? { ...(r.reps > 0 && { reps: r.reps }), ...(r.toFailure && { toFailure: true }) }
      : { took: r.secs * 1000 }),
    ...(r.weighted && r.weight > 0 && { weight: r.weight, unit: r.unit }),
  };
}

/**
 * Open the entry editor.
 *   { entry }        edit a saved entry (timer or manual)
 *   { type, plan? }  a new entry by hand (a type in MANUAL_TYPES); a workout can start from a plan
 * back(): where Back (and Save, for a new entry: then the entry is shown) go.
 */
function openDraft({ entry, type, plan, back }) {
  if (entry) {
    draft = {
      entry,
      type: entry.type,
      name: entry.name,
      startedAt: entry.startedAt,
      dur: entry.dur,
      distance: entry.distance === undefined ? '' : String(entry.distance),
      distUnit: entry.distUnit || defaultDistUnit(),
      // A timer entry's rests aren't shown: nothing in them was entered
      sets: workDone(entry).filter((g) => g.type === 'work').map((g) => setFromSeg(g, { keepSeg: entry.type === 'timer' })),
    };
  } else {
    draft = {
      entry: null,
      type,
      name: plan ? plan.name || 'Untitled' : MANUAL_TYPES[type].name,
      startedAt: Date.now(),
      dur: plan ? planDuration(plan) * 1000 : null, // the plan's estimate, rests included
      distance: '',
      distUnit: defaultDistUnit(),
      ...(plan && { workoutId: plan.id }),
      sets: plan ? setsFromPlan(plan) : [],
    };
  }
  draft.back = back;
  draft.lastDur = draft.dur; // what "Don't know" goes back to
  draft.saved = draftState();
  renderDraft();
  show('logedit');
}

/** The draft's values, to tell whether anything changed. */
const draftState = () => JSON.stringify({
  name: draft.name, startedAt: draft.startedAt, dur: draft.dur, distance: draft.distance,
  distUnit: draft.distUnit, sets: draft.sets.map(({ seg, ...r }) => r),
});
const draftChanged = () => draftState() !== draft.saved;

/** A timestamp (ms) as a datetime-local value, in local time. */
const toLocalInput = (ms) => {
  const d = new Date(ms);
  return `${dayKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

function renderDraft() {
  const d = draft;
  const manual = d.type !== 'timer';
  disarmDiscard();
  $('logedit-name').value = d.name;
  $('logedit-name').placeholder = d.type === 'workout' || d.type === 'timer' ? 'Workout name' : MANUAL_TYPES[d.type].label;
  $('logedit-fields').classList.toggle('hidden', !manual); // a timer entry's times were measured
  $('logedit-when').value = toLocalInput(d.startedAt);
  $('logedit-when').max = toLocalInput(Date.now());
  paintDraftDur();
  $('field-dist').classList.toggle('hidden', !MANUAL_TYPES[d.type]?.distance);
  $('logedit-dist').value = d.distance;
  paintDistUnit();
  $('logedit-sets-section').classList.toggle('hidden', d.type !== 'timer' && !MANUAL_TYPES[d.type].sets);
  $('logedit-add-set').classList.toggle('hidden', !manual);
  $('logedit-note').classList.toggle('hidden', manual);
  $('logedit-save').textContent = d.entry ? 'Save' : 'Add to log';
  renderSets();
}

function paintDraftDur() {
  const known = draft.dur !== null;
  const btn = $('logedit-dur');
  btn.textContent = known ? fmt(draft.dur / 1000) : '–';
  btn.classList.toggle('unset', !known);
  const chip = $('logedit-dur-unknown');
  chip.classList.toggle('on', !known);
  chip.setAttribute('aria-pressed', String(!known));
}

function paintDistUnit() {
  const seg = $('logedit-dist-unit');
  seg.replaceChildren(...DIST_UNITS.map((u) => {
    const b = el('button', u === draft.distUnit ? 'on' : '', u);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(u === draft.distUnit));
    b.addEventListener('click', () => { draft.distUnit = u; paintDistUnit(); });
    return b;
  }));
}

function renderSets() {
  const list = $('logedit-sets');
  list.replaceChildren(...draft.sets.map((r) => renderSetRow(r)));
  $('logedit-sets-empty').classList.toggle('hidden', draft.sets.length > 0);
}

/** One set: the editor's step row (icon · name · weight · amount · delete). */
function renderSetRow(r) {
  const fixed = draft.type === 'timer';
  const row = clone('step-tpl');
  row.classList.add('item');
  const name = row.querySelector('.step-name');
  name.value = r.label;
  name.placeholder = 'Exercise';
  name.addEventListener('input', () => { r.label = name.value; });

  // To failure: said next to the name, since the amount shows the reps done
  const note = el('span', 'set-note', 'to failure');
  name.after(note);
  const paintNote = () => note.classList.toggle('hidden', !(r.mode === 'reps' && r.toFailure));
  paintNote();

  // The icon switches Work ↔ Weighted work (there are no rests in a log)
  const kind = row.querySelector('.kind');
  const weightBtn = row.querySelector('.weight');
  const paintWeight = () => {
    kind.classList.toggle('is-weighted', r.weighted);
    kind.setAttribute('aria-label', `${r.weighted ? 'Weighted work' : 'Work'} (tap to change)`);
    weightBtn.classList.toggle('hidden', !r.weighted);
    weightBtn.classList.toggle('unset', !(r.weight > 0));
    weightBtn.replaceChildren(r.weight > 0 ? String(r.weight) : '–', el('span', 'pill-unit', r.unit));
  };
  paintWeight();
  kind.addEventListener('click', () => { r.weighted = !r.weighted; paintWeight(); });
  weightBtn.addEventListener('click', () => {
    openWeightPicker({
      title: labelOf('work', r.label),
      anchor: weightBtn,
      weight: r.weight,
      unit: r.unit,
      onChange: ({ weight, unit }) => { Object.assign(r, { weight, unit }); paintWeight(); },
    });
  });

  const amount = row.querySelector('.dur');
  const paintAmount = () => {
    const isRep = r.mode === 'reps';
    const unset = isRep ? !(r.reps > 0) : !(r.secs > 0);
    amount.classList.toggle('reps', isRep);
    amount.classList.toggle('unset', unset);
    if (isRep) amount.replaceChildren(unset ? '–' : String(r.reps), el('span', 'pill-unit', r.reps === 1 ? 'rep' : 'reps'));
    else amount.textContent = unset ? 'Set' : fmt(r.secs);
    paintNote();
  };
  paintAmount();
  // A timer entry's timed sets were measured: their time can't change
  amount.disabled = fixed && r.mode === 'time';
  amount.addEventListener('click', () => {
    let shownReps = r.reps > 0 ? r.reps : (r.stepId && lastLoggedReps(r.stepId)) || DEFAULT_REPS;
    const views = {
      reps: () => ({
        columns: [{ values: range(1, MAX_REPS), index: clamp(shownReps, 1, MAX_REPS) - 1, group: 'Reps', wide: true }],
        onChange: ([n]) => { shownReps = n; r.reps = n; paintAmount(); },
        ...(!fixed && {
          footer: {
            text: r.toFailure ? 'To failure ✓' : 'Was it to failure?',
            onClick: () => { r.toFailure = !r.toFailure; paintAmount(); return views.reps(); },
          },
        }),
      }),
      time: () => ({
        columns: [
          { values: range(0, 60), index: Math.min(60, Math.floor(r.secs / 60)), label: 'min' },
          secColumn(r.secs),
        ],
        onChange: ([m, sec]) => { r.secs = clamp(m * 60 + sec, 0, 3600); paintAmount(); },
      }),
    };
    openPicker({
      title: labelOf('work', r.label),
      anchor: amount,
      ...views[r.mode](),
      ...(!fixed && {
        modes: {
          options: { time: 'Time', reps: 'Reps' },
          current: r.mode,
          onSelect: (key) => { r.mode = key; paintAmount(); return views[key](); },
        },
      }),
      // Reps not entered yet (a set to failure): closing keeps what the wheel shows
      onClose: () => { if (r.mode === 'reps' && !(r.reps > 0)) { r.reps = shownReps; paintAmount(); } },
    });
  });

  const handle = row.querySelector('.drag-handle');
  const del = row.querySelector('[data-act="delete"]');
  if (fixed) {
    handle.style.visibility = 'hidden'; // keeps the columns lined up
    del.style.visibility = 'hidden';
  } else {
    bindDragHandle(handle, row, (from, to) => moveItem(draft.sets, from, to));
    armToConfirm(del, () => {
      draft.sets.splice(draft.sets.indexOf(r), 1);
      renderSets();
    });
  }
  return row;
}

$('logedit-name').addEventListener('input', (e) => { draft.name = e.target.value; });
$('logedit-when').addEventListener('change', (e) => {
  const t = new Date(e.target.value).getTime();
  if (Number.isFinite(t)) draft.startedAt = t;
  else e.target.value = toLocalInput(draft.startedAt); // cleared: keep what it was
});
$('logedit-dur').addEventListener('click', () => {
  const btn = $('logedit-dur');
  const sec = Math.round((draft.dur ?? draft.lastDur ?? 0) / 1000);
  openPicker({
    title: 'Duration',
    anchor: btn,
    columns: [
      { values: range(0, 23), index: Math.min(23, Math.floor(sec / 3600)), label: 'hours' },
      { values: range(0, 59), index: Math.floor((sec % 3600) / 60), label: 'min' },
      { values: range(0, 59), index: sec % 60, format: pad2, label: 'sec' },
    ],
    onChange: ([h, m, s]) => {
      draft.dur = (h * 3600 + m * 60 + s) * 1000;
      draft.lastDur = draft.dur;
      paintDraftDur();
    },
    // Opened from "don't know": closing keeps what the wheels show
    onClose: () => { if (draft.dur === null && sec > 0) { draft.dur = sec * 1000; paintDraftDur(); } },
  });
});
$('logedit-dur-unknown').addEventListener('click', () => {
  if (draft.dur !== null) { draft.lastDur = draft.dur; draft.dur = null; } else draft.dur = draft.lastDur ?? null;
  paintDraftDur();
  if (draft.dur === null && !draft.lastDur) $('logedit-dur').click(); // nothing to go back to: pick one
});
$('logedit-dist').addEventListener('input', (e) => { draft.distance = e.target.value; });
$('logedit-add-set').addEventListener('click', () => {
  draft.sets.push({ label: '', mode: 'reps', secs: 0, toFailure: false, weighted: false, weight: 0, unit: defaultUnit() });
  renderSets();
  const name = $('logedit-sets').lastElementChild.querySelector('.step-name');
  name.scrollIntoView({ block: 'center', behavior: 'smooth' });
  focusName(name);
});

/** "5.2" or "5,2" → 5.2 (two decimals at most); '' → undefined; anything else → NaN. */
function parseDecimal(text) {
  const t = text.trim().replace(',', '.');
  if (!t) return undefined;
  if (!/^\d*\.?\d*$/.test(t) || t === '.') return NaN;
  return Math.round(parseFloat(t) * 100) / 100;
}

function saveDraft() {
  const d = draft;
  $('toast').classList.add('hidden'); // an earlier "fill this in" no longer applies
  if (d.entry && !draftChanged()) return d.back();

  if (d.type === 'timer') {
    const e = d.entry;
    e.name = d.name.trim() || e.name;
    for (const r of d.sets) {
      const g = r.seg;
      g.label = r.label.trim() || g.label;
      if (r.mode === 'reps' && r.reps > 0) g.reps = r.reps;
      if (r.weighted && r.weight > 0) Object.assign(g, { weight: r.weight, unit: r.unit });
      else { delete g.weight; delete g.unit; }
    }
    e.editedAt = Date.now();
    saveLog();
    return openEntry(e);
  }

  const t = MANUAL_TYPES[d.type];
  const missing = t.sets ? d.sets.findIndex((r) => (r.mode === 'reps' ? !(r.reps > 0) : !(r.secs > 0))) : -1;
  if (missing !== -1) {
    const r = d.sets[missing];
    toast(r.toFailure ? 'Fill in the reps done in each set to failure, or remove the set.'
      : 'Every set needs its reps or time. Fill it in, or remove the set.', { error: true });
    const row = $('logedit-sets').children[missing];
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 900);
    return;
  }
  const distance = t.distance ? parseDecimal(d.distance) : undefined;
  if (Number.isNaN(distance)) {
    toast('The distance should be a number, like 5.2', { error: true });
    return $('logedit-dist').focus();
  }

  const fields = {
    name: d.name.trim() || t.name || 'Untitled',
    startedAt: d.startedAt,
    endedAt: d.startedAt + (d.dur ?? 0),
    dur: d.dur,
    ...(t.sets && { sets: d.sets.map(setToLog) }),
    ...(distance !== undefined && { distance, distUnit: d.distUnit }),
  };
  let e = d.entry;
  if (e) {
    delete e.distance; // may have been cleared
    delete e.distUnit;
    Object.assign(e, fields, { editedAt: Date.now() });
  } else {
    e = {
      id: uid(), type: d.type,
      ...(d.workoutId && { workoutId: d.workoutId }),
      ...fields, createdAt: Date.now(),
    };
    store.log.push(e);
    entryScroll = 0;
  }
  store.log.sort((a, b) => a.endedAt - b.endedAt); // stored oldest first
  saveLog();
  openEntry(e);
}

$('logedit-save').addEventListener('click', saveDraft);

/** Back: leaves at once, unless something changed; then a second tap is needed. */
function disarmDiscard() {
  clearTimeout(discardTimer);
  discardTimer = null;
  const btn = $('logedit-back');
  btn.classList.remove('armed');
  btn.textContent = '‹';
}
$('logedit-back').addEventListener('click', () => {
  if (!draftChanged() || discardTimer) {
    disarmDiscard();
    return draft.back();
  }
  const btn = $('logedit-back');
  btn.classList.add('armed');
  btn.textContent = 'Discard?';
  discardTimer = setTimeout(disarmDiscard, 3000);
});

$('log-add').addEventListener('click', () => {
  const btn = $('log-add');
  if (menuOpenFor === btn) return closeMenu();
  const back = () => openLog();
  const pickWorkout = () => openMenu(btn, [
    { label: 'From scratch', action: () => openDraft({ type: 'workout', back }) },
    ...store.workouts.filter((w) => hasWork(buildSegments(w)))
      .map((w) => ({ label: w.name || 'Untitled', action: () => openDraft({ type: 'workout', plan: w, back }) })),
  ]);
  openMenu(btn, Object.entries(MANUAL_TYPES).map(([type, { label }]) => ({
    label,
    action: type === 'workout' ? pickWorkout : () => openDraft({ type, back }),
  })));
});

$('log-more').addEventListener('click', () => {
  const btn = $('log-more');
  if (menuOpenFor === btn) return closeMenu();
  openMenu(btn, [
    ...(store.log.length ? [{ label: 'Export log', action: exportLog }] : []),
    { label: 'Import log…', action: () => pickFile(importLog) },
  ]);
});

// ---------------------------------------------------------------------------
// Import / export (JSON files)
//
// { app: 'workout-timer', version, exportedAt, workouts?: Workout[], log?: LogEntry[] }
// `version` is the SCHEMA_VERSION the data is in; an older file is brought up
// to date with MIGRATIONS, a newer one is refused.
// ---------------------------------------------------------------------------

const EXPORT_APP = 'workout-timer';

/** Save a JSON file: the share sheet on phones (iOS can't "download"), a download elsewhere. */
function exportFile(filename, payload) {
  const text = JSON.stringify({ app: EXPORT_APP, version: SCHEMA_VERSION, exportedAt: new Date().toISOString(), ...payload }, null, 2);
  const file = new File([text], filename, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {}); // cancelled: nothing to do
    return;
  }
  const a = el('a');
  a.href = URL.createObjectURL(file);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const slug = (s) => (s || 'workout').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workout';

function exportWorkout(w) {
  exportFile(`${slug(w.name)}.workout.json`, { workouts: [w] });
}

function exportLog() {
  exportFile(`workout-log-${dayKey(new Date())}.json`, { log: store.log });
}

/**
 * Ask for a file and pass its text to onText. Errors it throws are shown.
 * With { multiple: true }, several files can be picked and onText gets
 * [{ name, text }] for all of them instead.
 */
function pickFile(onText, { multiple = false } = {}) {
  const input = $('import-file');
  input.value = '';
  input.multiple = multiple;
  input.onchange = async () => {
    const files = [...input.files];
    if (!files.length) return;
    try {
      if (multiple) onText(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))));
      else onText(await files[0].text());
    } catch (e) { toast(e.message, { error: true }); }
  };
  input.click();
}

/** Parse an exported file and return data[key], or throw an Error saying what's wrong. */
function readExport(text, key, valid) {
  let data;
  try { data = JSON.parse(text); } catch (_) { throw new Error("That file isn't valid JSON."); }
  if (data?.app !== EXPORT_APP) throw new Error("That file wasn't exported from this app.");
  if (!Number.isInteger(data.version) || data.version < 1) throw new Error("That file wasn't exported from this app.");
  if (data.version > SCHEMA_VERSION) {
    throw new Error('That file comes from a newer version of the app. Update the app, then try again.');
  }
  let list = data[key];
  if (!Array.isArray(list)) throw new Error(key === 'log' ? 'That file has no log in it.' : 'That file has no workouts in it.');
  // An older file: bring it up to date the same way stored data is, one
  // version at a time (a migration may replace the lists, so read them back)
  if (data.version < SCHEMA_VERSION) {
    const upgraded = { workouts: key === 'workouts' ? list : [], log: key === 'log' ? list : [] };
    try {
      for (let v = data.version; v < SCHEMA_VERSION; v++) MIGRATIONS[v](upgraded);
    } catch (_) { throw new Error('That file is damaged: some of its data is not in the expected shape.'); }
    list = upgraded[key];
  }
  if (!list.every(valid)) throw new Error('That file is damaged: some of its data is not in the expected shape.');
  return list;
}

const isStr = (v) => typeof v === 'string';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isCount = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;

function validStep(s) {
  if (!s || !isStr(s.id) || !isNum(s.dur) || s.dur < 0) return false;
  if (s.type === 'rest') return true;
  return s.type === 'work' && isStr(s.name)
    && (s.reps === undefined || isCount(s.reps, MAX_REPS))
    && (s.toFailure === undefined || (s.toFailure === true && s.reps === undefined))
    && (s.weight === undefined ? s.unit === undefined
      : isNum(s.weight) && s.weight >= 0 && s.weight <= MAX_WEIGHT && UNITS.includes(s.unit));
}

function validWorkout(w) {
  return !!w && isStr(w.id) && isStr(w.name) && Array.isArray(w.items) && w.items.every((it) => validStep(it) || (
    it?.type === 'intervals' && isStr(it.id) && isStr(it.name) && isCount(it.rounds, 99)
    && isNum(it.restBetween) && it.restBetween >= 0
    && Array.isArray(it.steps) && it.steps.length > 0 && it.steps.every(validStep)));
}

/** A log entry in the shape of its type (see the LogEntry types in docs/data-model.md). */
function validLogEntry(e) {
  if (!e || !isStr(e.id) || !isStr(e.name) || ![e.startedAt, e.endedAt, e.createdAt].every(isNum)) return false;
  if (e.editedAt !== undefined && !isNum(e.editedAt)) return false;
  const optional = (v, ok) => v === undefined || ok(v);
  const handDur = isNum(e.dur) ? e.dur >= 0 : e.dur === null; // by hand: may be "don't know"
  switch (e.type) {
    case 'timer':
      return isStr(e.workoutId) && isStr(e.status) && isNum(e.planned) && isNum(e.dur) && Array.isArray(e.segs);
    case 'workout':
      return handDur && optional(e.workoutId, isStr) && Array.isArray(e.sets) && e.sets.every(validLogSet);
    case 'run':
      return handDur && (e.distance === undefined ? e.distUnit === undefined
        : isNum(e.distance) && e.distance >= 0 && DIST_UNITS.includes(e.distUnit));
    case 'surf':
      return handDur;
    default:
      return false;
  }
}

/** A hand-entered workout's set (LogSet): an amount in reps or time, maybe a weight. */
function validLogSet(s) {
  return !!s && s.type === 'work' && isStr(s.label)
    && (s.reps === undefined ? isNum(s.took) && s.took > 0 : isCount(s.reps, MAX_REPS))
    && (s.toFailure === undefined || (s.toFailure === true && s.reps !== undefined))
    && (s.weight === undefined ? s.unit === undefined
      : isNum(s.weight) && s.weight > 0 && s.weight <= MAX_WEIGHT && UNITS.includes(s.unit));
}

/** Every id in a workout: its own, its items' and their steps'. */
const idsOf = (w) => [w.id, ...w.items.flatMap((it) => [it.id, ...(it.steps || []).map((s) => s.id)])];

/**
 * Add the files' workouts as new workouts at the end of the list. They keep
 * their ids (so an imported log still points at them) unless one is already
 * taken, e.g. the same workout imported twice: then the copy gets fresh ids.
 * A file that can't be read is skipped; the others are still imported.
 */
function importWorkouts(files) {
  const list = [];
  const failed = [];
  for (const { name, text } of files) {
    try {
      const ws = readExport(text, 'workouts', validWorkout);
      if (!ws.length) throw new Error('That file has no workouts in it.');
      list.push(...ws);
    } catch (e) { failed.push({ name, message: e.message }); }
  }
  if (!list.length) {
    throw new Error(failed.length === 1 ? failed[0].message
      : `None of those files could be imported. ${failed[0].name}: ${failed[0].message}`);
  }
  const taken = new Set(store.workouts.flatMap(idsOf));
  const added = list.map((w) => {
    const ids = idsOf(w);
    if (ids.some((id) => taken.has(id)) || new Set(ids).size !== ids.length) reId(w);
    idsOf(w).forEach((id) => taken.add(id));
    return w;
  });
  store.workouts.push(...added);
  save();
  openWorkouts();
  for (const w of added) {
    const row = $('workout-list').querySelector(`[data-id="${w.id}"]`);
    row?.classList.add('flash');
    setTimeout(() => row?.classList.remove('flash'), 900);
  }
  $('workout-list').lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const msg = added.length === 1 ? `Imported “${added[0].name || 'Untitled'}”` : `Imported ${added.length} workouts`;
  if (!failed.length) return toast(msg);
  const which = failed.length === 1 ? failed[0].name : `${failed.length} files`;
  toast(`${msg}. Skipped ${which}: ${failed.length === 1 ? failed[0].message : 'they could not be read.'}`, { error: true });
}

/**
 * Merge the file's entries into the log. Entries already in it (same id) are
 * skipped, so importing the same file twice changes nothing.
 */
function importLog(text) {
  const list = readExport(text, 'log', validLogEntry);
  const have = new Set(store.log.map((e) => e.id));
  const added = list.filter((e) => !have.has(e.id) && have.add(e.id));
  if (added.length) {
    store.log.push(...added);
    store.log.sort((a, b) => a.endedAt - b.endedAt); // stored oldest first
    saveLog();
  }
  openLog();
  const entries = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
  const skipped = list.length - added.length;
  toast(!added.length ? 'Nothing new: everything in that file is already in the log'
    : `Imported ${entries(added.length)}${skipped ? ` (${skipped} already in the log)` : ''}`);
}

$('import-workout').addEventListener('click', () => pickFile(importWorkouts, { multiple: true }));

// ----- Toast: a short message near the bottom of the screen -----

let toastTimer = null;
function toast(message, { error = false } = {}) {
  const t = $('toast');
  t.textContent = message;
  t.classList.toggle('error', error);
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), error ? 5000 : 3000);
}

// ----- Editor -----

// The editor changes the stored workout directly; every edit is saved right away.
let editing = null;

/** collapse: start with every intervals block folded (for an overview). */
function openEditor(id, { collapse = true } = {}) {
  editing = findWorkout(id);
  if (!editing) return openWorkouts();
  collapsed.clear();
  if (collapse) for (const it of editing.items) if (it.type === 'intervals') collapsed.add(it.id);
  renderEditor();
  show('edit');
}

/** A value changed: save and refresh the totals. */
function edited() {
  save();
  if (editing) updateSummaries();
}

/** Items were added, removed or moved: save and redraw. */
function structureChanged() {
  save();
  renderEditor();
}

/**
 * Two-tap confirm: the first tap turns the button into a red "Delete", the
 * second one runs onConfirm. Tapping anywhere else, or waiting 3s, undoes it.
 */
function armToConfirm(btn, onConfirm, label = 'Delete') {
  const original = btn.innerHTML;
  let timer = null;
  const outside = (e) => { if (!btn.contains(e.target)) disarm(); };
  function disarm() {
    clearTimeout(timer);
    timer = null;
    btn.classList.remove('armed');
    btn.innerHTML = original;
    document.removeEventListener('pointerdown', outside, true);
  }
  btn.addEventListener('click', () => {
    if (!timer) {
      btn.classList.add('armed');
      btn.textContent = label;
      timer = setTimeout(disarm, 3000);
      document.addEventListener('pointerdown', outside, true);
      return;
    }
    disarm();
    onConfirm();
  });
}

/** Trash button that removes `obj` from `list` (two taps). */
function bindDelete(btn, list, obj) {
  armToConfirm(btn, () => {
    const i = list.indexOf(obj);
    if (i !== -1) { list.splice(i, 1); structureChanged(); }
  });
}

/**
 * Changing a step's kind drops the fields the new kind doesn't have (a rest
 * has no name or reps, plain work has no weight). They are kept here (in
 * memory, by step id) so changing back restores them while the app stays open.
 */
const changedAway = new Map();
const WORK_FIELDS = ['name', 'reps', 'toFailure', 'weight', 'unit'];

/** Make a step Work, Weighted work or Rest, in place (keeps its id and position). */
function setKind(s, kind) {
  const kept = { ...changedAway.get(s.id) };
  for (const k of WORK_FIELDS) if (s[k] !== undefined) kept[k] = s[k];
  changedAway.set(s.id, kept);
  for (const k of WORK_FIELDS) delete s[k];
  if (kind === 'rest') { s.type = 'rest'; return; }
  s.type = 'work';
  s.name = kept.name ?? '';
  if (kept.reps) s.reps = kept.reps;
  if (kept.toFailure) s.toFailure = true;
  if (kind === 'weighted') {
    s.weight = kept.weight ?? 0; // 0: not set yet
    s.unit = kept.unit || defaultUnit();
  }
}

/** A Work/Rest row: used both as a top-level item and inside intervals. */
function renderStep(s, list, { minCount = 0, parentName = '' } = {}) {
  const row = clone('step-tpl');
  const stepName = row.querySelector('.step-name');
  const kind = row.querySelector('.kind');
  let paintAmount = () => {};
  let paintWeight = () => {};
  const paintKind = () => {
    paintAmount(); // a rest never counts reps
    paintWeight();
    stepName.value = s.name ?? '';
    const k = kindOf(s);
    kind.classList.toggle('is-rest', k === 'rest');
    kind.classList.toggle('is-weighted', k === 'weighted');
    kind.setAttribute('aria-label', `${KIND_NAMES[k]} (tap to change)`);
    row.classList.toggle('is-rest', k === 'rest');
    stepName.placeholder = isGenericName(parentName) ? 'Exercise' : parentName.trim();
  };
  paintKind();
  // The icon says what kind of step it is; tapping it offers the others
  kind.setAttribute('aria-haspopup', 'menu');
  kind.addEventListener('click', () => {
    if (menuOpenFor === kind) return closeMenu();
    openMenu(kind, Object.entries(KIND_NAMES).filter(([k]) => k !== kindOf(s)).map(([k, label]) => ({
      label,
      action: () => { setKind(s, k); paintKind(); edited(); },
    })));
  });

  stepName.addEventListener('input', () => { s.name = stepName.value; save(); });

  paintAmount = bindStepAmount(row.querySelector('.dur'), s);
  paintWeight = bindStepWeight(row.querySelector('.weight'), s);

  const del = row.querySelector('[data-act="delete"]');
  del.disabled = list.length <= minCount;
  bindDelete(del, list, s);
  bindDragHandle(row.querySelector('.drag-handle'), row, (from, to) => { moveItem(list, from, to); structureChanged(); },
    { collapse: list === editing.items });
  return row;
}

/** "<b>5</b> rounds": a value followed by a muted word. */
function renderStat(btn, value, unit) {
  btn.querySelector('.stat-value').textContent = value;
  btn.querySelector('.stat-unit').textContent = unit;
}

function renderIntervals(it, list) {
  const node = clone('intervals-tpl');

  const name = node.querySelector('.block-name');
  name.value = it.name;

  const paintCollapsed = () => {
    const on = collapsed.has(it.id);
    node.classList.toggle('collapsed', on);
    node.querySelector('.collapse-btn').setAttribute('aria-expanded', String(!on));
  };
  paintCollapsed();
  const toggle = () => {
    setCollapsed(it.id, !collapsed.has(it.id));
    paintCollapsed();
    };
  // The chevron folds/unfolds on tap and reorders on drag (see bindDragHandle)
  node.querySelector('.collapse-btn').addEventListener('click', toggle);
  // A collapsed block also opens when tapped anywhere on its row
  node.querySelector('.block-head').addEventListener('click', (e) => {
    if (collapsed.has(it.id) && !e.target.closest('.collapse-btn, .trash')) toggle();
  });
  name.addEventListener('input', () => { it.name = name.value; save(); });

  // "5 rounds · 0:30 rest between": two tappable values with small labels
  const roundsBtn = node.querySelector('.stat-rounds');
  const restBtn = node.querySelector('.stat-rest');
  restBtn.classList.toggle('hidden', it.rounds < 2); // no rounds to rest between
  bindCount(roundsBtn, 'Rounds', () => it.rounds, (n) => {
    it.rounds = n;
    restBtn.classList.toggle('hidden', n < 2);
  }, 1, 99, { render: (n) => renderStat(roundsBtn, n, n === 1 ? 'round' : 'rounds') });
  bindDuration(restBtn, 'Rest between rounds', () => it.restBetween, (v) => { it.restBetween = v; }, 3600,
    { render: (v) => renderStat(restBtn, v ? fmt(v) : 'No', 'rest') });

  const stepsEl = node.querySelector('.steps');
  for (const s of it.steps) stepsEl.appendChild(renderStep(s, it.steps, { minCount: 1, parentName: it.name }));

  node.querySelectorAll('[data-add-step]').forEach((btn) => btn.addEventListener('click', () => {
    const step = NEW_STEP[btn.dataset.addStep]();
    it.steps.push(step);
    structureChanged();
    if (step.type === 'work') {
      const names = $('items').querySelector(`[data-id="${it.id}"]`).querySelectorAll('.step-name');
      focusName(names[names.length - 1]);
    }
  }));

  bindDelete(node.querySelector('.block-head [data-act="delete"]'), list, it);
  bindDragHandle(node.querySelector('.collapse-btn'), node,
    (from, to) => { moveItem(list, from, to); structureChanged(); }, { collapse: true });
  return node;
}

function renderEditor() {
  const w = editing;
  $('wo-name').value = w.name;

  const container = $('items');
  container.replaceChildren();

  for (const it of w.items) {
    const node = isStep(it) ? renderStep(it, w.items) : renderIntervals(it, w.items);
    node.classList.add('item');
    node.dataset.id = it.id;
    container.appendChild(node);
  }
  $('items-empty').classList.toggle('hidden', w.items.length > 0);

  updateSummaries();
}

function updateSummaries() {
  const w = editing;
  for (const it of w.items) {
    if (isStep(it)) continue;
    const node = $('items').querySelector(`[data-id="${it.id}"]`);
    node.querySelector('.head-meta').textContent = fmt(itemDuration(it));
  }
  $('total-time').textContent = fmt(planDuration(w));
}

$('wo-name').addEventListener('input', (e) => { editing.name = e.target.value; save(); });
$('wo-name').addEventListener('change', (e) => {
  if (!editing.name.trim()) { editing.name = 'Untitled'; e.target.value = editing.name; save(); }
});

$('edit-back').addEventListener('click', openWorkouts);

// ----- Collapsing intervals (view state only, not part of the workout) -----
// Opening a workout starts with every block collapsed, for an overview;
// blocks added while editing start expanded.

const collapsed = new Set();

function setCollapsed(id, on) {
  if (on) collapsed.add(id); else collapsed.delete(id);
}

/** Focus a name field with its text selected, so typing replaces the default name. */
function focusName(input) {
  input.focus({ preventScroll: true });
  input.select();
}

// New work steps start with no name: the field shows a placeholder to type over

/** New steps inside an Intervals block (shorter rests than at the top level). */
const NEW_STEP = {
  work: () => work('', 0),
  weighted: () => NEW_ITEM.weighted(),
  rest: () => rest(15),
};

const NEW_ITEM = {
  work: () => work('', 0),
  weighted: () => ({ ...work('', 0), weight: 0, unit: defaultUnit() }),
  rest: () => rest(30),
  intervals: () => intervals(nextIntervalName(editing.items), 5, 15, [work('', 0)]),
};

document.querySelectorAll('[data-add]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const it = NEW_ITEM[btn.dataset.add]();
    editing.items.push(it);
    structureChanged();
    const node = $('items').lastElementChild;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.classList.add('flash');
    setTimeout(() => node.classList.remove('flash'), 900);
    if (it.type === 'work') focusName(node.querySelector('.step-name'));
  });
});

/** Fresh ids for a copied workout, so the copy's history stays its own. */
function reId(w) {
  w.id = uid();
  for (const it of w.items) {
    it.id = uid();
    if (it.steps) for (const s of it.steps) s.id = uid();
  }
  return w;
}

// ----- Running / done -----

$('pause').addEventListener('click', mainAction);
$('skip').addEventListener('click', skipSegment);
$('stop').addEventListener('click', stopWorkout);
$('done-back').addEventListener('click', goBack);

openHome();

// ---------------------------------------------------------------------------
// Service worker (offline / installable)
// ---------------------------------------------------------------------------

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
