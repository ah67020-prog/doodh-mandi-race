import * as THREE from 'three';

/**
 * Arcade-sim spline-assisted Mazda T3500 Player Controller.
 * Delivers weighty commercial truck feel, surface grip differences (dirt / flooded water / asphalt),
 * body roll & pitch, diesel turbo boost, spinning wheels, rattling milk cans, and popping lids.
 */
export class PlayerController {
  constructor(truck, track, input) {
    this.truck = truck;
    this.track = track;
    this.input = input;

    this.u = 0.018;
    this.lateral = 0.0;
    this.speed = 0.0;          // m/s forward along spline
    this.lateralVel = 0.0;     // m/s sideways
    this.headingOffset = 0.0;  // visual yaw drift angle
    this.boostCharge = 100.0;  // 0..100 diesel turbo tank
    this.isBoosting = false;
    this.stability = 100.0;    // 0..100 vehicle health/armor
    this.fireTimer = 0.0;
    this.hitShakeTimer = 0.0;
    this.stallTimer = 0.0;
    this.flatTireTimer = 0.0;
    this.spinoutTimer = 0.0;
    this.dahiTimer = 0.0;
    this.smokeBlindTimer = 0.0;
    this.electricTimer = 0.0;
    this.rage = 0.0;           // 0..100 -> 100 triggers 6s Overdrive Gatling!
    this.overdriveTimer = 0.0;
    this.spilledCans = 0;
    this.heldSpecial = null;
    this.primaryCooldown = 0.0;
    this.slamCooldown = 0.0;
    this.finished = false;
    this.finishTime = 0;

    // Independent spring-damper chassis physics (roll, pitch, bounce, wheel-hop & weathering)
    this.bodyRoll = 0;
    this.rollVel = 0;
    this.bodyPitch = 0;
    this.pitchVel = 0;
    this.prevSpeed = 0;
    this.brakeIntensity = 0;
    this.steerSmooth = 0;
    this.suspensionY = 0;
    this.suspensionVel = 0;
    this.rattlePhase = 0;
    this.worldPos = new THREE.Vector3();
    this.tangent = new THREE.Vector3(0, 0, -1);

    this.reset();
  }

  reset() {
    this.u = 0.018;
    this.lateral = 0.0;
    this.speed = 0.0;
    this.lateralVel = 0.0;
    this.headingOffset = 0.0;
    this.boostCharge = 100.0;
    this.stability = 100.0;
    this.fireTimer = 0.0;
    this.hitShakeTimer = 0.0;
    this.stallTimer = 0.0;
    this.flatTireTimer = 0.0;
    this.spinoutTimer = 0.0;
    this.dahiTimer = 0.0;
    this.smokeBlindTimer = 0.0;
    this.electricTimer = 0.0;
    this.rage = 0.0;
    this.overdriveTimer = 0.0;
    this.spilledCans = 0;
    this.heldSpecial = null;
    this.primaryCooldown = 0.0;
    this.slamCooldown = 0.0;
    this.finished = false;
    this.finishTime = 0;
    for (const c of this.truck.cans) c.visible = true;
    this.suspensionY = 0;
    this.suspensionVel = 0;
    this.bodyRoll = 0;
    this.rollVel = 0;
    this.bodyPitch = 0;
    this.pitchVel = 0;
    this.prevSpeed = 0;
    this.brakeIntensity = 0;
    this.steerSmooth = 0;
    if (this.truck.weatherUniforms) {
      this.truck.weatherUniforms.uDustLevel.value = 0.24;
      this.truck.weatherUniforms.uMudLevel.value = 0.0;
    }
    this.syncVisuals(0);
  }

  /** External hit impulse from rival bumps, potholes, traffic, or thrown milk cans. */
  applyImpulse(lateralKick, speedMult = 0.72, verticalJolt = 2.8) {
    this.lateralVel += lateralKick;
    this.speed *= speedMult;
    this.suspensionVel += verticalJolt;
    this.hitShakeTimer = Math.max(this.hitShakeTimer, Math.min(0.45, verticalJolt * 0.1));
    this.popLids(verticalJolt * 0.65);
  }

  takeDamage(amount, dirSign = 1, ignite = false) {
    this.stability = Math.max(0, this.stability - amount);
    this.hitShakeTimer = Math.max(this.hitShakeTimer, 0.35);
    if (ignite || this.stability < 30) {
      this.fireTimer = Math.max(this.fireTimer, 3.2);
    }
    if (this.stability <= 0) {
      this.stability = 100;
      this.stallTimer = 1.4;
      this.rollVel += dirSign * 4.8;
      this.suspensionVel += 3.8;
      return true;
    }
    return false;
  }

