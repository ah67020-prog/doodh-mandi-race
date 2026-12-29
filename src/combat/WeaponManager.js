import * as THREE from 'three';
import { PRIMARY_WEAPONS } from './WeaponConfig.js';

/**
 * Pooled 3D Combat, Sabotage & Falling GLB Milk-Can Physics Engine.
 * - Uses pre-allocated pools of real `milk_can_projectile.glb` meshes so cans physically
 *   pop off trucks, tumble, bounce off the road, and clang on ANY crash, khadda, or weapon hit.
 * - Zero overhead in CLEAN mode (except realistic falling cans on crashes!).
 */
export class WeaponManager {
  constructor(engine, track, audio, damageVfx = null) {
    this.engine = engine;
    this.track = track;
    this.audio = audio;
    this.damageVfx = damageVfx;
    this.group = new THREE.Group();
    this.group.name = 'CombatAndFallingCans';

    this.mode = 'DESI_CHAOS';
    this.canTemplate = null;
    this.buffaloTemplate = null;

    // Pre-allocated pools (zero per-frame mesh allocation!)
    this.fallingCans = [];   // Physical tumbling GLB cans (crash spills + Can Avalanche + Can Toss)
    this.projectiles = [];   // Tracers, Kuttra discs, Dahi mortar, Patakha rockets, Milk Jet drops
    this.hazards = [];       // Milk slicks, Charpai traps, Smoke clouds, Drum barrage rings, Stampede buffaloes
    this.tetherLine = null;  // Visible 3D steel tow-chain / electric Kunda arc
    this.tetherTimer = 0;

    this.buildSharedMeshes();
  }

