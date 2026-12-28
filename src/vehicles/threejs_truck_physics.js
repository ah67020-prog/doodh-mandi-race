/**
 * Pakistani Mazda T3500 Milk Truck — Three.js Baked & Real-Time Physics Controller
 * Works with BOTH:
 *   - F:\3D WORK\gujjar_milk_truck\gujjar_milk_truck_THREEJS_BAKED.glb
 *   - F:\3D WORK\arif_langriyal_truck\arif_langriyal_THREEJS_BAKED.glb
 *   - F:\3D WORK\gujjar_milk_truck\gujjar_milk_truck_AAA_final.glb
 *   - F:\3D WORK\arif_langriyal_truck\arif_langriyal_truck.glb
 */
import * as THREE from 'three';

const FPS = 24;

/**
 * MODE 1: Play the real Blender Bullet Rigid-Body Baked Physics Clips
 * Slices the unified 220-frame baked scene clip into triggerable game events:
 *   - overtakeSwerve   (frames   1..45 : High-speed left/right body roll + spinning wheels)
 *   - rearCanSpill     (frames  46..115: Speed bump -> tailgate pops -> rear 6 cans & caps bounce on road)
 *   - sideRollover     (frames 116..220: Tire-pivoted 90° rollover -> remaining 18 cans & caps pour out)
 *   - fullSequence     (frames   1..220: Full demo sequence)
 */
export function createBakedTruckAnimator(gltf) {
  const root = gltf.scene;
  const mixer = new THREE.AnimationMixer(root);
  const masterClip = gltf.animations[0];
  if (!masterClip) {
    throw new Error('GLB contains no animations. Load *_THREEJS_BAKED.glb.');
  }

  const clips = {
    overtakeSwerve: THREE.AnimationUtils.subclip(masterClip, 'OvertakeSwerve', 1, 45, FPS),
    rearCanSpill: THREE.AnimationUtils.subclip(masterClip, 'HighSpeedRearCanSpill', 46, 115, FPS),
    sideRollover: THREE.AnimationUtils.subclip(masterClip, 'SideRolloverCrash', 116, 220, FPS),
    fullSequence: masterClip,
  };

  const actions = {};
  for (const [key, clip] of Object.entries(clips)) {
    const act = mixer.clipAction(clip);
    act.clampWhenFinished = true;
    act.loop = key === 'overtakeSwerve' ? THREE.LoopRepeat : THREE.LoopOnce;
    actions[key] = act;
  }

  let currentAction = null;
  function play(name, fadeSeconds = 0.15) {
    const next = actions[name];
    if (!next) return null;
    next.reset();
    next.play();
    if (currentAction && currentAction !== next) {
      currentAction.crossFadeTo(next, fadeSeconds, false);
    }
    currentAction = next;
    return next;
  }

  return {
    mixer,
    clips,
    actions,
    playOvertakeSwerve: () => play('overtakeSwerve'),
    playHighSpeedRearCanSpill: () => play('rearCanSpill'),
    playSideRolloverCrash: () => play('sideRollover'),
    playFullSequence: () => play('fullSequence', 0),
    stopAll: () => mixer.stopAllAction(),
    update: (dt) => mixer.update(dt),
  };
}

/**
 * MODE 2: Dynamic Real-Time Gameplay Truck Physics (for live driving anywhere in the world!)
 * Automatically discovers Truck_Body_Pivot, wheels, tailgate, and all 24 MilkCan bodies + lids,
 * simulating spring-damper overtake roll, high-speed rear can/cap ejection, and 90° rollover anywhere!
 */
