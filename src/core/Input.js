/**
 * Unified Keyboard + Mobile Touch + 360° Pointer/Pinch Orbit Input Controller
 * for Doodh Mandi Race.
 */
export class Input {
  constructor(canvas = null) {
    this.canvas = canvas;
    this.keys = new Set();
    this.autoGas = false;
    this.touch = {
      left: false,
      right: false,
      throttle: false,
      brake: false,
      boost: false,
      fire: false,
      horn: false,
      lookBack: false,
    };

    // Interactive 360° Orbit / 3D Map Drag & Pinch State
    this.orbit = {
      dragging: false,
      yawDelta: 0,
      pitchDelta: 0,
      zoomDelta: 0,
      panXDelta: 0,
      panZDelta: 0,
      userInteracted: false,
    };

    this._callbacks = {
      slamLeft: [],
      slamRight: [],
      fire: [],
      special: [],
      horn: [],
      reset: [],
      showcase: [],
      camCycle: [],
      mapToggle: [],
    };

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        e.preventDefault();
      }
      if (!this.keys.has(k)) {
        if (k === 'q') this._emit('slamLeft');
        if (k === 'e') this._emit('slamRight');
        if (k === 'f') this._emit('fire');
        if (k === 'g') this._emit('special');
        if (k === 'h') this._emit('horn');
        if (k === 'r') this._emit('reset');
        if (k === 'p') this._emit('showcase');
        if (k === 'v') this._emit('camCycle');
        if (k === 'm') this._emit('mapToggle');
      }
      this.keys.add(k);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      for (const k of Object.keys(this.touch)) this.touch[k] = false;
      this.orbit.dragging = false;
    });

    if (canvas) this.bindOrbitCanvas(canvas);
  }

  bindOrbitCanvas(canvas) {
    const activePointers = new Map();
    let prevPinchDist = 0;

    canvas.addEventListener('pointerdown', (e) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button });
      if (activePointers.size === 1) {
        this.orbit.dragging = true;
        this.orbit.userInteracted = true;
      } else if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });

    window.addEventListener('pointermove', (e) => {
      const prev = activePointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      if (activePointers.size === 1) {
        if (prev.btn === 2) {
          this.orbit.panXDelta += dx;
          this.orbit.panZDelta += dy;
        } else {
          this.orbit.yawDelta -= dx * 0.0075;
          this.orbit.pitchDelta += dy * 0.0055;
        }
        this.orbit.userInteracted = true;
      } else if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (prevPinchDist > 0) {
          this.orbit.zoomDelta -= (dist - prevPinchDist) * 0.025;
        }
        prevPinchDist = dist;
        this.orbit.userInteracted = true;
      }
    });

    const endPtr = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) prevPinchDist = 0;
      if (activePointers.size === 0) this.orbit.dragging = false;
    };
    window.addEventListener('pointerup', endPtr);
    window.addEventListener('pointercancel', endPtr);

    canvas.addEventListener(
      'wheel',
      (e) => {
        this.orbit.zoomDelta += e.deltaY * 0.01;
        this.orbit.userInteracted = true;
      },
      { passive: true }
    );

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  consumeOrbitDeltas() {
    const res = {
      yaw: this.orbit.yawDelta,
      pitch: this.orbit.pitchDelta,
      zoom: this.orbit.zoomDelta,
      panX: this.orbit.panXDelta,
      panZ: this.orbit.panZDelta,
      dragging: this.orbit.dragging,
    };
    this.orbit.yawDelta = 0;
    this.orbit.pitchDelta = 0;
    this.orbit.zoomDelta = 0;
    this.orbit.panXDelta = 0;
    this.orbit.panZDelta = 0;
    return res;
  }

  on(event, fn) {
    if (this._callbacks[event]) this._callbacks[event].push(fn);
  }

  _emit(event) {
    for (const fn of this._callbacks[event] || []) fn();
  }

  bindTouchButton(el, field, triggerEvent = null) {
    if (!el) return;
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch (_) {}
      if (field) this.touch[field] = true;
      if (triggerEvent) this._emit(triggerEvent);
      el.classList.add('pressed');
    };
    const up = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (field) this.touch[field] = false;
      el.classList.remove('pressed');
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  /** Smooth mobile steering zone: allows sliding one thumb seamlessly between ◀ and ▶ without lifting! */
  bindSteerZone(zoneEl, leftEl, rightEl) {
    if (!zoneEl || !leftEl || !rightEl) return;
    let activePid = null;

    const applyX = (clientX) => {
      const rect = zoneEl.getBoundingClientRect();
      const mid = rect.left + rect.width * 0.5;
      const isLeft = clientX < mid;
      this.touch.left = isLeft;
      this.touch.right = !isLeft;
      leftEl.classList.toggle('pressed', isLeft);
      rightEl.classList.toggle('pressed', !isLeft);
    };

    zoneEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      activePid = e.pointerId;
      try {
        zoneEl.setPointerCapture?.(e.pointerId);
      } catch (_) {}
      applyX(e.clientX);
    });

    zoneEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePid) return;
      e.preventDefault();
      e.stopPropagation();
      applyX(e.clientX);
    });

    const release = (e) => {
      if (e.pointerId !== activePid) return;
      e.preventDefault();
      e.stopPropagation();
      activePid = null;
      this.touch.left = false;
      this.touch.right = false;
      leftEl.classList.remove('pressed');
      rightEl.classList.remove('pressed');
    };
    zoneEl.addEventListener('pointerup', release);
    zoneEl.addEventListener('pointercancel', release);
    zoneEl.addEventListener('lostpointercapture', release);
  }

  setAutoGas(enabled) {
    this.autoGas = Boolean(enabled);
  }

  get throttle() {
    if (this.brake) return 0;
    return this.keys.has('w') || this.keys.has('arrowup') || this.touch.throttle || this.autoGas ? 1 : 0;
  }

  get brake() {
    return this.keys.has('s') || this.keys.has('arrowdown') || this.touch.brake ? 1 : 0;
  }

  get steer() {
    const l = this.keys.has('a') || this.keys.has('arrowleft') || this.touch.left ? 1 : 0;
    const r = this.keys.has('d') || this.keys.has('arrowright') || this.touch.right ? 1 : 0;
    return r - l; // -1 = left, +1 = right
  }

  get boost() {
    return this.keys.has('shift') || this.keys.has(' ') || this.touch.boost;
  }

  get firing() {
    return this.keys.has('f') || this.touch.fire;
  }

  get honking() {
    return this.keys.has('h') || this.touch.horn;
  }

  get lookBack() {
    return this.keys.has('c') || this.touch.lookBack;
  }
}
