import * as THREE from 'three';
import { getChassisAOTexture } from '../vfx/ContactAO.js';
import { attachTrafficHeadlights } from '../vfx/TruckLights.js';

const CORE_TRAFFIC_ASSETS = [
  {
    key: 'w11_bus',
    type: 'w11',
    url: '/assets/models/sketchfab/karachi_w11_bus.glb',
    scale: [0.52, 0.52, 0.52],
    rotY: Math.PI, // Blender -Y exports to +Z in glTF -> rotate Math.PI to face -Z forward!
    minSpd: 10,
    maxSpd: 15,
    weight: 16,
    label: 'Karachi W-11 Bus',
  },
  {
    key: 'cng_rickshaw',
    type: 'rickshaw',
    url: '/assets/models/sketchfab/karachi_cng_rickshaw.glb',
    scale: [1.0, 1.0, 1.0],
    rotY: Math.PI,
    minSpd: 11,
    maxSpd: 16,
    weight: 28,
    label: 'CNG Auto-Rickshaw',
  },
  {
    key: 'hilux_vigo',
    type: 'mehran',
    url: '/assets/models/sketchfab/karachi_hilux_vigo.glb',
    scale: [1.0, 1.0, 1.0],
    rotY: Math.PI,
    minSpd: 15,
    maxSpd: 22,
    weight: 24,
    label: 'Toyota Hilux Vigo',
  },
  {
    key: 'bedford_truck',
    type: 'bedford',
    url: '/assets/models/sketchfab/karachi_bedford_truck.glb',
    scale: [1.45, 1.0, 1.05],
    rotY: 0, // Already faces -Z forward in glTF!
    minSpd: 9,
    maxSpd: 14,
    weight: 16,
    label: 'Pakistani Jingle Truck',
  },
  {
    key: 'ravi_milk',
    type: 'ravi',
    url: '/assets/models/traffic/suzuki_ravi_milk.glb',
    scale: [1.0, 1.0, 1.0],
    rotY: 0,
    minSpd: 12,
    maxSpd: 18,
    weight: 22,
    label: 'Suzuki Ravi Milk',
  },
  {
    key: 'bike_70cc',
    type: 'bike',
    url: '/assets/models/traffic/bike_70cc.glb',
    scale: [1.35, 1.35, 1.35],
    rotY: 0,
    minSpd: 14,
    maxSpd: 20,
    weight: 24,
    label: '70cc Bike',
  },
];

const MOBILE_LITE_TRAFFIC_ASSETS = [
  { key: 'w11_bus',       type: 'w11',      url: '/assets/models/traffic/bus_w11.glb',          scale: [1.0, 1.0, 1.0],   rotY: 0, minSpd: 10, maxSpd: 15, weight: 16, label: 'Karachi W-11 Bus' },
  { key: 'cng_rickshaw',  type: 'rickshaw', url: '/assets/models/traffic/rickshaw_karachi.glb', scale: [1.0, 1.0, 1.0],   rotY: 0, minSpd: 11, maxSpd: 16, weight: 28, label: 'CNG Auto-Rickshaw' },
  { key: 'car_mehran',    type: 'mehran',   url: '/assets/models/traffic/car_mehran.glb',       scale: [1.0, 1.0, 1.0],   rotY: 0, minSpd: 15, maxSpd: 22, weight: 26, label: 'Karachi Hatchback' },
  { key: 'bedford_truck', type: 'bedford',  url: '/assets/models/traffic/truck_bedford.glb',    scale: [1.0, 1.0, 1.0],   rotY: 0, minSpd: 9,  maxSpd: 14, weight: 16, label: 'Pakistani Jingle Truck' },
  { key: 'ravi_milk',     type: 'ravi',     url: '/assets/models/traffic/suzuki_ravi_milk.glb', scale: [1.0, 1.0, 1.0],   rotY: 0, minSpd: 12, maxSpd: 18, weight: 22, label: 'Suzuki Ravi Milk' },
  { key: 'bike_70cc',     type: 'bike',     url: '/assets/models/traffic/bike_70cc.glb',        scale: [1.35, 1.35, 1.35], rotY: 0, minSpd: 14, maxSpd: 20, weight: 24, label: '70cc Bike' },
];

