// Canvas rendering: the track, the cars, skid marks, dust and sparks,
// the HUD (speed, lap, position, times, minimap) and the menu screens.
// Everything is drawn with plain canvas paths — no images, no fonts
// loaded from anywhere.
import { CONFIG } from './config.js';
import { clamp, formatTime, ordinal } from './random.js';

// --- Trackside effects -------------------------------------------------
export class Effects {
  constructor() {
    this.skids = []; // {x1,y1,x2,y2,life}
    this.parts = []; // {x,y,vx,vy,life,maxLife,size,color}
  }

  addSkid(x1, y1, x2, y2) {
    this.skids.push({ x1, y1, x2, y2, life: 1 });
    if (this.skids.length > 900) this.skids.shift();
  }

  addDust(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 20 + Math.random() * 60;
      this.parts.push({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, maxLife: 0.5 + Math.random() * 0.5,
        size: 3 + Math.random() * 5,
        color: color || '#c9b18a',
      });
    }
    if (this.parts.length > 500) this.parts.splice(0, this.parts.length - 500);
  }

  update(dt) {
    for (const s of this.skids) s.life -= dt * 0.05;
    this.skids = this.skids.filter((s) => s.life > 0);
    for (const p of this.parts) {
      p.life -= dt / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      p.vy *= 0.98;
    }
    this.parts = this.parts.filter((p) => p.life > 0);
  }
}

// --- Camera ------------------------------------------------------------
export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = CONFIG.camZoom;
  }

  follow(targetX, targetY, speed, dt, viewW, viewH) {
    const wantZoom = speed > 480 ? CONFIG.camZoomFast : CONFIG.camZoom;
    this.zoom += (wantZoom - this.zoom) * Math.min(1, dt * 1.5);
    const k = 1 - Math.exp(-dt * 4.5);
    this.x += (targetX - this.x) * k;
    this.y += (targetY - this.y) * k;
  }

  snap(x, y) {
    this.x = x;
    this.y = y;
  }

  apply(ctx, viewW, viewH) {
    ctx.translate(viewW / 2, viewH / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.x, -this.y);
  }
}

