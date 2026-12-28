import * as THREE from 'three';
import { applyWindSwayMaterial } from './KarachiPropsFactory.js';

/**
 * Loads public/assets/models/sketchfab/manifest.json and EVERY normalized Sketchfab .glb,
 * applying Layer 3 physically-calibrated PBR roughness/metalness rules automatically.
 */
export class SketchfabLoader {
  constructor(engine) {
    this.engine = engine;
    this.manifest = [];
    this.byCategory = {
      TRAFFIC_BIKE: [],
      TRAFFIC_RICKSHAW: [],
      TRAFFIC_CAR: [],
      TRAFFIC_HEAVY: [],
      PROP_BUILDING_SHOP: [],
      PROP_NATURE: [],
      PROP_ROAD_DETAIL: [],
      RIVAL_OR_HERO: [],
    };
    this.loadedFiles = [];
    this.failedFiles = [];
  }

  async loadAll() {
    let data = { assets: [] };
    try {
      const resp = await fetch('/assets/models/sketchfab/manifest.json');
      if (resp.ok) data = await resp.json();
    } catch (err) {
      console.warn('Sketchfab manifest load warning:', err.message);
      return this;
    }

    this.manifest = data.assets || [];
    const tasks = this.manifest.map(async (entry) => {
      try {
        const gltf = await this.engine.loadGLB(entry.url);
        const scene = gltf.scene;
        this.calibrateAssetMaterials(scene, entry.category);
        const item = { ...entry, scene };
        if (!this.byCategory[entry.category]) this.byCategory[entry.category] = [];
        this.byCategory[entry.category].push(item);
        this.loadedFiles.push(entry.file);
      } catch (err) {
        console.warn(`Failed loading Sketchfab asset ${entry.url}:`, err.message);
        this.failedFiles.push(entry.file);
      }
    });

    await Promise.all(tasks);
    return this;
  }

  /** Layer 3: Auto-calibrate loaded Sketchfab PBR materials for photorealistic lighting (zero plastic glare). */
  calibrateAssetMaterials(root, category) {
    const isNature = category === 'PROP_NATURE';
    const isBuilding = category === 'PROP_BUILDING_SHOP';

    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        const ml = (m.name || '').toLowerCase();

        if (ml.includes('tire') || ml.includes('tyre') || ml.includes('rubber') || ml.includes('mudflap')) {
          m.roughness = Math.max(0.86, m.roughness ?? 0.88);
          m.metalness = 0.0;
          m.envMapIntensity = 0.35;
        } else if (ml.includes('glass') || ml.includes('window') || ml.includes('windshield')) {
          m.roughness = 0.06;
          m.metalness = 0.15;
          m.envMapIntensity = 1.6;
        } else if (ml.includes('chrome') || ml.includes('brass') || ml.includes('gold') || ml.includes('steel') || ml.includes('metal')) {
          m.roughness = THREE.MathUtils.clamp(m.roughness ?? 0.25, 0.18, 0.32);
          m.metalness = Math.max(0.82, m.metalness ?? 0.85);
          m.envMapIntensity = 1.25;
        } else if (isBuilding || ml.includes('wall') || ml.includes('brick') || ml.includes('concrete') || ml.includes('mud') || ml.includes('plaster') || ml.includes('bark') || ml.includes('wood')) {
          m.roughness = Math.max(0.88, m.roughness ?? 0.92);
          m.metalness = 0.0;
          m.envMapIntensity = 0.38;
        } else if (isNature) {
          m.roughness = Math.max(0.86, m.roughness ?? 0.90);
          m.metalness = 0.0;
          m.envMapIntensity = 0.40;
          if (ml.includes('leaf') || ml.includes('foliage') || ml.includes('branch') || ml.includes('canopy') || ml.includes('needle')) {
            if (m.transparent || m.alphaMap) m.alphaTest = Math.max(0.45, m.alphaTest || 0);
            m.side = THREE.DoubleSide;
            applyWindSwayMaterial(m, 0.18, 1.8);
          }
        }
        m.needsUpdate = true;
      }
    });
  }
}
