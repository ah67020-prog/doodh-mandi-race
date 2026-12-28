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
    this.laneTimer = 1.5 + Math.random() * 2.5;
    this.stability = 100;
    this.slowTimer = 0;
    this.flatTireTimer = 0;
    this.spinoutTimer = 0;
    this.heldSpecial = null;
    this.attackCooldown = 3.0 + Math.random() * 3.5;
    this.finished = false;
    this.finishTime = 0;

    this.bodyRoll = 0;
    this.prevSpeed = 0;
    this.brakeIntensity = 0;
    this.rattlePhase = Math.random() * 10;
    this.worldPos = new THREE.Vector3();
    this.reset();
  }

  reset() {
    this.u = this.startU;
    this.lateral = this.startLane;
    this.targetLane = this.startLane;
    this.speed = 0;
    this.lateralVel = 0;
    this.stability = 100;
    this.slowTimer = 0;
    this.flatTireTimer = 0;
    this.spinoutTimer = 0;
    this.heldSpecial = null;
    this.attackCooldown = 3.0 + Math.random() * 3.5;
    this.finished = false;
    this.finishTime = 0;
    this.syncVisuals(0);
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
    if (this.flatTireTimer > 0) this.flatTireTimer = Math.max(0, this.flatTireTimer - dt);
    if (this.spinoutTimer > 0) this.spinoutTimer = Math.max(0, this.spinoutTimer - dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    // Gentle competitive rubber-banding so all Karachi dairies battle closely
    const gap = this.u - playerU; // >0 means AI ahead of player
    let rubberMult = 1.0;
    if (gap > 0.045) rubberMult = 0.90;
    else if (gap < -0.035) rubberMult = 1.10;

    let targetSpeed = (stats.topSpeedKmh / 3.6) * rubberMult;
    if (f.inWater) targetSpeed *= 0.87;
    if (this.slowTimer > 0 || this.flatTireTimer > 0) targetSpeed *= 0.60;
    if (this.finished) targetSpeed *= 0.5;

    const prevSpd = this.speed;
    this.speed = THREE.MathUtils.lerp(this.speed, targetSpeed, Math.min(1, dt * 1.65));
    const decel = (prevSpd - this.speed) / Math.max(dt, 0.008);
    const aiBraking = this.slowTimer > 0 || decel > 1.8 || (Math.abs(this.targetLane - this.lateral) > 2.2 && this.speed > 18);
    this.brakeIntensity = THREE.MathUtils.lerp(this.brakeIntensity, aiBraking ? 1.0 : 0.0, Math.min(1, dt * 10));
    this.prevSpeed = this.speed;

    // Lane selection & overtaking logic
    this.laneTimer -= dt;
    if (this.laneTimer <= 0) {
      this.laneTimer = 2.0 + Math.random() * 3.0;
      const roam = (Math.random() - 0.5) * 4.5;
      this.targetLane = THREE.MathUtils.clamp(
        stats.preferredLane + roam,
        -(f.roadHalfWidth - 1.6),
        f.roadHalfWidth - 1.6
      );
    }

    // Dodge oncoming / slower Karachi traffic ahead
    for (const tv of trafficVehicles) {
      const aheadM = (tv.u - this.u) * this.track.totalLength;
      if (aheadM > 3 && aheadM < 28 && Math.abs(tv.lateral - this.lateral) < tv.spec.halfW + 1.8) {
        const dodgeDir = tv.lateral > 0 ? -1 : 1;
        this.targetLane = THREE.MathUtils.clamp(
          tv.lateral + dodgeDir * (tv.spec.halfW + 2.6),
          -(f.roadHalfWidth - 1.4),
          f.roadHalfWidth - 1.4
        );
        break;
      }
    }

    // Check if another racer is directly ahead in our lane -> swerve to overtake!
    for (const other of allRacers) {
      if (other === this) continue;
      const duAhead = (other.u - this.u) * this.track.totalLength;
      if (duAhead > 2 && duAhead < 14 && Math.abs(other.lateral - this.lateral) < 2.6) {
        const dodgeDir = other.lateral > 0 ? -1 : 1;
        this.targetLane = THREE.MathUtils.clamp(
          other.lateral + dodgeDir * 3.4,
          -(f.roadHalfWidth - 1.5),
          f.roadHalfWidth - 1.5
        );
      }
    }

    const latDiff = this.targetLane - this.lateral;
    const steerCmd = THREE.MathUtils.clamp(latDiff * 0.45, -1, 1);
    this.lateralVel = THREE.MathUtils.lerp(this.lateralVel, steerCmd * 6.5, Math.min(1, dt * 4.5));
    this.lateral = THREE.MathUtils.clamp(
      this.lateral + this.lateralVel * dt,
      -(f.roadHalfWidth + 0.8),
      f.roadHalfWidth + 0.8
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
    this.worldPos.copy(f.pos).addScaledVector(f.right, this.lateral);

    this.truck.root.position.set(this.worldPos.x, this.worldPos.y + 0.04, this.worldPos.z);
    const lookTarget = this.worldPos.clone().add(f.tangent);
    const m = new THREE.Matrix4().lookAt(this.worldPos, lookTarget, f.normal);
    this.truck.root.quaternion.setFromRotationMatrix(m);
    this.truck.root.rotateY(-steerCmd * 0.11);

    const roughness = f.zone.id === 'FARMS_DIRT' ? 0.8 : f.inWater ? 0.55 : 0.25;
    this.truck.bodyPivot.rotation.z = this.bodyRoll;
    this.truck.bodyPivot.position.y = Math.sin(this.rattlePhase * 1.6) * 0.015 * roughness;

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
