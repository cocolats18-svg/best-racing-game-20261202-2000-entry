// Track geometry for the Ember Ridge circuit.
// The centreline is a closed Catmull-Rom spline through the control
// points in config.js, sampled into a dense polyline. Progress, lap
// counting, off-track tests and AI racing lines all read from it.
import { CONFIG, TRACK_POINTS } from './config.js';
import { clamp } from './random.js';

const SAMPLES_PER_SEGMENT = 48;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor() {
    this.points = [];
    const n = TRACK_POINTS.length;
    for (let i = 0; i < n; i++) {
      const p0 = TRACK_POINTS[(i - 1 + n) % n];
      const p1 = TRACK_POINTS[i];
      const p2 = TRACK_POINTS[(i + 1) % n];
      const p3 = TRACK_POINTS[(i + 2) % n];
      for (let k = 0; k < SAMPLES_PER_SEGMENT; k++) {
        this.points.push(catmullRom(p0, p1, p2, p3, k / SAMPLES_PER_SEGMENT));
      }
    }
    this.count = this.points.length;
    // Cumulative arc length at each sample, plus per-sample heading.
    this.cum = new Float64Array(this.count + 1);
    this.heading = new Float64Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const a = this.points[i];
      const b = this.points[(i + 1) % this.count];
      this.cum[i + 1] = this.cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.heading[i] = Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
    this.length = this.cum[this.count];
    this.halfWidth = CONFIG.trackHalfWidth;
    // Start/finish sits on the long straight, at the first control point.
    this.startIndex = 0;
    this.startPoint = this.points[0];
    this.startHeading = this.heading[0];
  }

  // Point + heading at arc distance s (wraps around the loop).
  pointAt(s) {
    s = ((s % this.length) + this.length) % this.length;
    let lo = 0;
    let hi = this.count;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const i = lo % this.count;
    const segLen = this.cum[i + 1] - this.cum[i];
    const t = segLen > 0 ? (s - this.cum[i]) / segLen : 0;
    const a = this.points[i];
    const b = this.points[(i + 1) % this.count];
    return {
      x: a[0] + (b[0] - a[0]) * t,
      y: a[1] + (b[1] - a[1]) * t,
      heading: this.heading[i],
      index: i,
    };
  }

  // Nearest sample to (x, y), searching a window around a hint index so
  // the lookup stays cheap while a car moves along the track. The window
  // is deliberately narrow: where two parts of the circuit run close
  // together (the approach curve beside the start straight), a wide
  // search can snap a car in the grass onto the wrong section and
  // teleport its progress along the track.
  nearest(x, y, hint) {
    const window = 40;
    let best = hint;
    let bestD = Infinity;
    for (let k = -window; k <= window; k++) {
      const i = (((hint + k) % this.count) + this.count) % this.count;
      const p = this.points[i];
      const dx = p[0] - x;
      const dy = p[1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // If the window missed (car teleported or spawned), scan everything.
    // A global scan can still land on the wrong section where the track
    // doubles back, so only trust it when it is actually close.
    if (bestD > 300 * 300) {
      for (let i = 0; i < this.count; i++) {
        const p = this.points[i];
        const dx = p[0] - x;
        const dy = p[1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    const p = this.points[best];
    const h = this.heading[best];
    // Signed lateral offset from the centreline (positive = left of travel).
    const nx = -(Math.sin(h));
    const ny = Math.cos(h);
    const lateral = (x - p[0]) * nx + (y - p[1]) * ny;
    return { index: best, s: this.cum[best], dist: Math.sqrt(bestD), lateral, onTrack: Math.abs(lateral) < this.halfWidth };
  }

  // How sharply the track bends ahead of arc distance s: the heading
  // change over the next look metres, used by the AI to pick a speed.
  bendAhead(s, look) {
    const a = this.pointAt(s).heading;
    const b = this.pointAt(s + look).heading;
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return Math.abs(d);
  }

  // Racing-line target: centreline at s, shifted sideways by `offset`.
  targetAt(s, offset) {
    const p = this.pointAt(s);
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    return { x: p.x + nx * offset, y: p.y + ny * offset, heading: p.heading };
  }
}