/**
 * Extracts individual civilian vehicles (sedans, vans, service pickups) from `karachi_traffic_pack.glb`
 * by spatial clustering, centering each extracted car cleanly at (0, 0, 0) with tires flush on Y = 0
 * while keeping 100% of embedded glTF textures & materials untouched!
 */
function extractPackVehicles(packScene) {
  packScene.updateMatrixWorld(true);
  const meshInfos = [];
  packScene.traverse((obj) => {
    if (!obj.isMesh) return;
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    meshInfos.push({ obj, box, center, size, name: (obj.name || '').toLowerCase() });
  });

  // Group child meshes into individual vehicles by XZ proximity (< 2.5m)
  const clusters = [];
  for (const m of meshInfos) {
    let found = null;
    for (const cl of clusters) {
      if (Math.hypot(m.center.x - cl.cx, m.center.z - cl.cz) < 2.6) {
        found = cl;
        break;
      }
    }
    if (found) {
      found.items.push(m);
      const n = found.items.length;
      found.cx = (found.cx * (n - 1) + m.center.x) / n;
      found.cz = (found.cz * (n - 1) + m.center.z) / n;
    } else {
      clusters.push({ cx: m.center.x, cz: m.center.z, items: [m] });
    }
  }

  const extracted = [];
  const labelNames = ['Karachi City Sedan', 'Karachi Family Car', 'Karachi Delivery Van', 'Karachi Commuter Car'];
  let labelIdx = 0;

  for (const cl of clusters) {
    const names = cl.items.map((x) => x.name).join(' ');
    // Keep clean civilian sedans/SUVs/vans; skip US school bus / citybus / ambulance / police / tow truck
    if (
      names.includes('bus') ||
      names.includes('ambulance') ||
      names.includes('garbage') ||
      names.includes('police') ||
      names.includes('tow') ||
      names.includes('fire')
    ) {
      continue;
    }
    if (cl.items.length < 2) continue;

    const grp = new THREE.Group();
    const unionBox = new THREE.Box3();
    for (const it of cl.items) unionBox.union(it.box);
    const sz = unionBox.getSize(new THREE.Vector3());
    const ctr = unionBox.getCenter(new THREE.Vector3());
    const minY = unionBox.min.y;

    // Normalize vehicle length to realistic ~4.35m and align longest horizontal axis along Z!
    const needRot90 = sz.x > sz.z * 1.15;
    const rawLen = Math.max(sz.x, sz.z, 0.5);
    const targetLen = 4.35;
    const scale = targetLen / rawLen;

    const inner = new THREE.Group();
    for (const it of cl.items) {
      const clone = it.obj.clone(false);
      // Bake world transform relative to vehicle center so it sits cleanly at local (0,0,0), Y >= 0!
      clone.matrixAutoUpdate = true;
      it.obj.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
      clone.position.x -= ctr.x;
      clone.position.y -= minY;
      clone.position.z -= ctr.z;
      clone.castShadow = true;
      clone.receiveShadow = true;
      inner.add(clone);
    }
    // Blender -Y pack cars export to +Z in glTF -> rotate +Math.PI so headlights face -Z forward!
    inner.rotation.y = (needRot90 ? Math.PI / 2 : 0) + Math.PI;
    inner.scale.setScalar(scale);
    grp.add(inner);

    const outBox = new THREE.Box3().setFromObject(grp);
    const outSz = outBox.getSize(new THREE.Vector3());
    if (outSz.x > 2.6 || outSz.y > 2.8) continue;

    extracted.push({
      key: `pack_car_${extracted.length}`,
      type: 'mehran',
      scene: grp,
      halfW: Math.max(0.72, Math.min(1.15, outSz.x * 0.5)),
      halfL: Math.max(1.85, Math.min(2.45, outSz.z * 0.5)),
      height: outSz.y,
      minSpd: 14,
      maxSpd: 21,
      weight: 16,
      label: labelNames[labelIdx++ % labelNames.length],
    });
    if (extracted.length >= 4) break;
  }

  return extracted;
}

/**
 * Authentic Karachi Road Traffic Spawner:
 * Uses deployed Draco Sketchfab vehicles (Karachi W-11 Bus, CNG Rickshaw, Toyota Hilux Vigo,
 * Pakistani Jingle Truck, extracted karachi_traffic_pack cars, Suzuki Ravi & 70cc Bikes)
 * with embedded textures & materials 100% preserved!
 */
