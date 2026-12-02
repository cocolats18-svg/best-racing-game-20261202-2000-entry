// Keyboard + mouse input. Tracks held keys and edge-triggered presses,
// and exposes the current steering/throttle intent for the player car.
export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseClicked = false;
    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(e.key.toLowerCase());
      this.keys.add(e.key.toLowerCase());
    };
    this._onKeyUp = (e) => this.keys.delete(e.key.toLowerCase());
    this._onMouseMove = (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    };
    this._onMouseDown = (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseClicked = true;
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
  }

  held(...names) {
    return names.some((n) => this.keys.has(n));
  }

  wasPressed(...names) {
    return names.some((n) => this.pressed.has(n));
  }

  // Steering intent: -1 (left) .. +1 (right).
  steer() {
    let s = 0;
    if (this.held('arrowleft', 'a')) s -= 1;
    if (this.held('arrowright', 'd')) s += 1;
    return s;
  }

  throttle() {
    return this.held('arrowup', 'w') ? 1 : 0;
  }

  brake() {
    return this.held('arrowdown', 's') ? 1 : 0;
  }

  // Clear edge-triggered state at the end of each frame.
  endFrame() {
    this.pressed.clear();
    this.mouseClicked = false;
  }

  // Forget every held key (used when the window loses focus so a key
  // held across an alt-tab cannot stick the throttle on).
  clear() {
    this.keys.clear();
    this.pressed.clear();
  }
}
