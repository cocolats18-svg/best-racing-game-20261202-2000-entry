// Ember Ridge Grand Prix — configuration.
// Track layout, car specs and tuning constants. All values are original.
export const CONFIG = {
  worldWidth: 3600,
  worldHeight: 2400,
  trackHalfWidth: 95,
  laps: 3,
  aiCount: 7,
  // Canvas the game renders into (CSS pixels).
  viewWidth: 1280,
  viewHeight: 800,
  // Physics (pixels, seconds).
  playerAccel: 430,
  playerBrake: 780,
  playerReverseAccel: 260,
  playerMaxSpeed: 640,
  playerMaxReverse: 180,
  steerRate: 2.9,
  grip: 3.4,
  offTrackGrip: 1.6,
  offTrackMaxFactor: 0.46,
  drag: 0.35,
  // Camera.
  camZoom: 0.82,
  camZoomFast: 0.72,
};

// Control points of the Ember Ridge circuit, in world coordinates.
// Shape: long start straight along the bottom, a tight hairpin at the
// far right, a set of S-curves through the middle, then one long
// sweeping corner across the top-left back onto the straight. The list
// starts mid-straight so the grid sits on the straight, all cars
// pointing the same way, and the spacing between neighbours stays even
// so the spline never hooks or doubles back on itself.
export const TRACK_POINTS = [
  [1500, 1860],
  [2500, 1860],
  [3150, 1780],
  [3330, 1380],
  [3100, 1000],
  [2650, 1080],
  [2320, 760],
  [1880, 980],
  [1520, 580],
  [900, 520],
  [560, 860],
  [480, 1300],
  [640, 1640],
  [1050, 1860],
];

// Eight cars: the player plus seven rivals. Each rival gets a distinct
// colour, body silhouette and skill so the field reads at a glance.
export const CAR_DEFS = [
  { name: 'EMBER', color: '#e8442e', dark: '#8f1d10', shape: 'dart', skill: 1.0, player: true },
  { name: 'AZURE', color: '#2e7de8', dark: '#123f7d', shape: 'wedge', skill: 0.985 },
  { name: 'JOLT', color: '#f2c230', dark: '#8a6d0d', shape: 'box', skill: 0.97 },
  { name: 'MINT', color: '#2ec98a', dark: '#0e6b45', shape: 'dart', skill: 0.96 },
  { name: 'VIOLET', color: '#8a4de8', dark: '#45207d', shape: 'wedge', skill: 0.945 },
  { name: 'CORAL', color: '#f27a4b', dark: '#8a3c14', shape: 'box', skill: 0.93 },
  { name: 'TEAL', color: '#19b8b0', dark: '#0a5c57', shape: 'dart', skill: 0.915 },
  { name: 'IVORY', color: '#e8e4d8', dark: '#8a8578', shape: 'wedge', skill: 0.90 },
];

// Race presentation.
export const RACE = {
  countdownStepMs: 750,
  lightsCount: 3,
  gridGap: 62,
  gridRowGap: 150,
  gridCols: 2,
};
