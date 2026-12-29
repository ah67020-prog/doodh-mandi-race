import * as THREE from 'three';
import { getChassisAOTexture, getWheelAOTexture } from './ContactAO.js';
import { KarachiAtmosphere, TIME_PRESETS } from './KarachiAtmosphere.js';
import { TruckLights } from './TruckLights.js';

export { TIME_PRESETS };

export const GRAPHICS_PRESETS = {
  ULTRA_LOW: {
    label: 'Lowest (Mobile)',
    pixelRatio: 0.85,
    shadowSize: 512,
    layers: {
      surfaceDetail: true,
      tireRutNormals: false,
      wetPuddles: false,
      chassisPhysics: true,
      ambientOcclusion: true,
      goldenShadows: false,
      planarWater: false,
      goldenGlow: false,
      dustParticles: true,
      volumetricHeadlights: false,
      karachiDetails: true,
      postProcessing: false,
    },
  },
  LOW: {
    label: 'Low',
    pixelRatio: 1.0,
    shadowSize: 1024,
    layers: {
      surfaceDetail: true,
      tireRutNormals: false,
      wetPuddles: false,
      chassisPhysics: true,
      ambientOcclusion: true,
      goldenShadows: false,
      planarWater: false,
      goldenGlow: false,
      dustParticles: true,
      volumetricHeadlights: false,
      karachiDetails: true,
      postProcessing: false,
    },
  },
  MEDIUM: {
    label: 'Medium',
    pixelRatio: 1.35,
    shadowSize: 1024,
    layers: {
      surfaceDetail: true,
      tireRutNormals: true,
      wetPuddles: true,
      chassisPhysics: true,
      ambientOcclusion: true,
      goldenShadows: true,
      planarWater: false,
      goldenGlow: true,
      dustParticles: true,
      volumetricHeadlights: true,
      karachiDetails: true,
      postProcessing: false,
    },
  },
  HIGH: {
    label: 'High (60 FPS)',
    pixelRatio: 1.75,
    shadowSize: 2048,
    layers: {
      surfaceDetail: true,
      tireRutNormals: true,
      wetPuddles: true,
      chassisPhysics: true,
      ambientOcclusion: true,
      goldenShadows: true,
      planarWater: true,
      goldenGlow: true,
      dustParticles: true,
      volumetricHeadlights: true,
      karachiDetails: true,
      postProcessing: true,
    },
  },
  ULTRA: {
    label: 'Ultra',
    pixelRatio: 2.0,
    shadowSize: 2048,
    layers: {
      surfaceDetail: true,
      tireRutNormals: true,
      wetPuddles: true,
      chassisPhysics: true,
      ambientOcclusion: true,
      goldenShadows: true,
      planarWater: true,
      goldenGlow: true,
      dustParticles: true,
      volumetricHeadlights: true,
      karachiDetails: true,
      postProcessing: true,
    },
  },
};

export const LAYER_META = [
  { key: 'surfaceDetail',        num: 1,  label: 'Procedural Terrain Noise',    tagline: 'Procedural noise — Karachi dirt, silt & cracked asphalt' },
  { key: 'tireRutNormals',       num: 2,  label: 'Tire-Rut Normal Maps',        tagline: 'Normal maps — dual-tire tracks, pressed in' },
  { key: 'wetPuddles',           num: 3,  label: 'Roughness & Wet Puddles',     tagline: "Roughness map — puddles shine, rubber doesn't" },
  { key: 'chassisPhysics',       num: 4,  label: 'Dual-Rear & Dust Weathering', tagline: 'Heavy Mazda suspension — dual tires & mud weathering' },
  { key: 'ambientOcclusion',     num: 5,  label: 'Ambient Occlusion + Contact', tagline: 'Ambient occlusion — deep grounded contact shadows' },
  { key: 'goldenShadows',        num: 6,  label: 'Soft Golden-Hour Shadows',    tagline: 'Soft golden shadows — Karachi late-afternoon sun' },
  { key: 'planarWater',          num: 7,  label: 'Planar Water Reflection',     tagline: 'Planar reflection — the flooded canal is a mirror' },
  { key: 'goldenGlow',           num: 8,  label: 'Rayleigh Sky & Dust Glow',    tagline: 'Atmospheric scattering — golden haze & backlit dust' },
  { key: 'dustParticles',        num: 9,  label: 'Wheel Dust & Diesel Exhaust', tagline: 'Instanced particles — roostertails, gravel & diesel soot' },
  { key: 'volumetricHeadlights', num: 10, label: 'Volumetric Beams & Art Glow', tagline: 'Volumetric beams — headlights, strobes & brake glow' },
  { key: 'karachiDetails',       num: 11, label: 'Living Karachi Roadside',     tagline: 'Living Karachi — swaying palms, bazaars & leaning bikes' },
  { key: 'postProcessing',       num: 12, label: 'Filmic Bloom & Color Grade',  tagline: 'Filmic post-FX — selective bloom, grading & speed blur' },
];

