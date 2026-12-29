import * as THREE from 'three';
import {
  createKarachiNoiseTexture,
  createKarachiNormalMap,
  createKarachiRoughnessMap,
  enhanceRoadMaterial,
  enhanceTerrainMaterial,
} from './ProceduralSurface.js';

export const ZONES = {
  FARMS_DIRT: { id: 'FARMS_DIRT', label: 'Zone 1: Cattle Colony Dairy Farms', uStart: 0.0, uEnd: 0.38 },
  FLOODED_CANAL: { id: 'FLOODED_CANAL', label: 'Zone 2: Flooded Malir Canal Crossing', uStart: 0.38, uEnd: 0.62 },
  BAZAAR_HIGHWAY: { id: 'BAZAAR_HIGHWAY', label: 'Zone 3: Karachi Bazaar & Highway', uStart: 0.62, uEnd: 1.0 },
};

/**
 * Builds the 2,600m winding 3D Karachi spline race track with 3 seamless zones:
 *   1) Dairy Farms / Unpaved Dirt Road (0.00 - 0.38)
 *   2) Flooded Canal Crossing & Muddy Dip (0.38 - 0.62)
 *   3) Semi-Urban Karachi Bazaar & Cracked Asphalt Highway (0.62 - 1.00)
 */
export class TrackBuilder {
  constructor(engine) {
    this.engine = engine;
    this.group = new THREE.Group();
    this.group.name = 'KarachiTrackGroup';

    this.roadHalfWidth = 7.4; // Wide enough for 2-3 Mazdas racing + Karachi traffic
    this.shoulderWidth = 4.2;
    this.terrainHalfWidth = this.engine.isMobile ? 85 : 115;
    this.samples = this.engine.isMobile ? 340 : 680;
    this.potholes = [];
    this.waterMeshes = [];
    this.zoneMaterials = {};

    this.buildSpline();
    this.buildRoadAndTerrain();
    this.buildCanalWater();
    this.buildPotholes();
    this.buildStartFinishGantries();
  }

