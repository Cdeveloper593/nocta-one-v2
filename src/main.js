import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/hanken-grotesk/index.css';

import { Stage } from './scene/stage.js';
import { Giant } from './giant.js';
import { Waves } from './waves.js';
import { Callouts } from './callouts.js';
import { Atmosphere, weightAt } from './atmosphere.js';
import { readMoods, mixMood, moodAt } from './moods.js';
import { labToRgb } from './lib/color.js';
import { blend, poseAt } from './poses.js';
import { COUNT_MS, countText } from './count.js';
import { clamp, lerp, smooth, damp, token, rgb, hex, css } from './lib/util.js';

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ------------------------------------------------------------------ tokens the 3D scene reads */

const FINISH_NAMES = ['glacier', 'abyss', 'tide'];
const FINISH_NOTES = [
  'Silver anodising over frost-grey leather',
  'Black anodising over ink leather, with a gunmetal trim',
  'Cobalt anodising over navy leather, with silver trim'
];

function readFinishes() {
  const ring = hex(token('--color-ring'));
  return FINISH_NAMES.map((id) => ({
    id,
    shell: hex(token(`--${id}-shell`)),
    trim: hex(token(`--${id}-trim`)),
    leather: hex(token(`--${id}-leather`)),
    band: hex(token(`--${id}-band`)),
    ring
  }));
}

/* How much of each background layer shows in each chapter. The exploded view keeps the screen calm for the labels,
   the silence chapter leaves the rings to the waveform. */
const GLOW = [1, 0.8, 0.75, 1, 1, 1.05];
const RINGS = [0.9, 0.3, 0, 0.55, 0.85, 0.9];
const DUST = [1, 0.85, 0.5, 0.9, 1, 1];

/* ------------------------------------------------------------------ page state */

const chapters = $$('[data-chapter]');
const N = chapters.length;
let tops = [];
let heights = [];
let holds = [];
let vw = 1;
let vh = 1;
let dpr = 1;
let lx = 1;
let portrait = false;
let zoneTop = 0; // phones: the model must stay below the header
let copyTops = []; // phones: where each chapter's copy block starts on screen while it is pinned

function measure() {
  vw = window.innerWidth;
  vh = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, vw < 700 ? 1.5 : 2);
  lx = smooth(0.85, 1.25, vw / vh);
  portrait = vw / vh < 0.95;
  root.classList.toggle('is-portrait', portrait);
  const sy = window.scrollY;
  tops = chapters.map((el) => el.getBoundingClientRect().top + sy);
  heights = chapters.map((el) => el.offsetHeight);
  holds = heights.map((h) => clamp((h - vh) / h, 0, 0.95));
  zoneTop = ($('.bar')?.getBoundingClientRect().bottom ?? 0) + 6;
  // .copy is absolutely placed inside the pinned layer, which fills the viewport while pinned.
  copyTops = chapters.map((el) => el.querySelector('.copy')?.offsetTop ?? vh);
}

function chapterAt(y) {
  let i = N - 1;
  while (i > 0 && y < tops[i]) i--;
  return i + clamp((y - tops[i]) / heights[i], 0, 1);
}

/* ------------------------------------------------------------------ boot */

