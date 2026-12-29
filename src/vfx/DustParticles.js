import * as THREE from 'three';
import { ATMOS_UNIFORMS } from './KarachiAtmosphere.js';

let _puffTex = null;

/**
 * Generates an organic multi-lobed radial puff sprite texture (NOT a hard white circle!)
 * with soft Gaussian falloff and wispy internal smoke/dust breakup.
 */
function getSoftPuffTexture() {
  if (_puffTex) return _puffTex;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // 9 overlapping off-center soft radial lobes create natural billowing dust/smoke silhouettes
  const lobes = [
    [128, 128, 102, 0.52],
    [102, 114, 72, 0.36],
    [154, 118, 68, 0.34],
    [118, 152, 74, 0.36],
    [146, 148, 66, 0.32],
    [92, 140, 56, 0.25],
    [164, 136, 54, 0.24],
    [126, 94, 58, 0.26],
    [132, 130, 52, 0.38],
  ];

  for (const [cx, cy, r, a] of lobes) {
    const g = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    g.addColorStop(0.0, `rgba(255, 255, 255, ${a})`);
    g.addColorStop(0.42, `rgba(248, 245, 240, ${a * 0.62})`);
    g.addColorStop(0.76, `rgba(235, 230, 224, ${a * 0.18})`);
    g.addColorStop(1.0, 'rgba(225, 220, 215, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle internal wisp breakup so puffs look volumetric when overlapping
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const a = d[idx + 3];
      if (a === 0) continue;
      const nx = (x / size - 0.5) * 2.0;
      const ny = (y / size - 0.5) * 2.0;
      const dist = Math.hypot(nx, ny);
      const wisp =
        0.78 +
        0.22 * Math.sin(x * 0.085 + Math.cos(y * 0.065) * 2.2) * Math.cos(y * 0.075 - x * 0.04);
      const edgeMask = Math.max(0, 1.0 - Math.max(0, (dist - 0.72) / 0.28));
      d[idx + 3] = Math.min(255, Math.round(a * wisp * edgeMask));
    }
  }
  ctx.putImageData(img, 0, 0);

  _puffTex = new THREE.CanvasTexture(c);
  _puffTex.colorSpace = THREE.SRGBColorSpace;
  return _puffTex;
}

