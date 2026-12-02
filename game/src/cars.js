// Car physics: one shared model for the player car and the AI field.
// Arcade handling — speed-sensitive steering, off-track drag, drift
// when the car is turned hard at speed — plus the AI racing-line driver.
import { CONFIG, CAR_DEFS, RACE } from './config.js';
import { clamp, wrapAngle } from './random.js';

export class Car {
  constructor(def, index) {
    this.def = def;
    this.index = index;
    this.isPlayer = !!def.player;
    this.x = 0;
    this.y = 0;
    this.angle = 0;
    this.speed = 0;
    this.steerVis = 0; // smoothed steering for the drawn front wheels
    this.offTrack = false;
    this.skidding = false;
    this.slip = 0;
    this.s = 0; // arc distance along the track
    this.trackIndex = 0;
    this.lateral = 0;
    this.totalProgress = 0;
    this.lap = 1;
    this.finished = false;
    this.finishTime = null;
    this.lapStart = 0;
    this.lastLapTime = null;
    this.bestLap = null;
    this.raceOffset = 0; // lateral offset from the racing line (AI)
    this.aiTargetSpeed = 0;
    this.stuckTimer = 0;
  }

  get maxSpeed() {
    return CONFIG.playerMaxSpeed * this.def.skill;
  }

  // Place the car on the starting grid, two abreast behind the line.
  // The second car in a row sits a touch further back so no two cars
  // share the exact same progress (and the player, last on the grid,
  // reads 8th at the start).
  placeOnGrid(track, gridSlot) {
    const row = Math.floor(gridSlot / RACE.gridCols);
    const col = gridSlot % RACE.gridCols;
    const back = 40 + row * RACE.gridRowGap + col * 25;
    const side = col === 0 ? -42 : 42;
    const p = track.targetAt(-back, side);
    this.x = p.x;
    this.y = p.y;
    this.angle = p.heading;
    this.speed = 0;
    this.s = track.length - back;
    this.trackIndex = track.nearest(this.x, this.y, 0).index;
    this.lap = 1;
    this.totalProgress = this.s - track.length; // behind the line: negative
    this.finished = false;
    this.finishTime = null;
    this.bestLap = null;
    this.lastLapTime = null;
  }

  // --- Player update -------------------------------------------------
  updatePlayer(dt, input, track) {
    const steerInput = input.steer();
    const throttle = input.throttle();
    const braking = input.brake();
    this._drive(dt, steerInput, throttle, braking, track);
  }

