import * as THREE from 'three';
import { mergeSimpleGeometries } from '../world/KarachiPropsFactory.js';

let sharedTreadNormal = null;

/**
 * Generates a crisp 512x512 seamless commercial truck tire tread-block Normal Map.
 */
export function getTireTreadNormalMap(renderer) {
  if (sharedTreadNormal) return sharedTreadNormal;
  const size = 256;
  const h = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // 4 circumferential drainage grooves + staggered heavy commercial lug blocks
      const groove =
        Math.abs(u - 0.22) < 0.035 ||
        Math.abs(u - 0.42) < 0.035 ||
        Math.abs(u - 0.58) < 0.035 ||
        Math.abs(u - 0.78) < 0.035;
      const lugWave = Math.sin((v * 18 + (u > 0.5 ? 0.5 : 0)) * Math.PI * 2);
      const lugCut = lugWave < -0.55;
      h[y * size + x] = groove || lugCut ? 0.15 : 0.85;
    }
  }

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const at = (x, y) => h[(((y % size) + size) % size) * size + (((x % size) + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.8;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.8;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  sharedTreadNormal = tex;
  return tex;
}

/**
 * Enhances each Mazda's 4 wheel nodes with:
 * - Independent steerPivot on Front wheels (eliminates gimbal wobble between steer & spin)
 * - Commercial tire tread normal map + sculpted sidewall bulge + painted lug-nut rim matching dairy color
 * - Authentic wide dual-wheel (dolly) rear tire pairs clearly visible from the rear chase camera
 * - Ground-synced exact radius & baseY for real-time vertical wheel-hop over ruts/khaddas!
 */
export function upgradeTruckWheels(wheels, config, renderer) {
  const treadNormal = getTireTreadNormalMap(renderer);
  const rimHex = config.livery.trimColor || config.livery.badgeColor || '#d97706';

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1b1c1e,
    normalMap: treadNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.32,
  });

  const rimPaintMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rimHex),
    roughness: 0.34,
    metalness: 0.55,
    envMapIntensity: 1.2,
  });

  const lugChromeMat = new THREE.MeshStandardMaterial({
    color: 0xd4d8de,
    roughness: 0.22,
    metalness: 0.92,
  });

  const lugGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.045, 6);
  lugGeo.rotateZ(Math.PI / 2);

  // Sculpted sidewall bulge + heavy dual rear tire geometry
  const dualTireGeo = new THREE.TorusGeometry(0.31, 0.115, 10, 20);
  dualTireGeo.rotateY(Math.PI / 2);

  const frontBulgeGeo = new THREE.TorusGeometry(0.31, 0.105, 10, 20);
  frontBulgeGeo.rotateY(Math.PI / 2);

  const hubDishGeo = new THREE.CylinderGeometry(0.19, 0.21, 0.06, 14);
  hubDishGeo.rotateZ(Math.PI / 2);

  const steerPivots = { fl: null, fr: null };

  const entries = [
    ['fl', wheels.fl, true, -1],
    ['fr', wheels.fr, true, 1],
    ['rl', wheels.rl, false, -1],
    ['rr', wheels.rr, false, 1],
  ];

  for (const [key, wObj, isFront, sideSign] of entries) {
    if (!wObj || !wObj.parent) continue;

    // Apply tread normal map to existing tire sub-materials
    wObj.traverse((c) => {
      if (c.isMesh) {
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        for (const m of mats) {
          const ml = (m?.name || '').toLowerCase();
          if (ml.includes('tire') || ml.includes('rubber')) {
            m.normalMap = treadNormal;
            m.normalScale?.set(1.25, 1.25);
            m.roughness = 0.88;
            m.metalness = 0.0;
            m.needsUpdate = true;
          }
        }
      }
    });

    // Insert clean steering pivot above front wheels so steer (Y) & roll (X) stay decoupled
    let holder = wObj;
    if (isFront) {
      const pivot = new THREE.Group();
      pivot.name = `SteerPivot_${key.toUpperCase()}`;
      pivot.position.copy(wObj.position);
      wObj.parent.add(pivot);
      wObj.position.set(0, 0, 0);
      pivot.add(wObj);
      steerPivots[key] = pivot;
      holder = pivot;
    }

    holder.userData.baseY = holder.position.y;
    wObj.userData.radius = isFront ? 0.42 : 0.44;
    wObj.userData.hopOffset = 0;

    // Build merged lug-nut ring & dual-tire pair geometries (cuts ~180 draw calls across 6 Mazdas!)
    const makeLugRing = (count, xOff, radius) => {
      const parts = [];
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const g = lugGeo.clone();
        g.translate(xOff, Math.sin(ang) * radius, Math.cos(ang) * radius);
        parts.push(g);
      }
      return mergeSimpleGeometries(parts);
    };

    if (isFront) {
      // Sculpted front sidewall bulge + painted rim + merged 6-lug chrome ring (3 draw calls total)
      const bulge = new THREE.Mesh(frontBulgeGeo, rubberMat);
      bulge.castShadow = true;
      wObj.add(bulge);

      const dish = new THREE.Mesh(hubDishGeo, rimPaintMat);
      dish.position.x = sideSign * 0.11;
      wObj.add(dish);

      const lugRing = new THREE.Mesh(makeLugRing(6, sideSign * 0.145, 0.125), lugChromeMat);
      wObj.add(lugRing);
    } else {
      // Authentic wide DUAL-WHEEL (dolly) rear axle pair merged into 1 single tire mesh!
      const outerG = dualTireGeo.clone();
      outerG.translate(sideSign * 0.145, 0, 0);
      const innerG = dualTireGeo.clone();
      innerG.translate(-sideSign * 0.135, 0, 0);
      const dualPair = new THREE.Mesh(mergeSimpleGeometries([outerG, innerG]), rubberMat);
      dualPair.castShadow = true;
      wObj.add(dualPair);

      const dish = new THREE.Mesh(hubDishGeo, rimPaintMat);
      dish.position.x = sideSign * 0.21;
      wObj.add(dish);

      const lugRing = new THREE.Mesh(makeLugRing(8, sideSign * 0.24, 0.13), lugChromeMat);
      wObj.add(lugRing);
    }
  }

  return steerPivots;
}