const BILLBOARD_VERT = /* glsl */ `
  attribute vec4 aPosScale;   // xyz = world position, w = billboard radius
  attribute vec4 aColorAlpha; // rgb = tint color, a = current alpha
  attribute vec2 aRotKind;    // x = spin radians, y = particle kind (0=dust, 1=water, 2=exhaust, 3=rubber)

  varying vec2 vUv;
  varying vec4 vColorAlpha;
  varying float vKind;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  void main() {
    vUv = uv;
    vColorAlpha = aColorAlpha;
    vKind = aRotKind.y;

    float scale = aPosScale.w;
    if (scale <= 0.0001 || aColorAlpha.a <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vWorldPos = vec3(0.0);
      vFogDepth = 0.0;
      return;
    }

    // Rotate quad corner smoothly around its billboard center
    float c = cos(aRotKind.x);
    float s = sin(aRotKind.x);
    vec2 rotCorner = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    ) * scale;

    // True camera-facing billboard basis extracted from viewMatrix
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = aPosScale.xyz + camRight * rotCorner.x + camUp * rotCorner.y;

    vWorldPos = worldPos;
    vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BILLBOARD_FRAG = /* glsl */ `
  uniform sampler2D uPuffMap;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uRimColor;
  uniform float uRimStrength;
  uniform vec3 uHazeColor;
  uniform float uHazeDensity;

  varying vec2 vUv;
  varying vec4 vColorAlpha;
  varying float vKind;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  void main() {
    vec4 tex = texture2D(uPuffMap, vUv);
    float alpha = tex.a * vColorAlpha.a;
    if (alpha < 0.012) discard;

    // Soft spherical shading across the puff sprite for volumetric depth
    vec2 centered = vUv * 2.0 - 1.0;
    float radial = clamp(length(centered), 0.0, 1.0);
    float topLit = clamp(0.66 - centered.y * 0.34, 0.35, 1.15);

    vec3 col = vColorAlpha.rgb * topLit;

    // Forward Mie sunlit backlit scattering when sun sits ahead of camera
    vec3 viewDir = normalize(vWorldPos - cameraPosition + vec3(0.00001));
    float sunForward = pow(clamp(dot(viewDir, normalize(uSunDir)), 0.0001, 1.0), 2.4);
    float puffEdge = smoothstep(0.08, 0.55, tex.a) * (1.0 - smoothstep(0.45, 0.95, tex.a) * 0.55);

    if (vKind < 0.5) {
      // Zone 1 Dirt Dust: warm amber-gold backlit Mie glow
      float dustGlow = (sunForward * (0.48 + 0.72 * puffEdge) + puffEdge * 0.16) * uRimStrength;
      col += uRimColor * dustGlow * 0.78;
    } else if (vKind < 1.5) {
      // Zone 2 Water Roostertail Spray: crisp sunlit sparkle highlights
      float sprayGlow = (0.22 + sunForward * 0.65) * uRimStrength;
      col += uSunColor * sprayGlow * 0.34;
    } else if (vKind < 2.5) {
      // Diesel Exhaust: dark charcoal core, thin sunlit golden rim only on outer feathered wisps
      col += uRimColor * sunForward * puffEdge * uRimStrength * 0.24;
    } else {
      // Asphalt Drift Rubber Smoke: subtle warm rim
      col += uRimColor * sunForward * puffEdge * uRimStrength * 0.32;
    }

    // Distance aerial perspective haze matching Karachi sky fog
    float fogFactor = 1.0 - exp(-uHazeDensity * uHazeDensity * vFogDepth * vFogDepth);
    col = mix(col, uHazeColor, clamp(fogFactor * 0.85, 0.0, 0.85));

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Particle kinds
const KIND_DUST = 0;
const KIND_WATER = 1;
const KIND_EXHAUST = 2;
const KIND_RUBBER = 3;

/**
 * Realism Upgrade 9/12 (Layer 8):
 * Zero-GC 60-FPS Instanced Wheel Particle, Roostertail Splash, Gravel Clod & Diesel Exhaust System.
 * - Soft radial billboarding puff sprites with spin, scale growth, curl turbulence & smooth alpha fade.
 * - Speed, drift/slip & surface-driven emission from all 4 wheels + Anchor_Exhaust_L/R on all 6 Mazdas.
 */
export class DustParticles {
  constructor(maxSprites = 480, maxPebbles = 140) {
    this.maxSprites = Math.max(360, maxSprites);
    this.maxPebbles = maxPebbles;
    this.enabled = true;
    this.time = 0;

    // Container group exposed as this.mesh for seamless compatibility with main.js
    this.mesh = new THREE.Group();
    this.mesh.name = 'KarachiWheelAndExhaustVFX';

    // ── 1. Soft Billboarding Sprite Ring Buffer (single draw call) ──
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseQuad.index;
    instGeo.attributes.position = baseQuad.attributes.position;
    instGeo.attributes.uv = baseQuad.attributes.uv;
    instGeo.instanceCount = this.maxSprites;

    this.posScaleArr = new Float32Array(this.maxSprites * 4);
    this.colorAlphaArr = new Float32Array(this.maxSprites * 4);
    this.rotKindArr = new Float32Array(this.maxSprites * 2);

    this.posScaleAttr = new THREE.InstancedBufferAttribute(this.posScaleArr, 4);
    this.posScaleAttr.setUsage(THREE.DynamicDrawUsage);
    this.colorAlphaAttr = new THREE.InstancedBufferAttribute(this.colorAlphaArr, 4);
    this.colorAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.rotKindAttr = new THREE.InstancedBufferAttribute(this.rotKindArr, 2);
    this.rotKindAttr.setUsage(THREE.DynamicDrawUsage);

    instGeo.setAttribute('aPosScale', this.posScaleAttr);
    instGeo.setAttribute('aColorAlpha', this.colorAlphaAttr);
    instGeo.setAttribute('aRotKind', this.rotKindAttr);

    const spriteMat = new THREE.ShaderMaterial({
      name: 'KarachiSoftDustBillboard',
      uniforms: {
        uPuffMap: { value: getSoftPuffTexture() },
        uSunDir: ATMOS_UNIFORMS.uSunDir,
        uSunColor: ATMOS_UNIFORMS.uSunColor,
        uRimColor: ATMOS_UNIFORMS.uRimColor,
        uRimStrength: ATMOS_UNIFORMS.uRimStrength,
        uHazeColor: ATMOS_UNIFORMS.uHazeColor,
        uHazeDensity: ATMOS_UNIFORMS.uHazeDensity,
      },
      vertexShader: BILLBOARD_VERT,
      fragmentShader: BILLBOARD_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.spriteMesh = new THREE.Mesh(instGeo, spriteMat);
    this.spriteMesh.frustumCulled = false;
    this.spriteMesh.renderOrder = 4;
    this.mesh.add(this.spriteMesh);

    // Pre-allocated SOA typed arrays for zero-GC sprite physics
    this.spActive = new Uint8Array(this.maxSprites);
    this.spPosX = new Float32Array(this.maxSprites);
    this.spPosY = new Float32Array(this.maxSprites);
    this.spPosZ = new Float32Array(this.maxSprites);
    this.spVelX = new Float32Array(this.maxSprites);
    this.spVelY = new Float32Array(this.maxSprites);
    this.spVelZ = new Float32Array(this.maxSprites);
    this.spAge = new Float32Array(this.maxSprites);
    this.spMaxAge = new Float32Array(this.maxSprites);
    this.spStartScale = new Float32Array(this.maxSprites);
    this.spEndScale = new Float32Array(this.maxSprites);
    this.spPeakAlpha = new Float32Array(this.maxSprites);
    this.spRot = new Float32Array(this.maxSprites);
    this.spSpin = new Float32Array(this.maxSprites);
    this.spGravity = new Float32Array(this.maxSprites);
    this.spDrag = new Float32Array(this.maxSprites);
    this.spCurl = new Float32Array(this.maxSprites);
    this.spKind = new Float32Array(this.maxSprites);
    this.spCursor = 0;

    // ── 2. Kicked-Up Gravel Pebbles & Mud Clods Ring Buffer (single draw call) ──
    const pebGeo = new THREE.IcosahedronGeometry(0.068, 0);
    const pebMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
      flatShading: true,
    });
    this.pebbleMesh = new THREE.InstancedMesh(pebGeo, pebMat, this.maxPebbles);
    this.pebbleMesh.frustumCulled = false;
    this.pebbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.add(this.pebbleMesh);

    this.pbActive = new Uint8Array(this.maxPebbles);
    this.pbPosX = new Float32Array(this.maxPebbles);
    this.pbPosY = new Float32Array(this.maxPebbles);
    this.pbPosZ = new Float32Array(this.maxPebbles);
    this.pbVelX = new Float32Array(this.maxPebbles);
    this.pbVelY = new Float32Array(this.maxPebbles);
    this.pbVelZ = new Float32Array(this.maxPebbles);
    this.pbAge = new Float32Array(this.maxPebbles);
    this.pbMaxAge = new Float32Array(this.maxPebbles);
    this.pbScale = new Float32Array(this.maxPebbles);
    this.pbRot = new Float32Array(this.maxPebbles);
    this.pbCursor = 0;

    // Reusable scratch objects (ZERO per-frame heap allocations!)
    this._dummy = new THREE.Object3D();
    this._tmpCol = new THREE.Color();
    this._tmpVec = new THREE.Vector3();
    this._emitAccum = 0;
    this._exhaustAccum = 0;

    // Initialize pebble matrices collapsed to 0
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    this._tmpCol.setHex(0x4b3928);
    for (let i = 0; i < this.maxPebbles; i++) {
      this.pebbleMesh.setMatrixAt(i, this._dummy.matrix);
      this.pebbleMesh.setColorAt(i, this._tmpCol);
    }
    this.pebbleMesh.instanceMatrix.needsUpdate = true;
    this.pebbleMesh.instanceColor.needsUpdate = true;
  }

  setEnabled(flag) {
    this.enabled = flag;
    this.mesh.visible = flag;
  }

  spawnSprite(
    px, py, pz,
    vx, vy, vz,
    r, g, b,
    peakAlpha,
    startScale,
    endScale,
    maxAge,
    gravity,
    drag,
    curl,
    kind
  ) {
    const i = this.spCursor;
    this.spCursor = (this.spCursor + 1) % this.maxSprites;

    this.spActive[i] = 1;
    this.spPosX[i] = px;
    this.spPosY[i] = py;
    this.spPosZ[i] = pz;
    this.spVelX[i] = vx;
    this.spVelY[i] = vy;
    this.spVelZ[i] = vz;
    this.spAge[i] = 0;
    this.spMaxAge[i] = maxAge;
    this.spStartScale[i] = startScale;
    this.spEndScale[i] = endScale;
    this.spPeakAlpha[i] = peakAlpha;
    this.spRot[i] = Math.random() * Math.PI * 2;
    this.spSpin[i] = (Math.random() - 0.5) * 2.6;
    this.spGravity[i] = gravity;
    this.spDrag[i] = drag;
    this.spCurl[i] = curl;
    this.spKind[i] = kind;

    const c4 = i * 4;
    this.colorAlphaArr[c4] = r;
    this.colorAlphaArr[c4 + 1] = g;
    this.colorAlphaArr[c4 + 2] = b;
    this.colorAlphaArr[c4 + 3] = 0;

    const r2 = i * 2;
    this.rotKindArr[r2] = this.spRot[i];
    this.rotKindArr[r2 + 1] = kind;
  }

  spawnPebble(px, py, pz, vx, vy, vz, scale, maxAge, colorHex) {
    const i = this.pbCursor;
    this.pbCursor = (this.pbCursor + 1) % this.maxPebbles;

    this.pbActive[i] = 1;
    this.pbPosX[i] = px;
    this.pbPosY[i] = py;
    this.pbPosZ[i] = pz;
    this.pbVelX[i] = vx;
    this.pbVelY[i] = vy;
    this.pbVelZ[i] = vz;
    this.pbAge[i] = 0;
    this.pbMaxAge[i] = maxAge;
    this.pbScale[i] = scale;
    this.pbRot[i] = Math.random() * 6.28;

    this._tmpCol.setHex(colorHex);
    this.pebbleMesh.setColorAt(i, this._tmpCol);
    this.pebbleMesh.instanceColor.needsUpdate = true;
  }

  /** Backward-compatible emit helper for external callers if needed. */
  emit(pos, vel, colorHex, baseScale = 0.7, maxAge = 0.9) {
    if (!this.enabled) return;
    this._tmpCol.setHex(colorHex);
    this.spawnSprite(
      pos.x, pos.y, pos.z,
      vel.x, vel.y, vel.z,
      this._tmpCol.r, this._tmpCol.g, this._tmpCol.b,
      0.55,
      baseScale * 0.7,
      baseScale * 2.4,
      maxAge,
      -1.5,
      0.95,
      0.8,
      KIND_DUST
    );
  }

  emitForRacer(racer, isPlayer, track, emitExhaustTick) {
    const speed = racer.speed || 0;
    const uClamped = racer.u < 0 ? 0 : racer.u > 1 ? 1 : racer.u;
    const fIdx = Math.min(track.samples, Math.round(uClamped * track.samples));
    const f = track.frames[fIdx];
    const zoneId = uClamped < 0.38 ? 'FARMS_DIRT' : uClamped < 0.62 ? 'FLOODED_CANAL' : 'BAZAAR_HIGHWAY';
    const inWater = uClamped >= 0.41 && uClamped <= 0.60 && f.pos.y < -0.08;
    const absLat = Math.abs(racer.lateral || 0);
    const nearCurb = absLat > track.roadHalfWidth - 2.4;
    const offRoad = absLat > track.roadHalfWidth - 0.55;

    const slip = Math.min(
      1.6,
      Math.abs(racer.lateralVel || 0) * 0.24 + Math.abs(racer.headingOffset || 0) * 2.3 + ((racer.spinoutTimer || 0) > 0 ? 1.1 : 0)
    );
    const speedNorm = Math.min(1.35, speed / 26.0);

    const rx = f.right.x;
    const rz = f.right.z;
    const tx = f.tangent.x;
    const tz = f.tangent.z;
    const wp = racer.worldPos;

    // 4 Wheel offsets (front single + rear wide dual tires)
    if (speed > 3.5) {
      // [latX, fwdZ, isRear]
      const wheelOffsets = [
        [-0.86, 1.52, false],
        [ 0.86, 1.52, false],
        [-0.92, -1.32, true],
        [ 0.92, -1.32, true],
      ];

      for (let w = 0; w < 4; w++) {
        const wLat = wheelOffsets[w][0];
        const wFwd = wheelOffsets[w][1];
        const isRear = wheelOffsets[w][2];

        // On AI trucks beyond 45m, skip front wheels to stay ultra-lightweight at 60 FPS
        if (!isPlayer && !isRear && Math.random() > 0.45) continue;

        const wx = wp.x + rx * wLat + tx * wFwd;
        const wy = wp.y + (isRear ? 0.22 : 0.18);
        const wz = wp.z + rz * wLat + tz * wFwd;
        const sideSign = wLat < 0 ? -1 : 1;

        if (inWater) {
          // 2. ZONE 2 FLOODED CANAL: Tall bright white-tan fan-shaped roostertails shooting sideways & back!
          const sprayChance = isRear ? 0.95 : 0.62;
          if (Math.random() < sprayChance * Math.max(0.35, speedNorm)) {
            const outSpeed = (isRear ? 3.4 : 4.2) + Math.random() * 2.8 + speedNorm * 2.2;
            const upSpeed = (isRear ? 3.8 : 2.6) + Math.random() * 2.8 * speedNorm;
            const backSpeed = -(2.2 + speed * 0.16);
            const tintJitter = 0.92 + Math.random() * 0.10;
            this.spawnSprite(
              wx, wy + 0.12, wz,
              rx * sideSign * outSpeed + tx * backSpeed + (Math.random() - 0.5) * 1.2,
              upSpeed,
              rz * sideSign * outSpeed + tz * backSpeed + (Math.random() - 0.5) * 1.2,
              0.91 * tintJitter, 0.89 * tintJitter, 0.83 * tintJitter, // Bright white-tan spray
              isRear ? 0.62 : 0.48,
              isRear ? 0.55 : 0.42,
              isRear ? 2.45 + speedNorm * 0.7 : 1.75,
              0.52 + Math.random() * 0.28,
              -8.8, // Heavy water droplet arc
              0.94,
              0.55,
              KIND_WATER
            );
          }
        } else if (zoneId === 'FARMS_DIRT' || offRoad || zoneId === 'FLOODED_CANAL') {
          // 1. ZONE 1 DIRT (or muddy banks / shoulders): Rolling backlit beige-gold dust plumes + gravel pebbles
          const dustChance = (isRear ? 0.88 : 0.48) * Math.min(1.0, 0.35 + speedNorm * 0.65 + slip * 0.4);
          if (Math.random() < dustChance) {
            const backVel = -(1.4 + speed * 0.14);
            const sideVel = sideSign * (0.65 + slip * 1.45 + Math.random() * 0.8);
            const jitter = 0.90 + Math.random() * 0.18;
            const isMud = zoneId === 'FLOODED_CANAL';
            this.spawnSprite(
              wx + (Math.random() - 0.5) * 0.25,
              wy + 0.08,
              wz + (Math.random() - 0.5) * 0.25,
              rx * sideVel + tx * backVel,
              0.75 + Math.random() * 1.15 + slip * 0.65,
              rz * sideVel + tz * backVel,
              (isMud ? 0.54 : 0.82) * jitter,
              (isMud ? 0.44 : 0.68) * jitter,
              (isMud ? 0.33 : 0.48) * jitter,
              (isRear ? 0.52 : 0.34) * Math.min(1.15, 0.65 + slip * 0.4),
              isRear ? 0.68 : 0.45,
              (isRear ? 2.85 : 1.85) + speedNorm * 0.85 + slip * 0.6,
              0.85 + Math.random() * 0.55,
              -0.45, // Low billowing linger
              0.92,
              1.35,  // Curl turbulence
              KIND_DUST
            );
          }

          // Kick small dark gravel pebbles & dirt clods upward off the rear dual mudflaps!
          if (isRear && speed > 7 && Math.random() < (isPlayer ? 0.58 : 0.22) * (0.6 + slip * 0.6)) {
            const pBack = -(3.5 + speed * 0.24 + Math.random() * 3.0);
            const pSide = sideSign * (0.8 + Math.random() * 1.8) + (Math.random() - 0.5) * 1.6;
            const pUp = 2.6 + Math.random() * 3.2 * speedNorm;
            this.spawnPebble(
              wx - tx * 0.35,
              wy + 0.14,
              wz - tz * 0.35,
              rx * pSide + tx * pBack,
              pUp,
              rz * pSide + tz * pBack,
              0.65 + Math.random() * 0.85,
              0.55 + Math.random() * 0.32,
              Math.random() < 0.5 ? 0x3b2d1f : 0x594531
            );
          }
        } else {
          // 3. ZONE 3 KARACHI ASPHALT: Light grey road dust near curbs + crisp tire rubber puffs during hard drifts
          if (nearCurb && Math.random() < (isRear ? 0.62 : 0.30) * speedNorm) {
            const backVel = -(1.2 + speed * 0.12);
            this.spawnSprite(
              wx, wy, wz,
              rx * sideSign * (0.5 + Math.random() * 0.7) + tx * backVel,
              0.55 + Math.random() * 0.85,
              rz * sideSign * (0.5 + Math.random() * 0.7) + tz * backVel,
              0.72, 0.68, 0.61, // Dusty Karachi curb grit
              0.34,
              0.42,
              1.95,
              0.72 + Math.random() * 0.35,
              -0.35,
              0.92,
              1.1,
              KIND_DUST
            );
          }

          // Hard drift / spinout -> crisp pale-grey tire rubber smoke off rear duals
          if (isRear && slip > 0.36 && Math.random() < Math.min(0.92, slip * 0.75)) {
            const backVel = -(1.0 + speed * 0.08);
            this.spawnSprite(
              wx, wy + 0.05, wz,
              rx * sideSign * (0.7 + slip * 1.1) + tx * backVel,
              0.95 + Math.random() * 0.8,
              rz * sideSign * (0.7 + slip * 1.1) + tz * backVel,
              0.78, 0.79, 0.81,
              Math.min(0.56, 0.28 + slip * 0.26),
              0.48,
              2.25 + slip * 0.5,
              0.75 + Math.random() * 0.35,
              -0.25,
              0.91,
              1.45,
              KIND_RUBBER
            );
          }
        }
      }
    }

    // 4. DIESEL EXHAUST: Strictly emitted from the visible silencer pipe(s) ONLY!
    //    - Standard Mazda: single bottom-left silencer mouth (Anchor_Exhaust_L)
    //    - Gujjar Rainbow: twin vertical chrome stacks (Anchor_Exhaust_L & Anchor_Exhaust_R)
    const isBoost = Boolean(racer.isBoosting);
    if (emitExhaustTick || (isBoost && isPlayer)) {
      const anchors = racer.truck.anchors || {};
      const isTwinStack = Boolean(racer.truck.hasTwinStacks);
      const emitChance = isBoost ? 1.0 : isTwinStack ? 0.72 : isPlayer ? 0.55 : 0.30;

      if (Math.random() < emitChance) {
        // Emit ONLY from real twin vertical chrome stacks (Gujjar Dairy) OR the rear-left underbody silencer tailpipe!
        // Never emit mid-chassis under the cab where dark smoke rises up through the roof!
        const pipeWorldPositions = [];
        if (isTwinStack) {
          if (anchors.Anchor_Exhaust_L) {
            const pL = new THREE.Vector3();
            anchors.Anchor_Exhaust_L.getWorldPosition(pL);
            pipeWorldPositions.push(pL);
          }
          if (anchors.Anchor_Exhaust_R) {
            const pR = new THREE.Vector3();
            anchors.Anchor_Exhaust_R.getWorldPosition(pR);
            pipeWorldPositions.push(pR);
          }
        }
        if (pipeWorldPositions.length === 0) {
          // Real rear-left underbody Mazda T3500 silencer exit behind the rear bumper
          pipeWorldPositions.push(
            new THREE.Vector3(
              wp.x - tx * 2.45 - rx * 0.62,
              wp.y + 0.34,
              wp.z - tz * 2.45 - rz * 0.62
            )
          );
        }

        for (let pIdx = 0; pIdx < pipeWorldPositions.length; pIdx++) {
          this._tmpVec.copy(pipeWorldPositions[pIdx]);

          // Tight realistic nozzle jet right out of the silencer mouth that expands softly behind the truck
          const puffsThisPipe = isBoost ? 2 : 1;
          for (let k = 0; k < puffsThisPipe; k++) {
            const dark = isBoost ? 0.16 + Math.random() * 0.06 : isTwinStack ? 0.20 : 0.28;
            const jetBack = -(isBoost ? 6.5 + speed * 0.22 : 3.2 + speed * 0.14);
            const upVel = isTwinStack
              ? (isBoost ? 3.8 : 2.2) + Math.random() * 0.9
              : (isBoost ? 0.12 : 0.18) + Math.random() * 0.22;
            const spread = isBoost ? 0.38 : 0.25;

            this.spawnSprite(
              this._tmpVec.x + tx * (k * -0.18) + (Math.random() - 0.5) * 0.04,
              this._tmpVec.y + (Math.random() - 0.5) * 0.04,
              this._tmpVec.z + tz * (k * -0.18) + (Math.random() - 0.5) * 0.04,
              tx * jetBack + rx * (Math.random() - 0.5) * spread,
              upVel,
              tz * jetBack + rz * (Math.random() - 0.5) * spread,
              dark, dark, dark + 0.015,
              isBoost ? 0.34 : isTwinStack ? 0.26 : 0.16, // Subtle realistic translucent diesel wisp
              isBoost ? 0.12 : 0.10,
              isBoost ? 1.15 + Math.random() * 0.35 : isTwinStack ? 0.95 : 0.65,
              isBoost ? 0.62 + Math.random() * 0.20 : 0.48 + Math.random() * 0.18,
              isTwinStack ? 0.65 : 0.28,
              0.88,
              isBoost ? 1.4 : 1.0,
              KIND_EXHAUST
            );
          }
        }
      }
    }
  }

  update(dt, player, aiRacers, track) {
    if (!this.enabled) return;
    this.time += dt;

    this._emitAccum += dt;
    this._exhaustAccum += dt;
    const doEmit = this._emitAccum >= 0.024;
    const doExhaust = this._exhaustAccum >= 0.048;

    if (doEmit || doExhaust) {
      if (doEmit) this._emitAccum = 0;
      if (doExhaust) this._exhaustAccum = 0;

      if (player) {
        this.emitForRacer(player, true, track, doExhaust);
        for (let i = 0; i < aiRacers.length; i++) {
          const ai = aiRacers[i];
          const dx = ai.worldPos.x - player.worldPos.x;
          const dz = ai.worldPos.z - player.worldPos.z;
          if (dx * dx + dz * dz < 95 * 95) {
            this.emitForRacer(ai, false, track, doExhaust);
          }
        }
      }
    }

    // ── Advance all pooled billboarding sprites (ZERO allocations!) ──
    const tNow = this.time;
    const posArr = this.posScaleArr;
    const colArr = this.colorAlphaArr;
    const rotArr = this.rotKindArr;

    for (let i = 0; i < this.maxSprites; i++) {
      if (!this.spActive[i]) continue;
      const age = this.spAge[i] + dt;
      const maxAge = this.spMaxAge[i];
      const i4 = i * 4;

      if (age >= maxAge) {
        this.spActive[i] = 0;
        posArr[i4 + 3] = 0;
        colArr[i4 + 3] = 0;
        continue;
      }

      this.spAge[i] = age;
      const t = age / maxAge;

      // Analytical sinusoidal curl turbulence for billowing organic smoke & dust
      const curlAmt = this.spCurl[i] * dt;
      const px = this.spPosX[i];
      const py = this.spPosY[i];
      const pz = this.spPosZ[i];
      const curlX = Math.sin(py * 1.9 + pz * 0.45 + tNow * 2.4) * curlAmt;
      const curlZ = Math.cos(px * 0.45 + py * 1.7 - tNow * 2.1) * curlAmt;

      const damp = Math.pow(this.spDrag[i], dt * 60.0);
      const vx = (this.spVelX[i] + curlX) * damp;
      const vy = (this.spVelY[i] + this.spGravity[i] * dt) * damp;
      const vz = (this.spVelZ[i] + curlZ) * damp;

      this.spVelX[i] = vx;
      this.spVelY[i] = vy;
      this.spVelZ[i] = vz;

      const nx = px + vx * dt;
      const ny = py + vy * dt;
      const nz = pz + vz * dt;
      this.spPosX[i] = nx;
      this.spPosY[i] = ny;
      this.spPosZ[i] = nz;

      // Smooth nonlinear scale expansion + bell-curve alpha fade-in / cubic fade-out
      const easeOut = 1.0 - (1.0 - t) * (1.0 - t);
      const scale = this.spStartScale[i] + (this.spEndScale[i] - this.spStartScale[i]) * easeOut;
      const fadeIn = t < 0.14 ? t / 0.14 : 1.0;
      const fadeOut = (1.0 - t) * (1.0 - t);
      const alpha = this.spPeakAlpha[i] * fadeIn * fadeOut;

      const rot = this.spRot[i] + this.spSpin[i] * dt;
      this.spRot[i] = rot;

      posArr[i4] = nx;
      posArr[i4 + 1] = ny;
      posArr[i4 + 2] = nz;
      posArr[i4 + 3] = scale;
      colArr[i4 + 3] = alpha;
      rotArr[i * 2] = rot;
    }

    this.posScaleAttr.needsUpdate = true;
    this.colorAlphaAttr.needsUpdate = true;
    this.rotKindAttr.needsUpdate = true;

    // ── Advance all pooled gravel pebbles & dirt clods (ZERO allocations!) ──
    let pebDirty = false;
    for (let i = 0; i < this.maxPebbles; i++) {
      if (!this.pbActive[i]) continue;
      pebDirty = true;
      const age = this.pbAge[i] + dt;
      if (age >= this.pbMaxAge[i]) {
        this.pbActive[i] = 0;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.pebbleMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      this.pbAge[i] = age;
      this.pbVelY[i] -= 14.5 * dt;
      this.pbPosX[i] += this.pbVelX[i] * dt;
      this.pbPosY[i] += this.pbVelY[i] * dt;
      this.pbPosZ[i] += this.pbVelZ[i] * dt;
      const rot = this.pbRot[i] + dt * 9.5;
      this.pbRot[i] = rot;

      const s = this.pbScale[i] * (1.0 - (age / this.pbMaxAge[i]) * 0.4);
      this._dummy.position.set(this.pbPosX[i], this.pbPosY[i], this.pbPosZ[i]);
      this._dummy.rotation.set(rot, rot * 0.7, rot * 0.4);
      this._dummy.scale.set(s, s * 0.72, s);
      this._dummy.updateMatrix();
      this.pebbleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (pebDirty) this.pebbleMesh.instanceMatrix.needsUpdate = true;
  }
}
