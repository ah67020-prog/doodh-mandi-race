import * as THREE from 'three';
import { upgradeTruckWheels } from './WheelUpgrade.js';

const EMISSIVE_MAT_NAMES = new Set([
  'Mat_Light_Headlight_Bulb',
  'Mat_Light_Indicator',
  'Mat_Light_Taillight_Red',
  'Mat_Light_Reverse',
  'Mat_Light_ArchLED',
  'Mat_Light_TajJewel',
  'Mat_Light_Markers',
  'Mat_Light_CabDome',
  'Mat_Light_GaugeCluster',
  'Mat_Light_PlateLamp',
]);

/**
 * Loads all 5 AAA Blender Pakistani Mazda T3500 Hero .glb + Companion Distant Rival LOD .glb models
 * (plus Arif Langriyal), preserving 100% of baked Cycles WebP AO maps, UV-mapped 7.50-16 commercial
 * tire sidewall/tread normal & roughness maps, brushed aluminum milk cans, KHR_materials_clearcoat
 * paint, transparent RHD cabins, hub-centered wheel anchors, and auto-detected forward orientation.
 */
export class VehicleFactory {
  constructor(engine) {
    this.engine = engine;
    this.baseTruckTemplate = null;
    this.customTemplates = new Map();
    this.modTemplates = new Map();
  }

  async preload(competitors = [], onProgress = null) {
    const isMob = Boolean(this.engine.isMobile);
    const modFiles = [
      'front_bullbar_chrome.glb',
      'front_crown_taj.glb',
      'front_classic_mazda.glb',
      'front_heavy_chains.glb',
    ];

    if (isMob) {
      // MOBILE LOW-VRAM MODE: Load ONLY 4 lightweight LOD truck GLBs (~4.5 MB total vs 18+ MB / 431k-tri Hero!)
      // sequentially 1-by-1 so WASM Draco never spikes mobile RAM!
      const mobileList = competitors.filter((c) => c.lodGlb).slice(0, 4);
      let done = 0;
      const total = mobileList.length;
      for (const c of mobileList) {
        const gltf = await this.engine.loadGLB(c.lodGlb);
        this.customTemplates.set(c.lodGlb, gltf.scene);
        if (c.isPlayerDefault) {
          this.baseTruckTemplate = gltf.scene;
          this.customTemplates.set('/assets/models/gujjar_mazda_opt.glb', gltf.scene);
        }
        done++;
        onProgress?.(done / Math.max(1, total));
      }
      return;
    }

    // Desktop: Preload Hero player GLB + lightweight LOD GLBs for rivals + front mods
    const urlsToLoad = new Set();
    for (const c of competitors) {
      if (c.isPlayerDefault && c.customGlb) urlsToLoad.add(c.customGlb);
      if (c.lodGlb) urlsToLoad.add(c.lodGlb);
      else if (c.customGlb) urlsToLoad.add(c.customGlb);
    }
    const urlList = [...urlsToLoad];

    const [baseGltf, ...rest] = await Promise.all([
      this.engine.loadGLB('/assets/models/gujjar_mazda_opt.glb'),
      ...modFiles.map((f) => this.engine.loadGLB(`/assets/models/mods/${f}`)),
      ...urlList.map((url) => this.engine.loadGLB(url)),
    ]);

    this.baseTruckTemplate = baseGltf.scene;
    this.customTemplates.set('/assets/models/gujjar_mazda_opt.glb', baseGltf.scene);
    modFiles.forEach((f, idx) => {
      this.modTemplates.set(f, rest[idx].scene);
    });
    urlList.forEach((url, idx) => {
      this.customTemplates.set(url, rest[modFiles.length + idx].scene);
    });
    onProgress?.(1);
  }

  /** Lazy-loads any AAA Hero GLB on demand when player switches dairy in Home/Garage! */
  async ensureLoaded(url) {
    if (!url || this.customTemplates.has(url)) return;
    const gltf = await this.engine.loadGLB(url);
    this.customTemplates.set(url, gltf.scene);
  }

