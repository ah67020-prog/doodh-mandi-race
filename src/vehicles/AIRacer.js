import * as THREE from 'three';

/**
 * Autonomous Rival Dairy Mazda Racer.
 * Handles spline racing, overtaking, smooth rubber-banding, wheel spin, milk-can rattle,
 * and truck-to-truck side collisions.
 */
export class AIRacer {
  constructor(truck, track, startU, startLane) {
    this.truck = truck;
    this.track = track;
    this.startU = startU;
    this.startLane = startLane;

    this.u = startU;
    this.lateral = startLane;
    this.targetLane = startLane;
    this.speed = 0;
    this.lateralVel = 0;
    this.laneTimer = 0.4 + Math.random() * 0.5;
    this.stability = 100;
    this.damageIFrameTimer = 0;
    this.cansRemaining = 24;
    this.slowTimer = 0;
    this.flatTireTimer = 0;
    this.spinoutTimer = 0;
    this.fireTimer = 0;
    this.rolloverTimer = 0;
    this.rolloverDir = 1;
    this.rolloverAngle = 0;
    this.rolloverYaw = 0;
    this.rolloverHop = 0;
    this.hitFlashTimer = 0;
    this.heldSpecial = null;
    this.attackCooldown = 3.0 + Math.random() * 3.5;
    this.finished = false;
    this.finishTime = 0;

    this.bodyRoll = 0;
    this.prevSpeed = 0;
    this.brakeIntensity = 0;
    this.rattlePhase = Math.random() * 10;
    this.worldPos = new THREE.Vector3();
    this.tangent = new THREE.Vector3(0, 0, -1);
    this.reset();
  }

  reset() {
    this.u = this.startU;
    this.lateral = this.startLane;
    this.targetLane = this.startLane;
    this.speed = 0;
    this.lateralVel = 0;
    this.stability = 100;
    this.damageIFrameTimer = 0;
    this.cansRemaining = 24;
    this.slowTimer = 0;
    this.flatTireTimer = 0;
    this.spinoutTimer = 0;
    this.fireTimer = 0;
    this.rolloverTimer = 0;
    this.rolloverAngle = 0;
    this.rolloverYaw = 0;
    this.rolloverHop = 0;
    this.hitFlashTimer = 0;
    this.heldSpecial = null;
    this.attackCooldown = 3.0 + Math.random() * 3.5;
    this.finished = false;
    this.finishTime = 0;
    if (this.truck?.bodyPivot) {
      this.truck.bodyPivot.rotation.set(0, 0, 0);
      this.truck.bodyPivot.position.set(0, 0, 0);
    }
    this.updateNameplate();
    this.syncVisuals(0);
  }

  get currentMassKg() {
    return 3400 + Math.max(0, this.cansRemaining ?? 24) * 60;
  }

  /** Triggers a controlled dramatic side-lean crash (capped to ±33 deg — NEVER rolls upside down onto roof!) */
  triggerRollover(dirSign = 1) {
    if (this.rolloverTimer > 0.3) return;
    this.rolloverTimer = 2.45;
    this.rolloverDir = dirSign >= 0 ? 1 : -1;
    this.fireTimer = Math.max(this.fireTimer, 4.5);
    this.slowTimer = Math.max(this.slowTimer, 2.6);
    this.lateralVel += this.rolloverDir * 4.2;
    this.speed *= 0.45;
    this.stability = 0;
    for (const lid of this.truck.lids) {
      lid.userData.popVel = 2.8 + Math.random() * 2.2;
    }
    this.updateNameplate();
  }

  takeDamage(amount, dirSign = 1, ignite = false, allowRollover = true) {
    if (this.rolloverTimer > 0) return false;
    if (!allowRollover && this.damageIFrameTimer > 0) return false;
    if (!allowRollover) this.damageIFrameTimer = 0.80;

    // Heavy Mazda durability: routine pack rubbing never flips AI onto their roof!
    const scaledDmg = Math.max(1, Math.round(amount * 0.42));
    this.stability = Math.max(allowRollover ? 0 : 12, this.stability - scaledDmg);
    this.hitFlashTimer = 0.25;
    // Fire ONLY at the very end of health (<= 15% HP, or <= 20% on explosive hit)!
    if (this.stability <= 15 || (ignite && this.stability <= 20)) {
      this.fireTimer = Math.max(this.fireTimer, this.stability <= 10 ? 4.5 : 2.8);
    }
    let wrecked = false;
    if (allowRollover && this.stability <= 0) {
      this.triggerRollover(dirSign);
      wrecked = true;
    } else {
      this.updateNameplate();
    }
    return wrecked;
  }

