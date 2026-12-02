// Race state machine: countdown lights, lap timing, live positions,
// finish order and the results table. Owns the cars and the clock.
import { CONFIG, RACE } from './config.js';
import { Track } from './track.js';
import { makeField } from './cars.js';
import { createRng } from './random.js';

export const PHASE = {
  TITLE: 'title',
  COUNTDOWN: 'countdown',
  RACING: 'racing',
  FINISHED: 'finished',
};

export class Race {
  constructor(seed) {
    this.seed = seed;
    this.rng = createRng(seed);
    this.track = new Track();
    const { cars, gridOrder } = makeField(this.rng);
    this.cars = cars;
    this.gridOrder = gridOrder;
    this.player = cars.find((c) => c.isPlayer);
    this.phase = PHASE.TITLE;
    this.raceTime = 0;
    this.countdownT = 0;
    this.lightsLit = 0;
    this.positions = [];
    this.results = [];
    this.events = []; // { time, text } — feed for the on-screen ticker
    this.lastLapFlash = 0;
    this.reset();
  }

  reset() {
    this.rng = createRng(this.seed);
    const { cars, gridOrder } = makeField(this.rng);
    this.cars = cars;
    this.gridOrder = gridOrder;
    this.player = cars.find((c) => c.isPlayer);
    this.gridOrder.forEach((car, slot) => car.placeOnGrid(this.track, slot));
    this.cars.forEach((car) => {
      car.lapStart = 0;
      car._prevS = car.s;
    });
    this.phase = PHASE.TITLE;
    this.raceTime = 0;
    this.countdownT = 0;
    this.lightsLit = 0;
    this.positions = this.cars.map((c) => c.index);
    this.results = [];
    this.events = [];
    this.lastLapFlash = 0;
    this.updatePositions();
  }

  startCountdown() {
    this.phase = PHASE.COUNTDOWN;
    this.countdownT = 0;
    this.lightsLit = 0;
    this.raceTime = 0;
    this.cars.forEach((car) => {
      car.lapStart = 0;
      car._prevS = car.s;
    });
  }

  playerPosition() {
    return this.positions.indexOf(this.player.index) + 1;
  }

  updatePositions() {
    const order = [...this.cars].sort((a, b) => b.totalProgress - a.totalProgress);
    this.positions = order.map((c) => c.index);
  }

  addEvent(text) {
    this.events.unshift({ time: this.raceTime, text });
    if (this.events.length > 5) this.events.pop();
  }

  step(dt, input, onLap, onFinish, onLight) {
    if (this.phase === PHASE.COUNTDOWN) {
      this.countdownT += dt;
      const stepMs = RACE.countdownStepMs / 1000;
      const want = Math.min(RACE.lightsCount, Math.floor(this.countdownT / stepMs) + 1);
      if (want !== this.lightsLit) {
        this.lightsLit = want;
        if (onLight) onLight(want);
      }
      if (this.countdownT >= (RACE.lightsCount + 1) * stepMs) {
        this.phase = PHASE.RACING;
        this.raceTime = 0;
        this.cars.forEach((car) => (car.lapStart = 0));
        this.addEvent('GREEN LIGHT — GO!');
      }
      return;
    }
    if (this.phase !== PHASE.RACING) return;

    this.raceTime += dt;
    const playerProgress = this.player.totalProgress;

    for (const car of this.cars) {
      car._playerProgress = playerProgress;
      if (car.finished) {
        // Finished cars keep circulating so the field does not pile up
        // frozen on the finish line; their order is already locked in
        // by their finish time.
        if (!car.isPlayer) car.updateAI(dt, this.track, this.rng, this.raceTime);
        car.updateProgress(this.track);
        continue;
      }
      if (car.isPlayer) car.updatePlayer(dt, input, this.track);
      else car.updateAI(dt, this.track, this.rng, this.raceTime);
      car.updateProgress(this.track);
      const ev = car.checkLap(this.track, this.raceTime);
      if (ev === 'lap' && car.isPlayer) {
        this.lastLapFlash = this.raceTime;
        if (onLap) onLap(car);
        this.addEvent(`LAP ${Math.min(car.lap, CONFIG.laps)}/${CONFIG.laps}`);
      } else if (ev === 'finish') {
        this.results.push({ car, time: car.finishTime });
        if (car.isPlayer) {
          this.addEvent('FINISH! Chequered flag.');
          if (onFinish) onFinish(car);
        }
      }
    }

    // Car-to-car contact: separate the pair, then cap the trailing
    // car's speed at the leader's so a rear-end shunt becomes a train,
    // not a death spiral where both cars get damped to a crawl.
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const a = this.cars[i];
        const b = this.cars[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = 44;
        if (d > 0.01 && d < min) {
          const push = (min - d) / 2;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          // The car further back along the race may not drive through
          // the car ahead: match the leader's speed instead of both
          // cars scrubbing speed every frame they touch.
          const trailer = a.totalProgress < b.totalProgress ? a : b;
          const leader = trailer === a ? b : a;
          if (trailer.speed > leader.speed) trailer.speed = leader.speed;
        }
      }
    }

    this.updatePositions();

    // Race ends for the player when they finish; rivals keep racing
    // behind the results screen only in the background simulation.
    if (this.player.finished && this.phase === PHASE.RACING) {
      this.phase = PHASE.FINISHED;
      // Fill in the rest of the field by their current order.
      const done = new Set(this.results.map((r) => r.car.index));
      for (const idx of this.positions) {
        const car = this.cars[idx];
        if (!done.has(car.index)) {
          this.results.push({ car, time: null });
        }
      }
    }
  }

  // Run the race forward headlessly (used by screenshot scenes).
  simulate(seconds, input) {
    const dt = 1 / 60;
    const steps = Math.round(seconds / dt);
    const dummy = { steer: () => 0, throttle: () => 0, brake: () => 0 };
    for (let i = 0; i < steps; i++) {
      if (this.phase === PHASE.COUNTDOWN || this.phase === PHASE.RACING) {
        this.step(dt, input || dummy, null, null, null);
      }
      if (this.phase === PHASE.FINISHED) break;
    }
  }
}