  popLids(intensity = 1.8) {
    for (const lid of this.truck.lids) {
      if (Math.random() < 0.65) {
        lid.userData.popVel = intensity * (0.65 + Math.random() * 0.75);
      }
    }
  }

  update(dt, raceElapsedSec, raceActive = true) {
    const f = this.track.getFrameAt(this.u);
    const stats = this.truck.config.stats;
    const baseMaxMs = stats.topSpeedKmh / 3.6;

    // Surface feel modifiers
    let grip = 1.0;
    let drag = 0.14;
    let surfaceRoughness = 0.35;
    if (f.zone.id === 'FARMS_DIRT') {
      grip = 0.86;
      drag = 0.18;
      surfaceRoughness = 0.75;
    } else if (f.inWater) {
      grip = 0.76;
      drag = 0.32;
      surfaceRoughness = 0.55;
    } else if (f.zone.id === 'BAZAAR_HIGHWAY') {
      grip = 1.08;
      drag = 0.11;
      surfaceRoughness = 0.20;
    }

    const absLat = Math.abs(this.lateral);
    const offRoad = absLat > f.roadHalfWidth - 0.6;
    if (offRoad) {
      drag += 0.42;
      surfaceRoughness += 0.9;
    }

    if (this.stallTimer > 0) this.stallTimer = Math.max(0, this.stallTimer - dt);
    if (this.fireTimer > 0) this.fireTimer = Math.max(0, this.fireTimer - dt);
    if (this.hitShakeTimer > 0) this.hitShakeTimer = Math.max(0, this.hitShakeTimer - dt);
    if (this.stability < 100 && this.fireTimer <= 0) this.stability = Math.min(100, this.stability + dt * 4.5);
    if (this.flatTireTimer > 0) this.flatTireTimer = Math.max(0, this.flatTireTimer - dt);
    if (this.spinoutTimer > 0) this.spinoutTimer = Math.max(0, this.spinoutTimer - dt);
    if (this.dahiTimer > 0) this.dahiTimer = Math.max(0, this.dahiTimer - dt);
    if (this.smokeBlindTimer > 0) this.smokeBlindTimer = Math.max(0, this.smokeBlindTimer - dt);
    if (this.electricTimer > 0) this.electricTimer = Math.max(0, this.electricTimer - dt);
    if (this.primaryCooldown > 0) this.primaryCooldown = Math.max(0, this.primaryCooldown - dt);
    if (this.slamCooldown > 0) this.slamCooldown = Math.max(0, this.slamCooldown - dt);
    if (this.overdriveTimer > 0) {
      this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
      this.rage = (this.overdriveTimer / 6.0) * 100;
    } else if (this.rage >= 100) {
      this.overdriveTimer = 6.0;
    }

    const brake = raceActive ? this.input.brake : 0;
    const rawBoost = Boolean(raceActive && !this.finished && this.input.boost && this.boostCharge > 4 && brake === 0 && this.stallTimer <= 0);
    // Pressing TURBO (NOS) works seamlessly even with 1 thumb on mobile (auto-applies full throttle)!
    const throttle = raceActive && !this.finished && this.stallTimer <= 0 && brake === 0 ? (this.input.throttle || rawBoost ? 1 : 0) : 0;
    let steer = raceActive && !this.finished ? this.input.steer : 0;
    if (this.flatTireTimer > 0) {
      steer += Math.sin(raceElapsedSec * 14) * 0.48;
      grip *= 0.72;
    }
    if (this.spinoutTimer > 0) {
      steer += Math.sin(raceElapsedSec * 9) * 0.85;
      grip *= 0.45;
    }

    // Diesel Turbo Boost (Works standalone on mobile TURBO button!)
    this.isBoosting = rawBoost;
    if (this.isBoosting) {
      this.boostCharge = Math.max(0, this.boostCharge - 28 * dt);
    } else {
      this.boostCharge = Math.min(100, this.boostCharge + 14 * dt);
    }

    const maxMs =
      baseMaxMs *
      (this.isBoosting ? 1.28 : 1.0) *
      (f.inWater ? 0.88 : 1.0) *
      (this.flatTireTimer > 0 ? 0.64 : 1.0);
    const accelForce = stats.accel * (this.isBoosting ? 1.62 : 1.18);

    // Responsive Diesel low-end torque launch curve
    if (throttle > 0) {
      const torqueScale = Math.max(0.32, 1.12 - (Math.max(0, this.speed) / maxMs) * 0.72);
      this.speed += accelForce * torqueScale * dt;
    }
    // Progressive Brakes + Smooth Reverse when stopped!
    if (brake > 0) {
      if (this.speed > 0.5) {
        this.speed = Math.max(0, this.speed - 34.0 * dt);
      } else {
        this.speed = Math.max(-7.5, this.speed - 12.0 * dt);
      }
    }

    // Natural aerodynamic + surface rolling resistance (coasts smoothly when off gas)
    this.speed -= this.speed * (throttle === 0 && brake === 0 ? drag * 1.45 : drag) * dt;
    if (this.speed > maxMs) {
      this.speed = THREE.MathUtils.lerp(this.speed, maxMs, dt * 3.5);
    }
    this.speed = THREE.MathUtils.clamp(this.speed, -7.5, maxMs * 1.18);

    // Dynamic brake-light intensity (manual braking, hard curve scrub, or pothole/impact decel)
    const decelRate = (this.prevSpeed - this.speed) / Math.max(dt, 0.008);
    const targetBrake = brake > 0 ? 1.0 : decelRate > 3.2 ? THREE.MathUtils.clamp((decelRate - 2.5) / 8.0, 0.35, 1.0) : 0.0;
    this.brakeIntensity = THREE.MathUtils.lerp(this.brakeIntensity, targetBrake, Math.min(1, dt * 14));

    // Steering lateral velocity (speed-sensitive heavy truck handling)
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 9.0, 0.12, 1.0);
    const targetLatVel = steer * 11.2 * stats.handling * grip * speedFactor;
    this.lateralVel = THREE.MathUtils.lerp(this.lateralVel, targetLatVel, Math.min(1, dt * (6.2 * grip)));
    this.lateral += this.lateralVel * dt;