  updateNameplate() {
    const np = this.truck?.nameplate;
    if (!np || !np.userData?.redraw) return;
    const hpInt = Math.round(this.stability);
    let st = '';
    if (this.rolloverTimer > 0) st = '💥 ROLLOVER!';
    else if (this.fireTimer > 0) st = '🔥';
    else if (this.flatTireTimer > 0) st = '🛞';
    else if (this.slowTimer > 0.6) st = '⚡';
    const key = `${hpInt}|${st}`;
    if (np.userData.lastKey !== key) {
      np.userData.lastKey = key;
      np.userData.redraw(hpInt, st);
    }
  }

  applyImpulse(lateralKick, speedMult = 0.68, slowSec = 1.2) {
    this.lateralVel += lateralKick;
    this.speed *= speedMult;
    this.slowTimer = Math.max(this.slowTimer, slowSec);
    for (const lid of this.truck.lids) {
      if (Math.random() < 0.5) lid.userData.popVel = 1.4 + Math.random() * 1.4;
    }
  }

  update(dt, playerU, allRacers, raceElapsedSec, raceActive = true, trafficVehicles = []) {
    if (!raceActive) {
      this.syncVisuals(dt);
      return;
    }

    const stats = this.truck.config.stats;
    const f = this.track.getFrameAt(this.u);

    if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);
    if (this.damageIFrameTimer > 0) this.damageIFrameTimer = Math.max(0, this.damageIFrameTimer - dt);
    if (this.flatTireTimer > 0) this.flatTireTimer = Math.max(0, this.flatTireTimer - dt);
    if (this.spinoutTimer > 0) this.spinoutTimer = Math.max(0, this.spinoutTimer - dt);
    if (this.fireTimer > 0) this.fireTimer = Math.max(0, this.fireTimer - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    // Controlled Heavy-Truck Side-Slide Wreck (capped to ±33 deg / ±0.58 rad -> strong self-righting, NEVER rolls onto roof!)
    if (this.rolloverTimer > 0) {
      this.rolloverTimer = Math.max(0, this.rolloverTimer - dt);
      const elapsed = 2.45 - this.rolloverTimer;
      if (elapsed < 0.45) {
        const p = elapsed / 0.45;
        this.rolloverAngle = this.rolloverDir * 0.58 * Math.sin(p * Math.PI * 0.5);
        this.rolloverYaw = this.rolloverDir * 0.30 * p;
        this.rolloverHop = Math.sin(p * Math.PI) * 0.48;
      } else if (elapsed < 1.80) {
        this.rolloverAngle = this.rolloverDir * (0.54 + Math.sin(elapsed * 14) * 0.04);
        this.rolloverYaw = this.rolloverDir * 0.30;
        this.rolloverHop = 0.14;
      } else {
        const rec = (elapsed - 1.80) / 0.65;
        const ease = 1 - Math.min(1, rec);
        this.rolloverAngle = this.rolloverDir * 0.54 * ease;
        this.rolloverYaw = this.rolloverDir * 0.30 * ease;
        this.rolloverHop = 0.14 * ease;
      }
      if (this.rolloverTimer <= 0) {
        this.rolloverAngle = 0;
        this.rolloverYaw = 0;
        this.rolloverHop = 0;
        this.stability = 100;
        this.fireTimer = 0;
      }
    } else if (this.stability < 100 && this.fireTimer <= 0) {
      this.stability = Math.min(100, this.stability + dt * 3.5);
    }
    this.updateNameplate();

    // Thrilling wheel-to-wheel competitive rubber-banding so all 6 Karachi dairies battle closely!
    const gap = this.u - playerU; // >0 means AI ahead of player (~0.01 = 26m)
    let rubberMult = 0.96;
    if (gap > 0.042) rubberMult = 0.68;      // >110m ahead -> ease off so player can reel them back in!
    else if (gap > 0.018) rubberMult = 0.80; // >47m ahead -> tight pack tension
    else if (gap < -0.042) rubberMult = 1.15;
    else if (gap < -0.018) rubberMult = 1.08;

    // Realistic heavy diesel launch ramp during first 4 seconds (no unfair instant rocket takeoff!)
    const launchRamp = Math.min(1.0, 0.55 + (raceElapsedSec / 4.2) * 0.45);
    let targetSpeed = (stats.topSpeedKmh / 3.6) * rubberMult * launchRamp;
    if (f.inWater) targetSpeed *= 0.89;
    if (this.rolloverTimer > 0) targetSpeed = 2.5;
    else if (this.slowTimer > 0 || this.flatTireTimer > 0) targetSpeed *= 0.58;
    if (this.finished) targetSpeed *= 0.5;

    const prevSpd = this.speed;
    this.speed = THREE.MathUtils.lerp(this.speed, targetSpeed, Math.min(1, dt * 1.15));
    const decel = (prevSpd - this.speed) / Math.max(dt, 0.008);
    const aiBraking = this.slowTimer > 0 || decel > 1.8 || (Math.abs(this.targetLane - this.lateral) > 2.2 && this.speed > 18);
    this.brakeIntensity = THREE.MathUtils.lerp(this.brakeIntensity, aiBraking ? 1.0 : 0.0, Math.min(1, dt * 10));
    this.prevSpeed = this.speed;

    // Weighted 7-Lane Spatial Cost Function with 0.35s commitment cooldown (clean multi-truck overtakes, zero pinch oscillation!)
    this.laneTimer -= dt;
    if (this.laneTimer <= 0) {
      this.laneTimer = 0.35 + Math.random() * 0.22;
      const laneBound = f.roadHalfWidth - 1.55;
      const totalL = this.track.totalLength;
      let bestLane = this.targetLane;
      let bestCost = Infinity;

      for (let idx = 0; idx < 7; idx++) {
        const cand = -laneBound + (idx / 6) * (laneBound * 2);
        let cost =
          Math.abs(cand - this.lateral) * 0.42 +
          Math.abs(cand - stats.preferredLane) * 0.22 +
          (Math.abs(cand) > laneBound - 0.8 ? 1.8 : 0.0);

        for (const tv of trafficVehicles) {
          const aheadM = (tv.u - this.u) * totalL;
          if (aheadM > -3 && aheadM < 34) {
            const sep = Math.abs(tv.lateral - cand);
            const clearW = tv.spec.halfW + 1.85;
            if (sep < clearW) {
              const urgency = 1.0 - Math.max(0, aheadM) / 34.0;
              cost += (clearW - sep) * (16.0 + urgency * 28.0);
            }
          }
        }

        for (const other of allRacers) {
          if (other === this) continue;
          const duM = (other.u - this.u) * totalL;
          if (duM > -5 && duM < 20) {
            const sep = Math.abs(other.lateral - cand);
            if (sep < 3.1) {
              cost += (3.1 - sep) * (duM > 0 ? 11.5 : 6.0);
            }
          }
        }

        if (cost < bestCost) {
          bestCost = cost;
          bestLane = cand;
        }
      }
      this.targetLane = bestLane;
    }

    const latDiff = this.targetLane - this.lateral;
    const steerCmd = THREE.MathUtils.clamp(latDiff * 0.45, -1, 1);
    this.lateralVel = THREE.MathUtils.lerp(this.lateralVel, steerCmd * 6.5, Math.min(1, dt * 4.5));
    this.lateral = THREE.MathUtils.clamp(
      this.lateral + this.lateralVel * dt,
      -(f.roadHalfWidth - 1.15),
      f.roadHalfWidth - 1.15
    );

    this.u = THREE.MathUtils.clamp(this.u + (this.speed * dt) / this.track.totalLength, 0.008, 0.996);
    if (!this.finished && this.u >= 0.985) {
      this.finished = true;
      this.finishTime = raceElapsedSec;
    }

    this.bodyRoll = THREE.MathUtils.lerp(this.bodyRoll, -steerCmd * 0.085, Math.min(1, dt * 7));
    // Accumulate Zone 1 dust & Zone 2 mud splashes on rival trucks too!
    if (this.truck.weatherUniforms && this.speed > 4) {
      if (f.zone.id === 'FARMS_DIRT') {
        this.truck.weatherUniforms.uDustLevel.value = Math.min(1.0, this.truck.weatherUniforms.uDustLevel.value + dt * 0.055);
      } else if (f.inWater || f.zone.id === 'FLOODED_CANAL') {
        this.truck.weatherUniforms.uMudLevel.value = Math.min(1.0, this.truck.weatherUniforms.uMudLevel.value + dt * 0.12);
      }
    }
    this.syncVisuals(dt, steerCmd);
  }