  async init() {
    const canGltf = await this.engine.loadGLB('/assets/models/milk_can_projectile.glb').catch(() => null);
    let buffGltf = null, cowGltf = null;
    if (!this.engine.isMobile) {
      [buffGltf, cowGltf] = await Promise.all([
        this.engine.loadGLB('/assets/models/environment/buffalo_standing.glb').catch(() => null),
        this.engine.loadGLB('/assets/models/environment/cow_standing.glb').catch(() => null),
      ]);
    }
    if (canGltf) {
      this.canTemplate = canGltf.scene;
    } else {
      this.canTemplate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.19, 0.56, 10),
        new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.85, roughness: 0.22 })
      );
    }
    if (buffGltf) this.buffaloTemplate = buffGltf.scene;
    if (cowGltf) this.cowTemplate = cowGltf.scene;

    // Pre-allocate real GLB milk cans (16 on mobile, 38 on desktop) for zero per-frame allocations!
    const poolCount = this.engine.isMobile ? 16 : 38;
    for (let i = 0; i < poolCount; i++) {
      const mesh = this.canTemplate.clone(true);
      mesh.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = !this.engine.isMobile;
          o.receiveShadow = true;
        }
      });
      mesh.visible = false;
      this.group.add(mesh);
      this.fallingCans.push({
        mesh,
        active: false,
        isHazard: false,
        owner: null,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        life: 0,
        bounces: 0,
      });
    }
  }

  buildSharedMeshes() {
    this.geoTracer = new THREE.BoxGeometry(0.14, 0.14, 1.45);
    this.matTracer = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    this.matMilkDrop = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12 });
    this.geoDisc = new THREE.CylinderGeometry(0.55, 0.55, 0.08, 12);
    this.matDisc = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.92, roughness: 0.18 });
    this.geoPot = new THREE.SphereGeometry(0.38, 10, 8);
    this.matPot = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 });
    this.geoRocket = new THREE.ConeGeometry(0.24, 1.25, 8);
    this.geoRocket.rotateX(-Math.PI / 2);
    this.matRocket = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xf97316, emissiveIntensity: 0.9 });

    this.geoSlick = new THREE.CircleGeometry(2.6, 16);
    this.geoSlick.rotateX(-Math.PI / 2);
    this.matSlick = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.05, metalness: 0.15, transparent: true, opacity: 0.88 });

    this.geoCharpai = new THREE.BoxGeometry(2.6, 0.36, 1.4);
    this.matCharpai = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.88 });

    this.geoSmoke = new THREE.DodecahedronGeometry(2.2, 1);
    this.matSmoke = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.98, transparent: true, opacity: 0.72 });

    this.geoRing = new THREE.RingGeometry(2.4, 3.2, 24);
    this.geoRing.rotateX(-Math.PI / 2);
    this.matRing = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });

    this.geoBuffalo = new THREE.BoxGeometry(1.1, 1.25, 2.35);
    this.matBuffalo = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });

    // Reusable 3D line for Tow-Chain Slingshot & Kunda Electric Zap
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.tetherMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2 });
    this.tetherLine = new THREE.Line(lineGeo, this.tetherMat);
    this.tetherLine.visible = false;
    this.group.add(this.tetherLine);
  }

  setMode(modeId) {
    this.mode = modeId;
    if (modeId === 'CLEAN') this.clearCombatEntities();
  }

  clearCombatEntities() {
    for (const p of this.projectiles) this.group.remove(p.mesh);
    this.projectiles = [];
    for (const h of this.hazards) this.group.remove(h.mesh);
    this.hazards = [];
    this.tetherLine.visible = false;
  }

  getActiveCattle() {
    const out = [];
    for (const h of this.hazards) {
      if (h.type === 'BHAINS') out.push({ u: h.u, lateral: h.lateral });
    }
    return out;
  }

  reset() {
    this.clearCombatEntities();
    for (const c of this.fallingCans) {
      c.active = false;
      c.mesh.visible = false;
    }
  }

  /**
   * Physically spills real AAA GLB milk cans off a truck bed on crash, khadda jolt, or slam!
   * Also hides a matching number of cans on the truck bed temporarily for realism.
   */
  spillFallingCans(racer, count = 2, intensity = 1.0, isHazard = false) {
    const f = this.track.getFrameAt(racer.u);
    let spawned = 0;

    const truckCans = racer.truck.cans || [];
    const tailgateAnchor = racer.truck.anchors?.Anchor_Tailgate || null;
    for (let i = 0; i < count; i++) {
      const slot = this.fallingCans.find((c) => !c.active);
      if (!slot) break;

      if (truckCans.length > 0 && !isHazard) {
        const bedCan = truckCans[Math.floor(Math.random() * truckCans.length)];
        if (bedCan && bedCan.visible) {
          bedCan.visible = false;
          setTimeout(() => { bedCan.visible = true; }, 4500);
        }
      }

      slot.active = true;
      slot.isHazard = isHazard;
      slot.owner = racer;
      slot.life = isHazard ? 6.0 : 4.2;
      slot.bounces = 0;

      // Spawn directly from embedded Anchor_Tailgate edge (or upper rear milk-can cage fallback)
      if (tailgateAnchor) {
        tailgateAnchor.getWorldPosition(slot.pos);
        slot.pos.addScaledVector(f.right, (Math.random() - 0.5) * 1.1);
        slot.pos.y += 0.35;
      } else {
        slot.pos.copy(racer.worldPos)
          .addScaledVector(f.right, (Math.random() - 0.5) * 1.4)
          .addScaledVector(f.tangent, -1.6 + (Math.random() - 0.5) * 1.4);
        slot.pos.y += 2.25;
      }

      const sideKick = (Math.random() - 0.5) * 7.5 * intensity;
      const forwardCarry = isHazard ? -4.5 : racer.speed * 0.48;
      slot.vel.copy(f.tangent).multiplyScalar(forwardCarry)
        .addScaledVector(f.right, sideKick);
      slot.vel.y = 3.6 + Math.random() * 3.8 * intensity;

      slot.spin.set(
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 11
      );
      slot.mesh.position.copy(slot.pos);
      slot.mesh.visible = true;
      spawned++;
    }

    if (spawned > 0) {
      if (racer.spilledCans !== undefined) racer.spilledCans += spawned;
      this.audio.playCanClang(0.85 * intensity);
    }
  }

  /** Finds nearest rival ahead within range for light auto-aim / lock-on. */
  findTargetAhead(shooter, allRacers, maxMeters = 80) {
    let best = null;
    let bestDist = maxMeters;
    for (const r of allRacers) {
      if (r === shooter) continue;
      const d = (r.u - shooter.u) * this.track.totalLength;
      if (d > 2 && d < bestDist) {
        bestDist = d;
        best = r;
      }
    }
    return best;
  }

  /** Slot 1: Fire Primary Weapon (or Overdrive Gatling). */
  firePrimary(shooter, weaponId, allRacers, isPlayer, onEvent) {
    if (this.mode === 'CLEAN') return;
    const effectiveId = shooter.overdriveTimer > 0 ? 'TWIN_GUNS' : weaponId;
    const f = this.track.getFrameAt(shooter.u);
    const target = this.findTargetAhead(shooter, allRacers, 85);

    if (effectiveId === 'MILK_CAN_TOSS') {
      const slot = this.fallingCans.find((c) => !c.active);
      if (!slot) return;
      slot.active = true;
      slot.isHazard = true;
      slot.owner = shooter;
      slot.life = 3.2;
      slot.bounces = 0;
      slot.pos.copy(shooter.worldPos).add(new THREE.Vector3(0, 2.4, 0));

      const launchDir = f.tangent.clone();
      if (target) {
        const toT = target.worldPos.clone().sub(slot.pos).normalize();
        launchDir.lerp(toT, 0.58).normalize();
        if (target === allRacers[0]) onEvent('INCOMING MILK CAN!', 'warn');
      }
      slot.vel.copy(launchDir).multiplyScalar(shooter.speed + 26);
      slot.vel.y = 5.4;
      slot.spin.set(9, 4, 8);
      slot.mesh.position.copy(slot.pos);
      slot.mesh.visible = true;
      this.audio.playCanClang(1.0);
      return;
    }

    if (effectiveId === 'KUTTRA_BLADES') {
      const mesh = new THREE.Mesh(this.geoDisc, this.matDisc);
      mesh.position.copy(shooter.worldPos).addScaledVector(f.tangent, 3.0).add(new THREE.Vector3(0, 0.75, 0));
      this.group.add(mesh);
      const dir = f.tangent.clone();
      if (target) dir.lerp(target.worldPos.clone().sub(mesh.position).normalize(), 0.4).normalize();
      this.projectiles.push({
        type: 'KUTTRA',
        mesh,
        owner: shooter,
        u: shooter.u + 3.2 / this.track.totalLength,
        lateral: shooter.lateral,
        latVel: (target ? Math.sign(target.lateral - shooter.lateral) * 4.2 : (Math.random() - 0.5) * 4),
        speed: shooter.speed + 36,
        life: 2.8,
        damage: PRIMARY_WEAPONS.KUTTRA_BLADES.damage,
      });
      this.audio.playCanClang(0.7);
      return;
    }

    if (effectiveId === 'TWIN_GUNS' || effectiveId === 'SCATTERGUN' || effectiveId === 'MILK_JET') {
      const pellets = effectiveId === 'SCATTERGUN' ? 5 : effectiveId === 'TWIN_GUNS' ? 2 : 1;
      for (let i = 0; i < pellets; i++) {
        const isMilk = effectiveId === 'MILK_JET';
        const mesh = new THREE.Mesh(
          isMilk ? this.geoPot : this.geoTracer,
          isMilk ? this.matMilkDrop : this.matTracer
        );
        if (isMilk) mesh.scale.set(0.65, 0.65, 2.2);
        const spread =
          effectiveId === 'SCATTERGUN'
            ? (i - 2) * 3.8
            : effectiveId === 'TWIN_GUNS'
              ? (i === 0 ? -0.75 : 0.75)
              : 0;
        const pos = shooter.worldPos.clone().addScaledVector(f.tangent, 3.2).addScaledVector(f.right, spread * 0.25);
        if (shooter.truck?.anchors?.Anchor_RoofTurret) {
          shooter.truck.anchors.Anchor_RoofTurret.getWorldPosition(pos);
          pos.addScaledVector(f.right, spread * 0.2);
        } else {
          pos.y += 2.25;
        }
        mesh.position.copy(pos);
        this.group.add(mesh);

        this.projectiles.push({
          type: effectiveId,
          mesh,
          owner: shooter,
          u: shooter.u + 3.2 / this.track.totalLength,
          lateral: shooter.lateral + (effectiveId === 'TWIN_GUNS' ? spread : 0),
          latVel: effectiveId === 'SCATTERGUN' ? spread * 2.2 : 0,
          speed: shooter.speed + (isMilk ? 42 : 74),
          life: isMilk ? 0.9 : effectiveId === 'SCATTERGUN' ? 0.65 : 1.15,
          damage: PRIMARY_WEAPONS[effectiveId].damage,
        });
      }
      this.audio.playGunPop(effectiveId === 'SCATTERGUN');
    }
  }

  /** Slot 2: Use Collected Special Weapon. */
  useSpecial(shooter, specialId, allRacers, onEvent) {
    if (this.mode === 'CLEAN' || !specialId) return;
    const f = this.track.getFrameAt(shooter.u);
    const targetAhead = this.findTargetAhead(shooter, allRacers, 95);
    const isPlayer = shooter === allRacers[0];

    if (specialId === 'CAN_AVALANCHE') {
      this.spillFallingCans(shooter, 6, 1.25, true);
      if (isPlayer) onEvent('TAILGATE CAN AVALANCHE! 6 CANS DROPPED!', 'bonus');
      return;
    }

    if (specialId === 'MILK_SLICK' || specialId === 'CHARPAI_TRAP') {
      const isSlick = specialId === 'MILK_SLICK';
      const mesh = new THREE.Mesh(isSlick ? this.geoSlick : this.geoCharpai, isSlick ? this.matSlick : this.matCharpai);
      const dropU = Math.max(0.01, shooter.u - 3.8 / this.track.totalLength);
      const df = this.track.getFrameAt(dropU);
      const p = df.pos.clone().addScaledVector(df.right, shooter.lateral);
      mesh.position.set(p.x, p.y + (isSlick ? 0.09 : 0.24), p.z);
      mesh.rotation.y = Math.atan2(df.tangent.x, df.tangent.z);
      this.group.add(mesh);
      this.hazards.push({
        type: specialId,
        mesh,
        owner: shooter,
        u: dropU,
        lateral: shooter.lateral,
        radius: isSlick ? 2.6 : 2.1,
        life: 16.0,
      });
      this.audio.playImpactCrunch(false);
      if (isPlayer) onEvent(isSlick ? 'SPILLED MILK SLICK DROPPED!' : 'CHARPAI NAIL TRAP DROPPED!', 'bonus');
      return;
    }

    if (specialId === 'DAHI_MORTAR' && targetAhead) {
      const mesh = new THREE.Mesh(this.geoPot, this.matPot);
      mesh.position.copy(shooter.worldPos).add(new THREE.Vector3(0, 2.6, 0));
      this.group.add(mesh);
      this.projectiles.push({
        type: 'DAHI_MORTAR',
        mesh,
        owner: shooter,
        target: targetAhead,
        u: shooter.u,
        lateral: shooter.lateral,
        t: 0,
        duration: 0.95,
        startPos: mesh.position.clone(),
        life: 1.2,
      });
      this.audio.playRocketWhoosh();
      if (targetAhead === allRacers[0]) onEvent('DAHI MORTAR INCOMING!', 'hit');
      else if (isPlayer) onEvent(`DAHI MORTAR LAUNCHED AT ${targetAhead.truck.config.shortName}!`, 'bonus');
      return;
    }

    if (specialId === 'TOCHEN_GRAPPLE' && targetAhead) {
      // Visible 3D steel tow-chain slingshot!
      this.tetherMat.color.setHex(0xfbbf24);
      this.updateTether(shooter.worldPos, targetAhead.worldPos);
      this.tetherTimer = 0.75;
      shooter.speed += 12.5;
      targetAhead.applyImpulse((Math.random() - 0.5) * 3.0, 0.65, 2.2);
      this.spillFallingCans(targetAhead, 2, 1.0, false);
      this.audio.playCanClang(1.2);
      if (targetAhead === allRacers[0]) onEvent('TOW HOOKED BY RIVAL!', 'hit');
      else if (isPlayer) onEvent(`TOCHEN SLINGSHOT ON ${targetAhead.truck.config.shortName}!`, 'bonus');
      return;
    }

    if (specialId === 'KUNDA_ZAP' && targetAhead) {
      this.tetherMat.color.setHex(0x38bdf8);
      this.updateTether(shooter.worldPos, targetAhead.worldPos);
      this.tetherTimer = 0.65;
      targetAhead.applyImpulse((Math.random() - 0.5) * 2.5, 0.55, 1.8);
      if (targetAhead.stallTimer !== undefined) targetAhead.stallTimer = 2.0;
      if (targetAhead.slowTimer !== undefined) targetAhead.slowTimer = 2.2;
      if (targetAhead === allRacers[0]) {
        targetAhead.electricTimer = 1.6;
        onEvent('KARACHI KUNDA ZAP! ENGINE STALLED!', 'hit');
      } else if (isPlayer) {
        onEvent(`KUNDA ZAP SHORTED ${targetAhead.truck.config.shortName}!`, 'bonus');
      }
      this.audio.playElectricZap();
      return;
    }

    if (specialId === 'BHAINS_STAMPEDE') {
      // Spawn 3 real buffaloes & Sahiwal cows lumbering across the road 68m ahead of the P1 leader!
      const sorted = [...allRacers].sort((a, b) => b.u - a.u);
      const leader = sorted[0];
      const spawnU = Math.min(0.95, leader.u + 68 / this.track.totalLength);
      const sf = this.track.getFrameAt(spawnU);
      for (let k = 0; k < 3; k++) {
        const tpl = k === 1 && this.cowTemplate ? this.cowTemplate : this.buffaloTemplate;
        const isRealModel = Boolean(tpl);
        const mesh = isRealModel
          ? tpl.clone(true)
          : new THREE.Mesh(this.geoBuffalo, this.matBuffalo);
        const startLat = -6.5 - k * 2.4;
        const p = sf.pos.clone().addScaledVector(sf.right, startLat);
        mesh.position.set(p.x, p.y + (isRealModel ? 0.0 : 0.65), p.z);
        // Blender -Y animals export to +Z forward in glTF -> atan2(sf.right.x, sf.right.z) points nose directly along +sf.right!
        mesh.rotation.y = Math.atan2(sf.right.x, sf.right.z);
        mesh.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        this.group.add(mesh);
        this.hazards.push({
          type: 'BHAINS',
          mesh,
          isRealModel,
          walkPhase: k * 1.9,
          owner: shooter,
          u: spawnU + (k - 1) * 0.002,
          lateral: startLat,
          latVel: 3.6 + k * 0.4,
          radius: 1.8,
          life: 9.0,
        });
      }
      this.audio.playImpactCrunch(true);
      onEvent('🐃 BHAINS STAMPEDE AHEAD OF P1!', 'warn');
      return;
    }

    if (specialId === 'PATAKHA_ROCKET' && targetAhead) {
      const mesh = new THREE.Mesh(this.geoRocket, this.matRocket);
      mesh.position.copy(shooter.worldPos).add(new THREE.Vector3(0, 2.5, 0));
      this.group.add(mesh);
      this.projectiles.push({
        type: 'PATAKHA_ROCKET',
        mesh,
        owner: shooter,
        target: targetAhead,
        u: shooter.u + 2 / this.track.totalLength,
        lateral: shooter.lateral,
        speed: shooter.speed + 44,
        life: 3.0,
        damage: 38,
      });
      this.audio.playRocketWhoosh();
      if (targetAhead === allRacers[0]) onEvent('LOCK-ON! PATAKHA ROCKET INCOMING!', 'hit');
      else if (isPlayer) onEvent(`PATAKHA ROCKET LOCKED ON ${targetAhead.truck.config.shortName}!`, 'bonus');
      return;
    }

    if (specialId === 'DRUM_BARRAGE') {
      for (let k = 0; k < 3; k++) {
        const ringU = Math.min(0.96, shooter.u + (34 + k * 14) / this.track.totalLength);
        const lat = (k - 1) * 3.4;
        const rf = this.track.getFrameAt(ringU);
        const p = rf.pos.clone().addScaledVector(rf.right, lat);
        const mesh = new THREE.Mesh(this.geoRing, this.matRing);
        mesh.position.set(p.x, p.y + 0.14, p.z);
        this.group.add(mesh);
        this.hazards.push({
          type: 'BARRAGE_RING',
          mesh,
          owner: shooter,
          u: ringU,
          lateral: lat,
          radius: 3.2,
          life: 1.5 + k * 0.25,
          exploded: false,
        });
      }
      this.audio.playRocketWhoosh();
      if (isPlayer) onEvent('MILK-DRUM ARTILLERY BARRAGE!', 'bonus');
    }
  }

  /** Slot 3: Invisible combat smoke/flame wake hazard during boost (visual smoke comes strictly from DustParticles on the real silencer!). */
  spawnExhaustSmoke(racer) {
    if (this.mode === 'CLEAN') return;
    const dropU = Math.max(0.01, racer.u - 3.6 / this.track.totalLength);
    const isFlame = this.mode === 'FULL_GUNS';
    // Zero ugly sphere geometry — DustParticles emits the photorealistic billowing diesel plume directly from the silencer tip!
    const dummyNode = new THREE.Object3D();
    this.hazards.push({
      type: isFlame ? 'FLAME_PLUME' : 'DIESEL_SMOKE',
      mesh: dummyNode,
      owner: racer,
      u: dropU,
      lateral: racer.lateral,
      radius: 2.6,
      life: 2.2,
    });
  }

  /** Slot 3: Side Slam + Helper Strike (Q / E). */
  performSideSlam(player, dirSign, aiRacers, onEvent) {
    player.lateralVel += dirSign * 11.5;
    player.bodyRoll -= dirSign * 0.12;
    this.audio.playCanClang(0.8);

    const totalL = this.track.totalLength;
    for (const ai of aiRacers) {
      const longM = Math.abs(ai.u - player.u) * totalL;
      const latDist = ai.lateral - player.lateral;
      if (longM < 6.0 && Math.abs(latDist) < 3.6 && Math.sign(latDist) === dirSign) {
        ai.applyImpulse(dirSign * 9.5, 0.68, 1.8);
        const wrecked = ai.takeDamage?.(42, dirSign, false);
        const hitPos = ai.worldPos.clone().add(new THREE.Vector3(0, 1.2, 0));
        this.damageVfx?.spawnSparks(hitPos, 24, 1.25);
        this.damageVfx?.spawnDebris(hitPos, 7, 1.0);
        this.spillFallingCans(ai, wrecked ? 6 : 3, wrecked ? 1.5 : 1.25, false);
        player.rage = Math.min(100, (player.rage || 0) + 22);
        if (wrecked) {
          this.damageVfx?.spawnExplosion(hitPos, 1.15);
          this.audio.playExplosionCrash();
          onEvent(`💥 SLAM ROLLOVER! ${ai.truck.config.shortName} ON FIRE! 🔥`, 'bonus');
        } else {
          this.audio.playImpactCrunch(true);
          onEvent(`HELPER DOLCHI SLAM ON ${ai.truck.config.shortName}!`, 'bonus');
        }
      }
    }
  }

  updateTether(posA, posB) {
    const arr = this.tetherLine.geometry.attributes.position.array;
    arr[0] = posA.x; arr[1] = posA.y + 1.4; arr[2] = posA.z;
    arr[3] = posB.x; arr[4] = posB.y + 1.4; arr[5] = posB.z;
    this.tetherLine.geometry.attributes.position.needsUpdate = true;
    this.tetherLine.visible = true;
  }

  update(dt, player, aiRacers, allRacers, onEvent) {
    const totalL = this.track.totalLength;

    if (this.tetherTimer > 0) {
      this.tetherTimer -= dt;
      if (this.tetherTimer <= 0) this.tetherLine.visible = false;
    }

    // 1. Update all physical tumbling GLB Milk Cans (gravity, road bounce, clang & hazard hits!)
    for (const c of this.fallingCans) {
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }

      c.vel.y -= 18.0 * dt;
      c.pos.addScaledVector(c.vel, dt);
      c.mesh.position.copy(c.pos);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;

      // Ground bounce against track elevation (approximated from nearest racer Y)
      const groundY = (c.owner ? c.owner.worldPos.y : 1.0) + 0.24;
      if (c.pos.y < groundY) {
        c.pos.y = groundY;
        if (Math.abs(c.vel.y) > 2.2 && c.bounces < 3) {
          c.vel.y *= -0.46;
          c.vel.x *= 0.78;
          c.vel.z *= 0.78;
          c.spin.multiplyScalar(0.75);
          c.bounces++;
          if (c.pos.distanceTo(player.worldPos) < 45) {
            this.audio.playCanClang(0.5 / c.bounces);
          }
        } else {
          c.vel.y = 0;
          c.vel.multiplyScalar(Math.max(0, 1 - dt * 2.5));
          c.spin.multiplyScalar(0.85);
        }
      }

      // Check hazard milk-can collisions against other Mazdas!
      if (c.isHazard) {
        for (const r of allRacers) {
          if (r === c.owner) continue;
          if (c.pos.distanceTo(r.worldPos) < 2.85) {
            c.active = false;
            c.mesh.visible = false;
            const kickSign = Math.random() < 0.5 ? -1 : 1;
            const hitPos = r.worldPos.clone().add(new THREE.Vector3(0, 1.4, 0));
            r.applyImpulse(kickSign * 6.4, 0.62, 3.0);
            const wrecked = r.takeDamage ? r.takeDamage(PRIMARY_WEAPONS.MILK_CAN_TOSS.damage, kickSign, false) : false;
            this.damageVfx?.spawnSparks(hitPos, 22, 1.2);
            this.damageVfx?.spawnDebris(hitPos, 6, 1.0);
            this.spillFallingCans(r, wrecked ? 6 : 2, wrecked ? 1.5 : 1.05, false);
            if (wrecked) {
              this.damageVfx?.spawnExplosion(hitPos, 1.15);
              this.audio.playExplosionCrash();
              if (c.owner === player) {
                player.rage = Math.min(100, (player.rage || 0) + 28);
                onEvent(`💥 WRECKED! ${r.truck.config.shortName} ROLLED OVER & ON FIRE! 🔥`, 'bonus');
              } else if (r === player) {
                onEvent('🔥 HEAVY CAN HIT! ENGINE ON FIRE!', 'hit');
              }
            } else {
              this.audio.playImpactCrunch(false);
              if (c.owner === player) {
                player.rage = Math.min(100, (player.rage || 0) + 18);
                onEvent(`🥛 DIRECT HIT! ${r.truck.config.shortName} (${Math.round(r.stability)}% HP)`, 'bonus');
              } else if (r === player) {
                onEvent('HIT BY FLYING MILK CAN!', 'hit');
              }
            }
            break;
          }
        }
      }
    }

    // 2. Update active projectiles (Kuttra Blades, Twin Guns, Scattergun, Milk Jet, Dahi Mortar, Patakha Rocket)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.type === 'DAHI_MORTAR' && p.target) {
        p.t += dt / p.duration;
        const arcPos = new THREE.Vector3().lerpVectors(p.startPos, p.target.worldPos, Math.min(1, p.t));
        arcPos.y += Math.sin(Math.min(1, p.t) * Math.PI) * 14.0 + 1.5;
        p.mesh.position.copy(arcPos);
        if (p.t >= 1) {
          if (p.target === player) {
            player.dahiTimer = 2.6;
            onEvent('DAHI SPLAT! WIPERS CLEARING WINDSHIELD!', 'hit');
          } else {
            p.target.applyImpulse((Math.random() - 0.5) * 6.0, 0.72, 2.0);
            if (p.owner === player) {
              player.rage = Math.min(100, (player.rage || 0) + 20);
              onEvent(`DAHI SPLATTERED ${p.target.truck.config.shortName}!`, 'bonus');
            }
          }
          this.group.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      if (p.type === 'PATAKHA_ROCKET' && p.target) {
        p.lateral = THREE.MathUtils.lerp(p.lateral, p.target.lateral, Math.min(1, dt * 6));
      }

      p.u += (p.speed * dt) / totalL;
      p.lateral += (p.latVel || 0) * dt;
      if (p.type === 'KUTTRA' && Math.abs(p.lateral) > this.track.roadHalfWidth - 0.5) {
        p.latVel *= -1; // Ricochet off Karachi walls/guardrails!
      }

      const f = this.track.getFrameAt(p.u);
      const pos = f.pos.clone().addScaledVector(f.right, p.lateral);
      p.mesh.position.set(pos.x, pos.y + (p.type === 'KUTTRA' ? 0.65 : 1.75), pos.z);
      if (p.type === 'KUTTRA') p.mesh.rotation.y += dt * 18;
      else p.mesh.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);

      let hit = false;
      for (const r of allRacers) {
        if (r === p.owner) continue;
        if (Math.abs(r.u - p.u) * totalL < 3.6 && Math.abs(r.lateral - p.lateral) < 1.95) {
          hit = true;
          const kickSign = r.lateral >= (p.owner?.lateral || 0) ? 1 : -1;
          const hitPos = r.worldPos.clone().add(new THREE.Vector3(0, 1.4, 0));
          const isFireHit = p.type === 'PATAKHA_ROCKET' || p.type === 'SCATTERGUN' || (r.stability ?? 100) < 42;
          const wrecked = r.takeDamage
            ? r.takeDamage(p.damage || 18, kickSign, isFireHit)
            : false;

          this.damageVfx?.spawnSparks(hitPos, p.type === 'TWIN_GUNS' ? 12 : 24, p.type === 'PATAKHA_ROCKET' ? 1.5 : 1.1);

          if (p.type === 'KUTTRA') {
            r.flatTireTimer = 3.0;
            r.applyImpulse(kickSign * 5.2, 0.65, 2.2);
            this.damageVfx?.spawnDebris(hitPos, 6, 1.0);
            if (wrecked) {
              this.damageVfx?.spawnExplosion(hitPos, 1.1);
              this.audio.playExplosionCrash();
              if (p.owner === player) onEvent(`💥 KUTTRA ROLLOVER! ${r.truck.config.shortName} ON FIRE! 🔥`, 'bonus');
            } else {
              if (r === player) onEvent('TIRE BLOWN BY KUTTRA BLADE!', 'hit');
              else if (p.owner === player) onEvent(`⚙️ PUNCTURED ${r.truck.config.shortName}'S TIRE!`, 'bonus');
            }
          } else if (p.type === 'PATAKHA_ROCKET') {
            r.applyImpulse(kickSign * 9.0, 0.56, 3.6);
            this.spillFallingCans(r, wrecked ? 6 : 3, wrecked ? 1.5 : 1.15, false);
            this.damageVfx?.spawnExplosion(hitPos, wrecked ? 1.3 : 0.9);
            this.audio.playExplosionCrash();
            if (wrecked) {
              if (p.owner === player) onEvent(`🚀 PATAKHA WRECK! ${r.truck.config.shortName} ROLLED OVER! 🔥`, 'bonus');
              else if (r === player) onEvent('🚀 WRECKED BY PATAKHA ROCKET!', 'hit');
            } else {
              if (p.owner === player) onEvent(`🚀 PATAKHA HIT! ${r.truck.config.shortName} (${Math.round(r.stability)}% HP)`, 'bonus');
              else if (r === player) onEvent('🚀 HIT BY PATAKHA ROCKET!', 'hit');
            }
          } else if (p.type === 'MILK_JET') {
            r.applyImpulse(kickSign * 4.8, 0.86, 1.1);
          } else {
            r.applyImpulse(kickSign * 3.4, 0.84, 1.4);
            this.damageVfx?.spawnDebris(hitPos, 4, 0.85);
            if (wrecked) {
              this.spillFallingCans(r, 6, 1.5, false);
              this.damageVfx?.spawnExplosion(hitPos, 1.2);
              this.audio.playExplosionCrash();
              if (p.owner === player) onEvent(`🔥 ${r.truck.config.shortName} ON FIRE & ROLLED OVER! 💥`, 'bonus');
              else if (r === player) onEvent('🔥 ENGINE OVERHEATED & ON FIRE!', 'hit');
            }
          }
          if (p.owner === player) player.rage = Math.min(100, (player.rage || 0) + 10);
          break;
        }
      }
      if (hit) {
        this.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // 3. Update Track Hazards (Milk Slicks, Charpai Traps, Smoke/Flames, Buffalo Stampede, Drum Barrage)
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.life -= dt;

      if (h.type === 'BHAINS') {
        h.lateral += h.latVel * dt;
        h.walkPhase = (h.walkPhase || 0) + dt * 8.5;
        const f = this.track.getFrameAt(h.u);
        const p = f.pos.clone().addScaledVector(f.right, h.lateral);
        const baseOff = h.isRealModel ? Math.abs(Math.sin(h.walkPhase)) * 0.09 : 0.65;
        h.mesh.position.set(p.x, p.y + baseOff, p.z);
        if (h.isRealModel) h.mesh.rotation.z = Math.sin(h.walkPhase) * 0.04;
      } else if (h.type === 'BARRAGE_RING') {
        const s = 1 + Math.sin(h.life * 18) * 0.14;
        h.mesh.scale.set(s, s, 1);
        if (h.life <= 0 && !h.exploded) {
          h.exploded = true;
          this.damageVfx?.spawnExplosion(h.mesh.position, 1.35);
          this.audio.playExplosionCrash();
          for (const r of allRacers) {
            if (Math.abs(r.u - h.u) * totalL < 5.5 && Math.abs(r.lateral - h.lateral) < 3.8) {
              const kickSign = r.lateral >= h.lateral ? 1 : -1;
              r.applyImpulse(kickSign * 8.5, 0.56, 3.8);
              const wr = r.takeDamage?.(34, kickSign, true);
              this.spillFallingCans(r, wr ? 5 : 2, wr ? 1.4 : 1.05, false);
            }
          }
        }
      }

      if (h.life <= 0) {
        this.group.remove(h.mesh);
        this.hazards.splice(i, 1);
        continue;
      }

      if (h.type === 'BARRAGE_RING') continue;

      for (const r of allRacers) {
        if (r === h.owner && h.type !== 'BHAINS') continue;
        if (Math.abs(r.u - h.u) * totalL < 2.8 && Math.abs(r.lateral - h.lateral) < h.radius) {
          if (h.type === 'MILK_SLICK') {
            r.spinoutTimer = 1.6;
            r.applyImpulse((Math.random() < 0.5 ? -1 : 1) * 7.5, 0.78, 1.2);
            if (r === player) onEvent('SPILLED MILK SLICK! FISHTAILING!', 'hit');
          } else if (h.type === 'CHARPAI_TRAP') {
            r.flatTireTimer = 2.8;
            r.applyImpulse((Math.random() - 0.5) * 6.0, 0.64, 3.2);
            this.spillFallingCans(r, 2, 1.2, false);
            if (r === player) onEvent('HIT CHARPAI NAIL TRAP! TIRE BLOWN!', 'hit');
          } else if (h.type === 'DIESEL_SMOKE' || h.type === 'FLAME_PLUME') {
            if (r === player) player.smokeBlindTimer = 2.0;
            r.applyImpulse(0, h.type === 'FLAME_PLUME' ? 0.74 : 0.88, 0.8);
          } else if (h.type === 'BHAINS') {
            r.applyImpulse((Math.random() < 0.5 ? -1 : 1) * 7.0, 0.52, 3.8);
            this.spillFallingCans(r, 3, 1.3, false);
            if (r === player) onEvent('BHAINS CROSSING! HEAVY BRAKE HIT!', 'hit');
          }
          if (h.type !== 'DIESEL_SMOKE' && h.type !== 'FLAME_PLUME') {
            this.group.remove(h.mesh);
            this.hazards.splice(i, 1);
            break;
          }
        }
      }
    }
  }
}