/**
 * Orchestrates all 12 Progressive Realism Upgrades with live individual checkboxes,
 * Graphics Presets (LOW/MEDIUM/HIGH/ULTRA), Time-of-Day presets, and "Record Progression Mode" (P).
 */
export class VisualStack {
  constructor(engine, track, dustParticles, planarWater, tireTracks = null, traffic = null, envProps = null) {
    this.engine = engine;
    this.track = track;
    this.dustParticles = dustParticles;
    this.planarWater = planarWater;
    this.tireTracks = tireTracks;
    this.traffic = traffic;
    this.envProps = envProps;

    this.preset = 'HIGH';
    this.layers = { ...GRAPHICS_PRESETS.HIGH.layers };

    // Saved original texture references so toggling maps ON/OFF is instant & lossless
    this.savedMaps = new Map();
    this.contactShadows = [];
    this.dynamicTruckAO = [];
    this.allRacers = [];

    // Showcase Progression Reel state (toggled via 'P' hotkey)
    this.showcaseActive = false;
    this.showcaseStep = -1;
    this.showcaseTimer = 0;
    this.showcaseSavedLayers = null;
    this.onShowcaseBanner = null;
    this.onLayersChanged = null;

    this.atmosphere = new KarachiAtmosphere(this.engine);
    this.truckLights = new TruckLights(this.engine);

    this.captureRoadMaps();
    this.injectWetPuddleShader();
  }

  captureRoadMaps() {
    for (const [key, mat] of Object.entries(this.track.zoneMaterials)) {
      this.savedMaps.set(key, {
        map: mat.map,
        normalMap: mat.normalMap,
        roughnessMap: mat.roughnessMap,
        aoMap: mat.aoMap,
        baseRoughness: mat.roughness,
      });
    }
  }

  /** Layer 3: Connect to the unified wet puddle shader uniforms injected by ProceduralSurface.js. */
  injectWetPuddleShader() {
    this.puddleUniforms = [];
    for (const mat of Object.values(this.track.zoneMaterials)) {
      if (mat && mat.userData && mat.userData.puddleUniform) {
        mat.envMapIntensity = 1.45;
        this.puddleUniforms.push(mat.userData.puddleUniform);
      }
    }
  }

