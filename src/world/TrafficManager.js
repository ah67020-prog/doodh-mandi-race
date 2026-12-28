import * as THREE from 'three';
import { getChassisAOTexture } from '../vfx/ContactAO.js';
import { attachTrafficHeadlights } from '../vfx/TruckLights.js';

const TRAFFIC_SPECS = [
  { type: 'bike',     file: 'bike_70cc.glb',        halfW: 0.52, halfL: 1.05, minSpd: 13, maxSpd: 18, weight: 26, label: '70cc Bike' },
  { type: 'rickshaw', file: 'rickshaw_karachi.glb', halfW: 0.76, halfL: 1.40, minSpd: 10, maxSpd: 15, weight: 24, label: 'Rickshaw' },
  { type: 'ravi',     file: 'suzuki_ravi_milk.glb', halfW: 0.86, halfL: 1.85, minSpd: 13, maxSpd: 18, weight: 24, label: 'Suzuki Ravi Milk' },
  { type: 'mehran',   file: 'car_mehran.glb',       halfW: 0.85, halfL: 1.75, minSpd: 14, maxSpd: 20, weight: 16, label: 'Suzuki Mehran' },
  { type: 'w11',      file: 'bus_w11.glb',          halfW: 1.22, halfL: 3.60, minSpd: 11, maxSpd: 15, weight: 10, label: 'W-11 Bus' },
  { type: 'bedford',  file: 'truck_bedford.glb',    halfW: 1.26, halfL: 3.85, minSpd: 9,  maxSpd: 13, weight: 8,  label: 'Bedford Truck' },
];

/**
 * Manages a pooled set of oncoming and same-lane authentic Karachi road traffic:
 * 70cc bikes, green/yellow auto-rickshaws, Suzuki Mehrans, W-11 buses, and Bedford trucks.
 * Supports collision knockback, near-miss detection, and Phase 5.5 horn-swerve sabotage.
 */
export class TrafficManager {
  constructor(engine, track, poolSize = 36) {
    this.engine = engine;
    this.track = track;
    this.poolSize = poolSize;
    this.group = new THREE.Group();
    this.group.name = 'KarachiTrafficGroup';
    this.templates = new Map();
    this.activeSpecs = [...TRAFFIC_SPECS];
    this.vehicles = [];
    this.hitCooldown = 0;
  }

  async init(sketchfab = null) {
    const loaded = await Promise.all(
      TRAFFIC_SPECS.map((s) => this.engine.loadGLB(`/assets/models/traffic/${s.file}`))
    );
    TRAFFIC_SPECS.forEach((s, idx) => {
      this.templates.set(s.type, loaded[idx].scene);
    });

    // Register EVERY normalized Sketchfab traffic asset (Pakistani Bus, Pakistani Trucks, CNG/Traditional Rickshaws, Toyota Hiluxes, Cars!)
    this.activeSpecs = [...TRAFFIC_SPECS];
    if (sketchfab) {
      const catGroups = [
        ...(sketchfab.byCategory.TRAFFIC_RICKSHAW || []),
        ...(sketchfab.byCategory.TRAFFIC_CAR || []),
        ...(sketchfab.byCategory.TRAFFIC_HEAVY || []),
      ];
      for (const item of catGroups) {
        const key = `sf_${item.file}`;
        const isHeavy = item.category === 'TRAFFIC_HEAVY';
        const isRick = item.category === 'TRAFFIC_RICKSHAW';
        const niceLabel = item.file
          .replace(/\.glb$/i, '')
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());

        this.templates.set(key, item.scene);
        this.activeSpecs.push({
          type: isHeavy ? 'bedford' : isRick ? 'rickshaw' : 'mehran',
          templateKey: key,
          isSketchfab: true,
          halfW: Math.max(0.65, Math.min(1.45, item.halfW || 0.95)),
          halfL: Math.max(1.2, Math.min(4.4, item.halfL || 2.1)),
          minSpd: isHeavy ? 10 : isRick ? 11 : 14,
          maxSpd: isHeavy ? 15 : isRick ? 16 : 21,
          weight: isHeavy ? 18 : 22,
          label: niceLabel,
        });
      }
    }