// --- The renderer ------------------------------------------------------
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.grassPattern = null;
    this._buildGrass();
  }

  _buildGrass() {
    // A small off-screen tile of mottled grass, tiled across the world.
    const tile = document.createElement('canvas');
    tile.width = 256;
    tile.height = 256;
    const c = tile.getContext('2d');
    c.fillStyle = '#3f7a34';
    c.fillRect(0, 0, 256, 256);
    const rng = (i) => {
      const x = Math.sin(i * 127.1) * 43758.5453;
      return x - Math.floor(x);
    };
    for (let i = 0; i < 900; i++) {
      const shade = rng(i);
      c.fillStyle = shade < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,220,0.05)';
      const x = rng(i * 3 + 1) * 256;
      const y = rng(i * 7 + 2) * 256;
      c.fillRect(x, y, 3 + rng(i) * 6, 2 + rng(i * 5) * 4);
    }
    // A few darker patches for variety.
    for (let i = 0; i < 14; i++) {
      c.fillStyle = 'rgba(20,60,20,0.12)';
      c.beginPath();
      c.ellipse(rng(i * 11) * 256, rng(i * 13) * 256, 20 + rng(i) * 30, 12 + rng(i) * 18, rng(i) * 3, 0, Math.PI * 2);
      c.fill();
    }
    this.grassPattern = this.ctx.createPattern(tile, 'repeat');
  }

  resize(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
  }

  // -- World drawing ----------------------------------------------------
  drawWorld(race, effects, camera, viewW, viewH) {
    const ctx = this.ctx;
    const track = race.track;
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.save();
    camera.apply(ctx, viewW, viewH);

    // Grass.
    ctx.fillStyle = this.grassPattern;
    ctx.fillRect(camera.x - viewW, camera.y - viewH, viewW * 2, viewH * 2);

    // Track bed: dark asphalt, then a lighter centre, then edge lines.
    this._strokePath(track, track.halfWidth + 14, '#2b2f36');
    this._strokePath(track, track.halfWidth, '#43484f');
    this._strokePath(track, track.halfWidth - 8, '#4a4f57');
    // Edge lines.
    this._strokePath(track, track.halfWidth - 4, '#e8e6df', 4);
    // Centre dashes.
    ctx.save();
    ctx.setLineDash([34, 44]);
    this._strokePath(track, 0, 'rgba(232,230,223,0.55)', 4);
    ctx.restore();

    // Start/finish chequered line.
    this._drawStartLine(track);

    // Skid marks.
    ctx.lineCap = 'round';
    for (const s of effects.skids) {
      ctx.strokeStyle = `rgba(15,15,15,${0.5 * s.life})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }

    // Dust / sparks.
    for (const p of effects.parts) {
      ctx.globalAlpha = Math.max(0, p.life) * 0.8;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - p.life * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Cars, slowest first so the leaders draw on top.
    const order = [...race.cars].sort((a, b) => a.totalProgress - b.totalProgress);
    for (const car of order) this._drawCar(car);

    ctx.restore();
  }

  _strokePath(track, halfWidth, style, lineWidth) {
    const ctx = this.ctx;
    ctx.beginPath();
    const pts = track.points;
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (lineWidth != null) {
      ctx.strokeStyle = style;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    } else {
      ctx.fillStyle = style;
      ctx.lineWidth = halfWidth * 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = style;
      ctx.stroke();
    }
  }

  _drawStartLine(track) {
    const ctx = this.ctx;
    const p = track.pointAt(0);
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    const hw = track.halfWidth;
    const squares = 10;
    const sq = (hw * 2) / squares;
    // White backing so the chequers read on the asphalt.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.heading);
    ctx.fillStyle = '#f2f0e8';
    ctx.fillRect(-12, -hw, 24, hw * 2);
    ctx.restore();
    // Black squares over the backing.
    for (let r = 0; r < 2; r++) {
      for (let i = 0; i < squares; i++) {
        if ((i + r) % 2 === 0) continue;
        const off = -hw + i * sq;
        ctx.fillStyle = '#141414';
        ctx.save();
        ctx.translate(p.x + nx * (off + sq / 2) + Math.cos(p.heading) * (r * 12 - 12),
          p.y + ny * (off + sq / 2) + Math.sin(p.heading) * (r * 12 - 12));
        ctx.rotate(p.heading);
        ctx.fillRect(-6, -sq / 2, 12, sq);
        ctx.restore();
      }
    }
  }

  _drawCar(car) {
    const ctx = this.ctx;
    const def = car.def;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(2, 4, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    // Body by silhouette.
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.dark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (def.shape === 'dart') {
      ctx.moveTo(26, 0);
      ctx.lineTo(12, -11);
      ctx.lineTo(-20, -12);
      ctx.lineTo(-24, 0);
      ctx.lineTo(-20, 12);
      ctx.lineTo(12, 11);
    } else if (def.shape === 'wedge') {
      ctx.moveTo(24, -6);
      ctx.lineTo(24, 6);
      ctx.lineTo(10, 13);
      ctx.lineTo(-22, 13);
      ctx.lineTo(-22, -13);
      ctx.lineTo(10, -13);
    } else {
      ctx.moveTo(22, -10);
      ctx.lineTo(24, 0);
      ctx.lineTo(22, 10);
      ctx.lineTo(-22, 12);
      ctx.lineTo(-24, 0);
      ctx.lineTo(-22, -12);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cockpit.
    ctx.fillStyle = '#1b2430';
    ctx.beginPath();
    ctx.ellipse(2, 0, 9, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Rear wing.
    ctx.fillStyle = def.dark;
    ctx.fillRect(-25, -13, 5, 26);
    // Front wheels hint when steering.
    ctx.fillStyle = '#141414';
    const wy = car.steerVis * 4;
    ctx.fillRect(12, -13 + wy, 7, 4);
    ctx.fillRect(12, 9 + wy, 7, 4);
    // Number on the roof.
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.index + 1), 2, 0.5);
    ctx.restore();

    // Player marker: a small chevron above the player's car.
    if (car.isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y - 34);
      ctx.fillStyle = '#ffd23e';
      ctx.strokeStyle = '#7a5b00';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(-8, -4);
      ctx.lineTo(8, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // -- HUD ---------------------------------------------------------------
  drawHUD(race, viewW, viewH, muted) {
    const ctx = this.ctx;
    const player = race.player;
    const pos = race.playerPosition();
    const speedKmh = Math.round(Math.abs(player.speed) * 0.32);

    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // Top-left: position + lap.
    this._panel(16, 16, 250, 108);
    ctx.fillStyle = '#ffd23e';
    ctx.font = '900 44px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(ordinal(pos), 32, 62);
    ctx.fillStyle = '#fff';
    ctx.font = '700 20px sans-serif';
    ctx.fillText(`/ ${race.cars.length}`, 118, 60);
    ctx.fillStyle = '#cfd6de';
    ctx.font = '600 18px sans-serif';
    const lapText = player.finished ? 'FINISH' : `LAP ${Math.min(player.lap, CONFIG.laps)}/${CONFIG.laps}`;
    ctx.fillText(lapText, 32, 98);
    if (player.lap === CONFIG.laps && !player.finished && race.phase === 'racing') {
      ctx.fillStyle = '#ffd23e';
      ctx.fillText('FINAL LAP', 130, 98);
    }

    // Top-right: race time + best lap.
    this._panel(viewW - 266, 16, 250, 108);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = '700 26px sans-serif';
    ctx.fillText(formatTime(race.raceTime), viewW - 32, 52);
    ctx.fillStyle = '#cfd6de';
    ctx.font = '600 16px sans-serif';
    ctx.fillText('RACE TIME', viewW - 32, 76);
    ctx.fillStyle = '#8be28b';
    ctx.fillText(`BEST ${formatTime(player.bestLap)}`, viewW - 32, 102);

    // Bottom-right: big speed readout.
    this._panel(viewW - 226, viewH - 116, 210, 100);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = '900 56px sans-serif';
    ctx.fillText(String(speedKmh), viewW - 66, viewH - 52);
    ctx.fillStyle = '#cfd6de';
    ctx.font = '700 16px sans-serif';
    ctx.fillText('km/h', viewW - 32, viewH - 52);
    // Speed bar.
    const frac = clamp(Math.abs(player.speed) / CONFIG.playerMaxSpeed, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(viewW - 210, viewH - 38, 178, 8);
    ctx.fillStyle = frac > 0.85 ? '#ff5a3c' : '#ffd23e';
    ctx.fillRect(viewW - 210, viewH - 38, 178 * frac, 8);

    // Bottom-left: minimap.
    this._drawMinimap(race, 16, viewH - 176, 230, 160);

    // Event ticker, upper centre (hidden once the results are up).
    ctx.textAlign = 'center';
    let ty = 132;
    ctx.font = '700 17px sans-serif';
    if (race.phase !== 'finished') {
      for (const ev of race.events.slice(0, 3)) {
        const age = race.raceTime - ev.time;
        ctx.globalAlpha = clamp(1.4 - age * 0.25, 0, 1);
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 4;
        ctx.strokeText(ev.text, viewW / 2, ty);
        ctx.fillText(ev.text, viewW / 2, ty);
        ty += 24;
      }
    }
    ctx.globalAlpha = 1;

    // Mute state.
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '600 14px sans-serif';
    ctx.fillText(muted ? 'SOUND OFF  (M)' : 'SOUND ON  (M)', viewW - 210, viewH - 128);

    ctx.restore();
  }

  _panel(x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(10,14,20,0.62)';
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
  }

  _drawMinimap(race, x, y, w, h) {
    const ctx = this.ctx;
    this._panel(x, y, w, h);
    const track = race.track;
    const pts = track.points;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    }
    const scale = Math.min((w - 24) / (maxX - minX), (h - 24) / (maxY - minY));
    const ox = x + 12 + ((w - 24) - (maxX - minX) * scale) / 2;
    const oy = y + 12 + ((h - 24) - (maxY - minY) * scale) / 2;
    const mapX = (wx) => ox + (wx - minX) * scale;
    const mapY = (wy) => oy + (wy - minY) * scale;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mapX(pts[0][0]), mapY(pts[0][1]));
    for (let i = 1; i < pts.length; i += 4) ctx.lineTo(mapX(pts[i][0]), mapY(pts[i][1]));
    ctx.closePath();
    ctx.strokeStyle = '#e8e6df';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = '#43484f';
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const car of race.cars) {
      ctx.fillStyle = car.def.color;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mapX(car.x), mapY(car.y), car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // -- Countdown lights --------------------------------------------------
  drawLights(lightsLit, viewW, viewH) {
    const ctx = this.ctx;
    const cx = viewW / 2;
    const cy = 190;
    ctx.save();
    ctx.fillStyle = 'rgba(10,14,20,0.72)';
    ctx.beginPath();
    ctx.roundRect(cx - 150, cy - 44, 300, 88, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const lx = cx - 90 + i * 90;
      const lit = i < lightsLit;
      ctx.beginPath();
      ctx.arc(lx, cy, 30, 0, Math.PI * 2);
      ctx.fillStyle = lit ? '#ff2e1f' : '#3a1512';
      ctx.fill();
      if (lit) {
        ctx.fillStyle = 'rgba(255,46,31,0.35)';
        ctx.beginPath();
        ctx.arc(lx, cy, 38, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.font = '700 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lightsLit >= 3 ? 'READY…' : 'LIGHTS', cx, cy + 70);
    ctx.restore();
  }

  drawGo(viewW, viewH) {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '900 84px sans-serif';
    ctx.fillStyle = '#37e05a';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 10;
    ctx.strokeText('GO!', viewW / 2, 240);
    ctx.fillText('GO!', viewW / 2, 240);
    ctx.restore();
  }

  // -- Screens -----------------------------------------------------------
  drawTitle(race, viewW, viewH, hoverStart) {
    const ctx = this.ctx;
    // Dim the track behind the title.
    ctx.fillStyle = 'rgba(8,12,8,0.55)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = '900 64px sans-serif';
    ctx.fillText('EMBER RIDGE', viewW / 2, 190);
    ctx.fillStyle = '#fff';
    ctx.font = '900 64px sans-serif';
    ctx.fillText('GRAND PRIX', viewW / 2, 262);
    ctx.fillStyle = '#ffb199';
    ctx.font = '700 22px sans-serif';
    ctx.fillText('3 laps · 8 cars · one ridge, one winner', viewW / 2, 306);
    ctx.fillStyle = '#e8ecf0';
    ctx.font = '600 19px sans-serif';
    ctx.fillText('↑ / W accelerate    ↓ / S brake & reverse    ← → / A D steer', viewW / 2, 380);
    ctx.fillText('Stay on the asphalt — the gravel eats your speed. M mutes sound.', viewW / 2, 410);
    ctx.fillText('Beat the field over 3 laps of the Ember Ridge circuit.', viewW / 2, 440);
    // Start button.
    const bx = viewW / 2 - 130;
    const by = 490;
    const bw = 260;
    const bh = 72;
    ctx.fillStyle = hoverStart ? '#ffd23e' : '#e8a91c';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 14);
    ctx.fill();
    ctx.fillStyle = '#201500';
    ctx.font = '900 30px sans-serif';
    ctx.fillText('START RACE', viewW / 2, by + 47);
    ctx.restore();
    return { x: bx, y: by, w: bw, h: bh };
  }

  drawResults(race, viewW, viewH, hoverRestart) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(8,12,10,0.66)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.save();
    ctx.textAlign = 'center';
    const playerPos = race.results.findIndex((r) => r.car.isPlayer) + 1;
    ctx.fillStyle = '#ffd23e';
    ctx.font = '900 52px sans-serif';
    ctx.fillText('CHEQUERED FLAG', viewW / 2, 130);
    ctx.fillStyle = '#fff';
    ctx.font = '700 26px sans-serif';
    ctx.fillText(`You finished ${ordinal(playerPos)} of ${race.cars.length} — ${formatTime(race.player.finishTime)}`, viewW / 2, 172);
    // Results table.
    const tableW = 560;
    const tx = viewW / 2 - tableW / 2;
    let ty = 210;
    const rowH = 40;
    ctx.textAlign = 'left';
    for (let i = 0; i < race.results.length; i++) {
      const r = race.results[i];
      const y = ty + i * rowH;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)';
      ctx.fillRect(tx, y, tableW, rowH - 4);
      ctx.fillStyle = r.car.def.color;
      ctx.fillRect(tx + 8, y + 8, 18, 18);
      ctx.fillStyle = '#fff';
      ctx.font = '700 19px sans-serif';
      ctx.fillText(`${ordinal(i + 1)}`, tx + 38, y + 25);
      ctx.fillText(r.car.def.name + (r.car.isPlayer ? '  (YOU)' : ''), tx + 100, y + 25);
      ctx.textAlign = 'right';
      ctx.fillStyle = r.time != null ? '#d7dde4' : '#8a939e';
      ctx.fillText(r.time != null ? formatTime(r.time) : '—', tx + tableW - 12, y + 25);
      ctx.textAlign = 'left';
    }
    const by = ty + race.results.length * rowH + 30;
    const bx = viewW / 2 - 130;
    ctx.fillStyle = hoverRestart ? '#ffd23e' : '#e8a91c';
    ctx.beginPath();
    ctx.roundRect(bx, by, 260, 64, 14);
    ctx.fill();
    ctx.fillStyle = '#201500';
    ctx.font = '900 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RACE AGAIN', viewW / 2, by + 42);
    ctx.restore();
    return { x: bx, y: by, w: 260, h: 64 };
  }
}
