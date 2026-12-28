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
 * Loads all 5 full-detail master Blender Pakistani Mazda T3500 .glb models (plus Arif Langriyal)
 * preserving 100% of their real Blender glTF 2.0 PBR materials, un-decimated round tires/rims/hubs,
 * transparent hollow RHD cabin glass, hub-centered wheel steering/spinning anchors,
 * exact exhaust/headlight/taillight/turret/tailgate anchors, and dynamic emissive lighting.
 */
export class VehicleFactory {
  constructor(engine) {
    this.engine = engine;
    this.baseTruckTemplate = null;
    this.customTemplates = new Map();
    this.modTemplates = new Map();
  }

  async preload(competitors = []) {
    const modFiles = [
      'front_bullbar_chrome.glb',
      'front_crown_taj.glb',
      'front_classic_mazda.glb',
      'front_heavy_chains.glb',
    ];
    const customGlbs = [...new Set(competitors.map((c) => c.customGlb).filter(Boolean))];

    const [baseGltf, ...rest] = await Promise.all([
      this.engine.loadGLB('/assets/models/gujjar_mazda_opt.glb'),
      ...modFiles.map((f) => this.engine.loadGLB(`/assets/models/mods/${f}`)),
      ...customGlbs.map((url) => this.engine.loadGLB(url)),
    ]);

    this.baseTruckTemplate = baseGltf.scene;
    modFiles.forEach((f, idx) => {
      this.modTemplates.set(f, rest[idx].scene);
    });
    customGlbs.forEach((url, idx) => {
      this.customTemplates.set(url, rest[modFiles.length + idx].scene);
    });
  }

  makeNameplateSprite(label, badgeColor) {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 72;
    const ctx = c.getContext('2d');

    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.beginPath();
    ctx.roundRect(6, 6, 308, 60, 14);
    ctx.fill();

    ctx.strokeStyle = badgeColor;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 160, 36);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(3.2, 0.72, 1);
    sprite.position.set(0, 3.65, 0);
    return sprite;
  }

  createTruck(config, options = {}) {
    const { showNameplate = false, frontModOverride = undefined } = options;
    const root = new THREE.Group();
    root.name = `Truck_${config.id}`;

    // Separate bodyPivot so suspension pitch/roll tilts cleanly above ground contact
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const template = (config.customGlb && this.customTemplates.get(config.customGlb)) || this.baseTruckTemplate;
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
    const seenMats = new Set();
    let frontModAnchor = null;
    let activeModMesh = null;

    // Traverse loaded .glb: NEVER overwrite mesh.material or material.color!
    // Preserve 100% of embedded Blender glTF 2.0 PBR materials & real un-decimated wheel geometry.
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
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

          if ('envMapIntensity' in m) {
            if (isTireOrRubber) {
              m.envMapIntensity = 0.28;
              m.roughness = Math.max(m.roughness || 0.86, 0.85);
              m.metalness = 0.0;
            } else if (isMilkCan) {
              // Smooth brushed aluminum milk cans — zero specular sparkle/bloom dots!
              m.roughness = Math.max(m.roughness || 0.38, 0.38);
              m.metalness = Math.min(m.metalness ?? 0.68, 0.68);
              m.envMapIntensity = 0.62;
            } else if ((m.metalness || 0) > 0.55) {
              m.envMapIntensity = 0.95;
            } else {
              m.envMapIntensity = 0.72;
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
            if (EMISSIVE_MAT_NAMES.has(mName) || (hasEmissive && (ml.includes('light') || ml.includes('lamp') || ml.includes('led') || ml.includes('jewel') || ml.includes('strobe') || ml.includes('bulb')))) {
              emissiveMats.push(m);
              if (ml.includes('taillight') || ml.includes('brake') || (ml.includes('red') && ml.includes('light'))) {
                taillightMats.push(m);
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

      // Legacy wheel/can bindings (for Arif Langriyal custom GLB if present)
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

    // Wire hub-centered embedded Blender Wheel Anchors (real un-decimated round tires, rims, hubs & dual-rears!)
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
      // Legacy non-bespoke truck fallback (Arif Langriyal)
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
      hasTwinStacks: Boolean(config.hasTwinStacks || (anchors.Anchor_Exhaust_L && anchors.Anchor_Exhaust_R)),
      nameplate,
      config,
      setFrontMod,
    };
  }
}