    this.spawnInitialPool();
  }

  pickWeightedSpec(zoneId) {
    // Rural farms favor bikes/rickshaws/Pakistani trucks/Hiluxes; Karachi Bazaar spawns dense mixed traffic
    let total = 0;
    const weights = this.activeSpecs.map((s) => {
      let w = s.weight;
      if (s.isSketchfab) w *= 1.65; // Prioritize high-detail Sketchfab Karachi vehicles!
      if (zoneId === 'FARMS_DIRT' && s.type === 'w11') w *= 0.5;
      total += w;
      return w;
    });
    let r = Math.random() * total;
    for (let i = 0; i < this.activeSpecs.length; i++) {
      r -= weights[i];
      if (r <= 0) return this.activeSpecs[i];
    }
    return this.activeSpecs[0];
  }

  spawnInitialPool() {
    this.vehicles = [];
    while (this.group.children.length) this.group.remove(this.group.children[0]);

    // Guarantee EVERY Sketchfab traffic vehicle is spawned at least once in the early-to-mid track!
    const sfSpecs = this.activeSpecs.filter((s) => s.isSketchfab);

    for (let i = 0; i < this.poolSize; i++) {
      // Spread early showcase traffic between u=0.04..0.24 so every Sketchfab vehicle appears right away!
      const u = i < sfSpecs.length
        ? 0.042 + i * 0.017
        : 0.055 + ((i - sfSpecs.length) / Math.max(1, this.poolSize - sfSpecs.length)) * 0.90;
      const zone = this.track.getZoneAt(u);
      const spec = i < sfSpecs.length ? sfSpecs[i] : this.pickWeightedSpec(zone.id);
      const tpl = this.templates.get(spec.templateKey || spec.type);
      const mesh = tpl.clone(true);
      mesh.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      // Upgrade 5/12: Grounded radial baked-AO shadow tightly underneath every Karachi traffic vehicle!
      const aoGeo = new THREE.PlaneGeometry(spec.halfW * 2.65, spec.halfL * 2.35);
      aoGeo.rotateX(-Math.PI / 2);
      const aoMat = new THREE.MeshBasicMaterial({
        map: getChassisAOTexture(),
        transparent: true,
        opacity: spec.type === 'bike' ? 0.72 : 0.84,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const aoQuad = new THREE.Mesh(aoGeo, aoMat);
      aoQuad.position.y = 0.045;
      mesh.add(aoQuad);

      // Upgrade 10/12: Volumetric headlight beam cones on every Karachi traffic vehicle!
      const headlightGroup = attachTrafficHeadlights(mesh, spec);

      // Upgrade 11/12: Living Karachi traffic details (bike spoked wheels + curve lean,
      // rickshaw yellow canvas top + taillights, W-11/Bedford colorful trim + brake lights)
      const detailRig = this.attachKarachiTrafficDetails(mesh, spec);

      this.group.add(mesh);

      // Left half of road (-lateral) = oncoming (-1), Right half (+lateral) = same-direction (+1)
      const dir = i % 2 === 0 ? 1 : -1;
      const laneMag = spec.type === 'bike' ? 1.8 + Math.random() * 3.8 : 2.3 + Math.random() * 2.8;
      const lateral = dir * laneMag;
      const speed = spec.minSpd + Math.random() * (spec.maxSpd - spec.minSpd);

      const v = {
        mesh,
        headlightGroup,
        detailRig,
        spec,
        u,
        dir, // +1 same direction, -1 oncoming
        lateral,
        targetLane: lateral,
        speed,
        swerveTimer: 0,
        spinOffset: 0,
        leanAngle: 0,
        nearMissed: false,
        hitCooldown: 0,
      };
      this.vehicles.push(v);
      v.mesh.visible = v.u < 0.09;
      this.syncMesh(v);
    }
  }

  /** Adds authentic Karachi traffic visual polish with shared lightweight materials. */
  attachKarachiTrafficDetails(mesh, spec) {
    if (!this._sharedDetails) {
      const flareCanvas = document.createElement('canvas');
      flareCanvas.width = 64;
      flareCanvas.height = 64;
      const ctx = flareCanvas.getContext('2d');
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,250,220,1)');
      g.addColorStop(0.45, 'rgba(255,220,140,0.45)');
      g.addColorStop(1, 'rgba(255,200,100,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);

      this._sharedDetails = {
        flareMat: new THREE.SpriteMaterial({
          map: new THREE.CanvasTexture(flareCanvas),
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
        tailMat: new THREE.MeshStandardMaterial({
          color: 0xcc1111,
          emissive: 0xff2211,
          emissiveIntensity: 1.8,
          roughness: 0.25,
        }),
        tailGeo: new THREE.BoxGeometry(0.18, 0.11, 0.06),
        spokeTireGeo: new THREE.TorusGeometry(0.28, 0.055, 6, 12),
        spokeTireMat: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.88 }),
        spokeRimGeo: new THREE.CylinderGeometry(0.24, 0.24, 0.03, 8),
        spokeRimMat: new THREE.MeshStandardMaterial({ color: 0xdce3eb, roughness: 0.24, metalness: 0.88, wireframe: true }),
        canvasTopMat: new THREE.MeshStandardMaterial({ color: 0xdcb448, roughness: 0.94, metalness: 0.0 }),
        trimMats: [
          new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.45, metalness: 0.2 }),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.40, metalness: 0.3 }),
          new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.2 }),
        ],
      };
      this._sharedDetails.spokeTireGeo.rotateY(Math.PI / 2);
      this._sharedDetails.spokeRimGeo.rotateZ(Math.PI / 2);
    }

    const sd = this._sharedDetails;
    const wheels = [];

    if (spec.isSketchfab) {
      // Preserve authentic Sketchfab geometry & textures — only add crisp glowing rear brake/tail lights!
      for (const sx of [-spec.halfW * 0.66, spec.halfW * 0.66]) {
        const tl = new THREE.Mesh(sd.tailGeo, sd.tailMat);
        tl.position.set(sx, 0.72, spec.halfL * 0.94);
        mesh.add(tl);
      }
      return { wheels };
    }

    if (spec.type === 'bike') {
      // 70cc Motorbike: spinning spoked wheels, warm headlight glow & red taillight
      for (const zPos of [-0.68, 0.68]) {
        const wGrp = new THREE.Group();
        wGrp.position.set(0, 0.31, zPos);
        wGrp.add(new THREE.Mesh(sd.spokeTireGeo, sd.spokeTireMat));
        wGrp.add(new THREE.Mesh(sd.spokeRimGeo, sd.spokeRimMat));
        mesh.add(wGrp);
        wheels.push(wGrp);
      }
      const hl = new THREE.Sprite(sd.flareMat);
      hl.position.set(0, 0.88, -0.98);
      hl.scale.set(0.65, 0.65, 1);
      mesh.add(hl);

      const tl = new THREE.Mesh(sd.tailGeo, sd.tailMat);
      tl.position.set(0, 0.72, 0.98);
      mesh.add(tl);
    } else if (spec.type === 'rickshaw') {
      // Green Karachi Auto-Rickshaw: dusty yellow canvas roof top + twin glowing red rear taillights
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.14, 2.05), sd.canvasTopMat);
      top.position.set(0, 1.72, 0.10);
      top.castShadow = true;
      mesh.add(top);

      const hl = new THREE.Sprite(sd.flareMat);
      hl.position.set(0, 0.78, -1.32);
      hl.scale.set(0.75, 0.75, 1);
      mesh.add(hl);

      for (const sx of [-0.54, 0.54]) {
        const tl = new THREE.Mesh(sd.tailGeo, sd.tailMat);
        tl.position.set(sx, 0.64, 1.32);
        mesh.add(tl);
      }
    } else if (spec.type === 'w11' || spec.type === 'bedford') {
      // Karachi W-11 Mini-Bus & Bedford Truck: colorful truck-art side trim strips + bright rear brake lights!
      const stripLen = spec.halfL * 1.75;
      const stripGeo = new THREE.BoxGeometry(0.05, 0.18, stripLen);
      for (const side of [-1, 1]) {
        for (let b = 0; b < 3; b++) {
          const strip = new THREE.Mesh(stripGeo, sd.trimMats[b]);
          strip.position.set(side * (spec.halfW + 0.01), 1.15 + b * 0.22, 0.1);
          mesh.add(strip);
        }
      }
      for (const sx of [-spec.halfW * 0.72, spec.halfW * 0.72]) {
        const tl = new THREE.Mesh(sd.tailGeo, sd.tailMat);
        tl.scale.set(1.6, 1.4, 1);
        tl.position.set(sx, 0.85, spec.halfL * 0.98);
        mesh.add(tl);
      }
    } else {
      // Mehran & Suzuki Ravi: warm headlight flares & rear taillights
      for (const sx of [-spec.halfW * 0.68, spec.halfW * 0.68]) {
        const tl = new THREE.Mesh(sd.tailGeo, sd.tailMat);
        tl.position.set(sx, 0.65, spec.halfL * 0.96);
        mesh.add(tl);
      }
    }

    return { wheels };
  }

  reset() {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      v.u = 0.06 + (i / this.vehicles.length) * 0.90;
      v.dir = i % 2 === 0 ? 1 : -1;
      const laneMag = v.spec.type === 'bike' ? 1.8 + Math.random() * 3.8 : 2.3 + Math.random() * 2.8;
      v.lateral = v.dir * laneMag;
      v.targetLane = v.lateral;
      v.spinOffset = 0;
      v.nearMissed = false;
      v.hitCooldown = 0;
      v.mesh.visible = v.u < 0.09;
      this.syncMesh(v);
    }
  }

  /** Hook for Phase 5.5 Air-Horn Shockwave: forces nearby bikes/rickshaws toward a rival's lane! */
  triggerHornSwerve(playerU, rivalLane) {
    let swerved = 0;
    for (const v of this.vehicles) {
      const distM = Math.abs(v.u - playerU) * this.track.totalLength;
      if (distM < 45 && (v.spec.type === 'bike' || v.spec.type === 'rickshaw')) {
        v.targetLane = THREE.MathUtils.clamp(rivalLane, -5.6, 5.6);
        v.swerveTimer = 2.6;
        swerved++;
      }
    }
    return swerved;
  }

  syncMesh(v) {
    const f = this.track.getFrameAt(v.u);
    const pos = f.pos.clone().addScaledVector(f.right, v.lateral);
    v.mesh.position.set(pos.x, pos.y + 0.04, pos.z);

    const lookDir = f.tangent.clone().multiplyScalar(v.dir);
    const target = pos.clone().add(lookDir);
    const m = new THREE.Matrix4().lookAt(pos, target, f.normal);
    v.mesh.quaternion.setFromRotationMatrix(m);
    if (Math.abs(v.spinOffset) > 0.005) {
      v.mesh.rotateY(v.spinOffset);
    }
    // Natural curve lean for 70cc motorbikes banking into Karachi bends & swerves!
    if (v.spec.type === 'bike' && Math.abs(v.leanAngle || 0) > 0.005) {
      v.mesh.rotateZ(v.leanAngle);
    }
  }

  /**
   * Advances traffic along the Karachi spline, recycles distant vehicles ahead of the player,
   * and returns collision & near-miss events for player & AI racers.
   */
  update(dt, player, aiRacers) {
    const events = {
      playerHit: null,
      nearMiss: null,
    };

    if (this.hitCooldown > 0) this.hitCooldown = Math.max(0, this.hitCooldown - dt);

    const totalL = this.track.totalLength;
    const roadLimit = this.track.roadHalfWidth - 1.1;

    for (const v of this.vehicles) {
      if (v.hitCooldown > 0) v.hitCooldown = Math.max(0, v.hitCooldown - dt);

      // Advance along spline
      v.u += (v.dir * v.speed * dt) / totalL;

      // Recycle smoothly ahead of player so Karachi roads stay dense everywhere
      const relMeters = (v.u - player.u) * totalL;
      if (relMeters < -90 || v.u < 0.02 || v.u > 0.97) {
        const spawnAheadM = 135 + Math.random() * 240;
        const nextU = player.u + spawnAheadM / totalL;
        if (nextU < 0.965) {
          v.u = nextU;
          v.nearMissed = false;
          v.spinOffset = 0;
          v.lateral = v.dir * (1.9 + Math.random() * 3.4);
          v.targetLane = v.lateral;
        } else {
          v.u = 0.05 + Math.random() * 0.25;
        }
      }

      // Handle swerve recovery / spinning wobble after bump
      const prevLat = v.lateral;
      if (v.swerveTimer > 0) {
        v.swerveTimer -= dt;
        v.lateral = THREE.MathUtils.lerp(v.lateral, v.targetLane, Math.min(1, dt * 3.8));
      } else {
        v.lateral = THREE.MathUtils.clamp(v.lateral, -roadLimit, roadLimit);
      }
      v.spinOffset = THREE.MathUtils.lerp(v.spinOffset, 0, Math.min(1, dt * 3.2));

      // Bike curve lean + spinning spoked wheels!
      if (v.spec.type === 'bike') {
        const fPrev = this.track.getFrameAt(Math.max(0, v.u - 0.006));
        const fNext = this.track.getFrameAt(Math.min(1, v.u + 0.006));
        const curveTurn = (fNext.tangent.x * fPrev.tangent.z - fNext.tangent.z * fPrev.tangent.x) * v.dir;
        const latRate = (v.lateral - prevLat) / Math.max(dt, 0.01);
        const targetLean = THREE.MathUtils.clamp(curveTurn * 4.2 - latRate * 0.06, -0.34, 0.34);
        v.leanAngle = THREE.MathUtils.lerp(v.leanAngle || 0, targetLean, Math.min(1, dt * 7));
        if (v.detailRig?.wheels) {
          const spin = -(v.speed * dt) / 0.28;
          for (const w of v.detailRig.wheels) w.rotation.x += spin;
        }
      }

      // Cull distant traffic hidden inside golden haze to keep draw calls <100 at 60 FPS!
      v.mesh.visible = Math.abs(v.u - player.u) * totalL < 175;
      if (v.mesh.visible) {
        this.syncMesh(v);
      }

      // --- Player Collision & Near-Miss Check ---
      const pLongDist = Math.abs(player.u - v.u) * totalL;
      const pLatDist = player.lateral - v.lateral;
      const pAbsLat = Math.abs(pLatDist);

      const hitLong = 2.65 + v.spec.halfL;
      const hitLat = 1.08 + v.spec.halfW;

      if (pLongDist < hitLong && pAbsLat < hitLat && v.hitCooldown <= 0) {
        v.hitCooldown = 0.9;
        const pushSign = pLatDist >= 0 ? 1 : -1;
        const isHeavy = v.spec.type === 'w11' || v.spec.type === 'bedford';
        const speedKeep = isHeavy ? 0.45 : v.spec.type === 'mehran' ? 0.62 : 0.78;
        const jolt = isHeavy ? 3.8 : 2.3;

        player.applyImpulse(pushSign * (isHeavy ? 6.5 : 4.2), speedKeep, jolt);
        // Knock traffic vehicle aside!
        v.lateral = THREE.MathUtils.clamp(v.lateral - pushSign * (isHeavy ? 1.1 : 2.6), -roadLimit, roadLimit);
        v.spinOffset = -pushSign * (isHeavy ? 0.22 : 0.75);
        v.nearMissed = true;

        if (this.hitCooldown <= 0) {
          this.hitCooldown = 0.6;
          events.playerHit = { label: v.spec.label, heavy: isHeavy };
        }
      } else if (
        !v.nearMissed &&
        pLongDist < hitLong + 1.5 &&
        pAbsLat >= hitLat &&
        pAbsLat < hitLat + 1.65 &&
        player.speed > 15
      ) {
        v.nearMissed = true;
        player.boostCharge = Math.min(100, player.boostCharge + 14);
        events.nearMiss = { label: v.spec.label };
      }

      // --- AI Racer Traffic Collision Check ---
      for (const ai of aiRacers) {
        const aLong = Math.abs(ai.u - v.u) * totalL;
        const aLat = ai.lateral - v.lateral;
        if (aLong < hitLong && Math.abs(aLat) < hitLat && v.hitCooldown <= 0) {
          const push = aLat >= 0 ? 1 : -1;
          const isHeavy = v.spec.type === 'w11' || v.spec.type === 'bedford';
          ai.applyImpulse(push * 4.5, isHeavy ? 0.52 : 0.76, isHeavy ? 1.4 : 0.7);
          v.lateral = THREE.MathUtils.clamp(v.lateral - push * 1.8, -roadLimit, roadLimit);
          v.hitCooldown = 0.7;
        }
      }
    }

    return events;
  }
}