export class RealTimeMilkTruckPhysics {
  constructor(truckRoot, worldScene, options = {}) {
    this.truck = truckRoot;
    this.worldScene = worldScene;
    this.groundY = options.groundY ?? 0.0;
    this.gravity = options.gravity ?? -9.81;

    this.bodyPivot = truckRoot.getObjectByName('Truck_Body_Pivot');
    this.frontWheel = truckRoot.getObjectByName('Wheel_Front_Spin');
    this.rearWheel = truckRoot.getObjectByName('Wheel_Rear_Spin');
    this.tailgateHinge = truckRoot.getObjectByName('Tailgate_Hinge_Pivot');

    // Suspension spring-damper state
    this.rollAngle = 0;
    this.rollVel = 0;
    this.pitchAngle = 0;
    this.pitchVel = 0;
    this.bounceY = 0;
    this.bounceVel = 0;

    // Rollover state
    this.isRollingOver = false;
    this.rolloverDir = 1; // +1 = right, -1 = left
    this.rolloverAngle = 0;
    this.rolloverVel = 0;

    // Discover all 24 milk cans + detachable caps
    this.cans = [];
    this.activeProjectiles = [];
    for (let i = 1; i <= 24; i++) {
      const tag = String(i).padStart(2, '0');
      const side = i <= 12 ? 'Front' : 'Rear';
      const body = truckRoot.getObjectByName(`MilkCan_${tag}_${side}_Body`);
      const lid = truckRoot.getObjectByName(`MilkCan_${tag}_${side}_Lid`);
      if (body) {
        this.cans.push({ id: i, isRear: i >= 19, body, lid, detached: false });
      }
    }
  }

  /**
   * Call every frame while driving:
   * @param {number} dt      Delta time in seconds
   * @param {number} speed   Forward speed in m/s (e.g. 0..30)
   * @param {number} steer   Steering input (-1 = right, +1 = left)
   * @param {number} accel   Longitudinal acceleration in m/s^2
   */
  update(dt, speed = 0, steer = 0, accel = 0) {
    const clampedDt = Math.min(dt, 0.05);

    // 1. Spin front & rear wheels proportionally to forward speed (wheel radius ~0.38m)
    const wheelOmega = (speed / 0.38) * clampedDt;
    if (this.frontWheel) this.frontWheel.rotation.x -= wheelOmega;
    if (this.rearWheel) this.rearWheel.rotation.x -= wheelOmega;

    // 2. Spring-damper suspension body roll & pitch on overtakes / braking
    if (this.bodyPivot && !this.isRollingOver) {
      const lateralG = steer * (speed * speed) * 0.0022;
      const targetRoll = THREE.MathUtils.clamp(lateralG, -0.22, 0.22); // up to ~12.5 deg lean
      const targetPitch = THREE.MathUtils.clamp(-accel * 0.012, -0.14, 0.14);

      const stiffness = 65.0;
      const damping = 9.5;
      this.rollVel += ((targetRoll - this.rollAngle) * stiffness - this.rollVel * damping) * clampedDt;
      this.rollAngle += this.rollVel * clampedDt;

      this.pitchVel += ((targetPitch - this.pitchAngle) * stiffness - this.pitchVel * damping) * clampedDt;
      this.pitchAngle += this.pitchVel * clampedDt;

      this.bounceVel += (-this.bounceY * 95.0 - this.bounceVel * 11.0) * clampedDt;
      this.bounceY += this.bounceVel * clampedDt;

      // glTF Y-up space: Z is longitudinal axis, X is pitch axis
      this.bodyPivot.rotation.z = this.rollAngle;
      this.bodyPivot.rotation.x = this.pitchAngle;
      this.bodyPivot.position.y = 0.557 + this.bounceY;

      // Auto-trigger rollover if lateral G exceeds limit at extreme overtake speed!
      if (Math.abs(lateralG) > 0.38 && !this.isRollingOver) {
        this.triggerRollover(Math.sign(lateralG));
      }
    }

    // 3. Update 90-degree truck side rollover
    if (this.isRollingOver) {
      const maxRoll = (Math.PI / 2) * 0.97;
      this.rolloverVel += 3.8 * clampedDt;
      this.rolloverAngle += this.rolloverVel * clampedDt;

      if (this.rolloverAngle >= maxRoll) {
        this.rolloverAngle = maxRoll;
        if (Math.abs(this.rolloverVel) > 0.4) {
          this.rolloverVel = -this.rolloverVel * 0.22; // Heavy metal road bounce
        } else {
          this.rolloverVel = 0;
        }
      }
      this.truck.rotation.z = this.rolloverDir * this.rolloverAngle;
      this.truck.position.y = this.groundY + Math.sin(this.rolloverAngle) * 0.95;

      // Pour remaining cans + lids out once tilted past 52 degrees
      if (this.rolloverAngle > 0.9) {
        this._ejectRemainingCans(speed);
      }
    }

    // 4. Simulate all ejected milk cans & popped caps bouncing/rolling on the road!
    this._updateProjectiles(clampedDt);
  }