/**
 * Injects procedural rear-end Karachi dust & Zone 2 mud-splash weathering shader
 * onto a Mazda truck's body/bumper/mudflap/tire materials (0.0m - 0.85m height gradient).
 */
export function applyTruckWeatheringShader(mat, weatherUniforms) {
  if (!mat || mat.userData.weatherPatched) return;
  mat.userData.weatherPatched = true;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDustLevel = weatherUniforms.uDustLevel;
    shader.uniforms.uMudLevel = weatherUniforms.uMudLevel;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTruckPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTruckPos = position;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uDustLevel;
        uniform float uMudLevel;
        varying vec3 vTruckPos;
        float twHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float twNoise(vec2 p){
          vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(twHash(i), twHash(i+vec2(1,0)), f.x), mix(twHash(i+vec2(0,1)), twHash(i+vec2(1,1)), f.x), f.y);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Height fade 0.0m -> 0.85m stronger toward rear bumper, mudflaps, lower doors & tire sidewalls
        float lowFade = 1.0 - smoothstep(0.05, 0.88, vTruckPos.y);
        float rearBias = 0.45 + 0.55 * smoothstep(-1.2, 2.2, vTruckPos.z);
        float splat = twNoise(vTruckPos.zy * 5.2) * 0.65 + twNoise(vTruckPos.xy * 11.0) * 0.35;
        float dustAmt = clamp(lowFade * rearBias * uDustLevel * (0.55 + splat * 0.7), 0.0, 0.82);
        float mudAmt  = clamp(lowFade * rearBias * uMudLevel  * smoothstep(0.32, 0.78, splat), 0.0, 0.86);

        vec3 karachiDust = vec3(0.68, 0.56, 0.40);
        vec3 canalMud    = vec3(0.24, 0.19, 0.14);
        diffuseColor.rgb = mix(diffuseColor.rgb, karachiDust, dustAmt * 0.68);
        diffuseColor.rgb = mix(diffuseColor.rgb, canalMud, mudAmt * 0.85);
        // Upgrade 5/12: Baked cavity AO darkening inside wheel arches, under rear tailgate & low underbody
        // Note: use x*x instead of pow(x, 2.0) because HLSL/ANGLE returns NaN for pow(negative, 2.0)!
        float underBodyAO = 1.0 - (1.0 - smoothstep(0.0, 0.58, vTruckPos.y)) * 0.42;
        float dzF = (vTruckPos.z + 1.55) * 1.9;
        float dzR = (vTruckPos.z - 1.25) * 1.6;
        float wheelWellF = exp(-(dzF * dzF)) * (1.0 - smoothstep(0.35, 1.05, vTruckPos.y));
        float wheelWellR = exp(-(dzR * dzR)) * (1.0 - smoothstep(0.35, 1.10, vTruckPos.y));
        float archAO = 1.0 - clamp(wheelWellF + wheelWellR, 0.0, 1.0) * 0.36;
        diffuseColor.rgb *= underBodyAO * archAO;
        // Dust makes lower sheet metal chalky matte; wet mud drops roughness slightly on fresh splashes
        roughnessFactor = mix(roughnessFactor, 0.94, dustAmt * 0.75);
        roughnessFactor = mix(roughnessFactor, 0.36, mudAmt * 0.60);`
      );
  };
  mat.needsUpdate = true;
}
