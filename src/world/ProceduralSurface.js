import * as THREE from 'three';
import { ATMOS_UNIFORMS } from '../vfx/KarachiAtmosphere.js';

/**
 * Generates seamless 1024x1024 multi-octave FBM + Worley noise textures
 * and injects custom GLSL edge-blending / Karachi road wear shaders via onBeforeCompile.
 */

// Fast deterministic 2D hash for procedural CPU texture synthesis
function hash2(x, y, seed) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileValueNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function tileFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileValueNoise(u, v, p, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function tileWorley(u, v, cells, seed) {
  const x = u * cells;
  const y = v * cells;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let minD2 = 10;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = (((cx + dx) % cells) + cells) % cells;
      const ny = (((cy + dy) % cells) + cells) % cells;
      const px = cx + dx + hash2(nx, ny, seed);
      const py = cy + dy + hash2(nx, ny, seed + 97);
      const ddx = px - x;
      const ddy = py - y;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.min(1, Math.sqrt(minD2));
}

/**
 * Generates a high-resolution 1024x1024 seamless Karachi zone detail CanvasTexture
 * using multi-octave FBM + Worley cellular noise (pebbles, silt cracks, asphalt aggregate).
 */
export function createKarachiNoiseTexture(zoneKind, renderer) {
  // Compute at 512x512 and upscale cleanly with fine high-frequency grain to 1024x1024
  // so page startup stays instantaneous while delivering crisp 1024x1024 detail!
  const size = 1024;
  const grid = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Step 1: Synthesize seamless FBM + Worley field on 256x256 offscreen canvas
  const low = document.createElement('canvas');
  low.width = grid;
  low.height = grid;
  const lctx = low.getContext('2d');
  const img = lctx.createImageData(grid, grid);
  const d = img.data;

  for (let y = 0; y < grid; y++) {
    const v = y / grid;
    for (let x = 0; x < grid; x++) {
      const u = x / grid;
      const fbm = tileFbm(u, v, 8, 4, zoneKind === 'dirt' ? 11 : zoneKind === 'canal' ? 29 : 53);
      const worley = tileWorley(u, v, zoneKind === 'asphalt' ? 24 : 14, zoneKind === 'dirt' ? 71 : 103);
      const fine = hash2(x, y, 211);

      let r, g, b;
      if (zoneKind === 'dirt') {
        // Sun-baked Karachi beige/ochre dirt (#b99870 -> #8c6d49) + gravel speckles
        const t = Math.min(1, Math.max(0, fbm * 0.72 + (1 - worley) * 0.28));
        r = 140 + t * 45 + (fine - 0.5) * 20;
        g = 109 + t * 43 + (fine - 0.5) * 16;
        b = 73 + t * 39 + (fine - 0.5) * 14;
        // Occasional sun-bleached gravel stone speckle
        if (fine > 0.94) {
          r += 28; g += 24; b += 20;
        }
      } else if (zoneKind === 'canal') {
        // Dark damp silt & wet mud banks (#5c4a38 -> #3d3124) with Worley cracks
        const crack = worley > 0.62 ? (worley - 0.62) * 2.1 : 0;
        const t = Math.min(1, Math.max(0, fbm * 0.8 - crack * 0.45));
        r = 61 + t * 31 + (fine - 0.5) * 10;
        g = 49 + t * 25 + (fine - 0.5) * 9;
        b = 36 + t * 20 + (fine - 0.5) * 8;
      } else {
        // Weathered Karachi charcoal asphalt (#3a3c40) with subtle mineral aggregate grain
        const agg = (1 - worley) * 0.25 + fbm * 0.55 + fine * 0.20;
        r = 46 + agg * 26;
        g = 48 + agg * 27;
        b = 52 + agg * 29;
      }

      const idx = (y * grid + x) * 4;
      d[idx] = Math.max(0, Math.min(255, r));
      d[idx + 1] = Math.max(0, Math.min(255, g));
      d[idx + 2] = Math.max(0, Math.min(255, b));
      d[idx + 3] = 255;
    }
  }
  lctx.putImageData(img, 0, 0);

  // Upscale smoothly to 1024x1024 and overlay crisp fine aggregate/sand micro-speckles
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(low, 0, 0, size, size);

  const speckleCount = zoneKind === 'asphalt' ? 14000 : 10000;
  for (let i = 0; i < speckleCount; i++) {
    const sx = (hash2(i, 3, 91) * size) | 0;
    const sy = (hash2(i, 7, 137) * size) | 0;
    const bright = hash2(i, 13, 199) > 0.5;
    if (zoneKind === 'asphalt') {
      ctx.fillStyle = bright ? 'rgba(180,185,195,0.14)' : 'rgba(18,20,24,0.22)';
    } else if (zoneKind === 'dirt') {
      ctx.fillStyle = bright ? 'rgba(235,212,175,0.18)' : 'rgba(90,65,42,0.18)';
    } else {
      ctx.fillStyle = bright ? 'rgba(120,98,74,0.15)' : 'rgba(28,20,14,0.24)';
    }
    ctx.fillRect(sx, sy, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

/**
 * Generates a high-detail 1024x1024 seamless tangent-space Normal Map using Sobel gradients
 * over zone-specific heightfields:
 * - 'dirt': Deep parallel twin-wheel truck ruts, corrugated washboard ripples & embedded gravel stones
 * - 'canal': Deep churned wet-mud grooves & Worley silt crack edges
 * - 'asphalt': Fine micro-grit, meandering tar-patched snake cracks & worn wheel-path depressions
 */
export function createKarachiNormalMap(zoneKind, renderer) {
  const grid = 256;
  const hMap = new Float32Array(grid * grid);

  for (let y = 0; y < grid; y++) {
    const v = y / grid;
    for (let x = 0; x < grid; x++) {
      const u = x / grid;
      let h = 0.5;

      if (zoneKind === 'dirt') {
        // 4 continuous parallel twin-wheel truck ruts across the road width (2 lanes x dual tracks)
        const ruts = [0.22, 0.36, 0.64, 0.78];
        let rutDepth = 0;
        for (const rc of ruts) {
          const du = Math.abs(u - rc);
          if (du < 0.068) {
            const k = 1 - du / 0.068;
            rutDepth += k * k * 0.36;
          } else if (du < 0.095) {
            const lip = 1 - Math.abs(du - 0.082) / 0.014;
            rutDepth -= lip * 0.08;
          }
        }
        // Organic FBM soil undulations + embedded Worley gravel pebbles (zero zebra washboard striping!)
        const organic = (tileFbm(u, v, 6, 3, 17) - 0.5) * 0.14;
        const pebbles = (1 - tileWorley(u, v, 24, 83)) * 0.11;
        const grit = (hash2(x, y, 307) - 0.5) * 0.045;
        h = 0.55 - rutDepth + organic + pebbles + grit;
      } else if (zoneKind === 'canal') {
        const ruts = [0.24, 0.38, 0.62, 0.76];
        let rutDepth = 0;
        for (const rc of ruts) {
          const du = Math.abs(u - rc);
          if (du < 0.075) {
            const k = 1 - du / 0.075;
            rutDepth += k * k * 0.42;
          }
        }
        const mudCrack = tileWorley(u, v, 14, 131);
        const ridge = mudCrack > 0.55 ? (mudCrack - 0.55) * 0.35 : 0;
        h = 0.52 - rutDepth - ridge + (tileFbm(u, v, 8, 3, 59) - 0.5) * 0.14;
      } else {
        // Karachi Highway Asphalt: worn wheel-path depressions + meandering tar snake cracks + fine micro-grit
        const lanes = [0.28, 0.72];
        let wear = 0;
        for (const lc of lanes) {
          const du = Math.abs(u - lc);
          if (du < 0.11) {
            const k = 1 - du / 0.11;
            wear += k * k * 0.18;
          }
        }
        // Ridged meandering tar-patched snake cracks
        const warp = tileFbm(u, v, 6, 3, 91);
        const crackLine = Math.abs(warp - 0.50);
        const tarSnake = crackLine < 0.022 ? (1 - crackLine / 0.022) * 0.24 : 0;
        const microGrit = (1 - tileWorley(u, v, 32, 149)) * 0.12 + (hash2(x, y, 409) - 0.5) * 0.11;
        h = 0.52 - wear + tarSnake + microGrit;
      }
      hMap[y * grid + x] = h;
    }
  }

  // Convert heightfield to tangent-space RGB normal map via tileable Sobel filter
  const strength = zoneKind === 'dirt' ? 2.1 : zoneKind === 'canal' ? 2.4 : 2.2;
  const low = document.createElement('canvas');
  low.width = grid;
  low.height = grid;
  const lctx = low.getContext('2d');
  const img = lctx.createImageData(grid, grid);
  const d = img.data;

  const sample = (x, y) => hMap[(((y % grid) + grid) % grid) * grid + (((x % grid) + grid) % grid)];

  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const tl = sample(x - 1, y - 1);
      const t  = sample(x,     y - 1);
      const tr = sample(x + 1, y - 1);
      const l  = sample(x - 1, y);
      const r  = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b  = sample(x,     y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * grid + x) * 4;
      d[idx]     = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  lctx.putImageData(img, 0, 0);

  // Upscale cleanly to 1024x1024 for crisp tangent-space shading at driving height
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(low, 0, 0, 1024, 1024);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

/**
 * Generates a physically accurate 1024x1024 grayscale Roughness Map (NoColorSpace):
 * - Dry Karachi dust & dirt shoulders: 0.92 - 0.98 (chalky matte, zero plastic glare)
 * - Polished tire-worn asphalt strips: 0.55 - 0.65
 * - Scattered water-tanker leaks, spilled milk patches & muddy puddles: 0.06 - 0.12 (sharp sky reflection)
 */
export function createKarachiRoughnessMap(zoneKind, renderer) {
  const grid = 256;
  const low = document.createElement('canvas');
  low.width = grid;
  low.height = grid;
  const lctx = low.getContext('2d');
  const img = lctx.createImageData(grid, grid);
  const d = img.data;

  for (let y = 0; y < grid; y++) {
    const v = y / grid;
    for (let x = 0; x < grid; x++) {
      const u = x / grid;
      const edgeDist = Math.abs(u * 2.0 - 1.0); // 0 center, 1 outer shoulder
      const fbm = tileFbm(u, v, 6, 4, zoneKind === 'dirt' ? 41 : zoneKind === 'canal' ? 67 : 89);
      const puddleN = tileFbm(u, v, 4, 3, 151);
      const worley = tileWorley(u, v, 10, 173);

      let rough = 0.95;

      if (zoneKind === 'dirt') {
        // Chalky matte sun-baked Karachi dirt (0.92 - 0.98)
        rough = 0.92 + fbm * 0.06;
        // Occasional roadside muddy puddle / tanker leak splash (0.08 - 0.12)
        if (puddleN > 0.72 && edgeDist < 0.75) {
          const k = Math.min(1, (puddleN - 0.72) / 0.10);
          rough = rough * (1 - k) + (0.08 + worley * 0.04) * k;
        }
      } else if (zoneKind === 'canal') {
        // Wet mud & silt transitioning into glossy shallow water puddles (0.06 - 0.12)
        rough = 0.74 + fbm * 0.18;
        if (puddleN > 0.44) {
          const k = Math.min(1, (puddleN - 0.44) / 0.16);
          rough = rough * (1 - k) + (0.06 + worley * 0.05) * k;
        }
      } else {
        // Karachi Highway Asphalt:
        // Base weathered asphalt (0.78 - 0.86)
        rough = 0.78 + fbm * 0.08;
        // Polished tire-worn strips along left & right driving paths (0.55 - 0.65)
        const tireStrips = [0.24, 0.36, 0.64, 0.76];
        for (const tc of tireStrips) {
          const dt = Math.abs(u - tc);
          if (dt < 0.075) {
            const k = 1 - dt / 0.075;
            rough = rough * (1 - k * 0.85) + (0.55 + fbm * 0.10) * (k * 0.85);
          }
        }
        // Windblown chalky dust accumulating on outer curb strips (0.92 - 0.98)
        if (edgeDist > 0.72) {
          const dk = Math.min(1, (edgeDist - 0.72) / 0.22);
          rough = rough * (1 - dk) + (0.93 + fbm * 0.05) * dk;
        }
        // Scattered water-tanker leaks & spilled milk puddles (0.06 - 0.12)
        if (puddleN > 0.68 && edgeDist < 0.84) {
          const pk = Math.min(1, (puddleN - 0.68) / 0.09);
          rough = rough * (1 - pk) + (0.06 + worley * 0.05) * pk;
        }
      }

      const val = Math.max(15, Math.min(252, Math.round(rough * 255)));
      const idx = (y * grid + x) * 4;
      d[idx] = val;
      d[idx + 1] = val;
      d[idx + 2] = val;
      d[idx + 3] = 255;
    }
  }
  lctx.putImageData(img, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(low, 0, 0, 1024, 1024);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

/**
 * Shared GLSL multi-octave FBM + Worley noise helper injected into road & terrain shaders.
 */
const GLSL_NOISE_LIB = `
varying vec3 vProcWPos;
varying vec2 vRoadUv;

float pHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float pNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x),
    mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float pFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * pNoise(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

float pWorley(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float md = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 nb = vec2(float(x), float(y));
      vec2 pt = vec2(pHash(i + nb), pHash(i + nb + vec2(37.0, 19.0)));
      vec2 diff = nb + pt - f;
      md = min(md, dot(diff, diff));
    }
  }
  return sqrt(md);
}
`;

/**
 * Enhances a road ribbon MeshStandardMaterial with:
 * - Multi-octave world-space FBM + Worley micro-detail (zero flat color!)
 * - Smooth noisy alpha-feathering along outer edges (eliminates razor road/terrain seam!)
 * - Zone-specific features:
 *   * dirt: sun-baked ochre variation + fine gravel + compacted twin tire tracks
 *   * canal: dark damp silt + glistening mud puddles
 *   * asphalt: weathered #3a3c40 charcoal grain + faded broken yellow lane dashes + windblown sand along outer curbs
 * - Exposes mat.userData.puddleUniform so Phase 6 VisualStack Layer 3 toggles cleanly.
 */
export function enhanceRoadMaterial(mat, zoneType) {
  const puddleUniform = { value: 1.0 };
  mat.userData.puddleUniform = puddleUniform;
  mat.transparent = true;
  mat.depthWrite = true;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPuddleOn = puddleUniform;
    shader.uniforms.uSunDir = ATMOS_UNIFORMS.uSunDir;
    shader.uniforms.uHazeColor = ATMOS_UNIFORMS.uHazeColor;
    shader.uniforms.uHazeDensity = ATMOS_UNIFORMS.uHazeDensity;
    shader.uniforms.uRimColor = ATMOS_UNIFORMS.uRimColor;
    shader.uniforms.uRimStrength = ATMOS_UNIFORMS.uRimStrength;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vProcWPos;\nvarying vec2 vRoadUv;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvProcWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#ifdef USE_UV\nvRoadUv = uv;\n#else\nvRoadUv = vec2(0.5);\n#endif'
      );

    let zoneBody = '';
    if (zoneType === 'dirt') {
      zoneBody = `
        float macroFbm = pFbm(vProcWPos.xz * 0.065);
        float pebbleW = pWorley(vProcWPos.xz * 1.85);
        float fineGrain = pNoise(vProcWPos.xz * 6.5);
        vec3 colLight = vec3(0.725, 0.596, 0.439); // #b99870 sun-baked ochre
        vec3 colDark  = vec3(0.549, 0.427, 0.286); // #8c6d49 compacted dirt
        vec3 dirtCol = mix(colDark, colLight, smoothstep(0.25, 0.80, macroFbm));
        // Twin compacted wheel ruts slightly darker
        float rutDist = min(abs(abs(vRoadUv.x - 0.5) - 0.16), abs(abs(vRoadUv.x - 0.5) - 0.30));
        float rutMask = 1.0 - smoothstep(0.02, 0.09, rutDist);
        dirtCol *= mix(1.0, 0.86, rutMask);
        // Fine gravel speckle variation
        dirtCol += vec3(0.08, 0.065, 0.05) * smoothstep(0.72, 0.96, 1.0 - pebbleW) * fineGrain;
        diffuseColor.rgb = mix(diffuseColor.rgb, dirtCol, 0.62);
      `;
    } else if (zoneType === 'canal') {
      zoneBody = `
        float mudFbm = pFbm(vProcWPos.xz * 0.09);
        float crackW = pWorley(vProcWPos.xz * 1.15);
        vec3 siltLight = vec3(0.361, 0.290, 0.220); // #5c4a38 damp silt
        vec3 siltDark  = vec3(0.239, 0.192, 0.141); // #3d3124 wet mud
        vec3 mudCol = mix(siltDark, siltLight, smoothstep(0.28, 0.78, mudFbm));
        mudCol *= mix(0.84, 1.04, smoothstep(0.15, 0.72, crackW));
        diffuseColor.rgb = mix(diffuseColor.rgb, mudCol, 0.68);
      `;
    } else {
      zoneBody = `
        float aspFbm = pFbm(vProcWPos.xz * 0.11);
        float aggW = pWorley(vProcWPos.xz * 4.2);
        float microN = pNoise(vProcWPos.xz * 12.0);
        vec3 charBase = vec3(0.227, 0.235, 0.251); // #3a3c40 weathered charcoal asphalt
        vec3 aspCol = charBase * (0.86 + aspFbm * 0.28 + (1.0 - aggW) * 0.10 + (microN - 0.5) * 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, aspCol, 0.66);

        // Faded broken yellow Karachi center lane dashes with realistic tire scuff wear
        float centerDist = abs(vRoadUv.x - 0.5);
        float dashWave = fract(vRoadUv.y * 145.0);
        float dashMask = (1.0 - smoothstep(0.008, 0.015, centerDist)) * step(0.38, dashWave);
        float paintWear = smoothstep(0.26, 0.74, pFbm(vProcWPos.xz * 0.85));
        vec3 fadedYellow = vec3(0.84, 0.67, 0.20);
        diffuseColor.rgb = mix(diffuseColor.rgb, fadedYellow, dashMask * (0.45 + 0.45 * paintWear));

        // Windblown Karachi desert sand accumulating naturally along the outer curbs!
        float edgeDist = abs(vRoadUv.x * 2.0 - 1.0);
        float sandNoise = pFbm(vProcWPos.xz * 0.22);
        float sandAccum = smoothstep(0.66, 0.96, edgeDist + (sandNoise - 0.5) * 0.22);
        vec3 sandCol = vec3(0.70, 0.57, 0.41);
        diffuseColor.rgb = mix(diffuseColor.rgb, sandCol, sandAccum * 0.78);

        // Occasional glossy spilled-milk trail streaks along the Karachi milk delivery route
        float milkPatch = smoothstep(0.75, 0.86, pFbm(vProcWPos.xz * 0.16 + vec2(9.2, 4.1))) * (1.0 - sandAccum);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.89, 0.86), milkPatch * 0.52);
      `;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uPuddleOn;
        uniform vec3 uSunDir;
        uniform vec3 uHazeColor;
        uniform float uHazeDensity;
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        ${GLSL_NOISE_LIB}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${zoneBody}
        // Smooth organic edge alpha-blending into terrain shoulders (zero razor seam!)
        float edgeAbs = abs(vRoadUv.x * 2.0 - 1.0);
        float edgeBreak = (pFbm(vProcWPos.xz * 0.35) - 0.5) * 0.14;
        float edgeAlpha = 1.0 - smoothstep(0.84, 1.0, edgeAbs + edgeBreak);
        diffuseColor.a *= edgeAlpha;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (uPuddleOn > 0.5) {
          float pn = pFbm(vProcWPos.xz * 0.11);
          float pMask = smoothstep(${zoneType === 'canal' ? '0.40, 0.58' : zoneType === 'asphalt' ? '0.57, 0.71' : '0.69, 0.82'}, pn);
          diffuseColor.rgb *= mix(1.0, ${zoneType === 'dirt' ? '0.72' : '0.56'}, pMask);
          roughnessFactor = mix(roughnessFactor, ${zoneType === 'dirt' ? '0.10' : '0.07'}, pMask);
        }`
      )
      .replace(
        '#include <dithering_fragment>',
        `// Sun-aligned Karachi aerial perspective dust haze along distant road stretches
        vec3 rView = normalize(vProcWPos - cameraPosition + vec3(0.00001));
        float rDist = length(vProcWPos - cameraPosition);
        float rSunGlow = pow(clamp(dot(rView, normalize(uSunDir)), 0.0001, 1.0), 3.2);
        float rHeightFactor = exp(-max(vProcWPos.y + 1.0, 0.0) * 0.055);
        float rHaze = (1.0 - exp(-pow(rDist * uHazeDensity * 0.72, 2.0))) * rHeightFactor;
        vec3 rDustTint = mix(uHazeColor, uRimColor * 1.08, rSunGlow * 0.55);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, rDustTint, clamp(rHaze * (0.28 + 0.42 * rSunGlow) * uRimStrength, 0.0, 0.65));
        #include <dithering_fragment>`
      );
  };
  mat.needsUpdate = true;
}

/**
 * Enhances the surrounding terrain skirt material using vertex-color zone weights
 * (R = Zone 1 Rural Dirt, G = Zone 2 Wet Canal Silt, B = Zone 3 Bazaar Sandy Ground)
 * plus outer-bank dry Karachi scrub grass patches, height-fog aerial perspective,
 * and backlit amber-gold rim-scattering on raised roadside dirt berms.
 */
export function enhanceTerrainMaterial(mat) {
  mat.vertexColors = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = ATMOS_UNIFORMS.uSunDir;
    shader.uniforms.uRimColor = ATMOS_UNIFORMS.uRimColor;
    shader.uniforms.uRimStrength = ATMOS_UNIFORMS.uRimStrength;
    shader.uniforms.uHazeColor = ATMOS_UNIFORMS.uHazeColor;
    shader.uniforms.uHazeDensity = ATMOS_UNIFORMS.uHazeDensity;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vProcWPos;\nvarying vec3 vProcWNorm;\nvarying vec2 vRoadUv;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvProcWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvProcWNorm = normalize(mat3(modelMatrix) * objectNormal);\n#ifdef USE_UV\nvRoadUv = uv;\n#else\nvRoadUv = vec2(0.5);\n#endif'
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform vec3 uHazeColor;
        uniform float uHazeDensity;
        varying vec3 vProcWNorm;
        ${GLSL_NOISE_LIB}`
      )
      .replace(
        '#include <color_fragment>',
        `// Decode zone weights from vColor (r=rural dirt, g=canal silt, b=bazaar sand) without darkening albedo
        vec3 zWeights = vec3(1.0, 0.0, 0.0);
        #if defined( USE_COLOR )
          zWeights = vColor.rgb;
        #endif
        float fbmA = pFbm(vProcWPos.xz * 0.042);
        float fbmB = pFbm(vProcWPos.xz * 0.22);
        float fbmMicro = pNoise(vProcWPos.xz * 2.4);
        float cellW = pWorley(vProcWPos.xz * 0.78);

        // Wind-carved Sindh desert sand ripples + rugged hillside limestone/sandstone strata!
        float rippleWave = sin(vProcWPos.x * 1.35 + vProcWPos.z * 0.55 + fbmA * 4.5) * 0.5 + 0.5;
        float slopeSteep = clamp(1.0 - abs(vProcWNorm.y), 0.0, 1.0);
        float strata = sin(vProcWPos.y * 2.8 + fbmA * 3.0) * 0.5 + 0.5;

        // Zone 1: Sculpted sun-baked Karachi ochre dunes + dry olive-gold scrub patches + rocky hill ledges
        vec3 ruralDirt = mix(vec3(0.50, 0.38, 0.25), vec3(0.76, 0.62, 0.44), fbmA * 0.78 + rippleWave * 0.22);
        vec3 rockyCliff = mix(vec3(0.44, 0.36, 0.28), vec3(0.62, 0.51, 0.39), strata * 0.6 + cellW * 0.4);
        ruralDirt = mix(ruralDirt, rockyCliff, smoothstep(0.08, 0.32, slopeSteep) * 0.75);
        float grassPatch = smoothstep(0.48, 0.74, fbmA * 0.65 + fbmB * 0.35) * smoothstep(0.22, 0.75, cellW);
        vec3 dryGrass = mix(vec3(0.36, 0.40, 0.20), vec3(0.50, 0.46, 0.25), fbmB);
        vec3 zone1Col = mix(ruralDirt, dryGrass, grassPatch * 0.68);

        // Zone 2: Dark damp silt & wet mud banks (#5c4a38 -> #3d3124) with reed-edge olive tint
        vec3 zone2Col = mix(vec3(0.22, 0.18, 0.13), vec3(0.38, 0.31, 0.23), fbmA * 0.65 + cellW * 0.35);
        zone2Col = mix(zone2Col, vec3(0.28, 0.33, 0.18), smoothstep(0.58, 0.82, fbmB) * 0.38);

        // Zone 3: Dusty Karachi sandy urban earth + dry limestone rubble
        vec3 zone3Col = mix(vec3(0.46, 0.40, 0.32), vec3(0.70, 0.60, 0.46), fbmB * 0.7 + rippleWave * 0.3);

        float wSum = max(0.001, zWeights.r + zWeights.g + zWeights.b);
        vec3 terrainTint = (zone1Col * zWeights.r + zone2Col * zWeights.g + zone3Col * zWeights.b) / wSum;
        diffuseColor.rgb = mix(diffuseColor.rgb, terrainTint, 0.74);
        // Crisp high-frequency micro-grit + subtle sand-ripple light modulation so hills never look flat!
        diffuseColor.rgb *= (0.86 + fbmB * 0.18 + (fbmMicro - 0.5) * 0.10 + (rippleWave - 0.5) * 0.06);`
      )
      .replace(
        '#include <dithering_fragment>',
        `// Backlit amber-gold rim-scattering on raised roadside dirt banks + warm height-fog aerial perspective
        vec3 tView = normalize(vProcWPos - cameraPosition + vec3(0.00001));
        float tDist = length(vProcWPos - cameraPosition);
        float tSunAlign = pow(clamp(dot(tView, normalize(uSunDir)), 0.0001, 1.0), 2.8);
        float tRim = pow(clamp(1.0 - clamp(dot(normalize(vProcWNorm + vec3(0.0, 0.0001, 0.0)), -tView), 0.0, 1.0), 0.0001, 1.0), 2.4);
        float bankSlope = clamp(1.0 - abs(vProcWNorm.y) * 0.65, 0.25, 1.0);
        gl_FragColor.rgb += uRimColor * tRim * tSunAlign * bankSlope * uRimStrength * 0.52;

        float tHeightFog = exp(-max(vProcWPos.y + 1.5, 0.0) * 0.055);
        float tAerial = (1.0 - exp(-pow(tDist * uHazeDensity * 0.78, 2.0))) * tHeightFog;
        vec3 tAerialCol = mix(uHazeColor, uRimColor * 1.1, tSunAlign * 0.60);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, tAerialCol, clamp(tAerial * (0.32 + 0.45 * tSunAlign) * uRimStrength, 0.0, 0.72));
        #include <dithering_fragment>`
      );
  };
  mat.needsUpdate = true;
}