export class TrafficManager {
  constructor(engine, track, poolSize = 34) {
    this.engine = engine;
    this.track = track;
    this.poolSize = poolSize;
    this.group = new THREE.Group();
    this.group.name = 'KarachiTrafficGroup';
    this.templates = new Map();
    this.activeSpecs = [];
    this.vehicles = [];
    this.hitCooldown = 0;
  }

  async init(sketchfab = null) {
    const isMob = Boolean(this.engine.isMobile);
    const assetList = isMob ? MOBILE_LITE_TRAFFIC_ASSETS : CORE_TRAFFIC_ASSETS;

    let coreLoaded = [];
    let packGltf = null;
    if (isMob) {
      // Load ultra-light 25KB Pakistani traffic GLBs sequentially (174 KB total vs 7.8 MB -> zero mobile OOM!)
      for (const a of assetList) {
        coreLoaded.push(await this.engine.loadGLB(a.url).catch(() => null));
      }
    } else {
      [coreLoaded, packGltf] = await Promise.all([
        Promise.all(assetList.map((a) => this.engine.loadGLB(a.url).catch(() => null))),
        this.engine.loadGLB('/assets/models/sketchfab/karachi_traffic_pack.glb').catch(() => null),
      ]);
    }

    this.activeSpecs = [];

    assetList.forEach((cfg, idx) => {
      const gltf = coreLoaded[idx];
      if (!gltf) return;

      const wrapper = new THREE.Group();
      const model = gltf.scene;
      model.scale.set(cfg.scale[0], cfg.scale[1], cfg.scale[2]);
      if (cfg.rotY) model.rotation.y = cfg.rotY;
      // Preserve embedded materials & textures untouched — ContactAO provides crisp ground shadows without doubling DC!
      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false;
          o.receiveShadow = true;
        }
      });
      wrapper.add(model);

      // Re-ground bottom cleanly to Y = 0 and measure exact Box3 bounds
      wrapper.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(wrapper);
      if (Math.abs(box.min.y) > 0.002) {
        model.position.y -= box.min.y;
        wrapper.updateMatrixWorld(true);
      }
      const sz = box.getSize(new THREE.Vector3());

