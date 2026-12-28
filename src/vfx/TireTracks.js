import * as THREE from 'three';

/**
 * Real-time Dynamic Dual-Tire Skid & Pressed Rut Trails behind ALL 6 racing Mazdas.
 * Uses a zero-GC pooled InstancedMesh with PolygonOffset enabled (zero Z-fighting).
 * Trails darken when trucks accelerate or drift on dirt/mud/asphalt and fade out 60m behind the pack.
 */
export class TireTracks {
  constructor(track, maxDecals = 420) {
    this.track = track;
    this.max = maxDecals;
    this.enabled = true;
    this.cursor = 0;
    this.emitAccum = 0;

    // Procedural dual-tire ribbed tread groove texture (alpha-feathered, zero hard edges)
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 128);

    // Draw twin dually tire tracks side-by-side with authentic horizontal lug chevrons
    for (const cx of [38, 90]) {
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.fillRect(cx - 16, 4, 32, 120);
      ctx.fillStyle = 'rgba(30,22,16,0.45)';
      for (let y = 8; y < 120; y += 14) {
        ctx.fillRect(cx - 15, y, 13, 5);
        ctx.fillRect(cx + 2, y + 6, 13, 5);
      }
    }

    const treadTex = new THREE.CanvasTexture(c);
    treadTex.anisotropy = 4;

    const geo = new THREE.PlaneGeometry(0.62, 1.85);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: treadTex,
      roughness: 0.92,
      metalness: 0.02,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, this.max);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.slots = [];
    this.dummy = new THREE.Object3D();
    const initCol = new THREE.Color(0x3a2a1b);

    for (let i = 0; i < this.max; i++) {
      this.slots.push({
        active: false,
        u: 0,
        pos: new THREE.Vector3(),
        yaw: 0,
        widthScale: 1,
      });
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, initCol);
    }
    this.mesh.instanceColor.needsUpdate = true;
    this._tmpCol = new THREE.Color();
  }

  setEnabled(flag) {
    this.enabled = flag;
    this.mesh.visible = flag;
  }

  reset() {
    for (let i = 0; i < this.max; i++) {
      this.slots[i].active = false;
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  stampPair(racer, f, colorHex, intensity = 1.0) {
    const yaw = Math.atan2(f.tangent.x, f.tangent.z) + (racer.headingOffset || 0);
    // Stamp both left & right rear dually wheel tracks behind the rear axle
    for (const side of [-0.88, 0.88]) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const slot = this.slots[idx];

      slot.active = true;
      slot.u = racer.u;
      slot.pos
        .copy(racer.worldPos)
        .addScaledVector(f.right, side)
        .addScaledVector(f.tangent, -1.35);
      slot.pos.y = f.pos.y + 0.072;
      slot.yaw = yaw;
      slot.widthScale = 0.92 + intensity * 0.22;

      this.dummy.position.copy(slot.pos);
      this.dummy.rotation.set(0, slot.yaw, 0);
      this.dummy.scale.set(slot.widthScale, 1, 1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(idx, this.dummy.matrix);

      this._tmpCol.setHex(colorHex);
      this.mesh.setColorAt(idx, this._tmpCol);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt, player, allRacers) {
    if (!this.enabled || !player) return;

    this.emitAccum += dt;
    if (this.emitAccum >= 0.055) {
      this.emitAccum = 0;

      for (const r of allRacers) {
        if (r.speed < 3.5) continue;
        // Skip stamping for trucks far outside visible range
        if (Math.abs(r.u - player.u) * this.track.totalLength > 85) continue;

        const f = this.track.getFrameAt(r.u);
        const drifting = Math.abs(r.lateralVel || 0) > 2.4 || r.isBoosting || (r.spinoutTimer || 0) > 0;
        const onSoft = f.zone.id !== 'BAZAAR_HIGHWAY' || Math.abs(r.lateral) > f.roadHalfWidth - 0.6;

        // Always leave pressed dirt/mud ruts on Zone 1/2; leave dark rubber skids when drifting/boosting on Zone 3 asphalt
        if (onSoft || drifting) {
          const colHex =
            f.zone.id === 'FLOODED_CANAL'
              ? 0x261c14
              : f.zone.id === 'FARMS_DIRT'
                ? 0x4b3824
                : 0x16181c;
          this.stampPair(r, f, colHex, drifting ? 1.25 : 0.85);
        }
      }
    }

    // Fade/shrink out any tire track decal more than 60m behind the player!
    const totalL = this.track.totalLength;
    let dirty = false;
    for (let i = 0; i < this.max; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      const behindM = (player.u - s.u) * totalL;
      if (behindM > 62 || behindM < -95) {
        s.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        dirty = true;
      } else if (behindM > 40) {
        const fade = Math.max(0.05, 1 - (behindM - 40) / 22);
        this.dummy.position.copy(s.pos);
        this.dummy.rotation.set(0, s.yaw, 0);
        this.dummy.scale.set(s.widthScale * fade, 1, fade);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        dirty = true;
      }
    }
    if (dirty || this.emitAccum === 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
