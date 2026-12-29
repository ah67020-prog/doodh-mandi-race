/**
 * KarachiTruckCombatPhysics.js
 * Drop-in Three.js Real-Time Truck Suspension Roll, Rollover, Side-SLAM Combat,
 * Roof Milk-Cannon Turret, NOS Exhaust Flames & Lid-Popping Milk-Can Avalanche Engine
 *
 * Plugs directly into the embedded Blender anchors on all 5 Mazda T3500 GLBs:
 *   - Anchor_Wheel_FL / FR / RL / RR  (spinning + steering)
 *   - Anchor_RoofTurret               (mounts Weapon_Roof_MilkCannon)
 *   - Anchor_Tailgate                 (spawns MilkCan_Body + MilkCan_Lid + Milk_Splash_Puddle)
 *   - Anchor_Exhaust_L / R            (mounts FX_NOS_ExhaustFlame)
 */
import * as THREE from 'three';

export class KarachiTruckCombatPhysics {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.gravity = options.gravity ?? -22.0;
    this.groundY = options.groundY ?? 0.0;
    this.getGroundY = typeof options.getGroundY === 'function' ? options.getGroundY : null;
    this.onCanSpilled = typeof options.onCanSpilled === 'function' ? options.onCanSpilled : null;
    this.onCannonHit = typeof options.onCannonHit === 'function' ? options.onCannonHit : null;

    // Reusable asset prototypes (loaded from /assets/models/combat/)
    this.canBodyProto = null;
    this.canLidProto = null;
    this.puddleProto = null;
    this.cannonProto = null;
    this.bullbarProto = null;
    this.spillBarrelProto = null;
    this.nosFlameProto = null;

    // Active dynamic physics entities
    this.flyingCans = [];     // { body, lid, vel, angVel, lidDetached, lidVel, lidAngVel, bounces, life, groundY }
    this.puddles = [];        // { mesh, pos, radius, life }
    this.projectiles = [];    // { mesh, vel, ownerId, life }
    this.sparks = [];         // { mesh, vel, life }

