import * as THREE from 'three';

function createSoftFlameTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  // Multi-lobe turbulent organic flame tongue (bright core at bottom-center, wispy licking tongues rising upward!)
  const lobes = [
    { x: 64, y: 78, rx: 32, ry: 38, a: 0.95 },
    { x: 52, y: 58, rx: 22, ry: 34, a: 0.72 },
    { x: 76, y: 60, rx: 20, ry: 32, a: 0.68 },
    { x: 62, y: 40, rx: 16, ry: 30, a: 0.52 },
    { x: 70, y: 34, rx: 12, ry: 24, a: 0.36 },
  ];
  for (const lb of lobes) {
    ctx.save();
    ctx.translate(lb.x, lb.y);
    ctx.scale(1, lb.ry / lb.rx);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, lb.rx);
    g.addColorStop(0.0, `rgba(255,252,230,${lb.a})`);
    g.addColorStop(0.32, `rgba(255,190,72,${lb.a * 0.85})`);
    g.addColorStop(0.68, `rgba(235,68,14,${lb.a * 0.42})`);
    g.addColorStop(1.0, 'rgba(90,12,0,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, lb.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDarkSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  // Billowing multi-puff volumetric smoke cloud (zero hard circle edges or polka dots!)
  const puffs = [
    { x: 64, y: 64, r: 44, a: 0.52 },
    { x: 46, y: 54, r: 34, a: 0.44 },
    { x: 82, y: 56, r: 32, a: 0.42 },
    { x: 56, y: 80, r: 30, a: 0.38 },
    { x: 76, y: 78, r: 28, a: 0.35 },
    { x: 62, y: 42, r: 28, a: 0.34 },
  ];
  for (const pf of puffs) {
    const g = ctx.createRadialGradient(pf.x, pf.y, 3, pf.x, pf.y, pf.r);
    g.addColorStop(0.0, `rgba(28,28,32,${pf.a})`);
    g.addColorStop(0.55, `rgba(42,42,48,${pf.a * 0.55})`);
    g.addColorStop(1.0, 'rgba(55,55,62,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pf.x, pf.y, pf.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Zero-GC Instanced Real Combat & Collision Damage VFX System:
 * - Hot metallic sparks on collisions, bullet hits, side slams & rollovers
 * - Engine fire flames + dark hood smoke on damaged / burning trucks
 * - Explosive fireballs, expanding shockwaves & flying charred debris chunks
 * - Silencer turbo afterburner flame puffs during NOS boost
 */
export class DamageEffects {
  constructor(maxSparks = 220, maxFlames = 180, maxSmoke = 160, maxDebris = 90) {
    this.group = new THREE.Group();
    this.group.name = 'RealDamageVFX';

    this.maxSparks = maxSparks;
    this.maxFlames = maxFlames;
    this.maxSmoke = maxSmoke;
    this.maxDebris = maxDebris;

    this.sparkCursor = 0;
    this.flameCursor = 0;
    this.smokeCursor = 0;
    this.debrisCursor = 0;

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._tmpPos = new THREE.Vector3();
    this._tmpFwd = new THREE.Vector3();

    // 1. Metallic Collision & Weapon Impact Sparks (Additive bright streaks)
    const sparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.42);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 6;
    this.group.add(this.sparkMesh);
    this.sparks = Array.from({ length: maxSparks }, () => ({
      active: false,
      age: 0,
      life: 0.4,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      scale: 1,
    }));

    // 2. Real Flickering Engine Fire & Turbo Afterburner Flames (Soft radial additive billboards)
    const flameGeo = new THREE.PlaneGeometry(1, 1);
    const flameMat = new THREE.MeshBasicMaterial({
      map: createSoftFlameTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.flameMesh = new THREE.InstancedMesh(flameGeo, flameMat, maxFlames);
    this.flameMesh.frustumCulled = false;
    this.flameMesh.renderOrder = 5;
    this.group.add(this.flameMesh);
    this.flames = Array.from({ length: maxFlames }, () => ({
      active: false,
      age: 0,
      life: 0.5,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      sizeStart: 0.5,
      sizeEnd: 1.4,
      rot: 0,
    }));

    // 3. Soft Billowing Hood Fire / Engine Damage Smoke Plumes
    const smokeGeo = new THREE.PlaneGeometry(1, 1);
    const smokeMat = new THREE.MeshBasicMaterial({
      map: createDarkSmokeTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, maxSmoke);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 4;
    this.group.add(this.smokeMesh);
    this.smokes = Array.from({ length: maxSmoke }, () => ({
      active: false,
      age: 0,
      life: 1.2,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      sizeStart: 0.45,
      sizeEnd: 2.3,
      rot: 0,
    }));

    // 4. Flying Bent Metal / Bumper / Wood Crash Debris Chunks
    const debrisGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.65,
    });
    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, maxDebris);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;
    this.group.add(this.debrisMesh);
    this.debris = Array.from({ length: maxDebris }, () => ({
      active: false,
      age: 0,
      life: 1.6,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      scale: 1,
      groundY: 1,
    }));

    // 5. Expanding Blast Shockwave Rings (pooled 6)
    const ringGeo = new THREE.RingGeometry(0.55, 1.0, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.shockwaves = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffaa33,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({ mesh, mat, active: false, age: 0, life: 0.48, maxScale: 6.5 });
    }

    this.hideAll();
  }

  hideAll() {
    this._dummy.scale.set(0, 0, 0);
    this._dummy.position.set(0, -500, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, this._dummy.matrix);
    }
    for (let i = 0; i < this.maxFlames; i++) {
      this.flames[i].active = false;
      this.flameMesh.setMatrixAt(i, this._dummy.matrix);
    }
    for (let i = 0; i < this.maxSmoke; i++) {
      this.smokes[i].active = false;
      this.smokeMesh.setMatrixAt(i, this._dummy.matrix);
    }
    for (let i = 0; i < this.maxDebris; i++) {
      this.debris[i].active = false;
      this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
    }
    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.mesh.visible = false;
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.flameMesh.instanceMatrix.needsUpdate = true;
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this.hideAll();
  }

  spawnSparks(pos, count = 16, speedScale = 1.0, colorHex = 0xffcf55) {
    for (let k = 0; k < count; k++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
      const p = this.sparks[idx];
      p.active = true;
      p.age = 0;
      p.life = 0.22 + Math.random() * 0.34;
      p.pos.copy(pos).add(
        new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.3) * 0.5, (Math.random() - 0.5) * 0.6)
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = (5.0 + Math.random() * 11.0) * speedScale;
      p.vel.set(Math.cos(ang) * spd, 2.5 + Math.random() * 7.5 * speedScale, Math.sin(ang) * spd);
      p.scale = 0.7 + Math.random() * 0.9;
      this._color.setHex(k % 3 === 0 ? 0xffffff : colorHex);
      this.sparkMesh.setColorAt(idx, this._color);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  spawnFlame(pos, vel, sizeStart = 0.45, sizeEnd = 1.35, life = 0.42, colorHex = 0xff8822) {
    const idx = this.flameCursor;
    this.flameCursor = (this.flameCursor + 1) % this.maxFlames;
    const p = this.flames[idx];
    p.active = true;
    p.age = 0;
    p.life = life;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.rot = Math.random() * Math.PI * 2;
    this._color.setHex(colorHex);
    this.flameMesh.setColorAt(idx, this._color);
    if (this.flameMesh.instanceColor) this.flameMesh.instanceColor.needsUpdate = true;
  }

  spawnSmoke(pos, vel, sizeStart = 0.5, sizeEnd = 2.4, life = 1.15, shade = 0.24) {
    const idx = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % this.maxSmoke;
    const p = this.smokes[idx];
    p.active = true;
    p.age = 0;
    p.life = life;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.rot = Math.random() * Math.PI * 2;
    this._color.setRGB(shade, shade, shade * 1.04);
    this.smokeMesh.setColorAt(idx, this._color);
    if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
  }

  spawnDebris(pos, count = 10, intensity = 1.0, tintHex = 0x52525b) {
    for (let k = 0; k < count; k++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % this.maxDebris;
      const d = this.debris[idx];
      d.active = true;
      d.age = 0;
      d.life = 1.1 + Math.random() * 0.9;
      d.pos.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 1.1, 0.4 + Math.random() * 0.8, (Math.random() - 0.5) * 1.1));
      const ang = Math.random() * Math.PI * 2;
      const spd = (4.5 + Math.random() * 8.5) * intensity;
      d.vel.set(Math.cos(ang) * spd, 4.5 + Math.random() * 6.5 * intensity, Math.sin(ang) * spd);
      d.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      d.scale = 0.6 + Math.random() * 1.15;
      d.groundY = Math.max(0.1, pos.y - 0.85);
      this._color.setHex(k % 3 === 0 ? 0xf59e0b : k % 2 === 0 ? 0x27272a : tintHex);
      this.debrisMesh.setColorAt(idx, this._color);
    }
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
  }

  /** Full fiery explosion + shockwave + flying scrap debris (on Rollover Wreck, Patakha Rocket, Drum Barrage!) */
  spawnExplosion(pos, scale = 1.0, tintHex = 0x71717a) {
    this.spawnSparks(pos, Math.round(28 * scale), 1.35 * scale, 0xffd166);
    this.spawnDebris(pos, Math.round(14 * scale), 1.25 * scale, tintHex);

    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.8 + Math.random() * 4.5) * scale;
      this.spawnFlame(
        pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.3 + Math.random() * 1.1, (Math.random() - 0.5) * 1.2)),
        new THREE.Vector3(Math.cos(ang) * spd, 2.5 + Math.random() * 4.2, Math.sin(ang) * spd),
        0.9 * scale,
        3.2 * scale,
        0.45 + Math.random() * 0.3,
        i % 3 === 0 ? 0xfff3b0 : i % 2 === 0 ? 0xff7b00 : 0xd90429
      );
    }
    for (let i = 0; i < 8; i++) {
      this.spawnSmoke(
        pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.8 + Math.random() * 0.9, (Math.random() - 0.5) * 1.4)),
        new THREE.Vector3((Math.random() - 0.5) * 2.4, 3.2 + Math.random() * 2.8, (Math.random() - 0.5) * 2.4),
        1.1 * scale,
        4.2 * scale,
        1.1 + Math.random() * 0.55,
        0.16
      );
    }

    const sw = this.shockwaves.find((s) => !s.active) || this.shockwaves[0];
    sw.active = true;
    sw.age = 0;
    sw.life = 0.42;
    sw.maxScale = 5.8 * scale;
    sw.mesh.position.set(pos.x, pos.y + 0.18, pos.z);
    sw.mesh.scale.set(0.4, 0.4, 1);
    sw.mesh.visible = true;
  }

  /** Continuous real damage fire (ONLY at end of health <= 15%), airflow-drifted hood smoke & rollover sparks! */
  emitContinuousTruckFX(allRacers, dt) {
    for (const r of allRacers) {
      if (!r || !r.worldPos) continue;
      const hp = r.stability ?? 100;
      const rolling = (r.rolloverTimer || 0) > 0;
      // Fire ONLY at the very end of health (<= 15% HP) or during a fatal rollover wreck!
      const onFire = rolling || hp <= 15 || ((r.fireTimer || 0) > 0 && hp <= 20);
      // Progressive smoke ladder: light pale radiator steam below 45%, darker smoke below 25%, fire <= 15%!
      const heavySmoke = onFire || hp <= 25;
      const smoking = heavySmoke || hp <= 45 || (r.stallTimer || 0) > 0;

      // Engine radiator grill / front hood seam point
      const hoodPos = this._tmpPos.copy(r.worldPos);
      if (r.tangent) {
        hoodPos.addScaledVector(r.tangent, 2.05);
      }
      hoodPos.y += 1.25;

      // Realistic slipstream velocity: moving truck blows smoke & flames cleanly backward!
      const truckSpd = r.speed || 0;
      const slipX = r.tangent ? -r.tangent.x * truckSpd * 0.48 : 0;
      const slipZ = r.tangent ? -r.tangent.z * truckSpd * 0.48 : 0;

      if (onFire && Math.random() < dt * (rolling ? 28 : 20)) {
        // Multi-layered realistic fire: hot yellow-white base core + licking orange-crimson tongues
        const hotCore = Math.random() < 0.38;
        this.spawnFlame(
          hoodPos.clone().add(
            new THREE.Vector3(
              (Math.random() - 0.5) * 0.65,
              (Math.random() - 0.2) * 0.24,
              (Math.random() - 0.5) * 0.65
            )
          ),
          new THREE.Vector3(
            slipX * 0.75 + (Math.random() - 0.5) * 0.9,
            2.2 + Math.random() * 1.8,
            slipZ * 0.75 + (Math.random() - 0.5) * 0.9
          ),
          hotCore ? 0.26 : 0.36,
          hotCore ? 0.72 : 1.08,
          hotCore ? 0.20 + Math.random() * 0.12 : 0.30 + Math.random() * 0.18,
          hotCore ? 0xfff0a6 : Math.random() < 0.55 ? 0xff6b00 : 0xd9260f
        );
      }

      if (smoking) {
        const rate = onFire ? 14 : heavySmoke ? 9 : 4.5;
        if (Math.random() < dt * rate) {
          // Pale steam (45%-26%) -> grey/charcoal engine smoke (<=25% / fire) — NEVER solid black ink blobs!
          const shade = onFire ? 0.22 : heavySmoke ? 0.34 : 0.62;
          this.spawnSmoke(
            hoodPos.clone().add(
              new THREE.Vector3(
                (Math.random() - 0.5) * 0.45,
                0.20 + Math.random() * 0.16,
                (Math.random() - 0.5) * 0.45
              )
            ),
            new THREE.Vector3(
              slipX + (Math.random() - 0.5) * 0.9,
              1.9 + Math.random() * 1.4,
              slipZ + (Math.random() - 0.5) * 0.9
            ),
            onFire ? 0.34 : 0.26,
            onFire ? 1.55 : heavySmoke ? 1.32 : 1.05,
            onFire ? 0.85 + Math.random() * 0.32 : 0.68 + Math.random() * 0.25,
            shade
          );
        }
      }

      // Occasional tiny orange ember spark when critically damaged (16%-28% HP) right before catching fire!
      if (!onFire && hp <= 28 && hp > 15 && Math.random() < dt * 4.5) {
        this.spawnSparks(hoodPos, 2, 0.45, 0xff9a2e);
      }

      // Scraping sparks shower while a truck slides on its side during a Rollover!
      if (rolling && Math.abs(truckSpd) > 2.0 && Math.random() < dt * 22) {
        const scrapePos = r.worldPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.32, (Math.random() - 0.5) * 1.8));
        this.spawnSparks(scrapePos, 4, 0.85, 0xffaa33);
      }
    }
  }

  update(dt, camera, allRacers) {
    this.emitContinuousTruckFX(allRacers, dt);

    const camQuat = camera ? camera.quaternion : null;

    // Update Sparks
    let dirtySparks = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      dirtySparks = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.position.set(0, -500, 0);
        this._dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.vel.y -= 18.0 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = p.age / p.life;
      const s = p.scale * (1.0 - t * 0.75);
      this._dummy.position.copy(p.pos);
      this._dummy.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
      this._dummy.scale.set(s, s, s * (0.8 + p.vel.length() * 0.08));
      this._dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dirtySparks) this.sparkMesh.instanceMatrix.needsUpdate = true;

    // Update Flames
    let dirtyFlames = false;
    for (let i = 0; i < this.maxFlames; i++) {
      const p = this.flames[i];
      if (!p.active) continue;
      dirtyFlames = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.position.set(0, -500, 0);
        this._dummy.updateMatrix();
        this.flameMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.y += 1.4 * dt; // Natural buoyant flame rise
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 2.1));
      const t = p.age / p.life;
      // Realistic vertical tongue stretch (taller than wide) + smooth fade-out at tip!
      const env = Math.sin(Math.min(1, t) * Math.PI);
      const sizeW = THREE.MathUtils.lerp(p.sizeStart, p.sizeEnd, t) * (0.45 + 0.55 * env);
      const sizeH = sizeW * (1.28 + t * 0.42);
      this._dummy.position.copy(p.pos);
      if (camQuat) this._dummy.quaternion.copy(camQuat);
      this._dummy.rotateZ((p.rot - Math.PI) * 0.14 + Math.sin(p.age * 16 + p.rot) * 0.12);
      this._dummy.scale.set(sizeW, sizeH, sizeW);
      this._dummy.updateMatrix();
      this.flameMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dirtyFlames) this.flameMesh.instanceMatrix.needsUpdate = true;

    // Update Dark Fire/Engine Smoke
    let dirtySmoke = false;
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.smokes[i];
      if (!p.active) continue;
      dirtySmoke = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.position.set(0, -500, 0);
        this._dummy.updateMatrix();
        this.smokeMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.y += 0.9 * dt; // Buoyant rising smoke curl
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.35));
      const t = p.age / p.life;
      const fadeIn = Math.min(1, t / 0.16);
      const fadeOut = t < 0.62 ? 1.0 : (1 - t) / 0.38;
      const size = THREE.MathUtils.lerp(p.sizeStart, p.sizeEnd, t) * fadeIn * fadeOut;
      this._dummy.position.copy(p.pos);
      if (camQuat) this._dummy.quaternion.copy(camQuat);
      this._dummy.rotateZ(p.rot + t * 0.9);
      this._dummy.scale.set(size, size, size);
      this._dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dirtySmoke) this.smokeMesh.instanceMatrix.needsUpdate = true;

    // Update Flying Metal/Scrap Debris
    let dirtyDebris = false;
    for (let i = 0; i < this.maxDebris; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      dirtyDebris = true;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.position.set(0, -500, 0);
        this._dummy.updateMatrix();
        this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      d.vel.y -= 18.5 * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < d.groundY) {
        d.pos.y = d.groundY;
        d.vel.y *= -0.42;
        d.vel.x *= 0.75;
        d.vel.z *= 0.75;
      }
      d.rot.addScaledVector(d.spin, dt);
      const fade = d.age > d.life * 0.7 ? 1 - (d.age - d.life * 0.7) / (d.life * 0.3) : 1;
      const s = d.scale * fade;
      this._dummy.position.copy(d.pos);
      this._dummy.rotation.set(d.rot.x, d.rot.y, d.rot.z);
      this._dummy.scale.set(s * 1.3, s * 0.55, s);
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dirtyDebris) this.debrisMesh.instanceMatrix.needsUpdate = true;

    // Update Blast Shockwaves
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const t = sw.age / sw.life;
      const sc = THREE.MathUtils.lerp(0.6, sw.maxScale, 1 - (1 - t) * (1 - t));
      sw.mesh.scale.set(sc, sc, 1);
      sw.mat.opacity = (1 - t) * 0.85;
    }
  }
}