  makeNameplateSprite(label, badgeColor) {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 92;
    const ctx = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;

    const redraw = (hp = 100, statusText = '') => {
      ctx.clearRect(0, 0, 320, 92);
      ctx.fillStyle = 'rgba(11, 17, 32, 0.86)';
      ctx.beginPath();
      ctx.roundRect(6, 6, 308, 80, 14);
      ctx.fill();

      ctx.strokeStyle = hp <= 30 ? '#ef4444' : badgeColor;
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 23px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(statusText ? `${label} ${statusText}` : label, 160, 34);

      // Live Stability / Armor Health Bar
      const bx = 26, by = 58, bw = 268, bh = 14;
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 7);
      ctx.fill();

      const frac = Math.max(0, Math.min(1, hp / 100));
      ctx.fillStyle = frac > 0.55 ? '#22c55e' : frac > 0.28 ? '#f59e0b' : '#ef4444';
      if (frac > 0.01) {
        ctx.beginPath();
        ctx.roundRect(bx + 2, by + 2, Math.max(8, (bw - 4) * frac), bh - 4, 5);
        ctx.fill();
      }
      tex.needsUpdate = true;
    };

    redraw(100, '');
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(3.4, 0.96, 1);
    sprite.position.set(0, 3.75, 0);
    sprite.userData.redraw = redraw;
    sprite.userData.lastKey = '100|';
    return sprite;
  }

  createTruck(config, options = {}) {
    const { showNameplate = false, frontModOverride = undefined, useLod = false } = options;
    const root = new THREE.Group();
    root.name = `Truck_${config.id}`;

    // Separate bodyPivot so suspension pitch/roll tilts cleanly above ground contact
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const preferredUrl = useLod && config.lodGlb ? config.lodGlb : config.customGlb;
    const template =
      (preferredUrl && this.customTemplates.get(preferredUrl)) ||
      (config.lodGlb && this.customTemplates.get(config.lodGlb)) ||
      (config.customGlb && this.customTemplates.get(config.customGlb)) ||
      this.baseTruckTemplate;
    const model = template.clone(true);
    bodyPivot.add(model);

    const wheels = { fl: null, fr: null, rl: null, rr: null };
    const steerPivots = { fl: null, fr: null };
    const wheelAnchors = { fl: null, fr: null, rl: null, rr: null };
    const cans = [];
    const lids = [];
    const anchors = {};
    const emissiveMats = [];
    const taillightMats = [];
    const reverseLightMats = [];
    const seenMats = new Set();
    let frontModAnchor = null;
    let activeModMesh = null;

    // Traverse loaded .glb: NEVER overwrite mesh.material, material.color, baked aoMap, normalMap, or roughnessMap!
    model.traverse((obj) => {
      if (obj.isMesh) {
        const objL = (obj.name || '').toLowerCase();
        const isSmallDetail = objL.includes('lid') || objL.includes('lamp') || objL.includes('light') || objL.includes('gauge') || objL.includes('mirror') || objL.includes('chain');
        // Keep crisp real shadows on Player Hero truck body; AI LODs use fast grounded ContactAO shadow quads to slash shadow-pass DC!
        obj.castShadow = !useLod && !isSmallDetail;
        obj.receiveShadow = true;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          const mName = m.name || '';
          const ml = mName.toLowerCase();

          const isTireOrRubber = ml.includes('tire') || ml.includes('rubber') || ml.includes('mudflap');
          const isMilkCan = ml.includes('milkcan') || ml.includes('milk_can') || ml.includes('stainless');
          const isGlass =
            (ml.includes('glass') || ml.includes('clearlens') || ml.includes('windshield')) &&
            !ml.includes('frit');

          // Activate full Cycles baked AO strength when glTF carries UVMap_AO occlusion texture!
          if (m.aoMap) {
            m.aoMapIntensity = 1.05;
          }

          if ('envMapIntensity' in m) {
            if (isTireOrRubber) {
              m.envMapIntensity = 0.30;
              if (!m.roughnessMap) m.roughness = Math.max(m.roughness || 0.86, 0.85);
              m.metalness = 0.0;
            } else if (isMilkCan) {
              // Smooth brushed aluminum milk cans — clamp roughness & micro-normal scale to eliminate speckled shimmer!
              if (!m.roughnessMap) {
                m.roughness = Math.max(m.roughness || 0.38, 0.38);
                m.metalness = Math.min(m.metalness ?? 0.66, 0.66);
              } else {
                m.roughness = Math.max(m.roughness || 0.42, 0.42);
                m.metalness = Math.min(m.metalness ?? 0.70, 0.70);
              }
              if (m.normalMap && m.normalScale) {
                m.normalScale.set(
                  Math.min(m.normalScale.x, 0.22),
                  Math.min(m.normalScale.y, 0.22)
                );
              }
              m.envMapIntensity = 0.64;
            } else if ((m.clearcoat || 0) > 0.1) {
              // AAA KHR_materials_clearcoat metallic cab paint -> rich golden-hour glints!
              m.envMapIntensity = 1.05;
            } else if ((m.metalness || 0) > 0.55) {
              m.envMapIntensity = 0.96;
            } else {
              m.envMapIntensity = 0.74;
            }
          }

          // Keep crystal-clear hollow cabin glass & headlight lenses transparent with depthWrite = false
          if (isGlass) {
            m.transparent = true;
            m.depthWrite = false;
            obj.castShadow = false;
          }

          // Collect named emissive lighting materials (scaled by Time of Day & braking!)
          if (!seenMats.has(m)) {
            seenMats.add(m);
            const hasEmissive = m.emissive && (m.emissive.r > 0.05 || m.emissive.g > 0.05 || m.emissive.b > 0.05);
            if (
              EMISSIVE_MAT_NAMES.has(mName) ||
              (hasEmissive &&
                (ml.includes('light') ||
                  ml.includes('lamp') ||
                  ml.includes('led') ||
                  ml.includes('jewel') ||
                  ml.includes('strobe') ||
                  ml.includes('bulb')))
            ) {
              emissiveMats.push(m);
              if (ml.includes('taillight') || ml.includes('brake') || (ml.includes('red') && ml.includes('light'))) {
                taillightMats.push(m);
              }
              if (ml.includes('reverse')) {
                reverseLightMats.push(m);
              }
            }
          }
        }
      }

      // Collect ALL embedded anchors (wheels, headlights, taillights, exhaust tips, turret, tailgate, front mod)
      const n = obj.name || '';
      if (n.startsWith('Anchor_')) {
        anchors[n] = obj;
        if (n === 'Anchor_FrontMod') frontModAnchor = obj;
        else if (n === 'Anchor_Wheel_FL') wheelAnchors.fl = obj;
        else if (n === 'Anchor_Wheel_FR') wheelAnchors.fr = obj;
        else if (n === 'Anchor_Wheel_RL') wheelAnchors.rl = obj;
        else if (n === 'Anchor_Wheel_RR') wheelAnchors.rr = obj;
      }

      // Legacy wheel/can bindings
      if (n === 'Wheel_FL') wheels.fl = obj;
      else if (n === 'Wheel_FR') wheels.fr = obj;
      else if (n === 'Wheel_RL') wheels.rl = obj;
      else if (n === 'Wheel_RR') wheels.rr = obj;
      else if (/^MilkCan_\d+_Lid$/.test(n)) {
        obj.userData.baseY = obj.position.y;
        lids.push(obj);
      } else if (/^MilkCan_\d+$/.test(n)) {
        obj.userData.baseY = obj.position.y;
        cans.push(obj);
      }
    });

    // Lower Haji Arif Langriyal's roof turret anchor by ~0.52m so any roof cannon sits flush on the cab roof!
    if (config.id === 'haji_arif_langriyal' && anchors.Anchor_RoofTurret) {
      anchors.Anchor_RoofTurret.position.y -= 0.52;
    }

    // Auto-detect GLB nose direction (+Z vs -Z):
    // If front wheels / headlights have larger Z than rear wheels, rotate model 180 deg around Y so nose points -Z forward!
    let isFlippedZ = false;
    if (wheelAnchors.fl && wheelAnchors.rl) {
      if (wheelAnchors.fl.position.z > wheelAnchors.rl.position.z) {
        isFlippedZ = true;
        model.rotation.y = Math.PI;
      }
    } else if (anchors.Anchor_Headlight_L && anchors.Anchor_Taillight_L) {
      if (anchors.Anchor_Headlight_L.position.z > anchors.Anchor_Taillight_L.position.z) {
        isFlippedZ = true;
        model.rotation.y = Math.PI;
      }
    }

    // Wire hub-centered embedded Blender Wheel Anchors (real UV-mapped AAA 7.50-16 tires, rims, hubs & dual-rears!)
    if (config.isFinalizedBespoke) {
      const bindBlenderHubWheel = (slot, anchor, isFront) => {
        if (!anchor) return;
        anchor.userData.baseY = anchor.position.y;
        const spinGroup = new THREE.Group();
        spinGroup.name = `WheelSpin_${slot.toUpperCase()}`;
        spinGroup.userData.radius = isFront ? 0.39 : 0.40;

        // Move the real Blender wheel mesh(es) inside spinGroup so anchor steers (Y) and spinGroup rolls (X)!
        const existingChildren = [...anchor.children];
        for (const ch of existingChildren) {
          spinGroup.add(ch);
        }
        anchor.add(spinGroup);

        if (isFront) {
          steerPivots[slot] = anchor;
          wheels[slot] = spinGroup;
        } else {
          wheels[slot] = spinGroup;
        }
      };
      bindBlenderHubWheel('fl', wheelAnchors.fl, true);
      bindBlenderHubWheel('fr', wheelAnchors.fr, true);
      bindBlenderHubWheel('rl', wheelAnchors.rl, false);
      bindBlenderHubWheel('rr', wheelAnchors.rr, false);
    } else if (wheels.fl && wheels.fr) {
      const legacyPivots = upgradeTruckWheels(wheels, config, this.engine.renderer);
      steerPivots.fl = legacyPivots.fl;
      steerPivots.fr = legacyPivots.fr;
      if (!anchors.Anchor_Exhaust_L) {
        const exL = new THREE.Object3D();
        exL.name = 'Anchor_Exhaust_L';
        exL.position.set(-0.44, 0.34, 2.48);
        bodyPivot.add(exL);
        anchors.Anchor_Exhaust_L = exL;
      }
    }

    const setFrontMod = (modFile) => {
      if (!frontModAnchor) return;
      if (activeModMesh) {
        frontModAnchor.remove(activeModMesh);
        activeModMesh = null;
      }
      if (!modFile || !this.modTemplates.has(modFile)) return;
      activeModMesh = this.modTemplates.get(modFile).clone(true);
      activeModMesh.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
        }
      });
      frontModAnchor.add(activeModMesh);
    };

    const initialMod = frontModOverride !== undefined ? frontModOverride : config.frontMod;
    setFrontMod(initialMod);

    let nameplate = null;
    if (showNameplate) {
      nameplate = this.makeNameplateSprite(config.shortName, config.livery.badgeColor);
      root.add(nameplate);
    }

    return {
      root,
      bodyPivot,
      wheels,
      steerPivots,
      wheelAnchors,
      weatherUniforms: null,
      cans,
      lids,
      anchors,
      emissiveMats,
      taillightMats,
      reverseLightMats,
      isFlippedZ,
      hasTwinStacks: Boolean(config.hasTwinStacks),
      nameplate,
      config,
      setFrontMod,
    };
  }
}