      this.templates.set(cfg.key, wrapper);
      this.activeSpecs.push({
        type: cfg.type,
        templateKey: cfg.key,
        isSketchfab: cfg.type !== 'bike',
        halfW: Math.max(0.48, Math.min(1.38, sz.x * 0.5)),
        halfL: Math.max(1.0, Math.min(3.85, sz.z * 0.5)),
        height: Math.max(1.1, Math.min(3.9, sz.y)),
        minSpd: cfg.minSpd,
        maxSpd: cfg.maxSpd,
        weight: cfg.weight,
        label: cfg.label,
      });
    });

    // Extract individual cars/vans directly from karachi_traffic_pack.glb!
    if (packGltf) {
      const packCars = extractPackVehicles(packGltf.scene);
      for (const car of packCars) {
        this.templates.set(car.key, car.scene);
        this.activeSpecs.push({
          type: car.type,
          templateKey: car.key,
          isSketchfab: true,
          halfW: car.halfW,
          halfL: car.halfL,
          height: car.height,
          minSpd: car.minSpd,
          maxSpd: car.maxSpd,
          weight: car.weight,
          label: car.label,
        });
      }
    }

    this.spawnInitialPool();
  }

  pickWeightedSpec(zoneId) {
    let total = 0;
    const weights = this.activeSpecs.map((s) => {
      let w = s.weight;
      if (zoneId === 'FARMS_DIRT' && s.type === 'w11') w *= 0.65;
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
    if (this.activeSpecs.length === 0) return;

    for (let i = 0; i < this.poolSize; i++) {
      const u = i < this.activeSpecs.length
        ? 0.045 + i * 0.022
        : 0.06 + ((i - this.activeSpecs.length) / Math.max(1, this.poolSize - this.activeSpecs.length)) * 0.89;
      const zone = this.track.getZoneAt(u);
      const spec = i < this.activeSpecs.length ? this.activeSpecs[i] : this.pickWeightedSpec(zone.id);
      const tpl = this.templates.get(spec.templateKey);
      const mesh = tpl.clone(true);

      // Grounded radial baked-AO shadow tightly underneath every Karachi traffic vehicle
      const aoGeo = new THREE.PlaneGeometry(spec.halfW * 2.55, spec.halfL * 2.28);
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

      const headlightGroup = attachTrafficHeadlights(mesh, spec);
      const detailRig = this.attachKarachiTrafficDetails(mesh, spec);

      this.group.add(mesh);

      // Left half (-lateral) = oncoming (-1), Right half (+lateral) = same-direction (+1)
      const dir = i % 2 === 0 ? 1 : -1;
      const laneMag = spec.type === 'bike' ? 1.8 + Math.random() * 3.6 : 2.3 + Math.random() * 2.7;
      const lateral = dir * laneMag;
      const speed = spec.minSpd + Math.random() * (spec.maxSpd - spec.minSpd);

      const v = {
        mesh,
        headlightGroup,
        detailRig,
        spec,
        u,
        dir,
        lateral,
        targetLane: lateral,
        speed,
        currentSpeed: speed,
        swerveTimer: 0,
        spinOffset: 0,
        leanAngle: 0,
        nearMissed: false,
        hitCooldown: 0,
      };
      this.vehicles.push(v);
      v.mesh.visible = v.u < 0.095;
      this.syncMesh(v);
    }
  }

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
      const flareTex = new THREE.CanvasTexture(flareCanvas);

      this._sharedDetails = {
        flareMat: new THREE.SpriteMaterial({
          map: flareTex,
          transparent: true,
          opacity: 0.68,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
        redHaloMat: new THREE.SpriteMaterial({
          map: flareTex,
          color: 0xff2211,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
        tailMat: new THREE.MeshStandardMaterial({
          color: 0xcc1111,
          emissive: 0xff2211,
          emissiveIntensity: 1.8,
          roughness: 0.25,
        }),
        tailGeo: new THREE.BoxGeometry(0.16, 0.10, 0.05),
        spokeTireGeo: new THREE.TorusGeometry(0.28, 0.055, 6, 12),
        spokeTireMat: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.88 }),
        spokeRimGeo: new THREE.CylinderGeometry(0.24, 0.24, 0.03, 8),
        spokeRimMat: new THREE.MeshStandardMaterial({ color: 0xdce3eb, roughness: 0.24, metalness: 0.88, wireframe: true }),
      };
      this._sharedDetails.spokeTireGeo.rotateY(Math.PI / 2);
      this._sharedDetails.spokeRimGeo.rotateZ(Math.PI / 2);
    }

    const sd = this._sharedDetails;
    const wheels = [];

    if (spec.isSketchfab) {
      // Preserve embedded materials/textures untouched — attach only subtle glowing rear brake halos!
      const ty = spec.type === 'bedford' || spec.type === 'w11' ? 0.86 : 0.68;
      for (const sx of [-spec.halfW * 0.64, spec.halfW * 0.64]) {
        const halo = new THREE.Sprite(sd.redHaloMat);
        halo.position.set(sx, ty, spec.halfL * 0.96);
        halo.scale.set(0.45, 0.45, 1);
        mesh.add(halo);
      }
      return { wheels };
    }

    if (spec.type === 'bike') {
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
    }

    return { wheels };
  }

  reset() {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      v.u = 0.055 + (i / this.vehicles.length) * 0.90;
      v.dir = i % 2 === 0 ? 1 : -1;
      const laneMag = v.spec.type === 'bike' ? 1.8 + Math.random() * 3.6 : 2.3 + Math.random() * 2.7;
      v.lateral = v.dir * laneMag;
      v.targetLane = v.lateral;
      v.spinOffset = 0;
      v.nearMissed = false;
      v.hitCooldown = 0;
      v.mesh.visible = v.u < 0.095;
      this.syncMesh(v);
    }
  }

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
    const fFront = this.track.getFrameAt(v.u + 0.0012);
    const fBack = this.track.getFrameAt(v.u - 0.0012);
    const pos = f.pos.clone().addScaledVector(f.right, v.lateral);
    const roadY = Math.max(f.pos.y, fFront.pos.y, fBack.pos.y);
    const gy = Math.max(roadY, this.track.getTerrainY(v.u, v.lateral));
    pos.y = gy;
    v.mesh.position.set(pos.x, gy + 0.055, pos.z);

    const lookDir = f.tangent.clone().multiplyScalar(v.dir);
    const target = pos.clone().add(lookDir);
    const m = new THREE.Matrix4().lookAt(pos, target, f.normal);
    v.mesh.quaternion.setFromRotationMatrix(m);
    if (Math.abs(v.spinOffset) > 0.005) {
      v.mesh.rotateY(v.spinOffset);
    }
    if (v.spec.type === 'bike' && Math.abs(v.leanAngle || 0) > 0.005) {
      v.mesh.rotateZ(v.leanAngle);
    }
  }

  update(dt, player, aiRacers, activeCattle = []) {
    const events = { playerHit: null, nearMiss: null };
    if (this.hitCooldown > 0) this.hitCooldown = Math.max(0, this.hitCooldown - dt);

    const totalL = this.track.totalLength;
    const roadLimit = this.track.roadHalfWidth - 1.1;

    for (const v of this.vehicles) {
      if (v.hitCooldown > 0) v.hitCooldown = Math.max(0, v.hitCooldown - dt);

      // 1. Traffic-vs-Traffic & Traffic-vs-Cattle smart braking (ZERO vehicles merging through each other or buffaloes!)
      let desiredSpd = v.speed;
      for (const other of this.vehicles) {
        if (other === v || other.dir !== v.dir) continue;
        const aheadM = (other.u - v.u) * totalL * v.dir;
        const safeGap = v.spec.halfL + other.spec.halfL + 5.5;
        if (aheadM > 0 && aheadM < safeGap + 14.0 && Math.abs(other.lateral - v.lateral) < v.spec.halfW + other.spec.halfW + 0.85) {
          if (aheadM < safeGap) {
            desiredSpd = 0;
          } else {
            const matchSpd = other.currentSpeed ?? other.speed;
            desiredSpd = Math.min(desiredSpd, matchSpd * 0.92);
          }
        }
      }

      // Stop smoothly for any crossing Water Buffalo / Sahiwal Cow in our lane!
      for (const c of activeCattle) {
        const aheadM = (c.u - v.u) * totalL * v.dir;
        if (aheadM > -1.0 && aheadM < 24.0 && Math.abs(c.lateral - v.lateral) < v.spec.halfW + 2.4) {
          desiredSpd = aheadM < 9.5 ? 0 : Math.min(desiredSpd, v.speed * 0.25);
        }
      }

      v.currentSpeed = THREE.MathUtils.lerp(v.currentSpeed ?? v.speed, desiredSpd, Math.min(1, dt * (desiredSpd < (v.currentSpeed ?? v.speed) ? 8.5 : 2.8)));
      v.u += (v.dir * v.currentSpeed * dt) / totalL;

      const relMeters = (v.u - player.u) * totalL;
      if (relMeters < -90 || v.u < 0.02 || v.u > 0.97) {
        // Find a guaranteed clear spawn gap (>= 26m from same-lane vehicles & cattle!)
        let chosenU = 0.05 + Math.random() * 0.25;
        let chosenLat = v.dir * (2.1 + Math.random() * 3.1);
        for (let tries = 0; tries < 6; tries++) {
          const spawnAheadM = 135 + Math.random() * 240;
          const candU = player.u + spawnAheadM / totalL;
          if (candU >= 0.965) break;
          const candLat = v.dir * (2.1 + Math.random() * 3.1);
          const blocked = this.vehicles.some(
            (o) =>
              o !== v &&
              Math.abs(o.u - candU) * totalL < 26 &&
              Math.abs(o.lateral - candLat) < o.spec.halfW + v.spec.halfW + 1.2
          );
          if (!blocked) {
            chosenU = candU;
            chosenLat = candLat;
            break;
          }
        }
        v.u = chosenU;
        v.lateral = chosenLat;
        v.targetLane = chosenLat;
        v.currentSpeed = v.speed;
        v.nearMissed = false;
        v.spinOffset = 0;
      }

      const prevLat = v.lateral;
      if (v.swerveTimer > 0) {
        v.swerveTimer -= dt;
        v.lateral = THREE.MathUtils.lerp(v.lateral, v.targetLane, Math.min(1, dt * 3.8));
      } else {
        v.lateral = THREE.MathUtils.clamp(v.lateral, -roadLimit, roadLimit);
      }
      v.spinOffset = THREE.MathUtils.lerp(v.spinOffset, 0, Math.min(1, dt * 3.2));

      if (v.spec.type === 'bike') {
        const fPrev = this.track.getFrameAt(Math.max(0, v.u - 0.006));
        const fNext = this.track.getFrameAt(Math.min(1, v.u + 0.006));
        const curveTurn = (fNext.tangent.x * fPrev.tangent.z - fNext.tangent.z * fPrev.tangent.x) * v.dir;
        const latRate = (v.lateral - prevLat) / Math.max(dt, 0.01);
        const targetLean = THREE.MathUtils.clamp(curveTurn * 4.2 - latRate * 0.06, -0.34, 0.34);
        v.leanAngle = THREE.MathUtils.lerp(v.leanAngle || 0, targetLean, Math.min(1, dt * 7));
        if (v.detailRig?.wheels) {
          const spin = -(v.currentSpeed * dt) / 0.28;
          for (const w of v.detailRig.wheels) w.rotation.x += spin;
        }
      }

      const aheadSignedM = (v.u - player.u) * totalL;
      const maxVis = this.engine.isMobile ? 76 : 96;
      v.mesh.visible = aheadSignedM > -12 && aheadSignedM < maxVis;
      if (v.mesh.visible) this.syncMesh(v);

      const pLongDist = Math.abs(player.u - v.u) * totalL;
      const pLatDist = player.lateral - v.lateral;
      const pAbsLat = Math.abs(pLatDist);

      const hitLong = 2.65 + v.spec.halfL;
      const hitLat = 1.08 + v.spec.halfW;

      if (pLongDist < hitLong && pAbsLat < hitLat) {
        // Hard physical push-out separation so Player Mazda NEVER passes inside a Hilux/Bus/Rickshaw!
        const pushSign = pLatDist >= 0 ? 1 : -1;
        const overlapLat = hitLat - pAbsLat;
        const overlapLong = hitLong - pLongDist;
        if (overlapLat < overlapLong) {
          player.lateral = THREE.MathUtils.clamp(player.lateral + pushSign * (overlapLat * 0.7 + 0.12), -roadLimit - 1.5, roadLimit + 1.5);
          v.lateral = THREE.MathUtils.clamp(v.lateral - pushSign * (overlapLat * 0.35), -roadLimit, roadLimit);
        } else {
          const uPush = player.u >= v.u ? 1 : -1;
          player.u = THREE.MathUtils.clamp(player.u + (uPush * (overlapLong * 0.65 + 0.15)) / totalL, 0.008, 0.996);
        }

        if (v.hitCooldown <= 0) {
          v.hitCooldown = 0.9;
          const isHeavy = v.spec.type === 'w11' || v.spec.type === 'bedford';
          const speedKeep = isHeavy ? 0.45 : v.spec.type === 'mehran' ? 0.62 : 0.78;
          const jolt = isHeavy ? 3.8 : 2.3;

          player.applyImpulse(pushSign * (isHeavy ? 6.5 : 4.2), speedKeep, jolt);
          v.lateral = THREE.MathUtils.clamp(v.lateral - pushSign * (isHeavy ? 1.1 : 2.6), -roadLimit, roadLimit);
          v.spinOffset = -pushSign * (isHeavy ? 0.22 : 0.75);
          v.nearMissed = true;

          if (this.hitCooldown <= 0) {
            this.hitCooldown = 0.6;
            events.playerHit = { label: v.spec.label, heavy: isHeavy };
          }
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

      for (const ai of aiRacers) {
        const aLong = Math.abs(ai.u - v.u) * totalL;
        const aLat = ai.lateral - v.lateral;
        if (aLong < hitLong && Math.abs(aLat) < hitLat) {
          const push = aLat >= 0 ? 1 : -1;
          const ovLat = hitLat - Math.abs(aLat);
          ai.lateral = THREE.MathUtils.clamp(ai.lateral + push * (ovLat * 0.75 + 0.1), -roadLimit - 0.8, roadLimit + 0.8);
          if (v.hitCooldown <= 0) {
            const isHeavy = v.spec.type === 'w11' || v.spec.type === 'bedford';
            ai.applyImpulse(push * 4.5, isHeavy ? 0.52 : 0.76, isHeavy ? 1.4 : 0.7);
            v.lateral = THREE.MathUtils.clamp(v.lateral - push * 1.8, -roadLimit, roadLimit);
            v.hitCooldown = 0.7;
          }
        }
      }
    }

    return events;
  }
}
