// Deterministic screenshot scenes. Each ?shot= mode sets the race up
// so the frame shows the game at its best: title, mid-race pack racing
// on lap 2, or the chequered-flag results screen.
import { PHASE } from './race.js';
import { clamp, wrapAngle } from './random.js';

// A simple autopilot that drives the player car along the racing line,
// used only while simulating the play/end screenshot scenes.
function autopilotInput(race) {
  // A small lateral offset keeps the player off the exact centreline so
  // it does not sit in the slipstream of the car ahead for a whole lap.
  const offset = -30;
  return {
    steer() {
      const car = race.player;
      const track = race.track;
      const look = 90 + Math.abs(car.speed) * 0.42;
      const target = track.targetAt(car.s + look, offset);
      const desired = Math.atan2(target.y - car.y, target.x - car.x);
      return clamp(wrapAngle(desired - car.angle) * 1.9, -1, 1);
    },
    throttle() {
      const car = race.player;
      const track = race.track;
      const bend = track.bendAhead(car.s, 170);
      const cornerFactor = clamp(1 - bend * 0.62, 0.34, 1);
      const targetSpeed = car.maxSpeed * cornerFactor;
      return car.speed < targetSpeed ? 1 : 0;
    },
    brake() {
      const car = race.player;
      const track = race.track;
      const bend = track.bendAhead(car.s, 170);
      const cornerFactor = clamp(1 - bend * 0.62, 0.34, 1);
      const targetSpeed = car.maxSpeed * cornerFactor;
      return car.speed > targetSpeed + 40 ? 1 : 0;
    },
  };
}

export function setupShot(race, mode, seed, camera, effects) {
  if (mode === 'start') {
    // Title screen over the grid on the start straight.
    race.reset();
    camera.snap(race.track.startPoint[0] + 500, race.track.startPoint[1] - 80);
    camera.zoom = 0.62;
    return;
  }

  if (mode === 'play') {
    // Mid-race, lap 2, pack racing: simulate forward with the autopilot
    // driving the player, and stop once the field has closed up on lap 2
    // (a rival within 300 px) or at 32 s, whichever comes first.
    race.reset();
    race.startCountdown();
    const input = autopilotInput(race);
    const dt = 1 / 60;
    let guard = 0;
    while (race.phase !== PHASE.FINISHED && guard < 60 * 120) {
      race.step(dt, input, null, null, null);
      guard++;
      if (race.phase === PHASE.RACING && race.player.lap >= 2) {
        if (race.raceTime > 32) break;
        if (race.raceTime > 20) {
          let closest = Infinity;
          for (const car of race.cars) {
            if (car.isPlayer) continue;
            closest = Math.min(closest, Math.hypot(car.x - race.player.x, car.y - race.player.y));
          }
          if (closest < 300) break;
        }
      }
    }
    camera.snap(race.player.x, race.player.y);
    return;
  }

  if (mode === 'end') {
    // Chequered flag: simulate the whole race with the autopilot until
    // the player finishes, then park the camera on the finish straight.
    race.reset();
    race.startCountdown();
    const input = autopilotInput(race);
    const dt = 1 / 60;
    let guard = 0;
    while (race.phase !== PHASE.FINISHED && guard < 60 * 240) {
      race.step(dt, input, null, null, null);
      guard++;
    }
    if (race.phase !== PHASE.FINISHED) {
      // Fallback: if the autopilot could not finish in time, place the
      // player across the line by hand so the results screen still shows.
      race.player.finished = true;
      race.player.finishTime = race.raceTime;
      race.player.lap = 4;
      race.phase = PHASE.FINISHED;
      const done = new Set(race.results.map((r) => r.car.index));
      race.results.push({ car: race.player, time: race.player.finishTime });
      for (const idx of race.positions) {
        const car = race.cars[idx];
        if (!done.has(car.index) && car.index !== race.player.index) {
          race.results.push({ car, time: null });
        }
      }
    }
    camera.snap(race.player.x, race.player.y);
    return;
  }
}