    // Shared spark geometry/material (1 draw call feel, ultra-fast)
    this._sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.28);
    this._sparkMat = new THREE.MeshBasicMaterial({ color: 0xffcc44 });
    this._milkShotGeo = new THREE.SphereGeometry(0.16, 8, 8);
    this._milkShotMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0xfff4d6, emissiveIntensity: 0.75, roughness: 0.12
    });
  }

  reset() {
    for (const c of this.flyingCans) {
      this.scene.remove(c.body);
      if (c.lid) this.scene.remove(c.lid);
    }
    this.flyingCans = [];
    for (const p of this.puddles) this.scene.remove(p.mesh);
    this.puddles = [];
    for (const pr of this.projectiles) this.scene.remove(pr.mesh);
    this.projectiles = [];
    for (const sp of this.sparks) this.scene.remove(sp.mesh);
    this.sparks = [];
  }

  sampleGroundY(pos, fallbackY = this.groundY) {
    if (this.getGroundY) {
      const y = this.getGroundY(pos);
      if (Number.isFinite(y)) return y;
    }
    return fallbackY;
  }

  /**
   * Call once after loading /assets/models/combat/milk_can_dynamic.glb
   * and /assets/models/combat/truck_combat_weapons.glb via GLTFLoader + DRACOLoader
   */
  registerCombatAssets(canGltf, weaponsGltf) {
    if (canGltf?.scene) {
      this.canBodyProto = canGltf.scene.getObjectByName('MilkCan_Body')?.clone() || null;
      this.canLidProto  = canGltf.scene.getObjectByName('MilkCan_Lid')?.clone() || null;
      this.puddleProto  = canGltf.scene.getObjectByName('Milk_Splash_Puddle')?.clone() || null;
    }
    if (weaponsGltf?.scene) {
      this.cannonProto      = weaponsGltf.scene.getObjectByName('Weapon_Roof_MilkCannon')?.clone() || null;
      this.bullbarProto     = weaponsGltf.scene.getObjectByName('Weapon_Front_RamBullbar')?.clone() || null;
      this.spillBarrelProto = weaponsGltf.scene.getObjectByName('Weapon_Rear_SpillBarrel')?.clone() || null;
      this.nosFlameProto    = weaponsGltf.scene.getObjectByName('FX_NOS_ExhaustFlame')?.clone() || null;
    }
  }

  /**
   * Initialize real-physics suspension, combat gear & damage state on any loaded Mazda truck
   */
  attachToTruck(truckRoot, id, config = {}) {
    const pivot = config.bodyPivot || truckRoot.getObjectByName('Body') || truckRoot.children.find(c => c.isMesh) || truckRoot;
    const isFlippedZ = Boolean(config.isFlippedZ);
    const manageWheels = config.manageWheels !== false;
    const applyBodyTransform = config.applyBodyTransform !== false;

    const enableShadows = (node) => {
      node.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
    };

    const state = {
      id,
      root: truckRoot,
      bodyPivot: pivot,
      isFlippedZ,
      manageWheels,
      applyBodyTransform,
      wheels: {
        fl: truckRoot.getObjectByName('Anchor_Wheel_FL') || truckRoot.getObjectByName('Wheel_FL'),
        fr: truckRoot.getObjectByName('Anchor_Wheel_FR') || truckRoot.getObjectByName('Wheel_FR'),
        rl: truckRoot.getObjectByName('Anchor_Wheel_RL') || truckRoot.getObjectByName('Wheel_RL'),
        rr: truckRoot.getObjectByName('Anchor_Wheel_RR') || truckRoot.getObjectByName('Wheel_RR'),
      },
      anchors: {
        turret:   truckRoot.getObjectByName('Anchor_RoofTurret'),
        tailgate: truckRoot.getObjectByName('Anchor_Tailgate'),
        exL:      truckRoot.getObjectByName('Anchor_Exhaust_L'),
        exR:      truckRoot.getObjectByName('Anchor_Exhaust_R'),
      },
      // Top-heavy suspension & rollover state
      rollAngle: 0,
      rollVel: 0,
      pitchAngle: 0,
      pitchVel: 0,
      heaveY: 0,
      heaveVel: 0,
      isRolledOver: false,
      rolloverSide: 0,       // -1 left, +1 right
      rolloverTimer: 0,
      slipTimer: 0,          // > 0 when driving through spilled milk puddle!
      slamCooldown: 0,
      slamImpulseX: 0,
      damage: 0,             // 0..100
      cansRemaining: 24,
      nosActive: false,
      turretMesh: null,
      bullbarMesh: null,
      spillBarrelMesh: null,
      nosFlames: [],
    };

    // Mount Roof Milk-Cannon on Anchor_RoofTurret
    if (config.mountTurret !== false && this.cannonProto && state.anchors.turret) {
      const cannon = this.cannonProto.clone(true);
      if (isFlippedZ) cannon.rotation.y = Math.PI;
      enableShadows(cannon);
      state.anchors.turret.add(cannon);
      state.turretMesh = cannon;
    }

    // Mount Front Heavy Ramming Bullbar on bodyPivot (boosts SLAM damage & moves with suspension!)
    if (config.mountBullbar && this.bullbarProto) {
      const bar = this.bullbarProto.clone(true);
      bar.position.set(0, 0.36, -2.72); // Front bumper (-Z forward in glTF)
      enableShadows(bar);
      pivot.add(bar);
      state.bullbarMesh = bar;
    }

    // Mount Rear Spill Dispenser on Anchor_Tailgate
    if (config.mountSpillBarrel && this.spillBarrelProto && state.anchors.tailgate) {
      const barrel = this.spillBarrelProto.clone(true);
      barrel.position.set(0, -0.32, isFlippedZ ? -0.15 : 0.15);
      if (isFlippedZ) barrel.rotation.y = Math.PI;
      enableShadows(barrel);
      state.anchors.tailgate.add(barrel);
      state.spillBarrelMesh = barrel;
    }

    // Mount NOS Exhaust Flames on Anchor_Exhaust_L / R (hidden until NOS pressed)
    if (this.nosFlameProto) {
      for (const anc of [state.anchors.exL, state.anchors.exR]) {
        if (!anc) continue;
        const fl = this.nosFlameProto.clone(true);
        if (isFlippedZ) fl.rotation.y = Math.PI;
        fl.visible = false;
        anc.add(fl);
        state.nosFlames.push(fl);
      }
    }

    return state;
  }

  /**
   * Per-frame realistic top-heavy Mazda T3500 suspension, body roll, rollover & puddle slip update
   * @param {object} st - truck state returned by attachToTruck()
   * @param {number} dt - delta time (seconds, clamped <= 0.05)
   * @param {object} input - { speed, steer (-1..1), accel (-1..1), nos (bool), roadBump (number) }
   */
  updateTruckDynamics(st, dt, input) {
    dt = Math.min(dt, 0.05);
    if (st.slamCooldown > 0) st.slamCooldown -= dt;
    if (st.slipTimer > 0) st.slipTimer -= dt;

    const speedRatio = Math.min(1.6, Math.abs(input.speed || 0) / 30.0);
    const steer = (input.steer || 0) + (st.slipTimer > 0 ? Math.sin(performance.now() * 0.025) * 0.85 : 0);

    // 1. Lateral G-Force Body Roll (top-heavy milk cans make Mazda T3500 lean dramatically on hard overtakes!)
    const targetRoll = -steer * speedRatio * 0.24; // up to ~14 degrees normal lean
    const rollSpring = 26.0;
    const rollDamp = 5.2;

    if (!st.isRolledOver) {
      const rollAcc = (targetRoll - st.rollAngle) * rollSpring - st.rollVel * rollDamp;
      st.rollVel += rollAcc * dt;
      st.rollAngle += st.rollVel * dt;

      // High-speed milk-can shake-loose on extreme lateral cornering / slams
      if (Math.abs(st.rollAngle) > 0.23 && Math.random() < dt * 2.4 && st.cansRemaining > 0) {
        this.spawnFallingMilkCan(st, input.speed || 20, Math.sign(st.rollAngle) * 3.5);
      }

      // Check true Side-Rollover threshold (> 36 degrees from slam + sharp turn / curb hit)
      if (Math.abs(st.rollAngle) > 0.62) {
        st.isRolledOver = true;
        st.rolloverSide = Math.sign(st.rollAngle) || 1;
        st.rolloverTimer = 2.6; // auto-recover after 2.6s dramatic slide
        // Spill a whole avalanche of 6 milk cans!
        for (let i = 0; i < 6; i++) {
          this.spawnFallingMilkCan(st, input.speed || 18, st.rolloverSide * (3 + Math.random() * 4));
        }
      }
    } else {
      // Grinding slide on its side (90 deg roll) + golden Taj arch sparks!
      const sideTarget = st.rolloverSide * (Math.PI * 0.48);
      st.rollAngle += (sideTarget - st.rollAngle) * Math.min(1, dt * 8.0);
      st.rolloverTimer -= dt;
      if (Math.random() < dt * 24) {
        const sparkPos = st.root.position.clone().add(new THREE.Vector3(st.rolloverSide * 1.1, 0.25, 0));
        this.spawnSparks(sparkPos, 3);
      }
      if (st.rolloverTimer <= 0) {
        st.isRolledOver = false;
        st.rollAngle = 0;
        st.rollVel = 0;
      }
    }

    // 2. Braking Nose-Dive & NOS Acceleration Squat (pitch)
    const targetPitch = -(input.accel || 0) * 0.055 - (input.nos ? 0.045 : 0);
    st.pitchVel += ((targetPitch - st.pitchAngle) * 32.0 - st.pitchVel * 6.5) * dt;
    st.pitchAngle += st.pitchVel * dt;

    // 3. Suspension vertical heave (bumps)
    const bumpForce = (input.roadBump || 0) * 6.0;
    st.heaveVel += (-st.heaveY * 45.0 - st.heaveVel * 7.5 + bumpForce) * dt;
    st.heaveY += st.heaveVel * dt;

    // Apply visual roll/pitch/heave to bodyPivot (keeping wheels planted on the ground!)
    if (st.applyBodyTransform) {
      if (st.bodyPivot && st.bodyPivot !== st.root) {
        st.bodyPivot.rotation.z = st.rollAngle;
        st.bodyPivot.rotation.x = st.pitchAngle;
        st.bodyPivot.position.y = Math.max(-0.08, Math.min(0.14, st.heaveY));
      } else {
        st.root.rotation.z = st.rollAngle;
      }
    }

    // 4. Spin & Steer Wheels cleanly around their axle centers (when managed directly by this controller)
    if (st.manageWheels) {
      const wheelSpin = ((input.speed || 0) / 0.38) * dt;
      for (const [key, w] of Object.entries(st.wheels)) {
        if (!w) continue;
        w.rotation.x -= wheelSpin;
        if (key === 'fl' || key === 'fr') {
          w.rotation.y = THREE.MathUtils.lerp(w.rotation.y, -steer * 0.48, Math.min(1, dt * 12));
        }
      }
    }

    // 5. Animate NOS Exhaust Flames directly on Anchor_Exhaust_L / R (bold & visible during Turbo!)
    const nosOn = Boolean(input.nos);
    st.nosActive = nosOn;
    for (const fl of st.nosFlames) {
      fl.visible = nosOn;
      if (nosOn) {
        const flicker = 1.25 + Math.random() * 0.65;
        fl.scale.set(1.45, 1.45, flicker);
      }
    }

    // 6. Check if truck drives over any spilled milk puddle -> fishtail slip (immune to own freshly dropped trap!)
    for (const p of this.puddles) {
      if (p.ownerId === st.id && (p.age || 0) < 2.4) continue;
      if (st.root.position.distanceTo(p.pos) < p.radius + 1.0 && st.slipTimer <= 0) {
        st.slipTimer = 1.4;
        st.rollVel += (Math.random() > 0.5 ? 1 : -1) * 2.2;
      }
    }
  }

  /**
   * Trigger side-SLAM ramming attack (💥 SLAM button)
   * Returns lateral impulse X to apply to attacker's velocity
   */
  triggerSideSlam(attackerState, direction /* -1 left, +1 right */) {
    if (attackerState.slamCooldown > 0 || attackerState.isRolledOver) return 0;
    attackerState.slamCooldown = 1.35;
    attackerState.rollVel += -direction * 3.6; // dramatic aggressive body lurch
    return direction * 11.5;
  }

  /**
   * Resolve truck-to-truck collision impulse, sparks, damage & milk-can spill!
   */
  resolveTruckCollision(stA, stB, relImpactSpeed = 14.0) {
    const dir = new THREE.Vector3().subVectors(stB.root.position, stA.root.position);
    dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0);
    dir.normalize();

    const mid = new THREE.Vector3().addVectors(stA.root.position, stB.root.position).multiplyScalar(0.5);
    mid.y += 1.0;
    this.spawnSparks(mid, 14);

    // Apply heavy roll shock to both trucks (stronger on the target B)
    const sideSign = dir.x >= 0 ? 1 : -1;
    stB.rollVel += sideSign * Math.min(6.5, relImpactSpeed * 0.34);
    stA.rollVel -= sideSign * Math.min(3.0, relImpactSpeed * 0.14);

    stB.damage = Math.min(100, stB.damage + relImpactSpeed * 0.85);
    stA.damage = Math.min(100, stA.damage + relImpactSpeed * 0.30);

    // Shake 2-3 milk cans out of the victim's rear bed!
    const spillCount = relImpactSpeed > 12 ? 3 : 1;
    for (let i = 0; i < spillCount; i++) {
      this.spawnFallingMilkCan(stB, 14, sideSign * (2.5 + Math.random() * 3.5));
    }

    return { pushA: dir.clone().multiplyScalar(-relImpactSpeed * 0.35), pushB: dir.clone().multiplyScalar(relImpactSpeed * 0.75) };
  }

  /**
   * Fire pressurized Milk-Cannon shot from Anchor_RoofTurret toward nearest rival ahead!
   */
  fireRoofCannon(st, forwardDir) {
    if (!st.anchors.turret) return;
    const origin = new THREE.Vector3();
    st.anchors.turret.getWorldPosition(origin);
    origin.y += 0.32;

    const shot = new THREE.Mesh(this._milkShotGeo, this._milkShotMat);
    shot.position.copy(origin);
    this.scene.add(shot);
    this.projectiles.push({
      mesh: shot,
      vel: forwardDir.clone().normalize().multiplyScalar(68.0),
      ownerId: st.id,
      life: 1.6,
    });
  }

  /**
   * Spawn a real tumbling aluminum Milk Can + Detachable Lid from Anchor_Tailgate!
   * On first asphalt bounce, the lid pops off mid-air and a slippery white Milk Puddle spawns!
   */
  spawnFallingMilkCan(st, truckSpeed = 20, lateralThrow = 0) {
    if (!this.canBodyProto || st.cansRemaining <= 0) return;
    st.cansRemaining--;

    const spawnPos = new THREE.Vector3();
    if (st.anchors.tailgate) {
      st.anchors.tailgate.getWorldPosition(spawnPos);
    } else {
      spawnPos.copy(st.root.position).add(new THREE.Vector3(0, 1.45, 2.4));
    }
    spawnPos.x += (Math.random() - 0.5) * 1.1;
    spawnPos.y += 0.25;

    const body = this.canBodyProto.clone(true);
    body.position.copy(spawnPos);
    body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(body);

    const lid = this.canLidProto ? this.canLidProto.clone(true) : null;
    if (lid) {
      lid.position.copy(spawnPos).add(new THREE.Vector3(0, 0.59, 0));
      lid.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(lid);
    }

    // Backwards-relative throw velocity so cans fly off the rear gate and tumble down the highway
    const backDir = new THREE.Vector3(0, 0, 1).applyQuaternion(st.root.quaternion);
    const vel = backDir.multiplyScalar(Math.max(4.0, truckSpeed * 0.25) + Math.random() * 3.0);
    vel.y = 2.8 + Math.random() * 2.2;
    vel.x += lateralThrow + (Math.random() - 0.5) * 2.5;

    const baseGroundY = this.sampleGroundY(spawnPos, st.root.position.y);
    if (this.onCanSpilled) this.onCanSpilled(st);

    this.flyingCans.push({
      body,
      lid,
      ownerId: st.id,
      vel,
      angVel: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 10),
      lidDetached: false,
      lidVel: new THREE.Vector3(),
      lidAngVel: new THREE.Vector3(),
      bounces: 0,
      groundY: baseGroundY,
      life: 7.5,
    });
  }

  spawnSparks(pos, count = 8) {
    for (let i = 0; i < count; i++) {
      const sp = new THREE.Mesh(this._sparkGeo, this._sparkMat);
      sp.position.copy(pos);
      this.scene.add(sp);
      this.sparks.push({
        mesh: sp,
        vel: new THREE.Vector3((Math.random() - 0.5) * 14, 3 + Math.random() * 8, (Math.random() - 0.5) * 14),
        life: 0.25 + Math.random() * 0.25,
      });
    }
  }

  /**
   * Call once per animation frame to update all flying milk cans, pop-off lids, puddles, shots & sparks
   */
  updateWorldFX(dt, allTruckStates = []) {
    dt = Math.min(dt, 0.05);

    // 1. Update flying milk cans + detachable lids
    for (let i = this.flyingCans.length - 1; i >= 0; i--) {
      const c = this.flyingCans[i];
      c.life -= dt;
      c.vel.y += this.gravity * dt;
      c.body.position.addScaledVector(c.vel, dt);
      c.body.rotation.x += c.angVel.x * dt;
      c.body.rotation.y += c.angVel.y * dt;
      c.body.rotation.z += c.angVel.z * dt;

      const gY = c.groundY ?? this.groundY;
      if (c.body.position.y <= gY + 0.17) {
        c.body.position.y = gY + 0.17;
        c.vel.y = Math.abs(c.vel.y) * 0.42;
        c.vel.x *= 0.78;
        c.vel.z *= 0.78;
        c.bounces++;

        // Pop the lid off on FIRST impact + spawn a glossy white slippery milk puddle flush on the road!
        if (!c.lidDetached) {
          c.lidDetached = true;
          c.lidVel.set(c.vel.x + (Math.random() - 0.5) * 5, 5.5 + Math.random() * 2.5, c.vel.z + (Math.random() - 0.5) * 5);
          c.lidAngVel.set(14, 9, 12);
          if (this.puddleProto) {
            const pud = this.puddleProto.clone(true);
            pud.position.set(c.body.position.x, gY + 0.045, c.body.position.z);
            pud.rotation.y = Math.random() * Math.PI * 2;
            this.scene.add(pud);
            this.puddles.push({ mesh: pud, pos: pud.position.clone(), ownerId: c.ownerId || null, age: 0, radius: 1.35, life: 14.0 });
          }
        }
      }

      if (c.lid) {
        if (!c.lidDetached) {
          c.lid.position.copy(c.body.position).add(new THREE.Vector3(0, 0.58, 0).applyEuler(c.body.rotation));
          c.lid.rotation.copy(c.body.rotation);
        } else {
          c.lidVel.y += this.gravity * dt;
          c.lid.position.addScaledVector(c.lidVel, dt);
          c.lid.rotation.x += c.lidAngVel.x * dt;
          c.lid.rotation.z += c.lidAngVel.z * dt;
          if (c.lid.position.y <= gY + 0.04) {
            c.lid.position.y = gY + 0.04;
            c.lidVel.y = Math.abs(c.lidVel.y) * 0.35;
            c.lidVel.x *= 0.72;
            c.lidVel.z *= 0.72;
          }
        }
      }

      if (c.life <= 0) {
        this.scene.remove(c.body);
        if (c.lid) this.scene.remove(c.lid);
        this.flyingCans.splice(i, 1);
      }
    }

    // 2. Update milk puddles
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      this.puddles[i].age = (this.puddles[i].age || 0) + dt;
      this.puddles[i].life -= dt;
      if (this.puddles[i].life <= 0) {
        this.scene.remove(this.puddles[i].mesh);
        this.puddles.splice(i, 1);
      }
    }

    // 3. Update roof cannon milk shots (hit rivals -> spin & splash!)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      let hit = false;
      for (const st of allTruckStates) {
        if (st.id === p.ownerId) continue;
        if (st.root.position.distanceTo(p.mesh.position) < 2.6) {
          st.slipTimer = 1.6;
          st.rollVel += (Math.random() > 0.5 ? 1 : -1) * 3.8;
          this.spawnFallingMilkCan(st, 16, (Math.random() - 0.5) * 4);
          this.spawnSparks(p.mesh.position, 6);
          if (this.onCannonHit) this.onCannonHit(st, p.ownerId);
          hit = true;
          break;
        }
      }
      if (hit || p.life <= 0) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // 4. Update impact sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      sp.vel.y += this.gravity * dt;
      sp.mesh.position.addScaledVector(sp.vel, dt);
      if (sp.life <= 0) {
        this.scene.remove(sp.mesh);
        this.sparks.splice(i, 1);
      }
    }
  }
}