    // Soft guardrail boundary at shoulder edge
    const maxLat = f.roadHalfWidth + 1.8;
    if (this.lateral < -maxLat) {
      this.lateral = -maxLat;
      this.lateralVel = Math.max(0, this.lateralVel * -0.35);
      this.speed *= 0.92;
    } else if (this.lateral > maxLat) {
      this.lateral = maxLat;
      this.lateralVel = Math.min(0, this.lateralVel * -0.35);
      this.speed *= 0.92;
    }

    // Advance along spline
    const du = (this.speed * dt) / this.track.totalLength;
    this.u = THREE.MathUtils.clamp(this.u + du, 0.008, 0.996);

    if (!this.finished && this.u >= 0.985) {
      this.finished = true;
      this.finishTime = raceElapsedSec;
    }

    // Independent spring-damper chassis physics:
    // - Nose lifts on throttle/boost, dips on braking (true longitudinal accel)
    // - Body rolls outward on corners
    // - Subtle high-frequency vibration over rough Karachi dirt
    const longAccel = dt > 0.001 ? (this.speed - this.prevSpeed) / dt : 0;
    this.prevSpeed = this.speed;
    this.steerSmooth = THREE.MathUtils.lerp(this.steerSmooth, steer, Math.min(1, dt * 10));

    const targetRoll = THREE.MathUtils.clamp(-this.steerSmooth * 0.115 * speedFactor - this.lateralVel * 0.006, -0.18, 0.18);
    const targetPitch = THREE.MathUtils.clamp(longAccel * 0.0038 + (this.isBoosting ? 0.028 : 0) - (brake > 0 ? 0.052 : 0), -0.11, 0.09);

    this.rollVel += ((targetRoll - this.bodyRoll) * 58.0 - this.rollVel * 8.5) * dt;
    this.bodyRoll += this.rollVel * dt;

    this.pitchVel += ((targetPitch - this.bodyPitch) * 62.0 - this.pitchVel * 9.0) * dt;
    this.bodyPitch += this.pitchVel * dt;

    this.headingOffset = THREE.MathUtils.lerp(this.headingOffset, -this.steerSmooth * 0.16 * speedFactor, Math.min(1, dt * 7));

