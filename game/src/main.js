// Ember Ridge Grand Prix — entry point: game loop, menus, camera,
// effects wiring and the deterministic screenshot hooks.
import { CONFIG } from './config.js';
import { Race, PHASE } from './race.js';
import { Renderer, Camera, Effects } from './render.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { setupShot } from './shots.js';
import { hashSeed } from './random.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const input = new Input();
const audio = new AudioEngine();
const camera = new Camera();
const effects = new Effects();

const params = new URLSearchParams(window.location.search);
const seedParam = params.get('seed') || '1';
const seed = /^\d+$/.test(seedParam) ? Number(seedParam) : hashSeed(seedParam);
const shot = params.get('shot') || '';

const race = new Race(seed);
let muted = false;
let goFlash = 0;
let startButton = null;
let restartButton = null;
let prevCarPos = new Map();
let shotDone = false;

// A key held while the window loses focus must not stick.
window.addEventListener('blur', () => input.clear());

function resize() {
  const scale = Math.min(window.innerWidth / CONFIG.viewWidth, window.innerHeight / CONFIG.viewHeight);
  const w = Math.floor(CONFIG.viewWidth * scale);
  const h = Math.floor(CONFIG.viewHeight * scale);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.width = CONFIG.viewWidth;
  canvas.height = CONFIG.viewHeight;
}
window.addEventListener('resize', resize);
resize();

function inRect(x, y, r) {
  return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function mouseInCanvas() {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (input.mouseX - rect.left) * (CONFIG.viewWidth / rect.width),
    y: (input.mouseY - rect.top) * (CONFIG.viewHeight / rect.height),
  };
}

function spawnEffects(dt) {
  for (const car of race.cars) {
    const prev = prevCarPos.get(car.index);
    if (car.skidding && prev) {
      const bx = car.x - Math.cos(car.angle) * 20;
      const by = car.y - Math.sin(car.angle) * 20;
      const px = prev.x - Math.cos(prev.angle) * 20;
      const py = prev.y - Math.sin(prev.angle) * 20;
      effects.addSkid(px, py, bx, by);
    }
    if (car.offTrack && Math.abs(car.speed) > 120) {
      effects.addDust(car.x, car.y, 1, '#c9b18a');
      if (Math.random() < 0.3) effects.addDust(car.x, car.y, 1, '#8a7a5a');
    }
    prevCarPos.set(car.index, { x: car.x, y: car.y, angle: car.angle });
  }
}

function frame(now) {
  const dt = Math.min(1 / 30, (now - (frame._last || now)) / 1000 || 1 / 60);
  frame._last = now;
  const mouse = mouseInCanvas();

  if (input.wasPressed('m')) {
    muted = !muted;
    audio.setMuted(muted);
  }

  if (race.phase === PHASE.TITLE) {
    if (input.mouseClicked && inRect(mouse.x, mouse.y, startButton)) {
      audio.ensure();
      audio.click();
      race.startCountdown();
    }
    if (input.wasPressed('enter', ' ')) {
      audio.ensure();
      audio.click();
      race.startCountdown();
    }
    camera.snap(race.track.startPoint[0] + 500, race.track.startPoint[1] - 80);
    camera.zoom = 0.62;
  } else if (race.phase === PHASE.COUNTDOWN) {
    camera.follow(race.player.x, race.player.y, 0, dt, CONFIG.viewWidth, CONFIG.viewHeight);
    race.step(dt, input, onLap, onFinish, onLight);
  } else if (race.phase === PHASE.RACING) {
    race.step(dt, input, onLap, onFinish, onLight);
    camera.follow(race.player.x, race.player.y, Math.abs(race.player.speed), dt, CONFIG.viewWidth, CONFIG.viewHeight);
    spawnEffects(dt);
    audio.ensure();
    audio.update(race.player.speed, CONFIG.playerMaxSpeed, race.player.skidding, race.player.offTrack, true);
  } else if (race.phase === PHASE.FINISHED) {
    camera.follow(race.player.x, race.player.y, 0, dt, CONFIG.viewWidth, CONFIG.viewHeight);
    audio.update(0, CONFIG.playerMaxSpeed, false, false, false);
    if (input.mouseClicked && inRect(mouse.x, mouse.y, restartButton)) {
      audio.click();
      race.reset();
    }
    if (input.wasPressed('enter', 'r')) {
      audio.click();
      race.reset();
    }
  }

  effects.update(dt);
  if (goFlash > 0) goFlash -= dt;

  // --- Draw ------------------------------------------------------------
  renderer.drawWorld(race, effects, camera, CONFIG.viewWidth, CONFIG.viewHeight);
  if (race.phase === PHASE.TITLE) {
    startButton = renderer.drawTitle(race, CONFIG.viewWidth, CONFIG.viewHeight,
      inRect(mouse.x, mouse.y, startButton));
  } else {
    renderer.drawHUD(race, CONFIG.viewWidth, CONFIG.viewHeight, muted);
    if (race.phase === PHASE.COUNTDOWN) {
      renderer.drawLights(race.lightsLit, CONFIG.viewWidth, CONFIG.viewHeight);
    }
    if (goFlash > 0) renderer.drawGo(CONFIG.viewWidth, CONFIG.viewHeight);
    if (race.phase === PHASE.FINISHED) {
      restartButton = renderer.drawResults(race, CONFIG.viewWidth, CONFIG.viewHeight,
        inRect(mouse.x, mouse.y, restartButton));
    }
  }

  input.endFrame();
  requestAnimationFrame(frame);
}

function onLap(car) {
  audio.beep(660, 0.12);
}

function onFinish(car) {
  audio.finishFanfare();
}

function onLight(n) {
  audio.ensure();
  if (n >= 3) {
    audio.goBeep();
    goFlash = 0.9;
  } else {
    audio.countdownBeep(n);
  }
}

// Deterministic screenshot scenes (?shot=start|play|end&seed=N).
if (shot) {
  setupShot(race, shot, seed, camera, effects);
  shotDone = true;
}

// Debug/test hook: live race state for headless play-testing.
window.__game = {
  race,
  get phase() { return race.phase; },
  get playerLap() { return race.player.lap; },
  get playerPosition() { return race.playerPosition(); },
  get playerSpeed() { return race.player.speed; },
  get raceTime() { return race.raceTime; },
  get shotDone() { return shotDone; },
  start() { race.startCountdown(); },
  pressEnter() { race.startCountdown(); },
};

requestAnimationFrame(frame);