  // --- AI update -----------------------------------------------------
  updateAI(dt, track, rng, raceTime) {
    // Look further ahead the faster we go, and aim at a point on the
    // racing line with this car's own lateral offset.
    const look = 90 + Math.abs(this.speed) * 0.42;
    const target = track.targetAt(this.s + look, this.raceOffset);
    const desired = Math.atan2(target.y - this.y, target.x - this.x);
    let steer = clamp(wrapAngle(desired - this.angle) * 1.9, -1, 1);

    // Corner speed: the sharper the bend ahead, the slower we go.
    const bend = track.bendAhead(this.s, 170);
    const cornerFactor = clamp(1 - bend * 0.62, 0.34, 1);
    let targetSpeed = this.maxSpeed * cornerFactor;
    // Rubber band: keep the pack close so the race stays a race.
    const playerProgress = this._playerProgress;
    if (playerProgress != null) {
      const gap = playerProgress - this.totalProgress;
      if (gap > 700) targetSpeed *= 1.06;
      else if (gap < -900) targetSpeed *= 0.94;
    }
    this.aiTargetSpeed = targetSpeed;

    let throttle = 0;
    let braking = 0;
    if (this.speed < targetSpeed) throttle = 1;
    else if (this.speed > targetSpeed + 40) braking = 1;

    // Occasional small wobble so rivals do not look glued to a rail.
    steer += Math.sin(raceTime * 0.7 + this.index * 2.3) * 0.03;

    // Unstick: if barely moving while trying to go, steer hard and reverse.
    if (Math.abs(this.speed) < 25 && throttle > 0) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 1.2) {
        steer = -steer;
        braking = 1;
        throttle = 0;
        if (this.stuckTimer > 2.0) this.stuckTimer = 0;
      }
    } else {
      this.stuckTimer = 0;
    }

    this._drive(dt, steer, throttle, braking, track);
  }

  // --- Shared driving model ------------------------------------------
  _drive(dt, steerInput, throttle, braking, track) {
    const speedAbs = Math.abs(this.speed);
    // Steering authority fades as speed rises, and vanishes in reverse
    // beyond a crawl so the car stays controllable.
    const steerAuthority = clamp(speedAbs / 130, 0, 1) * (1 - clamp(speedAbs / 900, 0, 0.55));
    const steerRate = CONFIG.steerRate * steerAuthority;
    const dir = this.speed >= 0 ? 1 : -1;
    this.angle += steerInput * steerRate * dir * dt;
    this.steerVis += (steerInput - this.steerVis) * Math.min(1, dt * 10);

    // Longitudinal forces.
    if (throttle > 0) {
      const cap = this.offTrack ? this.maxSpeed * CONFIG.offTrackMaxFactor : this.maxSpeed;
      if (this.speed < cap) {
        this.speed += CONFIG.playerAccel * (this.offTrack ? 0.55 : 1) * dt;
      }
    }
    if (braking > 0) {
      if (this.speed > 5) {
        this.speed -= CONFIG.playerBrake * dt;
      } else {
        // Holding brake at a standstill reverses.
        this.speed -= CONFIG.playerReverseAccel * dt;
        if (this.speed < -CONFIG.playerMaxReverse) this.speed = -CONFIG.playerMaxReverse;
      }
    }
    // Drag and rolling resistance.
    this.speed -= this.speed * CONFIG.drag * dt;
    if (!throttle && !braking) this.speed -= this.speed * 0.55 * dt;
    if (Math.abs(this.speed) < 4 && !throttle && !braking) this.speed = 0;

    // Move, then resolve where we are relative to the track.
    this.x += Math.cos(this.angle) * this.speed * dt;
    this.y += Math.sin(this.angle) * this.speed * dt;

    const near = track.nearest(this.x, this.y, this.trackIndex);
    this.trackIndex = near.index;
    this.lateral = near.lateral;
    this.offTrack = !near.onTrack;

    // Track progress: only count forward motion along the centreline.
    let ds = near.s - this.s;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    if (ds > -40) {
      // Ignore a big backwards jump (spun around / pushed back).
      this.s = near.s;
    }
    // Drift: the car slides when steering hard at speed.
    const heading = track.heading[this.trackIndex];
    const headingDiff = Math.abs(wrapAngle(this.angle - heading));
    this.slip = clamp((headingDiff - 0.28) * speedAbs / 320, 0, 1);
    this.skidding = this.slip > 0.35 && speedAbs > 220 && !this.offTrack;
  }

  // Advance lap bookkeeping. Returns 'lap' when a lap is completed,
  // 'finish' when the race distance is done, else null. A line crossing
  // only counts as a completed lap when the car has passed the middle
  // of the circuit since the last crossing: the grid sits just behind
  // the line, so the first crossing is the start of lap 1, not the end
  // of one, and a car in the grass between two nearby sections of track
  // can never fake a lap.
  checkLap(track, raceTime) {
    const lapS = this.s;
    // Remember passing the middle of the circuit.
    if (lapS > track.length * 0.25 && lapS < track.length * 0.75) {
      this._sawMid = true;
    }
    // Crossing the line: s wraps from near the end back to near 0 while
    // moving forwards.
    if (this._prevS != null) {
      const crossed = this._prevS > track.length * 0.82 && lapS < track.length * 0.18;
      if (crossed) {
        if (this._sawMid) {
          const lapTime = raceTime - this.lapStart;
          this.lastLapTime = lapTime;
          if (this.bestLap == null || lapTime < this.bestLap) this.bestLap = lapTime;
          this.lap += 1;
          this.lapStart = raceTime;
          this._sawMid = false;
          if (this.lap > CONFIG.laps) {
            this.finished = true;
            this.finishTime = raceTime;
            // Refresh progress at once so the finishing order is visible
            // in this same frame (the race ends here for the player).
            this.updateProgress(track);
            return 'finish';
          }
          return 'lap';
        }
        // First crossing of the race: lap 1 has just begun.
        this._sawMid = false;
      }
    }
    this._prevS = lapS;
    return null;
  }

  updateProgress(track) {
    // Total distance raced, used for positions: laps completed plus
    // distance along the current lap.
    this.totalProgress = (this.lap - 1) * track.length + this.s;
    if (this.finished && this.finishTime != null) {
      // Finished cars keep their finishing order, not their distance.
      this.totalProgress = CONFIG.laps * track.length + 100000 - this.finishTime;
    }
  }
}

export function makeField(rng) {
  const cars = CAR_DEFS.map((def, i) => new Car(def, i));
  // Grid order: player starts last so there is traffic to fight through.
  const gridOrder = [...cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  gridOrder.forEach((car, slot) => {
    car.raceOffset = car.isPlayer ? 0 : (rng() - 0.5) * 90;
  });
  return { cars, gridOrder };
}