async function boot() {
  measure();
  try {
    await Promise.all([document.fonts.load('900 100px "Archivo Variable"'), document.fonts.load('400 16px "Hanken Grotesk Variable"')]);
    await document.fonts.ready;
  } catch (e) { /* fall back to whatever loaded */ }

  const glEl = $('[data-gl]');
  const wavesEl = $('[data-waves]');
  const finishes = readFinishes();
  const moods = readMoods(FINISH_NAMES);

  let stage = null;
  try {
    stage = new Stage(glEl, { finishes, reduced });
    await stage.load(import.meta.env.BASE_URL);
  } catch (err) {
    console.warn('The 3D product could not start (no WebGL, or the model did not load), showing the page without it.', err);
    stage = null;
    root.classList.add('no-webgl');
  }

  const giant = new Giant($('.giant'));
  const waves = new Waves(wavesEl);
  waves.readTokens();
  const callouts = new Callouts($('[data-callouts]'), $('[data-lines]'));
  const atmo = new Atmosphere($('[data-aurora]'), $('[data-fx]'), { reduced, phone: vw < 700 });
  const groundEl = $('.stage__ground');
  const giantEl = $('.giant');
  const railLinks = $$('[data-rail-i]');
  const inkRgb = rgb(token('--color-ink'));
  const posterEl = stage ? null : $('.stage__poster');
  const spineEl = $('[data-spine]');
  const hoursEl = $('[data-hours]');

  function layout() {
    measure();
    giant.measure(vw, vh, portrait);
    if (stage) stage.resize(vw, vh, dpr);
    waves.resize(vw, vh, dpr);
    atmo.resize(vw, vh, dpr);
  }
  layout();
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 120);
  });
  // Fonts or late layout can shift chapter heights.
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => measure());
    ro.observe(document.body);
    // The copy blocks change height with the viewport, and when a note appears under a button.
    $$('.copy').forEach((el) => ro.observe(el));
  }

  /* ---- controls */
  let anc = 1;
  let ancTarget = 1;
  const ancBtn = $('[data-anc]');
  ancBtn.addEventListener('click', () => {
    const on = ancBtn.getAttribute('aria-checked') !== 'true';
    ancBtn.setAttribute('aria-checked', String(on));
    $('[data-anc-state]').textContent = on ? 'On' : 'Off';
    ancTarget = on ? 1 : 0;
  });

  let finishIdx = 0;
  let finMood = moods.finishes[0];
  const finBtns = $$('[data-finish]');
  const note = $('[data-finish-note]');
  function chooseFinish(i, focus) {
    finishIdx = i;
    finBtns.forEach((b, k) => {
      b.setAttribute('aria-checked', String(k === i));
      b.tabIndex = k === i ? 0 : -1;
    });
    note.textContent = FINISH_NOTES[i];
    // Replay the small fade on the note so a change reads as a change.
    if (!reduced) { note.classList.remove('is-new'); void note.offsetWidth; note.classList.add('is-new'); }
    if (stage) stage.hp.setFinish(finishes[i]);
    if (focus) finBtns[i].focus();
  }
  finBtns.forEach((b, i) => {
    b.addEventListener('click', () => chooseFinish(i, false));
    b.addEventListener('keydown', (e) => {
      const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!k) return;
      e.preventDefault();
      chooseFinish((i + k + finBtns.length) % finBtns.length, true);
    });
  });

  /* ---- the battery figure counts 00 to 60, once per entry into the chapter.
     It starts when 60% of the figure is on screen and only re-arms once the figure has left the screen
     completely, so a wiggle of the scroll wheel never restarts it. Reduced motion keeps the plain 60. */
  const HOURS = 60;
  const hours = { state: 'idle', start: 0 }; // idle: not counting, wait: at 00 until seen, run, done: at rest on 60
  if (!reduced && 'IntersectionObserver' in window) {
    hoursEl.textContent = countText(0, HOURS);
    hours.state = 'wait';
    new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (hours.state === 'wait' && e.intersectionRatio >= 0.6) {
          hours.state = 'run';
          hours.start = performance.now();
        } else if (!e.isIntersecting && hours.state !== 'wait') {
          hours.state = 'wait';
          hoursEl.textContent = countText(0, HOURS);
        }
      }
    }, { threshold: [0, 0.6] }).observe(hoursEl.parentElement);
  }

  const pre = $('[data-preorder]');
  const preNote = $('[data-preorder-note]');
  pre.addEventListener('click', () => {
    preNote.textContent = 'NOCTA is a fictional brand, so there is nothing to buy. This page is a design study.';
  });

  // In-page links ride the same scroll the stage listens to.
  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href').slice(1);
      const i = chapters.findIndex((c) => c.id === id);
      if (i < 0) return;
      e.preventDefault();
      const y = id === 'top' ? 0 : tops[i] + vh * 0.12;
      window.scrollTo({ top: y, behavior: reduced ? 'auto' : 'smooth' });
    });
  });

  /* ---- spotlight: under a mouse, the buttons and spec rows light up where the pointer is */
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.addEventListener('pointermove', (e) => {
      const el = e.target.closest?.('.btn, .switch, .finish, .bar__action, .specs tr');
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${(e.clientX - r.left).toFixed(0)}px`);
      el.style.setProperty('--my', `${(e.clientY - r.top).toFixed(0)}px`);
    }, { passive: true });
  }

  /* ---- drag to turn the product */
  // The model follows the pointer 1:1 (by the offset it was grabbed at), resists past the limit like a
  // rubber band, and on release carries the pointer's velocity into a critically damped spring home.
  const YAW_PER_PX = 0.006;
  const YAW_FREE = 1.6;
  const SPRING_RESPONSE = reduced ? 0.45 : 0.7; // seconds; no overshoot either way
  const drag = { on: false, id: -1, x: 0, t: 0, yaw: 0, vel: 0 };
  glEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.on = true;
    drag.id = e.pointerId;
    drag.x = e.clientX;
    drag.t = e.timeStamp;
    drag.vel = 0; // grabbing a moving model stops it where it is, and keeps its current yaw
    glEl.setPointerCapture(e.pointerId);
  });
  glEl.addEventListener('pointermove', (e) => {
    if (!drag.on || e.pointerId !== drag.id) return;
    const dx = (e.clientX - drag.x) * YAW_PER_PX;
    const dtm = Math.max(1, e.timeStamp - drag.t) / 1000;
    // Past the free range every pixel counts for less, the further out you are.
    const over = Math.max(0, Math.abs(drag.yaw) - YAW_FREE);
    const k = 1 / (1 + over * 4.5);
    const step = dx * (dx * Math.sign(drag.yaw) > 0 ? k : 1);
    drag.yaw += step;
    drag.vel = lerp(drag.vel, step / dtm, 0.5);
    drag.x = e.clientX;
    drag.t = e.timeStamp;
  });
  const endDrag = (e) => {
    if (e.pointerId !== drag.id) return;
    drag.on = false;
    drag.id = -1;
    if (reduced || e.timeStamp - drag.t > 90) drag.vel = 0; // a stopped finger hands off nothing
  };
  glEl.addEventListener('pointerup', endDrag);
  glEl.addEventListener('pointercancel', endDrag);
  glEl.addEventListener('lostpointercapture', endDrag);

  /* ---- the loop */
  let sy = window.scrollY;
  let last = performance.now();
  let t = 0;
  let ready = false;
  let intro = reduced ? 1 : 0;
  let introAt = 0; // wall clock, so a slow first frame cannot stretch the intro
  let wavesOn = false;
  let lastTint = '';
  let lastDisplay = '';
  let activeChapter = -1;
  const entered = chapters.map(() => false);
  if (!reduced) root.classList.add('has-reveal'); // copy waits hidden until its chapter arrives

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    t += dt;
    const y = window.scrollY;
    sy = reduced ? y : damp(sy, y, 8, dt);
    const c = chapterAt(sy);
    const { i, p, ci } = blend(c, holds);
    const q = holds[i] > 0 ? clamp(p / holds[i]) : 0;

    anc = reduced ? ancTarget : damp(anc, ancTarget, 6, dt);
    finMood = mixMood(finMood, moods.finishes[finishIdx], reduced ? 1 : 1 - Math.exp(-dt * 3.5));

    // Chapter-specific motion, all driven by the same scroll position.
    const explode = i === 2 ? smooth(0.05, 0.32, q) * (1 - smooth(0.76, 0.98, q)) : 0;
    const calloutFade = i === 2 ? 1 - smooth(0.7, 0.86, q) : 0;
    let fill = 1;
    if (i === 2) fill = 1 - smooth(holds[2], 1, p);
    else if (i === 3) fill = smooth(0.06, 0.82, q);
    const silence = smooth(0.45, 1.0, c) * (1 - smooth(1 + holds[1], 2, c));
    const ring = lerp(0.95, 0.3 + 0.9 * anc, silence);

    // The mood moves with the chapters: ground, glows, the accent tint and the giant word's colour.
    const mood = moodAt(moods, ci, finMood);
    const colours = { ground: labToRgb(mood.ground), a: labToRgb(mood.a), b: labToRgb(mood.b), c: labToRgb(mood.c), accent: labToRgb(mood.accent), display: labToRgb(mood.display) };
    groundEl.style.backgroundColor = css(colours.ground);
    const tint = `rgb(${colours.accent.map(Math.round).join(' ')})`;
    if (tint !== lastTint) { root.style.setProperty('--tint', tint); lastTint = tint; }
    const display = `rgb(${colours.display.map(Math.round).join(' ')})`;
    if (display !== lastDisplay) { giantEl.style.setProperty('--display', display); lastDisplay = display; }

    giant.update(ci);
    if (posterEl) posterEl.style.opacity = (1 - smooth(0.35, 0.95, c)).toFixed(3);

    const pose = poseAt(c, lx, holds);
    if (!drag.on && (drag.yaw !== 0 || drag.vel !== 0)) {
      // Critically damped spring toward 0, started from the live yaw and the release velocity.
      const w = (2 * Math.PI) / SPRING_RESPONSE;
      const a = -w * w * drag.yaw - 2 * w * drag.vel;
      drag.vel += a * dt;
      drag.yaw += drag.vel * dt;
      if (Math.abs(drag.yaw) < 0.0005 && Math.abs(drag.vel) < 0.002) { drag.yaw = 0; drag.vel = 0; }
    }
    pose.rotY += drag.yaw;
    if (!reduced && intro < 1) {
      if (!introAt) introAt = now;
      intro = Math.min(1, (now - introAt) / 1600);
      const e = 1 - Math.pow(1 - intro, 3);
      pose.scale *= lerp(0.86, 1, e);
      pose.rotY += (1 - e) * 0.7;
    }
    pose.explode = explode;
    pose.fill = fill;
    pose.ring = ring;
    if (portrait) {
      // Phones: the product stands above the copy block of the chapter it is in, blended like the pose is.
      const next = Math.min(i + 1, N - 1);
      const gap = Math.max(16, vh * 0.02);
      pose.zone = { top: zoneTop, bottom: lerp(copyTops[i], copyTops[next], ci - i) - gap };
    }

    if (stage) {
      stage.render(pose, dt);
      if (silence > 0.01) {
        const a = stage.project(stage.hp.plateAnchor);
        const b = stage.project(stage.hp.rimAnchor);
        waves.draw(reduced ? 0 : t, { xc: a.x, yc: a.y, rc: Math.abs(b.y - a.y), anc });
        wavesEl.style.opacity = silence.toFixed(3);
        wavesOn = true;
      } else if (wavesOn) {
        waves.clear();
        wavesEl.style.opacity = '0';
        wavesOn = false;
      }
      callouts.update(stage, explode, calloutFade, vw, i === 2 ? q : 0);
    }

    // Glows, dust and rings sit behind the product, so they follow wherever it is.
    const product = stage ? { ...stage.project(stage.pivot), r: stage.screenRadius() } : { x: vw * 0.6, y: vh * 0.48, r: vh * 0.3 };
    atmo.draw({
      t: reduced ? 0 : t,
      dt,
      ci,
      scroll: reduced ? 0 : sy / vh,
      mood: colours,
      ink: inkRgb,
      product,
      glow: weightAt(GLOW, ci),
      ringW: weightAt(RINGS, ci) * (portrait ? 0.75 : 1),
      dustW: weightAt(DUST, ci),
      clip: portrait ? { top: zoneTop - 6, bottom: pose.zone.bottom + 8 } : null
    });

    if (ready) {
      // Which chapter is current (its calls to action animate, the rail marks it), and which have arrived (their copy fades in).
      const active = Math.min(N - 1, Math.round(ci));
      if (active !== activeChapter) {
        activeChapter = active;
        chapters.forEach((el, k) => el.classList.toggle('is-active', k === active));
        railLinks.forEach((a, k) => (k === active ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
      }
      chapters.forEach((el, k) => {
        const into = tops[k] - y;
        if (!entered[k] && into < vh * 0.95) entered[k] = true; // just before its copy comes on screen, so the keyframe starts hidden
        else if (entered[k] && into > vh) entered[k] = false;
        el.classList.toggle('is-in', entered[k]);
      });
    }

    if (hours.state === 'run') {
      const text = countText(now - hours.start, HOURS);
      if (text !== hoursEl.textContent) hoursEl.textContent = text;
      if (now - hours.start >= COUNT_MS) hours.state = 'done';
    }
    spineEl.style.setProperty('--progress', clamp(y / Math.max(1, document.documentElement.scrollHeight - vh)).toFixed(4));

    if (!ready) {
      ready = true;
      requestAnimationFrame(() => root.classList.remove('is-loading'));
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  if (new URLSearchParams(location.search).has('debug')) {
    window.__nocta = { atmo, chapters: () => ({ tops, heights, holds, vh }), stage, hours: () => ({ text: hoursEl.textContent, state: hours.state }), snap: () => { sy = window.scrollY; intro = 1; drag.yaw = 0; drag.vel = 0; anc = ancTarget; finMood = moods.finishes[finishIdx]; atmo.sig = ''; }, ready: () => ready };
  }
}

boot();

