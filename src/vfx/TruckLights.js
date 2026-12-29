import * as THREE from 'three';
import { ATMOS_UNIFORMS } from './KarachiAtmosphere.js';

/** Shared global uniforms driving all volumetric beams, strobes, arch bulbs & sun shafts. */
export const LIGHT_UNIFORMS = {
  uTime: { value: 0 },
  uBeamIntensity: { value: 0.48 }, // 0.14 Noon | 0.48 Golden Hour | 1.18 Fajr Dawn
  uArtGlow: { value: 0.55 },
};

const BEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uBoost;
  uniform float uBeamIntensity;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    // Smooth grazing-edge Fresnel falloff eliminates hard geometric cone edges
    float ndv = abs(dot(normalize(vNormalView + vec3(0.0, 0.0, 0.0001)), normalize(vViewDir + vec3(0.0, 0.0, 0.0001))));
    float edgeFade = pow(clamp(ndv, 0.0001, 1.0), 1.85);

    // Longitudinal distance attenuation: bright near lens (vUv.y ~ 0.94), smoothly fading to 0 at beam tip
    float distFade = pow(clamp(vUv.y, 0.0001, 1.0), 1.65) * smoothstep(1.0, 0.90, vUv.y);

    // Subtle drifting Karachi dust motes sparkling inside the light beam
    float mote = 0.88 + 0.12 * sin(vWorldPos.x * 1.9 + vWorldPos.z * 1.7 + uTime * 2.2)
                             * cos(vWorldPos.y * 2.8 - uTime * 1.5);

    float alpha = edgeFade * distFade * mote * uBeamIntensity * uBoost * 0.42;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(uColor * (1.1 + 0.4 * vUv.y), clamp(alpha, 0.0, 0.85));
  }