  /** Layer 5 & Layer 10: Attach heavy chassis + 4 wheel contact AO shadows, can-rack cavity AO & volumetric beams. */
  attachTruckVisualLayers(allRacers) {
    this.allRacers = allRacers;
    this.contactShadows = [];
    this.dynamicTruckAO = [];

    const chassisTex = getChassisAOTexture();
    const wheelTex = getWheelAOTexture();
    const aoGeo = new THREE.PlaneGeometry(3.35, 6.45);
    aoGeo.rotateX(-Math.PI / 2);

    const wheelFrontGeo = new THREE.PlaneGeometry(0.68, 1.35);
    wheelFrontGeo.rotateX(-Math.PI / 2);
    const wheelRearGeo = new THREE.PlaneGeometry(0.98, 1.45);
    wheelRearGeo.rotateX(-Math.PI / 2);

    const canCavityGeo = new THREE.PlaneGeometry(1.92, 3.15);
    canCavityGeo.rotateX(-Math.PI / 2);
    const canCavityMat = new THREE.MeshBasicMaterial({
      color: 0x090807,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    for (const r of allRacers) {
      const chassisMat = new THREE.MeshBasicMaterial({
        map: chassisTex,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const aoPlane = new THREE.Mesh(aoGeo, chassisMat);
      aoPlane.position.set(0, 0.055, 0);
      r.truck.root.add(aoPlane);
      this.contactShadows.push(aoPlane);

      const wheelSpecs = [
        [r.truck.wheelAnchors?.fl || r.truck.steerPivots?.fl || r.truck.wheels.fl, wheelFrontGeo, -0.83, -1.55],
        [r.truck.wheelAnchors?.fr || r.truck.steerPivots?.fr || r.truck.wheels.fr, wheelFrontGeo,  0.83, -1.55],
        [r.truck.wheelAnchors?.rl || r.truck.wheels.rl, wheelRearGeo, -0.76, 1.20],
        [r.truck.wheelAnchors?.rr || r.truck.wheels.rr, wheelRearGeo,  0.76, 1.20],
      ];
      const wheelMats = [];
      for (const [wNode, wGeo, fx, fz] of wheelSpecs) {
        const wMat = new THREE.MeshBasicMaterial({
          map: wheelTex,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
        });
        const wp = new THREE.Mesh(wGeo, wMat);
        const sgn = r.truck.isFlippedZ ? -1 : 1;
        wp.position.set(wNode ? wNode.position.x * sgn : fx, 0.062, wNode ? wNode.position.z * sgn : fz);
        r.truck.root.add(wp);
        this.contactShadows.push(wp);
        wheelMats.push(wMat);
      }

      // Skip floating dark cavity plane on finalized bespoke GLBs (they have real Blender PBR decks & steel tankers!)
      if (!r.truck.config.isFinalizedBespoke) {
        const canCav = new THREE.Mesh(canCavityGeo, canCavityMat);
        canCav.position.set(0, 1.88, 0.85);
        r.truck.bodyPivot.add(canCav);
        this.contactShadows.push(canCav);
      }

      this.dynamicTruckAO.push({ racer: r, chassisMat, aoPlane, wheelMats });
    }

    // Layer 10: Dairy-specific volumetric headlight beams, GM roof strobe, brake lights & truck-art bulbs
    this.truckLights.attachToRacers(allRacers);
    this.truckLights.setTimePreset(this.atmosphere.presetId);
  }

  applyTimePreset(timeId) {
    this.atmosphere.applyPreset(timeId);
    this.truckLights.setTimePreset(timeId);
    this.engine.setColorGradeForTime(timeId);
  }

  transitionTimePreset(timeId, durationSec = 2.2) {
    this.atmosphere.transitionToPreset(timeId, durationSec);
    this.truckLights.setTimePreset(timeId);
    this.engine.setColorGradeForTime(timeId);
  }

  /**
   * "Record Progression Mode" (Hotkey 'P'):
   * Strips down to bare geometry then reveals Realism Upgrades 1 -> 12 one-by-one with bold banners!
   */
  toggleShowcaseMode() {
    if (this.showcaseActive) {
      this.stopShowcaseMode(true);
      return false;
    }
    this.showcaseActive = true;
    this.showcaseSavedLayers = { ...this.layers };
    this.showcaseStep = 0; // 0 = bare geometry, 1..12 = each layer turned ON
    this.showcaseTimer = 2.2;

    for (const meta of LAYER_META) this.layers[meta.key] = false;
    this.applyAllLayers();
    this.onLayersChanged?.(this.layers);
    this.onShowcaseBanner?.('BASE GEOMETRY', 'Raw untextured track & trucks — 0 / 12 layers');
    return true;
  }

  stopShowcaseMode(restoreAll = true) {
    this.showcaseActive = false;
    this.showcaseStep = -1;
    if (restoreAll) {
      if (this.showcaseSavedLayers) {
        this.layers = { ...this.showcaseSavedLayers };
      } else {
        for (const meta of LAYER_META) this.layers[meta.key] = true;
      }
      this.applyAllLayers();
      this.onLayersChanged?.(this.layers);
    }
    this.onShowcaseBanner?.('', '');
  }

  update(anchorPos, dt = 0.016) {
    this.atmosphere.update(this.engine.camera.position, dt);
    this.truckLights.update(dt, this.engine.camera);

    // Step through Showcase Progression Reel (1..12) cleanly
    if (this.showcaseActive) {
      this.showcaseTimer -= dt;
      if (this.showcaseTimer <= 0) {
        this.showcaseStep++;
        if (this.showcaseStep <= LAYER_META.length) {
          const meta = LAYER_META[this.showcaseStep - 1];
          this.layers[meta.key] = true;
          this.applyAllLayers();
          this.onLayersChanged?.(this.layers);
          this.onShowcaseBanner?.(`LAYER ${meta.num} / 12`, meta.tagline);
          this.showcaseTimer = 2.6;
        } else {
          // Hold final 12/12 full realism banner briefly then end cleanly
          if (this.showcaseStep === LAYER_META.length + 1) {
            this.onShowcaseBanner?.('ALL 12 LAYERS ACTIVE', 'Doodh Mazda Race — Full Karachi Photorealism Stack');
            this.showcaseTimer = 2.6;
          } else {
            this.stopShowcaseMode(false);
          }
        }
      }
    }

    // Dynamically darken & tighten contact AO when suspension compresses into a dip
    if (this.layers.ambientOcclusion) {
      for (const entry of this.dynamicTruckAO) {
        const h = entry.racer.suspensionY || 0;
        const comp = THREE.MathUtils.clamp(0.86 - h * 1.4, 0.48, 0.98);
        entry.chassisMat.opacity = comp;
        const spread = THREE.MathUtils.clamp(1.0 + h * 0.45, 0.90, 1.18);
        entry.aoPlane.scale.set(spread, 1, spread);
      }
    }
  }

  applyPreset(presetId) {
    const p = GRAPHICS_PRESETS[presetId];
    if (!p) return;
    if (this.showcaseActive) this.stopShowcaseMode(false);

    this.preset = presetId;
    this.layers = { ...p.layers };

    this.engine.setPixelRatioCapped(p.pixelRatio);
    this.engine.sunLight.shadow.mapSize.set(p.shadowSize, p.shadowSize);
    if (this.engine.sunLight.shadow.map) {
      this.engine.sunLight.shadow.map.dispose();
      this.engine.sunLight.shadow.map = null;
    }
    if (this.engine.bloomPass) {
      this.engine.bloomPass.strength = presetId === 'ULTRA' ? 0.44 : 0.36;
    }
    this.applyAllLayers();
  }

  toggleLayer(key) {
    if (this.showcaseActive) this.stopShowcaseMode(false);
    this.layers[key] = !this.layers[key];
    this.applyAllLayers();
  }

  applyAllLayers() {
    const L = this.layers;

    // Layers 1, 2, 3, 5 on road materials
    for (const [key, mat] of Object.entries(this.track.zoneMaterials)) {
      const orig = this.savedMaps.get(key);
      if (!orig) continue;
      mat.map = L.surfaceDetail ? orig.map : null;
      mat.normalMap = L.tireRutNormals ? orig.normalMap : null;
      mat.roughnessMap = L.wetPuddles ? orig.roughnessMap : null;
      mat.aoMap = L.ambientOcclusion ? orig.aoMap : null;
      mat.aoMapIntensity = L.ambientOcclusion ? 1.2 : 0.0;
      mat.needsUpdate = true;
    }

    // Layer 2: Dynamic dual-tire rut & skid trails
    if (this.tireTracks) this.tireTracks.setEnabled(L.tireRutNormals);

    // Layer 3: Wet puddle shader uniforms across all 3 road zones
    for (const u of this.puddleUniforms || []) {
      u.value = L.wetPuddles ? 1.0 : 0.0;
    }

    // Layer 4: Progressive dirt/mud rear weathering on all 6 Mazdas
    for (const r of this.allRacers) {
      if (r.truck?.weatherUniforms && !L.chassisPhysics) {
        r.truck.weatherUniforms.uDustLevel.value = 0.0;
        r.truck.weatherUniforms.uMudLevel.value = 0.0;
      }
    }

    // Layer 5: Contact AO shadows
    for (const s of this.contactShadows) s.visible = L.ambientOcclusion;

    // Layer 6: Soft golden-hour directional shadows (disable shadowMap entirely on Lowest/Low mobile to save VRAM!)
    this.engine.sunLight.castShadow = L.goldenShadows;
    this.engine.renderer.shadowMap.enabled = L.goldenShadows;

    // Layer 7: Planar water mirror reflection on flooded Malir Canal
    this.planarWater.setEnabled(L.planarWater);

    // Layer 8: Rayleigh + Mie sky scattering, golden dust haze & backlit rim glow
    this.atmosphere.setGlowEnabled(L.goldenGlow);

    // Layer 9: Instanced wheel dust, water spray roostertails, gravel & diesel exhaust
    this.dustParticles.setEnabled(L.dustParticles);

    // Layer 10: Volumetric headlight cones, GM rotating amber strobe, traffic beams & sun shafts
    this.truckLights.setEnabled(L.volumetricHeadlights, this.traffic?.vehicles || []);

    // Layer 11: Authentic instanced Karachi roadside foliage, bazaars & farms
    if (this.envProps) this.envProps.group.visible = L.karachiDetails;

    // Layer 12: HDR EffectComposer (selective UnrealBloomPass + filmic grade + vignette + radial speed blur)
    this.engine.setPostProcessing(L.postProcessing);
  }
}