    // Suspension bounce spring + rough dirt washboard vibration
    const bumpNoise =
      (Math.sin(this.u * 950) * 0.6 + Math.sin(this.u * 2300) * 0.4) * surfaceRoughness * 0.42 * speedFactor;
    this.suspensionVel += (-52.0 * this.suspensionY - 7.8 * this.suspensionVel + bumpNoise * 14) * dt;
    this.suspensionY += this.suspensionVel * dt;
    this.suspensionY = THREE.MathUtils.clamp(this.suspensionY, -0.18, 0.35);

    // Progressive Karachi Dust (Zone 1) & Malir Canal Mud Splash (Zone 2) Weathering!
    if (this.truck.weatherUniforms && this.speed > 3) {
      const wu = this.truck.weatherUniforms;
      if (f.zone.id === 'FARMS_DIRT' || offRoad) {
        wu.uDustLevel.value = Math.min(1.0, wu.uDustLevel.value + dt * 0.065);
      } else if (f.inWater || f.zone.id === 'FLOODED_CANAL') {
        wu.uMudLevel.value = Math.min(1.0, wu.uMudLevel.value + dt * 0.14);
        wu.uDustLevel.value = Math.max(0.25, wu.uDustLevel.value - dt * 0.05);
      }
    }

    // Sharp high-speed turns pop a couple of milk can lids!
    if (Math.abs(steer) > 0.8 && this.speed > 18 && Math.random() < dt * 2.5) {
      this.popLids(1.2);
    }

    this.syncVisuals(dt, this.steerSmooth, surfaceRoughness);
  }

  syncVisuals(dt, steer = 0, roughness = 0.3) {
    const f = this.track.getFrameAt(this.u);
    this.worldPos.copy(f.pos).addScaledVector(f.right, this.lateral);
    this.tangent.copy(f.tangent);

    this.truck.root.position.set(this.worldPos.x, this.worldPos.y + 0.04, this.worldPos.z);
    const lookTarget = this.worldPos.clone().add(f.tangent);
    const m = new THREE.Matrix4().lookAt(this.worldPos, lookTarget, f.normal);
    this.truck.root.quaternion.setFromRotationMatrix(m);
    this.truck.root.rotateY(this.headingOffset);

    // Apply spring-damper suspension bounce + cornering body roll + throttle/brake pitch
    const dirtVibe = roughness > 0.5 && this.speed > 5 ? Math.sin(this.rattlePhase * 2.4) * 0.008 : 0;
    this.truck.bodyPivot.position.y = Math.max(-0.04, this.suspensionY + dirtVibe);
    this.truck.bodyPivot.rotation.z = this.bodyRoll;
    this.truck.bodyPivot.rotation.x = this.bodyPitch;

    // Ground-distance-synced wheel spin (angle += (speed * dt) / wheelRadius) + decoupled front steer + vertical wheel-hop!
    const { fl, fr, rl, rr } = this.truck.wheels;
    const pivots = this.truck.steerPivots || {};
    const wheelList = [
      [fl, pivots.fl || fl, 0.0],
      [fr, pivots.fr || fr, 1.7],
      [rl, rl, 3.1],
      [rr, rr, 4.8],
    ];
    const spinSign = this.truck.isFlippedZ ? 1 : -1;
    for (const [w, holder, phase] of wheelList) {
      if (!w) continue;
      const radius = w.userData.radius || 0.42;
      w.rotation.x += spinSign * ((this.speed * dt) / radius);
      if (holder && holder.userData.baseY !== undefined) {
        const hopAmp = Math.min(0.065, Math.abs(this.speed) * 0.0018 * roughness);
        const hop = Math.max(0, Math.sin(this.rattlePhase * 1.9 + phase)) * hopAmp;
        holder.position.y = holder.userData.baseY + hop;
      }
    }
    if (pivots.fl) pivots.fl.rotation.y = -steer * 0.36;
    if (pivots.fr) pivots.fr.rotation.y = -steer * 0.36;

    // Gentle high-frequency jiggle on all 24 individual silver milk cans in the rear cage
    this.rattlePhase += dt * (9 + Math.abs(this.speed) * 0.85);
    const amp = Math.min(0.036, Math.abs(this.speed) * 0.0008 * (0.55 + roughness));
    for (let i = 0; i < this.truck.cans.length; i++) {
      const c = this.truck.cans[i];
      c.position.y = c.userData.baseY + Math.abs(Math.sin(this.rattlePhase + i * 0.85)) * amp;
    }

    // Animate popping milk can lids with gravity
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

  get speedKmh() {
    return Math.round(Math.max(0, this.speed) * 3.6);
  }
}
