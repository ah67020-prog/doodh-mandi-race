import * as THREE from 'three';
import { applyWindSwayMaterial } from './KarachiPropsFactory.js';

/**
 * Loads public/assets/models/sketchfab/manifest.json and EVERY verified Sketchfab .glb,
 * calibrating PBR roughness/metalness, lifting overly dark building albedo so structures look
 * sunlit in Karachi golden hour, and tinting monochrome/autumn tree foliage to authentic Neem green.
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
        this.calibrateAssetMaterials(scene, entry.category, entry.file || '');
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

  /** Physically calibrated PBR materials (zero plastic glare, zero pitch-black buildings, authentic Karachi foliage). */
  calibrateAssetMaterials(root, category, filename = '') {
    const isNature = category === 'PROP_NATURE';
    const isBuilding = category === 'PROP_BUILDING_SHOP';
    const isRallyTree = filename.includes('rally_tree');
    const isBigTree = filename.includes('big_old_tree');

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
          m.envMapIntensity = 0.30;
        } else if (ml.includes('glass') || ml.includes('window') || ml.includes('windshield')) {
          m.roughness = 0.08;
          m.metalness = 0.12;
          m.envMapIntensity = 1.25;
        } else if (ml.includes('chrome') || ml.includes('brass') || ml.includes('gold') || ml.includes('steel') || ml.includes('metal')) {
          m.roughness = THREE.MathUtils.clamp(m.roughness ?? 0.28, 0.20, 0.38);
          m.metalness = Math.max(0.75, m.metalness ?? 0.82);
          m.envMapIntensity = 1.05;
        } else if (isBuilding) {
          m.roughness = Math.max(0.88, m.roughness ?? 0.92);
          m.metalness = 0.0;
          m.envMapIntensity = 0.42;
          // Lift overly dark Sketchfab building plaster/textures so Karachi Bazaar facades catch warm sunlight!
          if (m.color) {
            const lum = m.color.r * 0.299 + m.color.g * 0.587 + m.color.b * 0.114;
            if (lum < 0.55) {
              m.color.setRGB(
                Math.max(m.color.r, 0.82),
                Math.max(m.color.g, 0.76),
                Math.max(m.color.b, 0.68)
              );
            }
          }
          // Subtle warm daylight bounce so dark Vietnamese/townhouse textures never render pitch black
          if (m.emissive && !ml.includes('window')) {
            m.emissive.setRGB(0.06, 0.052, 0.042);
            m.emissiveIntensity = 1.0;
          }
        } else if (isNature) {
          m.roughness = Math.max(0.88, m.roughness ?? 0.92);
          m.metalness = 0.0;
          m.envMapIntensity = 0.36;
          const isLeaf =
            ml.includes('leaf') ||
            ml.includes('leaves') ||
            ml.includes('foliage') ||
            ml.includes('branch') ||
            ml.includes('canopy') ||
            ml.includes('crown') ||
            (!ml.includes('bark') && !ml.includes('trunk') && !ml.includes('wood'));
          if (isLeaf) {
            if (m.transparent || m.alphaMap) m.alphaTest = Math.max(0.45, m.alphaTest || 0);
            m.side = THREE.DoubleSide;
            // Replace monochrome grey (rally_tree) or neon orange (big_old_tree) with authentic dusty Karachi Neem olive-green!
            if (isRallyTree && m.color) {
              m.color.setHex(0x6d8748);
            } else if (isBigTree && m.color) {
              m.color.setHex(0x7c8e4d);
            }
            applyWindSwayMaterial(m, 0.18, 1.8);
          }
        } else if (ml.includes('wall') || ml.includes('brick') || ml.includes('concrete') || ml.includes('mud') || ml.includes('plaster') || ml.includes('bark') || ml.includes('wood')) {
          m.roughness = Math.max(0.88, m.roughness ?? 0.92);
          m.metalness = 0.0;
          m.envMapIntensity = 0.38;
        }
        m.needsUpdate = true;
      }
    });
  }
}