  syncVisuals(dt, steerCmd = 0) {
    const f = this.track.getFrameAt(this.u);
    const fFront = this.track.getFrameAt(this.u + 0.0011);
    const fBack = this.track.getFrameAt(this.u - 0.0011);
    this.worldPos.copy(f.pos).addScaledVector(f.right, this.lateral);
    const roadY = Math.max(f.pos.y, fFront.pos.y, fBack.pos.y);
    const groundY = Math.max(roadY, this.track.getTerrainY(this.u, this.lateral));
    this.worldPos.y = groundY;
    this.tangent.copy(f.tangent);

    this.truck.root.position.set(this.worldPos.x, groundY + 0.055, this.worldPos.z);
    const lookTarget = this.worldPos.clone().add(f.tangent);
    const m = new THREE.Matrix4().lookAt(this.worldPos, lookTarget, f.normal);
    this.truck.root.quaternion.setFromRotationMatrix(m);
    const spinYaw = this.spinoutTimer > 0 ? Math.sin(this.spinoutTimer * 12) * 0.65 : 0;
    this.truck.root.rotateY(-steerCmd * 0.11 + this.rolloverYaw + spinYaw);

    const roughness = f.zone.id === 'FARMS_DIRT' ? 0.8 : f.inWater ? 0.55 : 0.25;
    const totalRoll = THREE.MathUtils.clamp(this.bodyRoll + this.rolloverAngle, -0.62, 0.62);
    // Exact geometric ground-clearance lift so tilting/rolling NEVER pushes wheels or side panels into the road!
    const rollLift = Math.abs(Math.sin(totalRoll)) * 1.18 + (1 - Math.cos(totalRoll)) * 0.28;
    // CRITICAL: Reset rotation.x to 0 every frame so combat pitch NEVER accumulates into a forward somersault!
    this.truck.bodyPivot.rotation.x = 0;
    this.truck.bodyPivot.rotation.z = totalRoll;
    this.truck.bodyPivot.position.y = Math.max(0, Math.sin(this.rattlePhase * 1.6) * 0.015 * roughness + this.rolloverHop + rollLift);

    const { fl, fr, rl, rr } = this.truck.wheels;
    const pivots = this.truck.steerPivots || {};
    const spinSign = this.truck.isFlippedZ ? 1 : -1;
    for (const [w, holder, ph] of [
      [fl, pivots.fl || fl, 0],
      [fr, pivots.fr || fr, 1.5],
      [rl, rl, 3.0],
      [rr, rr, 4.5],
    ]) {
      if (!w) continue;
      w.rotation.x += spinSign * ((this.speed * dt) / (w.userData.radius || 0.42));
      if (holder && holder.userData.baseY !== undefined) {
        holder.position.y = holder.userData.baseY + Math.max(0, Math.sin(this.rattlePhase * 1.8 + ph)) * 0.032 * roughness;
      }
    }
    if (pivots.fl) pivots.fl.rotation.y = -steerCmd * 0.28;
    if (pivots.fr) pivots.fr.rotation.y = -steerCmd * 0.28;

    this.rattlePhase += dt * (8 + this.speed * 0.75);
    const amp = Math.min(0.024, this.speed * 0.00055);
    for (let i = 0; i < this.truck.cans.length; i++) {
      const c = this.truck.cans[i];
      c.position.y = c.userData.baseY + Math.abs(Math.sin(this.rattlePhase + i)) * amp;
    }

    for (const lid of this.truck.lids) {
      if (lid.userData.popVel !== undefined) {
        lid.position.y += lid.userData.popVel * dt;
        lid.userData.popVel -= 11.5 * dt;
        if (lid.position.y <= lid.userData.baseY) {
          lid.position.y = lid.userData.baseY;
          lid.userData.popVel = undefined;
        }
      }
    }
  }
}