  /** Trigger a high-speed bump / collision that throws rear milk cans & caps out the back! */
  triggerHighSpeedRearSpill(truckSpeed = 22) {
    this.bounceVel += 1.6;
    this.pitchVel += 1.4;
    if (this.tailgateHinge) {
      this.tailgateHinge.rotation.x = -1.2; // Swing rear gate open
    }
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.truck.quaternion);
    const backward = forward.clone().negate();

    for (const can of this.cans) {
      if (can.isRear && !can.detached) {
        this._detachCanAndCap(can, backward, truckSpeed * 0.32, 2.8);
      }
    }
  }

  /** Trigger a full 90-degree truck rollover onto left (-1) or right (+1) side! */
  triggerRollover(direction = 1) {
    if (this.isRollingOver) return;
    this.isRollingOver = true;
    this.rolloverDir = direction >= 0 ? 1 : -1;
    this.rolloverVel = 1.35;
  }

  _ejectRemainingCans(truckSpeed = 16) {
    const sideVec = new THREE.Vector3(this.rolloverDir, 0.3, 0).applyQuaternion(this.truck.quaternion).normalize();
    for (const can of this.cans) {
      if (!can.detached) {
        this._detachCanAndCap(can, sideVec, 3.5 + Math.random() * 2.5 + truckSpeed * 0.15, 1.8);
      }
    }
  }

  _detachCanAndCap(can, ejectDir, speedMag, upwardBoost) {
    can.detached = true;
    this.worldScene.attach(can.body);

    const canVel = ejectDir.clone().multiplyScalar(speedMag + (Math.random() - 0.5) * 1.6);
    canVel.y += upwardBoost + Math.random() * 1.1;
    canVel.x += (Math.random() - 0.5) * 2.0;
    canVel.z += (Math.random() - 0.5) * 2.0;

    this.activeProjectiles.push({
      mesh: can.body,
      vel: canVel,
      angVel: new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 7),
      radius: 0.23,
      restitution: 0.32,
      friction: 0.86,
      popLidOnFirstBounce: can.lid || null,
    });
  }

  _popLidOff(lidMesh, parentVel) {
    this.worldScene.attach(lidMesh);
    const lidVel = parentVel.clone().multiplyScalar(1.15);
    lidVel.y = Math.abs(parentVel.y) * 0.65 + 2.4 + Math.random() * 1.5;
    lidVel.x += (Math.random() - 0.5) * 3.8;
    lidVel.z += (Math.random() - 0.5) * 3.8;

    this.activeProjectiles.push({
      mesh: lidMesh,
      vel: lidVel,
      angVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 14),
      radius: 0.08,
      restitution: 0.54, // Lighter steel cap clatters & bounces higher!
      friction: 0.90,
      popLidOnFirstBounce: null,
    });
  }

  _updateProjectiles(dt) {
    for (const p of this.activeProjectiles) {
      p.vel.y += this.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;

      const floorY = this.groundY + p.radius;
      if (p.mesh.position.y <= floorY) {
        p.mesh.position.y = floorY;

        // First hard asphalt impact pops the milk can cap off separately!
        if (p.popLidOnFirstBounce) {
          this._popLidOff(p.popLidOnFirstBounce, p.vel);
          p.popLidOnFirstBounce = null;
        }

        if (Math.abs(p.vel.y) > 0.45) {
          p.vel.y = -p.vel.y * p.restitution;
          p.angVel.multiplyScalar(0.82);
        } else {
          p.vel.y = 0;
        }
        p.vel.x *= Math.pow(p.friction, dt * 10);
        p.vel.z *= Math.pow(p.friction, dt * 10);
        p.angVel.multiplyScalar(Math.pow(0.82, dt * 10));
      }
    }
  }
}