  buildSpline() {
    // Carefully sculpted 2,600m non-intersecting Karachi rally course heading generally -Z
    const pts = [
      // Zone 1: Cattle Colony Rural Dirt Farms (gentle rolling hills + S-bends)
      new THREE.Vector3(0, 1.2, 0),
      new THREE.Vector3(0, 1.4, -110),
      new THREE.Vector3(24, 2.8, -230),
      new THREE.Vector3(78, 4.4, -355),
      new THREE.Vector3(112, 3.2, -490),
      new THREE.Vector3(70, 2.1, -630),
      new THREE.Vector3(-8, 3.8, -765),
      new THREE.Vector3(-68, 2.6, -900),
      // Zone 2: Descent into Flooded Malir/Lyari Canal Crossing (flat low waterbed)
      new THREE.Vector3(-85, 0.4, -1040),
      new THREE.Vector3(-42, -0.35, -1170),
      new THREE.Vector3(22, -0.45, -1300),
      new THREE.Vector3(64, -0.35, -1435),
      new THREE.Vector3(38, 0.6, -1565),
      // Zone 3: Climb into Semi-Urban Karachi Bazaar & High-Speed Highway Finish
      new THREE.Vector3(-18, 2.0, -1700),
      new THREE.Vector3(-66, 2.2, -1845),
      new THREE.Vector3(-45, 2.4, -1995),
      new THREE.Vector3(16, 2.2, -2145),
      new THREE.Vector3(48, 2.0, -2300),
      new THREE.Vector3(20, 1.8, -2455),
      new THREE.Vector3(0, 1.8, -2620),
    ];

    this.curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();

    // Precompute Frenet-like up-aligned frames along the spline for fast 60 FPS queries
    this.frames = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= this.samples; i++) {
      const u = i / this.samples;
      const pos = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
      this.frames.push({ u, pos, tangent, right, normal });
    }
  }

  getZoneAt(u) {
    if (u < ZONES.FARMS_DIRT.uEnd) return ZONES.FARMS_DIRT;
    if (u < ZONES.FLOODED_CANAL.uEnd) return ZONES.FLOODED_CANAL;
    return ZONES.BAZAAR_HIGHWAY;
  }

  /** Fast O(1) interpolated spline frame query for vehicles, AI, traffic & props. */
  getFrameAt(uRaw) {
    const u = THREE.MathUtils.clamp(uRaw, 0, 1);
    const fIdx = u * this.samples;
    const i0 = Math.min(this.samples - 1, Math.floor(fIdx));
    const i1 = i0 + 1;
    const alpha = fIdx - i0;
    const a = this.frames[i0];
    const b = this.frames[i1];

    const pos = new THREE.Vector3().lerpVectors(a.pos, b.pos, alpha);
    const tangent = new THREE.Vector3().lerpVectors(a.tangent, b.tangent, alpha).normalize();
    const right = new THREE.Vector3().lerpVectors(a.right, b.right, alpha).normalize();
    const normal = new THREE.Vector3().lerpVectors(a.normal, b.normal, alpha).normalize();
    const zone = this.getZoneAt(u);
    const inWater = u >= 0.41 && u <= 0.60 && pos.y < -0.08;

    return {
      u,
      pos,
      tangent,
      right,
      normal,
      zone,
      inWater,
      roadHalfWidth: this.roadHalfWidth,
    };
  }

  getWorldPoint(u, lateral = 0, heightOffset = 0) {
    const f = this.getFrameAt(u);
    return f.pos
      .clone()
      .addScaledVector(f.right, lateral)
      .add(new THREE.Vector3(0, heightOffset, 0));
  }

  buildRoadAndTerrain() {
    // Combine 1024x1024 FBM+Worley Albedo + 1024x1024 Dual-Rut Normal Maps + Physically Calibrated 1024x1024 Roughness Maps!
    // roughness = 1.0 so the roughnessMap encodes exact physical values (0.92-0.98 matte dust, 0.55-0.65 tire paths, 0.06-0.12 glossy puddles)
    const isMob = Boolean(this.engine.isMobile);
    const makeZoneMat = (prefix, procKind, repX, repY, tint, metal = 0.02) => {
      const procAlbedo = createKarachiNoiseTexture(procKind, this.engine.renderer, isMob);
      procAlbedo.repeat.set(repX, repY);
      // On mobile, skip allocating 1024x1024 normalMap/roughnessMap/aoMap (~45 MB VRAM saved!)
      const procNormal = isMob ? null : createKarachiNormalMap(procKind, this.engine.renderer);
      if (procNormal) procNormal.repeat.set(1, repY);
      const procRough = isMob ? null : createKarachiRoughnessMap(procKind, this.engine.renderer);
      if (procRough) procRough.repeat.set(1, repY);
      const mat = new THREE.MeshStandardMaterial({
        color: tint,
        map: procAlbedo,
        normalMap: procNormal,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughnessMap: procRough,
        aoMap: isMob ? null : this.engine.loadTexture(`/assets/textures/${prefix}_ao.jpg`, repX, repY, false),
        roughness: isMob ? (procKind === 'canal' ? 0.52 : procKind === 'asphalt' ? 0.72 : 0.94) : 1.0,
        metalness: metal,
        envMapIntensity: procKind === 'dirt' ? 0.30 : (isMob ? 0.75 : 1.15),
      });
      enhanceRoadMaterial(mat, procKind);
      this.zoneMaterials[prefix] = mat;
      return mat;
    };

    const dirtRoadMat = makeZoneMat('dirt', 'dirt', 2, 56, 0xffffff, 0.0);
    const canalRoadMat = makeZoneMat('puddle', 'canal', 2, 48, 0xffffff, 0.04);
    const asphaltRoadMat = makeZoneMat('asphalt', 'asphalt', 2, 72, 0xffffff, 0.03);

    // Build 3 continuous ribbon road segments sharing exact seam vertices
    const buildRoadRibbon = (iStart, iEnd, material, halfW, yOff = 0.04) => {
      const count = iEnd - iStart + 1;
      const positions = new Float32Array(count * 2 * 3);
      const normals = new Float32Array(count * 2 * 3);
      const uvs = new Float32Array(count * 2 * 2);
      const indices = [];

      for (let k = 0; k < count; k++) {
        const f = this.frames[iStart + k];
        const leftPt = f.pos.clone().addScaledVector(f.right, -halfW);
        const rightPt = f.pos.clone().addScaledVector(f.right, halfW);
        const vCoord = (iStart + k) / this.samples;

        const base = k * 6;
        positions[base] = leftPt.x;
        positions[base + 1] = leftPt.y + yOff;
        positions[base + 2] = leftPt.z;
        positions[base + 3] = rightPt.x;
        positions[base + 4] = rightPt.y + yOff;
        positions[base + 5] = rightPt.z;

        normals[base] = f.normal.x;
        normals[base + 1] = f.normal.y;
        normals[base + 2] = f.normal.z;
        normals[base + 3] = f.normal.x;
        normals[base + 4] = f.normal.y;
        normals[base + 5] = f.normal.z;

        const uvBase = k * 4;
        uvs[uvBase] = 0;
        uvs[uvBase + 1] = vCoord;
        uvs[uvBase + 2] = 1;
        uvs[uvBase + 3] = vCoord;

        if (k < count - 1) {
          const a = k * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          // Winding: (right) x (tangent) = +Y upward front-face
          indices.push(a, b, c, b, d, c);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setAttribute('uv2', new THREE.BufferAttribute(uvs.slice(), 2));
      geo.setIndex(indices);

      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };

    // Build 3 continuous ribbon road segments overlapping slightly at zone seams with smooth organic edge feathering
    const idxDirtEnd = Math.round(ZONES.FARMS_DIRT.uEnd * this.samples);
    const idxCanalEnd = Math.round(ZONES.FLOODED_CANAL.uEnd * this.samples);

    buildRoadRibbon(0, idxDirtEnd, dirtRoadMat, this.roadHalfWidth + 1.35, 0.04);
    buildRoadRibbon(idxDirtEnd, idxCanalEnd, canalRoadMat, this.roadHalfWidth + 1.55, 0.03);
    buildRoadRibbon(idxCanalEnd, this.samples, asphaltRoadMat, this.roadHalfWidth + 1.45, 0.05);

    // Yellow/black concrete curbs in Zone 3 (broken faded yellow lane dashes are now shader-baked with realistic wear!)
    this.buildHighwayMarkings(idxCanalEnd, this.samples);

    // Wide undulating Karachi terrain skirt with raised dusty dirt berms & zone vertex-color blending
    this.buildTerrainSkirt();
  }

  buildHighwayMarkings(iStart, iEnd) {
    const dummy = new THREE.Object3D();

    // Alternating yellow/black concrete Karachi curbs along Zone 3 sides
    const curbGeo = new THREE.BoxGeometry(0.45, 0.28, 3.8);
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
    const count = (iEnd - iStart) * 2;
    const curbs = new THREE.InstancedMesh(curbGeo, curbMat, count);
    curbs.castShadow = true;
    curbs.receiveShadow = true;
    const colY = new THREE.Color(0xd99b26);
    const colB = new THREE.Color(0x26292e);

    let ci = 0;
    for (let i = iStart; i < iEnd; i++) {
      const f = this.frames[i];
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      for (const side of [-1, 1]) {
        const p = f.pos.clone().addScaledVector(f.right, side * (this.roadHalfWidth + 0.92));
        dummy.position.set(p.x, p.y + 0.14, p.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        curbs.setMatrixAt(ci, dummy.matrix);
        curbs.setColorAt(ci, i % 2 === 0 ? colY : colB);
        ci++;
      }
    }
    curbs.instanceColor.needsUpdate = true;
    this.group.add(curbs);
  }

  /**
   * Exact terrain surface Y height at any (u, lateral) offset along the 2.6km spline.
   * Used by BOTH buildTerrainSkirt() and EnvironmentProps so ZERO trees, buildings, fences,
   * cows, poles, or AO shadows ever float above or sink beneath the Karachi hills/canal!
   */
  getTerrainY(uRaw, lat) {
    const f = this.getFrameAt(uRaw);
    const absLat = Math.abs(lat);
    if (absLat <= this.roadHalfWidth + 0.5) {
      return f.pos.y - 0.04;
    }

    const ptX = f.pos.x + f.right.x * lat;
    const ptZ = f.pos.z + f.right.z * lat;
    const u = f.u;
    const smoothstep = (e0, e1, x) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    const wCanal = smoothstep(0.35, 0.41, u) * (1.0 - smoothstep(0.59, 0.65, u));
    const wBazaar = smoothstep(0.59, 0.65, u);
    const wRural = Math.max(0, 1.0 - wCanal - wBazaar);
    const inCanal = u > 0.39 && u < 0.61;

    // Sample exact terrain cross-section piecewise linearly (matches mesh vertices 1:1!)
    // Road shoulder stays completely flat out to roadHalfWidth + 1.35 so raised Zone 1 berms NEVER clip wheels!
    const knots = [
      this.roadHalfWidth + 1.35,
      this.roadHalfWidth + 3.6,
      this.roadHalfWidth + 7.2,
      40,
      this.terrainHalfWidth,
    ];
    const evalKnot = (kAbs) => {
      const kLat = Math.sign(lat || 1) * kAbs;
      const kx = f.pos.x + f.right.x * kLat;
      const kz = f.pos.z + f.right.z * kLat;
      if (kAbs <= this.roadHalfWidth + 1.45) return f.pos.y - 0.04;
      const noise =
        Math.sin(kx * 0.035 + kz * 0.025) * 2.1 +
        Math.cos(kz * 0.018 - kx * 0.022) * 1.6;
      if (inCanal && kAbs < 42) {
        return -0.68 + Math.max(0, (kAbs - 16) * 0.14);
      }
      if (kAbs >= 38) {
        return f.pos.y + 1.6 + noise + (kAbs - 38) * 0.055;
      }
      if (wRural > 0.35 && Math.abs(kAbs - (this.roadHalfWidth + 3.6)) < 0.6) {
        const bermWave = 0.52 + Math.sin(kz * 0.09 + kLat) * 0.20;
        return f.pos.y + bermWave * wRural;
      }
      return f.pos.y - 0.06 + Math.sin(kz * 0.05 + kx * 0.04) * 0.24;
    };

    for (let i = 0; i < knots.length - 1; i++) {
      if (absLat <= knots[i + 1]) {
        const t = Math.max(0, Math.min(1, (absLat - knots[i]) / (knots[i + 1] - knots[i])));
        return THREE.MathUtils.lerp(evalKnot(knots[i]), evalKnot(knots[i + 1]), t);
      }
    }
    return evalKnot(this.terrainHalfWidth);
  }

  buildTerrainSkirt() {
    // 10-vertex-wide cross-section per spline sample with flat road shoulders (roadHalfWidth + 1.35)
    // so Zone 1 dusty dirt berms NEVER encroach into tires, plus Zone 2 canal banks!
    const offsets = [
      -this.terrainHalfWidth,
      -40,
      -(this.roadHalfWidth + 7.2),
      -(this.roadHalfWidth + 3.6),  // Raised dusty dirt berm peak outside flat shoulder!
      -(this.roadHalfWidth + 1.35),
      this.roadHalfWidth + 1.35,
      this.roadHalfWidth + 3.6,     // Raised dusty dirt berm peak outside flat shoulder!
      this.roadHalfWidth + 7.2,
      40,
      this.terrainHalfWidth,
    ];
    const cols = offsets.length;
    const rows = this.samples + 1;
    const positions = new Float32Array(rows * cols * 3);
    const colors = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);
    const indices = [];

    const smoothstep = (e0, e1, x) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    for (let r = 0; r < rows; r++) {
      const f = this.frames[r];
      const u = f.u;
      const inCanal = u > 0.39 && u < 0.61;

      // Smooth vertex-color zone transition weights (R=rural dirt, G=canal damp silt, B=bazaar sandy earth)
      const wCanal = smoothstep(0.35, 0.41, u) * (1.0 - smoothstep(0.59, 0.65, u));
      const wBazaar = smoothstep(0.59, 0.65, u);
      const wRural = Math.max(0, 1.0 - wCanal - wBazaar);

      for (let c = 0; c < cols; c++) {
        const lat = offsets[c];
        const pt = f.pos.clone().addScaledVector(f.right, lat);

        let y = f.pos.y - 0.04;
        const absLat = Math.abs(lat);
        if (absLat > this.roadHalfWidth + 1.45) {
          const noise =
            Math.sin(pt.x * 0.035 + pt.z * 0.025) * 2.1 +
            Math.cos(pt.z * 0.018 - pt.x * 0.022) * 1.6;
          if (inCanal && absLat < 42) {
            // Sloped wet mud bank down into shallow standing canal water
            y = -0.68 + Math.max(0, (absLat - 16) * 0.14);
          } else if (absLat >= 38) {
            y = f.pos.y + 1.6 + noise + (absLat - 38) * 0.055;
          } else if (wRural > 0.35 && Math.abs(absLat - (this.roadHalfWidth + 3.6)) < 0.6) {
            // Raised dusty dirt berms hugging outside the flat Zone 1 rural dairy shoulder!
            const bermWave = 0.52 + Math.sin(pt.z * 0.09 + lat) * 0.20;
            y = f.pos.y + bermWave * wRural;
          } else {
            y = f.pos.y - 0.06 + Math.sin(pt.z * 0.05 + pt.x * 0.04) * 0.24;
          }
        }

        const idx = (r * cols + c) * 3;
        positions[idx] = pt.x;
        positions[idx + 1] = y;
        positions[idx + 2] = pt.z;

        colors[idx] = wRural;
        colors[idx + 1] = wCanal;
        colors[idx + 2] = wBazaar;

        const uvIdx = (r * cols + c) * 2;
        uvs[uvIdx] = (lat + this.terrainHalfWidth) / 14.0;
        uvs[uvIdx + 1] = (r / this.samples) * 190.0;

        if (r < rows - 1 && c < cols - 1) {
          const a = r * cols + c;
          const b = a + 1;
          const d = a + cols;
          const e = d + 1;
          // Winding: (right) x (tangent) = +Y upward front-face
          indices.push(a, b, d, b, e, d);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const isMob = Boolean(this.engine.isMobile);
    const terrainAlbedo = createKarachiNoiseTexture('dirt', this.engine.renderer, isMob);
    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: terrainAlbedo,
      normalMap: isMob ? null : this.engine.loadTexture('/assets/textures/dirt_normal.jpg', 1, 1, false),
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.96, // Completely chalky matte dry Karachi soil, zero plastic glare
      metalness: 0.0,
      envMapIntensity: 0.35,
    });
    enhanceTerrainMaterial(terrainMat);

    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = !isMob;
    this.group.add(terrain);

    // Continuous vast Karachi desert floor (4,800m x 4,800m) beneath the spline skirt so the
    // 3D Map Explorer NEVER cuts off into a blank tan void at any altitude or zoom level!
    const desertTex = createKarachiNoiseTexture('dirt', this.engine.renderer, true);
    desertTex.repeat.set(95, 95);
    const desertPlaneGeo = new THREE.PlaneGeometry(4800, 4800);
    desertPlaneGeo.rotateX(-Math.PI / 2);
    const desertPlaneMat = new THREE.MeshStandardMaterial({
      color: 0xc29e74,
      map: desertTex,
      roughness: 0.97,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });
    const desertFloor = new THREE.Mesh(desertPlaneGeo, desertPlaneMat);
    desertFloor.position.set(0, -1.55, -1310);
    desertFloor.receiveShadow = !isMob;
    this.group.add(desertFloor);
  }

  buildCanalWater() {
    // Flooded canal water sheet covering Zone 2 crossing (u: 0.415 - 0.585) at y = -0.18m
    const iStart = Math.round(0.41 * this.samples);
    const iEnd = Math.round(0.59 * this.samples);
    const count = iEnd - iStart + 1;
    const halfW = 36;

    const positions = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices = [];

    for (let k = 0; k < count; k++) {
      const f = this.frames[iStart + k];
      const lp = f.pos.clone().addScaledVector(f.right, -halfW);
      const rp = f.pos.clone().addScaledVector(f.right, halfW);

      const b = k * 6;
      positions[b] = lp.x;
      positions[b + 1] = -0.115;
      positions[b + 2] = lp.z;
      positions[b + 3] = rp.x;
      positions[b + 4] = -0.115;
      positions[b + 5] = rp.z;

      const u = k / Math.max(1, count - 1);
      uvs[k * 4] = 0;
      uvs[k * 4 + 1] = u * 18;
      uvs[k * 4 + 2] = 6;
      uvs[k * 4 + 3] = u * 18;

      if (k < count - 1) {
        const a = k * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x4f4b3c,
      normalMap: this.engine.loadTexture('/assets/textures/puddle_normal.jpg', 4, 16, false),
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.08,
      metalness: 0.45,
      transparent: true,
      opacity: 0.80,
    });

    const waterMesh = new THREE.Mesh(geo, this.waterMat);
    waterMesh.receiveShadow = true;
    waterMesh.name = 'FloodedCanalWater';
    this.group.add(waterMesh);
    this.waterMeshes.push(waterMesh);
  }

  buildPotholes() {
    // 19 realistic Karachi road potholes (khaddas) with dark sunken center + indented raised 3D rim!
    const potholeGeo = new THREE.CircleGeometry(1.0, 14);
    potholeGeo.rotateX(-Math.PI / 2);
    const potholeMat = new THREE.MeshStandardMaterial({
      color: 0x261e18,
      roughness: 0.32,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const rimGeo = new THREE.TorusGeometry(0.98, 0.14, 6, 14);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x6f5841,
      roughness: 0.92,
      metalness: 0.02,
    });

    const candidates = [
      0.06, 0.11, 0.16, 0.21, 0.25, 0.29, 0.34,
      0.40, 0.48, 0.55,
      0.65, 0.69, 0.73, 0.77, 0.81, 0.84, 0.88, 0.91, 0.94,
    ];
    const mesh = new THREE.InstancedMesh(potholeGeo, potholeMat, candidates.length);
    const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, candidates.length);
    const dummy = new THREE.Object3D();

    candidates.forEach((u, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      const lateral = side * (1.8 + ((idx * 17) % 32) * 0.11);
      const radius = 1.05 + (idx % 3) * 0.32;
      const f = this.getFrameAt(u);
      const pos = f.pos.clone().addScaledVector(f.right, lateral);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);

      this.potholes.push({ u, lateral, radius, worldPos: pos });
      dummy.position.set(pos.x, pos.y + 0.075, pos.z);
      dummy.scale.set(radius, 1, radius * 1.25);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);

      // Raised broken rim catches low golden-hour raking light!
      dummy.position.set(pos.x, pos.y + 0.055, pos.z);
      dummy.scale.set(radius, 0.55, radius * 1.25);
      dummy.updateMatrix();
      rimMesh.setMatrixAt(idx, dummy.matrix);
    });
    mesh.receiveShadow = true;
    rimMesh.castShadow = true;
    rimMesh.receiveShadow = true;
    this.group.add(mesh, rimMesh);
  }

  buildStartFinishGantries() {
    const buildGantry = (u, title, bgHex, accentHex) => {
      const f = this.getFrameAt(u);
      const grp = new THREE.Group();
      grp.position.copy(f.pos);
      grp.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);

      const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });
      const span = this.roadHalfWidth * 2 + 2.4;
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 7.6, 10), postMat);
        post.position.set(s * (span * 0.5), 3.8, 0);
        post.castShadow = true;
        grp.add(post);
      }

      // Dynamic painted Urdu/English rally banner
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 192;
      const ctx = c.getContext('2d');
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 1024, 192);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 12;
      ctx.strokeRect(10, 10, 1004, 172);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 72px Impact, Arial Black, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, 512, 98);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;

      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(span + 0.6, 2.0, 0.35),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.1 })
      );
      banner.position.set(0, 6.8, 0);
      banner.castShadow = true;
      grp.add(banner);
      this.group.add(grp);
    };

    buildGantry(0.012, 'CATTLE COLONY — DOODH MANDI RACE START', '#065f46', '#facc15');
    buildGantry(0.985, 'KARACHI MILK MANDI — FINISH LINE', '#991b1b', '#fbbf24');
  }

  update(dt) {
    // Subtle shimmering ripple animation on the flooded canal water normal map
    if (this.waterMat && this.waterMat.normalMap) {
      this.waterMat.normalMap.offset.y -= dt * 0.14;
      this.waterMat.normalMap.offset.x += dt * 0.04;
    }
  }
}
