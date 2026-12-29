import * as THREE from 'three';

const GEAR_RATIOS = [0, 3.85, 2.55, 1.82, 1.34, 1.02, 0.80]; // 6-speed Mazda T3500 commercial diesel gearbox
const GEAR_MAX_KMH = [0, 24, 44, 66, 88, 108, 134];

/**
 * Heavy Commercial Vehicle Physics & Real Health/Damage Controller for Mazda T3500.
 * Features:
 * - 6-Speed Diesel Transmission (R, G1–G6) with authentic low-end torque curve & RPM shift drops
 * - Dynamic Cargo Mass (4,840 kg full 24 milk cans -> 3,400 kg empty) affecting accel, braking & roll
 * - Surface-dependent tire grip & slip-angle drifting (Asphalt vs Karachi Dirt vs Flooded Canal)
 * - Heavy spring-damper suspension + anti-roll bar stabilization + speed-sensitive steering
 * - Real Health & Mechanical Degradation (70% smoke -> 40% engine fire & speed loss -> 0% rollover wreck)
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
    this.slipAngle = 0.0;      // realistic tire slip angle on dirt/water
    this.headingOffset = 0.0;  // visual yaw drift angle
    this.boostCharge = 100.0;  // 0..100 diesel turbo tank
    this.isBoosting = false;
    this.isDrafting = false;
    this.draftTimer = 0.0;
    this.nearMissBurst = 0.0;

    // 6-Speed Diesel Gearbox, RPM, Turbo Spool & Reverse Detent
    this.gear = 1;
    this.rpm = 850;
    this.shiftDipTimer = 0.0;
    this.turboSpool = 0.0;
    this.reverseHoldTimer = 0.0;
    this.curbGrinding = false;
    this.curbSide = 0;

    // Real Truck Health & Damage System (toggleable via healthDamageEnabled)
    this.healthDamageEnabled = true;
    this.health = 100.0;
    this.stability = 100.0;    // Alias synced with health for DamageEffects
    this.damageIFrameTimer = 0.0; // Collision i-frames so pack rubs never insta-melt HP!
    this.fireTimer = 0.0;
    this.hitShakeTimer = 0.0;
    this.camTrauma = 0.0;      // Trauma-squared (trauma^2) silky impact camera shake!
    this.rolloverTimer = 0.0;
    this.rolloverDir = 1;
    this.rolloverAngle = 0.0;
    this.rolloverHop = 0.0;
    this.wreckCount = 0;

    this.stallTimer = 0.0;
    this.flatTireTimer = 0.0;
    this.spinoutTimer = 0.0;
    this.dahiTimer = 0.0;
    this.smokeBlindTimer = 0.0;
    this.electricTimer = 0.0;
    this.rage = 0.0;
    this.overdriveTimer = 0.0;
    this.spilledCans = 0;
    this.cansRemaining = 24;
    this.heldSpecial = null;
    this.primaryCooldown = 0.0;
    this.slamCooldown = 0.0;
    this.finished = false;
    this.finishTime = 0;

    // Heavy spring-damper chassis physics (roll, pitch, bounce, wheel-hop)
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
    this.slipAngle = 0.0;
    this.headingOffset = 0.0;
    this.boostCharge = 100.0;
    this.isBoosting = false;
    this.isDrafting = false;
    this.draftTimer = 0.0;
    this.nearMissBurst = 0.0;
    this.gear = 1;
    this.rpm = 850;
    this.shiftDipTimer = 0.0;
    this.turboSpool = 0.0;
    this.reverseHoldTimer = 0.0;
    this.curbGrinding = false;
    this.curbSide = 0;

    this.health = 100.0;
    this.stability = 100.0;
    this.damageIFrameTimer = 0.0;
    this.fireTimer = 0.0;
    this.hitShakeTimer = 0.0;
    this.camTrauma = 0.0;
    this.rolloverTimer = 0.0;
    this.rolloverAngle = 0.0;
    this.rolloverHop = 0.0;
    this.wreckCount = 0;

    this.stallTimer = 0.0;
    this.flatTireTimer = 0.0;
    this.spinoutTimer = 0.0;
    this.dahiTimer = 0.0;
    this.smokeBlindTimer = 0.0;
    this.electricTimer = 0.0;
    this.rage = 0.0;
    this.overdriveTimer = 0.0;
    this.spilledCans = 0;
    this.cansRemaining = 24;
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
    if (this.truck?.bodyPivot) {
      this.truck.bodyPivot.rotation.set(0, 0, 0);
      this.truck.bodyPivot.position.set(0, 0, 0);
    }
    if (this.truck.weatherUniforms) {
      this.truck.weatherUniforms.uDustLevel.value = 0.24;
      this.truck.weatherUniforms.uMudLevel.value = 0.0;
    }
    this.syncVisuals(0);
  }

  /** Total dynamic truck + milk cargo mass in kg (heavier = stronger momentum, slightly slower accel/braking). */
  get currentMassKg() {
    const cansLeft = Math.max(0, Math.min(24, this.cansRemaining ?? (24 - this.spilledCans)));
    return 3400 + cansLeft * 60; // 4,840 kg fully loaded -> 3,400 kg empty
  }

  /** External hit impulse from rival bumps, potholes, traffic, or weapons. */
  applyImpulse(lateralKick, speedMult = 0.72, verticalJolt = 2.8) {
    const massInertia = 4200 / this.currentMassKg;
    this.lateralVel += lateralKick * massInertia;
    this.speed *= speedMult;
    this.suspensionVel += verticalJolt * massInertia;
    this.rollVel += Math.sign(lateralKick || 1) * Math.min(2.8, Math.abs(lateralKick) * 0.22);
    this.pitchVel -= Math.min(1.8, (1 - speedMult) * 5.2);
    this.hitShakeTimer = Math.max(this.hitShakeTimer, Math.min(0.45, verticalJolt * 0.10));
    this.camTrauma = Math.min(1.0, this.camTrauma + Math.min(0.65, verticalJolt * 0.16));
    this.popLids(verticalJolt * 0.65);
  }

  /**
   * Tough Commercial Truck Progressive Damage System with 0.85s collision i-frames:
   * - 100%–56% HP: Clean running
   * - 55%–29% HP: Light radiator steam/smoke
   * - 28%–16% HP: Thick dark engine smoke + minor power drop
   * - <= 15% HP (End of Health ONLY!): Engine catches FIRE!
   * - 0% HP: Controlled crash recovery to 72% HP!
   */
  takeDamage(amount, dirSign = 1, ignite = false, isCollision = true) {
    if (!this.healthDamageEnabled || this.rolloverTimer > 0) return false;
    if (isCollision && this.damageIFrameTimer > 0) return false;
    if (isCollision) this.damageIFrameTimer = 0.85;

    // Heavy steel-framed Mazda absorbs hits smoothly (never melts 100->0 in a pack squeeze!)
    const dmg = Math.max(1, Math.round(amount * 0.45));
    this.health = Math.max(0, this.health - dmg);
    this.stability = this.health;
    this.hitShakeTimer = Math.max(this.hitShakeTimer, Math.min(0.48, 0.16 + dmg * 0.01));
    this.camTrauma = Math.min(1.0, this.camTrauma + Math.min(0.55, 0.20 + dmg * 0.018));

    // Fire ONLY ignites at the very end of health (<= 15% HP, or <= 20% on explosive ignite hit)!
    if (this.health <= 15 || (ignite && this.health <= 20)) {
      this.fireTimer = Math.max(this.fireTimer, this.health <= 10 ? 6.0 : 3.5);
    }

    if (this.health <= 0) {
      this.rolloverTimer = 2.65;
      this.rolloverDir = dirSign >= 0 ? 1 : -1;
      this.fireTimer = 5.5;
      this.stallTimer = 2.65;
      this.wreckCount++;
      this.speed *= 0.35;
      this.lateralVel += this.rolloverDir * 5.2;
      this.suspensionVel += 4.2;
      this.popLids(3.6);
      return true;
    }
    return false;
  }

  /** Restores truck health, extinguishes hood fire & clears mechanical damage penalties. */
  heal(amount = 35) {
    this.health = Math.min(100, this.health + amount);
    this.stability = this.health;
    if (this.health > 18) this.fireTimer = 0;
    this.flatTireTimer = 0;
    this.stallTimer = 0;
  }

  popLids(intensity = 1.8) {
    for (const lid of this.truck.lids) {
      if (Math.random() < 0.65) {
        lid.userData.popVel = intensity * (0.65 + Math.random() * 0.75);
      }
    }
  }

  /** Instant arcade speed surge + turbo refill when skimming past Karachi traffic! */
  applyNearMissBoost() {
    this.boostCharge = Math.min(100, this.boostCharge + 18);
    this.nearMissBurst = 1.1;
    this.speed = Math.min(this.speed + 2.4, 41.0);
  }

  update(dt, raceElapsedSec, raceActive = true, aiRacers = []) {
    const f = this.track.getFrameAt(this.u);
    const stats = this.truck.config.stats;
    const baseMaxMs = stats.topSpeedKmh / 3.6;

    // Realistic Karachi surface physics (tire grip, rolling resistance, hydroplaning, bump roughness)
    let tireGrip = 1.0;
    let rollingDrag = 0.075;
    let surfaceRoughness = 0.32;
    if (f.zone.id === 'FARMS_DIRT') {
      tireGrip = 0.84;
      rollingDrag = 0.095;
      surfaceRoughness = 0.78;
    } else if (f.inWater) {
      tireGrip = 0.74;
      rollingDrag = 0.165;
      surfaceRoughness = 0.50;
    } else if (f.zone.id === 'BAZAAR_HIGHWAY') {
      tireGrip = 1.14;
      rollingDrag = 0.060;
      surfaceRoughness = 0.18;
    }

    const absLat = Math.abs(this.lateral);
    const offRoad = absLat > f.roadHalfWidth - 0.55;
    if (offRoad) {
      tireGrip *= 0.76;
      rollingDrag += 0.24;
      surfaceRoughness += 0.90;
    }

    // Slipstream Drafting behind any rival Mazda within 30m ahead in same lane!
    let draftingNow = false;
    if (raceActive && this.speed > 14 && aiRacers.length > 0) {
      const totalL = this.track.totalLength;
      for (const ai of aiRacers) {
        const aheadM = (ai.u - this.u) * totalL;
        if (aheadM > 4.5 && aheadM < 30.0 && Math.abs(ai.lateral - this.lateral) < 2.4) {
          draftingNow = true;
          break;
        }
      }
    }
    this.isDrafting = draftingNow;
    if (draftingNow) {
      this.draftTimer = Math.min(2.0, this.draftTimer + dt);
      this.boostCharge = Math.min(100, this.boostCharge + 9 * dt);
    } else {
      this.draftTimer = Math.max(0, this.draftTimer - dt * 1.6);
    }
    if (this.nearMissBurst > 0) this.nearMissBurst = Math.max(0, this.nearMissBurst - dt);

    if (this.stallTimer > 0) this.stallTimer = Math.max(0, this.stallTimer - dt);
    if (this.damageIFrameTimer > 0) this.damageIFrameTimer = Math.max(0, this.damageIFrameTimer - dt);
    if (this.fireTimer > 0) this.fireTimer = Math.max(0, this.fireTimer - dt);
    if (this.hitShakeTimer > 0) this.hitShakeTimer = Math.max(0, this.hitShakeTimer - dt);
    if (this.camTrauma > 0) this.camTrauma = Math.max(0, this.camTrauma - dt * 1.85);
    if (this.shiftDipTimer > 0) this.shiftDipTimer = Math.max(0, this.shiftDipTimer - dt);
    if (this.flatTireTimer > 0) this.flatTireTimer = Math.max(0, this.flatTireTimer - dt);
    if (this.spinoutTimer > 0) this.spinoutTimer = Math.max(0, this.spinoutTimer - dt);
    if (this.dahiTimer > 0) this.dahiTimer = Math.max(0, this.dahiTimer - dt);
    if (this.smokeBlindTimer > 0) this.smokeBlindTimer = Math.max(0, this.smokeBlindTimer - dt);
    if (this.electricTimer > 0) this.electricTimer = Math.max(0, this.electricTimer - dt);
    if (this.primaryCooldown > 0) this.primaryCooldown = Math.max(0, this.primaryCooldown - dt);
    if (this.slamCooldown > 0) this.slamCooldown = Math.max(0, this.slamCooldown - dt);

    // Keep stability strictly synced with health (NO free auto-heal in Real Health mode!)
    if (!this.healthDamageEnabled) {
      this.health = 100;
      this.fireTimer = 0;
    }
    this.stability = this.health;

    // Real Player Rollover Crash & Roadside Tow Recovery Animation
    if (this.rolloverTimer > 0) {
      this.rolloverTimer = Math.max(0, this.rolloverTimer - dt);
      const elapsed = 2.65 - this.rolloverTimer;
      if (elapsed < 0.50) {
        const p = elapsed / 0.50;
        this.rolloverAngle = this.rolloverDir * 1.18 * Math.sin(p * Math.PI * 0.5);
        this.rolloverHop = Math.sin(p * Math.PI) * 0.95;
      } else if (elapsed < 1.95) {
        this.rolloverAngle = this.rolloverDir * (1.14 + Math.sin(elapsed * 14) * 0.05);
        this.rolloverHop = 0.42;
      } else {
        const ease = 1 - Math.min(1, (elapsed - 1.95) / 0.70);
        this.rolloverAngle = this.rolloverDir * 1.14 * ease;
        this.rolloverHop = 0.42 * ease;
      }
      if (this.rolloverTimer <= 0) {
        this.rolloverAngle = 0;
        this.rolloverHop = 0;
        this.health = 72; // Roadside mechanic recovery!
        this.stability = 72;
        this.fireTimer = 0;
      }
    }

    if (this.overdriveTimer > 0) {
      this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
      this.rage = (this.overdriveTimer / 6.0) * 100;
    } else if (this.rage >= 100) {
      this.overdriveTimer = 6.0;
    }

    const wrecked = this.rolloverTimer > 0;
    const brake = raceActive && !wrecked ? this.input.brake : 0;
    const rawBoost = Boolean(
      raceActive && !this.finished && !wrecked && this.input.boost && this.boostCharge > 4 && brake === 0 && this.stallTimer <= 0
    );
    const throttle =
      raceActive && !this.finished && !wrecked && this.stallTimer <= 0 && brake === 0
        ? this.input.throttle || rawBoost
          ? 1
          : 0
        : 0;
    let steer = raceActive && !this.finished && !wrecked ? this.input.steer : 0;

    // Mechanical damage penalties (damaged steering pull, flat tire wobble, spinout)
    const healthPerfMult = !this.healthDamageEnabled
      ? 1.0
      : this.health < 38
        ? 0.84
        : this.health < 68
          ? 0.93
          : 1.0;

    if (this.healthDamageEnabled && this.health < 38 && this.speed > 10) {
      steer += Math.sin(raceElapsedSec * 7.5) * 0.14; // Damaged front tie-rod pull!
    }
    if (this.flatTireTimer > 0) {
      steer += Math.sin(raceElapsedSec * 14) * 0.45;
      tireGrip *= 0.68;
    }
    if (this.spinoutTimer > 0) {
      steer += Math.sin(raceElapsedSec * 9) * 0.85;
      tireGrip *= 0.42;
    }

    // Diesel Turbo Boost with authentic 0.22s turbocharger spool-up!
    this.isBoosting = rawBoost;
    this.turboSpool = THREE.MathUtils.lerp(this.turboSpool, this.isBoosting ? 1.0 : 0.0, Math.min(1, dt * 4.5));
    if (this.isBoosting) {
      this.boostCharge = Math.max(0, this.boostCharge - 27 * dt);
    } else {
      this.boostCharge = Math.min(100, this.boostCharge + 13 * dt);
    }

    // Dynamic Cargo Mass Factor (4.84T full load feels weightier off the line than a depleted 3.4T truck!)
    const massFactor = 4350 / this.currentMassKg;

    // 6-Speed Diesel Transmission with Shift Hysteresis (upshift 92%, downshift 76% -> zero water-drag chatter!)
    const kmhNow = Math.max(0, this.speed * 3.6);
    if (this.speed < -0.35) {
      this.gear = 'R';
      this.rpm = THREE.MathUtils.clamp(950 + Math.abs(this.speed) * 280, 900, 2650);
    } else {
      let curGear = typeof this.gear === 'number' ? this.gear : 1;
      if (curGear < 6 && kmhNow >= GEAR_MAX_KMH[curGear] * 0.92) {
        curGear++;
        if (throttle > 0) {
          this.shiftDipTimer = 0.13; // Weighty commercial diesel shift pause
          this.pitchVel -= 0.24;
        }
      } else if (curGear > 1 && kmhNow < GEAR_MAX_KMH[curGear - 1] * 0.76) {
        curGear--;
      }
      this.gear = curGear;
      const gMin = curGear === 1 ? 0 : GEAR_MAX_KMH[curGear - 1] * 0.68;
      const gMax = GEAR_MAX_KMH[curGear];
      const gearFrac = THREE.MathUtils.clamp((kmhNow - gMin) / Math.max(12, gMax - gMin), 0, 1);
      const targetRpm = 880 + gearFrac * 2220 + this.turboSpool * 320 + (throttle > 0 ? 160 : 0);
      this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, Math.min(1, dt * 8.5));
    }

    const maxMs =
      baseMaxMs *
      1.04 * // Full 112–116 km/h in G6 naturally, ~140 km/h on Turbo!
      healthPerfMult *
      (1.0 + this.turboSpool * 0.24) *
      (this.isDrafting ? 1.09 : 1.0) *
      (this.nearMissBurst > 0 ? 1.06 : 1.0) *
      (f.inWater ? 0.90 : 1.0) *
      (this.flatTireTimer > 0 ? 0.66 : 1.0);

    // Parabolic RPM-Band Diesel Torque Curve: softer off-idle spool (0.65x), punchy mid-band (1550-2350 RPM), smooth redline taper!
    const rpmNorm = THREE.MathUtils.clamp((this.rpm - 850) / 2250, 0, 1);
    const midBandBell = 1.0 - Math.pow((rpmNorm - 0.52) / 0.55, 2) * 0.42;
    const gearWeight = typeof this.gear === 'number' ? THREE.MathUtils.clamp(0.58 + (GEAR_RATIOS[this.gear] - 0.8) * 0.14, 0.62, 1.04) : 0.85;
    const shiftMult = this.shiftDipTimer > 0 ? 0.48 : 1.0;
    const dieselTorque = THREE.MathUtils.clamp(midBandBell * gearWeight * 1.15, 0.62, 1.24);

    if (throttle > 0) {
      // Weighty 4.84T diesel pull: 0->60 km/h in ~2.0s through G1-G3, sustained surge to 112+ km/h in G6!
      const speedFrac = Math.max(0, this.speed) / Math.max(1, maxMs);
      const topTaper = Math.max(0.32, 1.0 - Math.pow(speedFrac, 2.5) * 0.58);
      const accelForce =
        stats.accel *
        0.78 *
        Math.min(1.16, Math.max(0.88, massFactor)) *
        dieselTorque *
        topTaper *
        shiftMult *
        (1.0 + this.turboSpool * 0.48) *
        (this.isDrafting ? 1.14 : 1.0);
      this.speed += accelForce * dt;
    }

    // Real Heavy Commercial Braking + 0.26s Neutral Detent before engaging Reverse ('R', capped at 24 km/h!)
    if (brake > 0) {
      if (this.speed > 0.35) {
        const brakeDecel = 31.0 * tireGrip * massFactor;
        this.speed = Math.max(0, this.speed - brakeDecel * dt);
        this.reverseHoldTimer = 0.26;
      } else if (this.reverseHoldTimer > 0) {
        this.reverseHoldTimer = Math.max(0, this.reverseHoldTimer - dt);
        this.speed = THREE.MathUtils.lerp(this.speed, 0, Math.min(1, dt * 16));
      } else {
        // Engage Reverse Gear cleanly up to -6.6 m/s (~24 km/h)!
        this.speed = Math.max(-6.6, this.speed - 7.8 * dt);
      }
    } else {
      this.reverseHoldTimer = 0.0;
    }

    // Realistic Engine Braking + Balanced Rolling/Aero Drag
    const engineBrake = throttle === 0 && brake === 0 && Math.abs(this.speed) > 1.0 ? 2.1 : 0;
    const aeroDrag = 0.0018 * this.speed * Math.abs(this.speed);
    this.speed -= (this.speed * rollingDrag + aeroDrag + Math.sign(this.speed) * engineBrake) * dt;
    if (wrecked) this.speed = THREE.MathUtils.lerp(this.speed, 0, Math.min(1, dt * 2.4));

    if (this.speed > maxMs) {
      this.speed = THREE.MathUtils.lerp(this.speed, maxMs, dt * 3.5);
    }
    this.speed = THREE.MathUtils.clamp(this.speed, -6.6, maxMs * 1.15);

    // Dynamic brake-light intensity
    const decelRate = (this.prevSpeed - this.speed) / Math.max(dt, 0.008);
    const brakingForward = brake > 0 && this.speed > 0.35;
    const targetBrake =
      brakingForward ? 1.0 : decelRate > 3.2 && this.speed > 1.0 ? THREE.MathUtils.clamp((decelRate - 2.5) / 8.0, 0.35, 1.0) : 0.0;
    this.brakeIntensity = THREE.MathUtils.lerp(this.brakeIntensity, targetBrake, Math.min(1, dt * 14));

    // Crisp Speed-Sensitive Commercial Steering + Counter-Steer Assist on Dirt/Water!
    const steerRate = Math.abs(steer) > 0.01 ? 9.2 : 12.8;
    this.steerSmooth = THREE.MathUtils.lerp(this.steerSmooth, steer, Math.min(1, dt * steerRate));

    const speedRatio = THREE.MathUtils.clamp(Math.abs(this.speed) / 34.0, 0, 1);
    const speedSteerCurve = THREE.MathUtils.lerp(1.22, 0.74, speedRatio);
    const moveFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 5.5, 0.0, 1.0);
    const isReversing = this.speed < -0.25;
    const dirSign = isReversing ? -1 : 1;

    const targetLatVel = this.steerSmooth * 12.2 * stats.handling * tireGrip * speedSteerCurve * moveFactor * dirSign;
    // Mild counter-steer assist when steering opposite to current slide velocity -> controllable dirt/canal drifts!
    const counterSteering = Math.sign(targetLatVel) !== 0 && Math.sign(targetLatVel) === -Math.sign(this.lateralVel);
    const lateralGripResponse = (5.8 * tireGrip) * (0.88 + 0.12 * massFactor) * (counterSteering ? 1.32 : 1.0);
    this.lateralVel = THREE.MathUtils.lerp(this.lateralVel, targetLatVel, Math.min(1, dt * lateralGripResponse));
    this.lateral += this.lateralVel * dt;

    // Surface-coupled physical tire slip angle on loose Karachi dirt & flooded canal water!
    const physSlip = isReversing
      ? 0
      : Math.atan2(this.lateralVel, Math.max(Math.abs(this.speed), 6.0)) * Math.max(0.15, 1.18 - tireGrip);
    this.slipAngle = THREE.MathUtils.lerp(this.slipAngle, THREE.MathUtils.clamp(physSlip, -0.24, 0.24), Math.min(1, dt * 7));

    // Road-Curb Coulomb Friction, Wall-Scrape Drag & Inelastic Boundary (NEVER feels like a frictionless rail!)
    const curbThreshold = f.roadHalfWidth - 0.35;
    const maxLat = f.roadHalfWidth + 1.35;
    this.curbGrinding = false;
    this.curbSide = 0;
    if (Math.abs(this.lateral) >= curbThreshold && Math.abs(this.speed) > 4.0) {
      const side = Math.sign(this.lateral);
      const pushingOut = side * this.steerSmooth > 0.08 || Math.abs(this.lateral) >= maxLat - 0.15;
      if (pushingOut) {
        this.curbGrinding = true;
        this.curbSide = side;
        // Coulomb wall-scrape drag scrubs ~18-22% speed + adds tactile curb rumble trauma!
        const scrapeDrag = THREE.MathUtils.clamp(Math.abs(this.lateralVel) * 0.45 + 5.2, 4.5, 13.5);
        this.speed = Math.max(0, this.speed - scrapeDrag * dt);
        this.camTrauma = Math.min(0.52, Math.max(this.camTrauma, 0.26));
      }
    }
    if (this.lateral < -maxLat) {
      this.lateral = -maxLat;
      this.lateralVel = Math.max(0, this.lateralVel * -0.18);
      this.speed *= 0.94;
      this.curbGrinding = true;
      this.curbSide = -1;
    } else if (this.lateral > maxLat) {
      this.lateral = maxLat;
      this.lateralVel = Math.min(0, this.lateralVel * -0.18);
      this.speed *= 0.94;
      this.curbGrinding = true;
      this.curbSide = 1;
    }

    // Advance along spline (clamp smoothly at start gate if reversing so truck never jitters!)
    const du = (this.speed * dt) / this.track.totalLength;
    const nextU = this.u + du;
    if (nextU <= 0.008 && this.speed < 0) {
      this.u = 0.008;
      this.speed = 0;
    } else {
      this.u = THREE.MathUtils.clamp(nextU, 0.008, 0.996);
    }

    if (!this.finished && this.u >= 0.985) {
      this.finished = true;
      this.finishTime = raceElapsedSec;
    }

    // Heavy Commercial Spring-Damper Suspension + Anti-Roll Bar Physics:
    const longAccel = dt > 0.001 ? (this.speed - this.prevSpeed) / dt : 0;
    this.prevSpeed = this.speed;

    const cargoLoadRoll = 1.0 + Math.max(0, 24 - this.spilledCans) * 0.012; // Full milk load rolls noticeably more!
    const targetRoll = THREE.MathUtils.clamp(
      (-this.steerSmooth * dirSign * 0.105 * moveFactor - this.lateralVel * 0.0075) * cargoLoadRoll,
      -0.21,
      0.21
    );
    const targetPitch = THREE.MathUtils.clamp(
      longAccel * 0.0046 + (this.isBoosting ? 0.032 : 0) - (brakingForward ? 0.068 : 0),
      -0.13,
      0.10
    );

    // Anti-roll bar stiffness (64) + heavy commercial damping (9.2) — strictly clamped so truck NEVER flips at CHALO!
    this.rollVel = THREE.MathUtils.clamp(
      this.rollVel + ((targetRoll - this.bodyRoll) * 64.0 - this.rollVel * 9.2) * dt,
      -4.2,
      4.2
    );
    this.bodyRoll = THREE.MathUtils.clamp(this.bodyRoll + this.rollVel * dt, -0.24, 0.24);

    this.pitchVel = THREE.MathUtils.clamp(
      this.pitchVel + ((targetPitch - this.bodyPitch) * 58.0 - this.pitchVel * 8.6) * dt,
      -3.0,
      3.0
    );
    this.bodyPitch = THREE.MathUtils.clamp(this.bodyPitch + this.pitchVel * dt, -0.14, 0.12);

    // Reverse heading offset honors dirSign so the rear swings into the turn naturally when backing up!
    this.headingOffset = THREE.MathUtils.lerp(
      this.headingOffset,
      -this.steerSmooth * dirSign * 0.15 * moveFactor - this.slipAngle,
      Math.min(1, dt * 7)
    );

    // Suspension bounce spring + rough dirt washboard vibration + cargo sag
    const cargoSag = -Math.max(0, 24 - this.spilledCans) * 0.0018;
    const bumpNoise =
      (Math.sin(this.u * 950) * 0.6 + Math.sin(this.u * 2300) * 0.4) * surfaceRoughness * 0.45 * moveFactor;
    this.suspensionVel += (-48.0 * (this.suspensionY - cargoSag) - 7.4 * this.suspensionVel + bumpNoise * 14) * dt;
    this.suspensionY += this.suspensionVel * dt;
    this.suspensionY = THREE.MathUtils.clamp(this.suspensionY, -0.18, 0.36);

    if (this.truck.weatherUniforms && this.speed > 3) {
      const wu = this.truck.weatherUniforms;
      if (f.zone.id === 'FARMS_DIRT' || offRoad) {
        wu.uDustLevel.value = Math.min(1.0, wu.uDustLevel.value + dt * 0.065);
      } else if (f.inWater || f.zone.id === 'FLOODED_CANAL') {
        wu.uMudLevel.value = Math.min(1.0, wu.uMudLevel.value + dt * 0.14);
        wu.uDustLevel.value = Math.max(0.25, wu.uDustLevel.value - dt * 0.05);
      }
    }

    if (Math.abs(steer) > 0.8 && this.speed > 18 && Math.random() < dt * 2.5) {
      this.popLids(1.2);
    }

    this.syncVisuals(dt, this.steerSmooth, surfaceRoughness);
  }

  syncVisuals(dt, steer = 0, roughness = 0.3) {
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
    this.truck.root.rotateY(this.headingOffset);

    // Apply spring-damper suspension bounce + cornering body roll + throttle/brake pitch + exact roll ground-clearance lift!
    const dirtVibe = roughness > 0.5 && Math.abs(this.speed) > 4 ? Math.sin(this.rattlePhase * 2.4) * 0.009 : 0;
    const damageTilt = this.healthDamageEnabled && this.health < 25 ? 0.035 : 0;
    const totalRoll = this.bodyRoll + this.rolloverAngle + damageTilt;
    const rollLift = Math.abs(Math.sin(totalRoll)) * 1.18 + (1 - Math.cos(totalRoll)) * 0.28;
    this.truck.bodyPivot.position.y = Math.max(0.0, this.suspensionY + dirtVibe + this.rolloverHop + rollLift);
    this.truck.bodyPivot.rotation.z = totalRoll;
    this.truck.bodyPivot.rotation.x = this.bodyPitch;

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
        const hopAmp = Math.min(0.068, Math.abs(this.speed) * 0.0019 * roughness);
        const hop = Math.max(0, Math.sin(this.rattlePhase * 1.9 + phase)) * hopAmp;
        holder.position.y = holder.userData.baseY + hop;
      }
    }
    if (pivots.fl) pivots.fl.rotation.y = -steer * 0.38;
    if (pivots.fr) pivots.fr.rotation.y = -steer * 0.38;

    this.rattlePhase += dt * (9 + Math.abs(this.speed) * 0.85);
    const amp = Math.min(0.036, Math.abs(this.speed) * 0.0008 * (0.55 + roughness));
    for (let i = 0; i < this.truck.cans.length; i++) {
      const c = this.truck.cans[i];
      c.position.y = c.userData.baseY + Math.abs(Math.sin(this.rattlePhase + i * 0.85)) * amp;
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

  get speedKmh() {
    return Math.round(Math.abs(this.speed) * 3.6);
  }
}