`;

const SUN_SHAFT_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SUN_SHAFT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    // Soft multi-beam diagonal Karachi sun rays piercing dusty air
    float xEdge = smoothstep(0.0, 0.25, vUv.x) * (1.0 - smoothstep(0.75, 1.0, vUv.x));
    float yEdge = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));
    float streaks = 0.55 + 0.45 * sin(vUv.x * 18.0 + sin(uTime * 0.25) * 0.6);
    float fine = 0.72 + 0.28 * sin(vUv.x * 41.0 - vUv.y * 4.0);
    float a = xEdge * yEdge * streaks * fine * uOpacity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

let _glowSpriteTex = null;
function getLensGlowTexture() {
  if (_glowSpriteTex) return _glowSpriteTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.25, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.62, 'rgba(255, 255, 255, 0.18)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _glowSpriteTex = new THREE.CanvasTexture(c);
  return _glowSpriteTex;
}

/**
 * Creates a tapered open-ended volumetric beam geometry oriented along -Z forward.
 * UV.y = 1.0 at the narrow lens origin (z = 0), 0.0 at the wide far end (z = -length).
 */
function createBeamGeometry(nearR, farR, length) {
  const geo = new THREE.CylinderGeometry(nearR, farR, length, 16, 1, true);
  // Rotate so top (+Y, radius nearR, uv.y=1) is at z=0 and bottom (-Y, farR, uv.y=0) extends to z=-length
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

export function createVolumetricBeamMaterial(colorHex, boost = 1.0) {
  return new THREE.ShaderMaterial({
    name: 'KarachiVolumetricBeam',
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uBoost: { value: boost },
      uBeamIntensity: LIGHT_UNIFORMS.uBeamIntensity,
      uTime: LIGHT_UNIFORMS.uTime,
    },
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Authentic dairy-specific headlight profiles matching all 5 finalized Karachi Milk Mazdas. */
function getHeadlightStyle(dairyId) {
  switch (dairyId) {
    case 'js_dairy_farm': // J/S Dairy Farm -> crisp LED white
    case 'haji_arif_langriyal':
      return {
        color: '#e0f2fe',
        length: 10.5,
        nearR: 0.13,
        farR: 1.48,
        boost: 1.08,
        hasStrobe: false,
      };
    case 'gujjar_rainbow': // Gujjar Dairy -> Angry-Eye intense amber fog beams
      return {
        color: '#ffaa22',
        length: 9.8,
        nearR: 0.16,
        farR: 1.72,
        boost: 1.15,
        hasStrobe: false,
      };
    case 'gm_dairy': // GM Dairy -> bright white cube LEDs + rotating amber roof strobes!
      return {
        color: '#f0f9ff',
        length: 10.2,
        nearR: 0.15,
        farR: 1.55,
        boost: 1.12,
        hasStrobe: true,
      };
    case 'haji_ishrat_meo':
    case 'gujjar_wholesalers':
    default: // Warm halogen beams
      return {
        color: '#ffe29e',
        length: 9.6,
        nearR: 0.14,
        farR: 1.52,
        boost: 1.0,
        hasStrobe: false,
      };
  }
}

/**
 * Shared helper for TrafficManager: attaches lightweight volumetric headlight beam(s)
 * to every oncoming & same-lane Karachi traffic vehicle (70cc bike, rickshaw, Ravi, Mehran, W-11, Bedford).
 */
let _trafficBeamMat = null;
let _trafficBikeGeo = null;
let _trafficCarGeo = null;

export function attachTrafficHeadlights(mesh, spec) {
  if (!_trafficBeamMat) {
    _trafficBeamMat = createVolumetricBeamMaterial('#ffe4a6', 0.72);
    _trafficBikeGeo = createBeamGeometry(0.08, 0.82, 6.2);
    _trafficCarGeo = createBeamGeometry(0.11, 1.12, 7.6);
  }

  const group = new THREE.Group();
  group.name = 'TrafficVolumetricBeams';

  if (spec.type === 'bike' || spec.type === 'rickshaw') {
    const beam = new THREE.Mesh(_trafficBikeGeo, _trafficBeamMat);
    beam.position.set(0, spec.type === 'bike' ? 0.86 : 0.78, -spec.halfL * 0.92);
    beam.rotation.x = -0.06;
    beam.renderOrder = 3;
    group.add(beam);
  } else {
    const xOff = spec.halfW * 0.66;
    const yOff = spec.type === 'w11' || spec.type === 'bedford' ? 0.98 : 0.68;
    const zOff = -spec.halfL * 0.94;
    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(_trafficCarGeo, _trafficBeamMat);
      beam.position.set(side * xOff, yOff, zOff);
      beam.rotation.x = -0.055;
      beam.renderOrder = 3;
      group.add(beam);
    }
  }

  mesh.add(group);
  return group;
}

/**
 * Realism Upgrade 10/12 (Layer 9):
 * Manages:
 * - Dairy-specific volumetric headlight beams on Anchor_Headlight_L/R
 * - Rotating amber roof strobe beams on GM Dairy
 * - Emissive dynamic brake/tail lights on all 6 Mazdas
 * - Glowing multi-color Pakistani truck-art arch bulbs & Taj jewels
 * - Subtle diagonal golden-hour atmospheric sun shafts
 */
export class TruckLights {
  constructor(engine) {
    this.engine = engine;
    this.enabled = true;
    this.racerRigList = [];
    this.beamObjects = [];
    this.strobePivots = [];
    this.artBulbMats = [];
    this.sunShaftGroup = null;
    this.sunShaftMat = null;
    this.timePresetId = 'GOLDEN_HOUR';

    this.buildSunShafts();
  }

  buildSunShafts() {
    this.sunShaftGroup = new THREE.Group();
    this.sunShaftGroup.name = 'KarachiGoldenSunShafts';

    this.sunShaftMat = new THREE.ShaderMaterial({
      name: 'KarachiSunShaftShader',
      uniforms: {
        uColor: { value: new THREE.Color('#ffd38a') },
        uOpacity: { value: 0.14 },
        uTime: LIGHT_UNIFORMS.uTime,
      },
      vertexShader: SUN_SHAFT_VERT,
      fragmentShader: SUN_SHAFT_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const shaftGeo = new THREE.PlaneGeometry(54, 92);
    const offsets = [
      [-32, 34, -85, -0.34],
      [18, 38, -110, -0.32],
      [62, 30, -92, -0.36],
    ];
    for (const [ox, oy, oz, roll] of offsets) {
      const m = new THREE.Mesh(shaftGeo, this.sunShaftMat);
      m.position.set(ox, oy, oz);
      m.rotation.z = roll;
      m.renderOrder = 3;
      this.sunShaftGroup.add(m);
    }

    this.engine.scene.add(this.sunShaftGroup);
  }

  /** Attaches dairy-matched headlight shafts, GM roof strobes, dynamic brake lamps & truck-art bulbs. */
  attachToRacers(allRacers) {
    this.racerRigList = [];
    this.beamObjects = [];
    this.strobePivots = [];
    this.artBulbMats = [];

    const glowTex = getLensGlowTexture();
    const bulbGeo = new THREE.SphereGeometry(0.024, 6, 5);
    const jewelGeo = new THREE.OctahedronGeometry(0.036, 0);
    const tailBoxGeo = new THREE.BoxGeometry(0.22, 0.09, 0.06);
    const artPalette = [0xff3b5c, 0x22c55e, 0x38bdf8, 0xfbbf24, 0xe879f9];

    for (const r of allRacers) {
      const cfg = r.truck.config;
      const style = getHeadlightStyle(cfg.id);
      const pivot = r.truck.bodyPivot;
      const anchors = r.truck.anchors || {};

      // 1. Twin Volumetric Headlight Cones + Lens Flares on Anchor_Headlight_L / Anchor_Headlight_R
      const beamGeo = createBeamGeometry(style.nearR, style.farR, style.length);
      const beamMat = createVolumetricBeamMaterial(style.color, style.boost);
      const flareMat = new THREE.SpriteMaterial({
        map: glowTex,
        color: style.color,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const hlAnchors = [
        [anchors.Anchor_Headlight_L, -0.74, 0.88, -2.52],
        [anchors.Anchor_Headlight_R,  0.74, 0.88, -2.52],
      ];

      pivot.updateMatrixWorld(true);
      const tmpW = new THREE.Vector3();
      for (const [anc, fx, fy, fz] of hlAnchors) {
        const beam = new THREE.Mesh(beamGeo, beamMat);
        // Always mount directly on bodyPivot facing strictly forward (-Z) so Blender Empty rotations
        // NEVER aim volumetric headlight cones straight up into the sky!
        beam.rotation.x = -0.065;
        beam.renderOrder = 3;

        const flare = new THREE.Sprite(flareMat);
        flare.scale.set(0.92, 0.92, 1);
        flare.renderOrder = 4;

        let lx = fx, ly = fy, lz = fz;
        if (anc) {
          anc.getWorldPosition(tmpW);
          pivot.worldToLocal(tmpW);
          lx = tmpW.x;
          ly = THREE.MathUtils.clamp(tmpW.y, 0.55, 1.35);
          lz = Math.min(tmpW.z, -2.15);
        }
        beam.position.set(lx, ly, lz);
        flare.position.set(lx, ly, lz - 0.04);
        pivot.add(beam);
        pivot.add(flare);
        this.beamObjects.push(beam, flare);
      }

      // 2. GM Dairy Exclusive: Rotating Amber Roof Strobe Beacon + Dual Sweeping Volumetric Shafts!
      if (style.hasStrobe) {
        const strobeBase = new THREE.Group();
        strobeBase.position.set(0, 2.68, -1.35);

        const dome = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.13, 0.16, 10),
          new THREE.MeshStandardMaterial({
            color: 0xffaa00,
            emissive: 0xff8800,
            emissiveIntensity: 3.2,
            roughness: 0.2,
          })
        );
        strobeBase.add(dome);

        const strobeRotor = new THREE.Group();
        const strobeGeo = createBeamGeometry(0.08, 0.92, 5.4);
        const strobeMat = createVolumetricBeamMaterial('#ff9900', 1.35);
        for (const dir of [0, Math.PI]) {
          const sBeam = new THREE.Mesh(strobeGeo, strobeMat);
          sBeam.rotation.y = dir;
          sBeam.rotation.x = -0.10;
          sBeam.renderOrder = 4;
          strobeRotor.add(sBeam);
          this.beamObjects.push(sBeam);
        }
        strobeBase.add(strobeRotor);
        pivot.add(strobeBase);
        this.strobePivots.push(strobeRotor);
      }

      // 3. Dynamic Emissive Tail & Brake Lights (use embedded Anchor_Taillight_L/R + Mat_Light_Taillight_Red on bespoke GLBs!)
      const brakeMat = new THREE.MeshStandardMaterial({
        color: 0x991111,
        emissive: 0xff1a1a,
        emissiveIntensity: 0.75,
        roughness: 0.25,
      });
      const brakeHaloMat = new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xff2211,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const brakeHalos = [];
      const tlAnchors = [
        [anchors.Anchor_Taillight_L, -0.66, 0.72, 2.40],
        [anchors.Anchor_Taillight_R,  0.66, 0.72, 2.40],
      ];
      for (const [anc, sx, sy, sz] of tlAnchors) {
        const halo = new THREE.Sprite(brakeHaloMat);
        halo.scale.set(0.46, 0.46, 1);
        halo.renderOrder = 4;
        if (anc) {
          // Bespoke GLBs already have real modeled taillights — attach soft rear brake halo!
          halo.position.set(0, 0, r.truck.isFlippedZ ? -0.08 : 0.08);
          anc.add(halo);
        } else {
          const lamp = new THREE.Mesh(tailBoxGeo, brakeMat);
          lamp.position.set(sx, sy, sz);
          pivot.add(lamp);
          halo.position.set(sx, sy, sz + 0.08);
          pivot.add(halo);
        }
        brakeHalos.push(halo);
      }

      // 4. Bespoke GLBs already contain real modeled Mat_Light_ArchLED & Mat_Light_TajJewel — only add extra bulbs on legacy trucks!
      let artInst = null;
      if (!cfg.isFinalizedBespoke) {
        const artMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        artInst = new THREE.InstancedMesh(bulbGeo, artMat, 15);
        artInst.name = 'TruckArtGlowBulbs';
        const dummy = new THREE.Object3D();
        const col = new THREE.Color();
        let bi = 0;
        for (let b = 0; b < 5; b++) {
          col.setHex(artPalette[b % artPalette.length]);
          const zPos = -0.25 + b * 0.58;
          for (const side of [-0.82, 0.82]) {
            dummy.position.set(side, 2.02 + Math.sin((b / 4) * Math.PI) * 0.14, zPos);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            artInst.setMatrixAt(bi, dummy.matrix);
            artInst.setColorAt(bi++, col);
          }
          const tFrac = (b - 2) * 0.30;
          dummy.position.set(tFrac, 2.48 + (1.0 - Math.abs(tFrac) * 0.6) * 0.12, -2.22);
          dummy.scale.set(1.25, 1.25, 1.25);
          dummy.updateMatrix();
          artInst.setMatrixAt(bi, dummy.matrix);
          artInst.setColorAt(bi++, col);
        }
        artInst.instanceColor.needsUpdate = true;
        pivot.add(artInst);
        this.artBulbMats.push({ mat: artMat, baseColor: new THREE.Color(0xffffff), phase: this.racerRigList.length * 0.9 });
      }

      this.racerRigList.push({
        racer: r,
        brakeMat,
        brakeHaloMat,
        brakeHalos,
        artGroup: artInst,
        emissiveMats: r.truck.emissiveMats || [],
        taillightMats: r.truck.taillightMats || [],
        reverseLightMats: r.truck.reverseLightMats || [],
      });
    }
  }

  /** Automatically scales volumetric beam intensity & sun shaft warmth by Time-of-Day preset. */
  setTimePreset(presetId) {
    this.timePresetId = presetId;
    if (presetId === 'FAJR_DAWN') {
      LIGHT_UNIFORMS.uBeamIntensity.value = 1.22;
      LIGHT_UNIFORMS.uArtGlow.value = 1.05;
      if (this.sunShaftMat) {
        this.sunShaftMat.uniforms.uColor.value.set('#ffae70');
        this.sunShaftMat.uniforms.uOpacity.value = 0.11;
      }
    } else if (presetId === 'KARACHI_NOON') {
      LIGHT_UNIFORMS.uBeamIntensity.value = 0.14;
      LIGHT_UNIFORMS.uArtGlow.value = 0.38;
      if (this.sunShaftMat) {
        this.sunShaftMat.uniforms.uColor.value.set('#fff2d4');
        this.sunShaftMat.uniforms.uOpacity.value = 0.05;
      }
    } else {
      // GOLDEN_HOUR
      LIGHT_UNIFORMS.uBeamIntensity.value = 0.50;
      LIGHT_UNIFORMS.uArtGlow.value = 0.65;
      if (this.sunShaftMat) {
        this.sunShaftMat.uniforms.uColor.value.set('#ffd082');
        this.sunShaftMat.uniforms.uOpacity.value = 0.15;
      }
    }
  }

  setEnabled(flag, trafficVehicles = []) {
    this.enabled = flag;
    for (const obj of this.beamObjects) obj.visible = flag;
    if (this.sunShaftGroup) this.sunShaftGroup.visible = flag;
    for (const tv of trafficVehicles) {
      if (tv.headlightGroup) tv.headlightGroup.visible = flag;
    }
  }

  update(dt, camera) {
    LIGHT_UNIFORMS.uTime.value += dt;
    const t = LIGHT_UNIFORMS.uTime.value;

    // Spin GM Dairy's twin amber roof strobe beams smoothly
    for (const rotor of this.strobePivots) {
      rotor.rotation.y += dt * 4.4;
    }

    // Update dynamic emissive lighting materials (Noon 0.4 | Golden Hour 1.6 | Fajr 3.5) + brake brightening!
    const timeEmissive =
      this.timePresetId === 'FAJR_DAWN' ? 3.5 : this.timePresetId === 'KARACHI_NOON' ? 0.4 : 1.6;

    for (const rig of this.racerRigList) {
      const b = THREE.MathUtils.clamp(rig.racer.brakeIntensity || 0, 0, 1);
      const isFajr = this.timePresetId === 'FAJR_DAWN';
      const baseEmissive = isFajr ? 1.25 : 0.65;
      const baseHalo = isFajr ? 0.34 : 0.20;

      // Scale all 10 embedded glTF Mat_Light_* materials dynamically by Time of Day
      for (const em of rig.emissiveMats || []) {
        em.emissiveIntensity = timeEmissive;
      }
      // Brighten Mat_Light_Taillight_Red sharply on braking!
      for (const tm of rig.taillightMats || []) {
        tm.emissiveIntensity = timeEmissive + b * 3.8;
      }
      // Brighten white Mat_Light_Reverse backup lamps ONLY when driving in Reverse ('R')!
      const isReversing = rig.racer.gear === 'R' || (rig.racer.speed || 0) < -0.35;
      for (const rm of rig.reverseLightMats || []) {
        rm.emissiveIntensity = isReversing ? 4.8 : 0.12;
      }

      rig.brakeMat.emissiveIntensity = baseEmissive + b * 4.2;
      rig.brakeHaloMat.opacity = baseHalo + b * 0.74;
      const hs = 0.46 + b * 0.56;
      for (const h of rig.brakeHalos) {
        h.scale.set(hs, hs, 1);
      }
    }

    // Gentle Pakistani truck-art LED bulb & Taj jewel rhythmic twinkle
    const artBoost = LIGHT_UNIFORMS.uArtGlow.value;
    for (const entry of this.artBulbMats) {
      const pulse = 0.65 + 0.35 * Math.sin(t * 4.5 + entry.phase);
      entry.mat.color.copy(entry.baseColor).multiplyScalar(artBoost * (0.75 + 0.55 * pulse));
    }

    // Anchor diagonal golden-hour sun shafts ahead of the camera aligned toward the sun
    if (this.sunShaftGroup && this.sunShaftGroup.visible && camera) {
      this.sunShaftGroup.position.copy(camera.position);
      const sun = ATMOS_UNIFORMS.uSunDir.value;
      const yaw = Math.atan2(sun.x, -sun.z);
      this.sunShaftGroup.rotation.y = -yaw;
    }
  }
}
