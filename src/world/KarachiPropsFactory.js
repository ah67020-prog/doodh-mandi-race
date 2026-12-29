import * as THREE from 'three';
import { ATMOS_UNIFORMS, enhanceFoliageBacklitMaterial } from '../vfx/KarachiAtmosphere.js';

export const WIND_UNIFORM = { value: 0 };

/** Injects gentle vertex-shader wind sway + backlit Karachi golden leaf rim scattering. */
export function applyWindSwayMaterial(mat, swayStrength = 0.24, yStart = 1.6) {
  enhanceFoliageBacklitMaterial(mat);
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader) => {
    if (prevCompile) prevCompile(shader);
    shader.uniforms.uWindTime = WIND_UNIFORM;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float windMask = smoothstep(${yStart.toFixed(2)}, ${(yStart + 3.2).toFixed(2)}, position.y);
        float wPhase = uWindTime * 1.85 + position.x * 0.7 + position.z * 0.5;
        #ifdef USE_INSTANCING
          wPhase += instanceMatrix[3][0] * 0.22 + instanceMatrix[3][2] * 0.18;
        #endif
        transformed.x += sin(wPhase) * ${swayStrength.toFixed(3)} * windMask;
        transformed.z += cos(wPhase * 0.82) * ${(swayStrength * 0.7).toFixed(3)} * windMask;`
      );
  };
  mat.needsUpdate = true;
}

/** Merges an array of indexed/non-indexed BufferGeometries into one single draw-call geometry. */
export function mergeSimpleGeometries(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    pos.set(p.array, vOff * 3);
    if (n) norm.set(n.array, vOff * 3);
    if (u) uv.set(u.array, vOff * 2);

    if (g.index) {
      const idxArr = g.index.array;
      for (let k = 0; k < idxArr.length; k++) {
        indices[iOff + k] = idxArr[k] + vOff;
      }
      iOff += idxArr.length;
    } else {
      for (let k = 0; k < p.count; k++) {
        indices[iOff + k] = vOff + k;
      }
      iOff += p.count;
    }
    vOff += p.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/** Procedural 512x512 alpha-cutout Karachi Neem / Keekar leafy branch cluster texture. */
export function createNeemFoliageTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Woody dusty twigs branching outward from center
  ctx.strokeStyle = '#5c4834';
  ctx.lineCap = 'round';
  for (let b = 0; b < 9; b++) {
    const ang = (b / 9) * Math.PI * 2 + 0.25;
    const len = 140 + (b % 3) * 38;
    ctx.lineWidth = 6 - (b % 2) * 2;
    ctx.beginPath();
    ctx.moveTo(256, 268);
    ctx.quadraticCurveTo(256 + Math.cos(ang + 0.2) * len * 0.5, 268 + Math.sin(ang + 0.2) * len * 0.5, 256 + Math.cos(ang) * len, 268 + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Dense clusters of pinnate dusty olive-green neem leaflets
  const greens = ['#3f5c2d', '#4c6b35', '#5a783d', '#6b8244', '#334d25', '#78894c'];
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 420; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.62) * 218;
    const cx = 256 + Math.cos(a) * r;
    const cy = 256 + Math.sin(a) * r;
    const leafLen = 14 + rand() * 19;
    const leafW = 4.5 + rand() * 5.0;
    const rot = a + (rand() - 0.5) * 1.4;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = greens[Math.floor(rand() * greens.length)];
    ctx.beginPath();
    ctx.ellipse(0, 0, leafLen, leafW, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural 512x512 alpha-cutout Karachi Date Palm pinnate frond texture. */
export function createPalmFrondTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Central arching rachis spine (bottom y=500 -> top y=16)
  ctx.strokeStyle = '#6c7538';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(256, 504);
  ctx.lineTo(256, 20);
  ctx.stroke();

  // Sharp V-angled date palm leaflets along both sides of the spine
  const shades = ['#47682e', '#567838', '#3c5a27', '#66823f', '#758b47'];
  for (let y = 470; y >= 32; y -= 14) {
    const t = (470 - y) / 438;
    const span = Math.sin(t * Math.PI * 0.92) * 205 + 24;
    for (const side of [-1, 1]) {
      ctx.fillStyle = shades[(Math.round(y) + (side > 0 ? 1 : 0)) % shades.length];
      ctx.beginPath();
      ctx.moveTo(256, y);
      ctx.lineTo(256 + side * span * 0.55, y - 24);
      ctx.lineTo(256 + side * span, y - 42);
      ctx.lineTo(256 + side * span * 0.52, y - 14);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural 256x256 alpha-cutout dry Karachi roadside grass & desert scrub tuft texture. */
export function createScrubGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  const colors = ['#8c7a49', '#9f8b56', '#72753d', '#685b37', '#a89660'];
  for (let i = 0; i < 36; i++) {
    const baseX = 52 + (i / 36) * 152 + Math.sin(i * 3.1) * 10;
    const tipX = baseX + (baseX - 128) * 0.95 + Math.cos(i * 2.3) * 26;
    const tipY = 26 + (i % 5) * 22;
    ctx.strokeStyle = colors[i % colors.length];
    ctx.lineWidth = 4 + (i % 3) * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, 254);
    ctx.quadraticCurveTo((baseX + tipX) * 0.5, 145, tipX, tipY);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural striped Pakistani cloth bazaar awning texture. */
export function createAwningTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d4d0c5' : '#ffffff';
    ctx.fillRect(i * sw, 0, sw, 128);
  }
  // Subtle dusty sun-fade gradient at bottom edge
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(0,0,0,0.08)');
  g.addColorStop(0.82, 'rgba(60,45,30,0.16)');
  g.addColorStop(1, 'rgba(40,30,20,0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural rusted corrugated Pakistani tin roof texture. */
export function createCorrugatedTinTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#7c8287';
  ctx.fillRect(0, 0, 256, 256);

  // Corrugated ribs
  for (let x = 0; x < 256; x += 12) {
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x, 0, 4, 256);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 6, 0, 4, 256);
  }
  // Coastal Karachi rust patches & grime streaks
  const rusts = ['rgba(138,68,32,0.45)', 'rgba(110,54,28,0.38)', 'rgba(164,92,46,0.30)'];
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = rusts[i % rusts.length];
    const rx = (i * 57) % 240;
    const ry = (i * 83) % 230;
    ctx.fillRect(rx, ry, 14 + (i % 4) * 10, 28 + (i % 5) * 18);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates 4 authentic painted Pakistani Urdu/English Doodh & Chai Dhaba signboard textures
 * (batched cleanly as 4 InstancedMesh shop sign groups = 4 draw calls total across Zone 3!).
 */
export function createBazaarSignTextures() {
  const specs = [
    { title: 'AL-MADINA DOODH DAHI', sub: 'تازہ بھینس کا دودھ • KHALIS MILK', bg: '#0c4a6e', border: '#fde047', fg: '#ffffff', subFg: '#fef08a' },
    { title: 'QUETTA CHAI DHABA', sub: 'پراٹھا اور چائے • 24 HOURS OPEN', bg: '#991b1b', border: '#fbbf24', fg: '#fef08a', subFg: '#ffffff' },
    { title: 'KARACHI DAIRY & LASSI', sub: 'خالص دودھ دہی • MALIR MANDI', bg: '#065f46', border: '#ffffff', fg: '#ffffff', subFg: '#a7f3d0' },
    { title: 'BISMILLAH KHOYA & MILK', sub: 'مکھن اور کھویا • FRESH CANS', bg: '#78350f', border: '#fb923c', fg: '#fffbeb', subFg: '#fed7aa' },
  ];

  return specs.map((s) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = s.bg;
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = s.border;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);

    // Subtle weathered paint grime
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, 0, 512, 26);

    ctx.fillStyle = s.fg;
    ctx.font = '900 32px system-ui, Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.title, 256, 60);

    ctx.fillStyle = s.subFg;
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(s.sub, 256, 114);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

/** Builds merged multi-card organic Neem/Keekar tree geometries (1 trunk geo + 1 canopy geo). */
export function buildNeemTreeGeometries() {
  const trunkParts = [];
  const mainTrunk = new THREE.CylinderGeometry(0.18, 0.34, 3.6, 7);
  mainTrunk.translate(0, 1.8, 0);
  trunkParts.push(mainTrunk);

  // 3 forked upper boughs
  const branchSpecs = [
    [0.42, 3.55, 0.15, 0.35, 0, -0.45],
    [-0.45, 3.45, -0.25, -0.30, 0, 0.48],
    [0.08, 3.70, -0.42, -0.42, 0, -0.10],
  ];
  for (const [bx, by, bz, rx, ry, rz] of branchSpecs) {
    const br = new THREE.CylinderGeometry(0.08, 0.15, 2.2, 5);
    br.rotateX(rx);
    br.rotateY(ry);
    br.rotateZ(rz);
    br.translate(bx, by, bz);
    trunkParts.push(br);
  }

  // 7 intersecting tilted alpha-cutout leaf cluster cards -> full 3D volumetric silhouette from every angle
  const cardParts = [];
  const cardSpecs = [
    [0, 5.1, 0, 5.8, 5.2, 0.12, 0.0, 0.05],
    [0, 5.2, 0, 5.6, 5.0, -0.15, Math.PI / 3, -0.08],
    [0, 5.0, 0, 5.5, 4.9, 0.10, (2 * Math.PI) / 3, 0.10],
    [1.35, 4.4, 0.85, 4.0, 3.6, 0.35, 0.4, -0.25],
    [-1.4, 4.3, -0.75, 4.1, 3.7, -0.30, 1.8, 0.22],
    [0.3, 6.0, -0.2, 4.4, 3.4, Math.PI / 2 - 0.18, 0.2, 0.12], // Overhead crown umbrella card
    [-0.4, 4.1, 1.2, 3.8, 3.4, 0.28, -0.9, 0.18],
  ];
  for (const [cx, cy, cz, w, h, rx, ry, rz] of cardSpecs) {
    const p = new THREE.PlaneGeometry(w, h);
    p.rotateX(rx);
    p.rotateY(ry);
    p.rotateZ(rz);
    p.translate(cx, cy, cz);
    cardParts.push(p);
  }

  return {
    trunkGeo: mergeSimpleGeometries(trunkParts),
    canopyGeo: mergeSimpleGeometries(cardParts),
  };
}

/** Builds merged multi-card Karachi Date Palm geometries (1 smooth curved trunk + 1 arching frond crown). */
export function buildDatePalmGeometries() {
  // Smooth continuous curved palm trunk using TubeGeometry (zero zig-zag stacked cylinder seams!)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.0, 0.0),
    new THREE.Vector3(0.14, 2.2, 0.04),
    new THREE.Vector3(0.36, 4.4, 0.08),
    new THREE.Vector3(0.62, 6.4, 0.05),
    new THREE.Vector3(0.84, 8.2, 0.0),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 12, 0.25, 7, false);
  // Subtle natural taper from sturdy base (1.18x) to slender crown neck (0.68x)
  const tPos = trunkGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const y = tPos.getY(i);
    const frac = THREE.MathUtils.clamp(y / 8.2, 0, 1);
    const cPt = curve.getPointAt(frac);
    const taper = THREE.MathUtils.lerp(1.18, 0.68, frac);
    tPos.setX(i, cPt.x + (tPos.getX(i) - cPt.x) * taper);
    tPos.setZ(i, cPt.z + (tPos.getZ(i) - cPt.z) * taper);
  }
  trunkGeo.computeVertexNormals();

  // 10 arching pinnate palm frond cards fanning out from the exact crown tip (0.84, 8.15, 0)
  const crownX = 0.84;
  const crownY = 8.15;
  const frondParts = [];
  for (let i = 0; i < 10; i++) {
    const yaw = (i / 10) * Math.PI * 2 + (i % 2) * 0.14;
    const tier = i % 2 === 0 ? 0 : 1;
    const pitch = tier === 0 ? 1.18 : 0.72; // Outer drooping fronds + inner higher fronds
    const len = tier === 0 ? 4.4 : 3.5;

    const card = new THREE.PlaneGeometry(1.85, len, 1, 3);
    // Arch the frond gracefully downward along its length
    const pos = card.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const ly = Math.max(0, pos.getY(k) + len * 0.5); // 0 at stem, len at tip (clamped >= 0 to prevent NaN!)
      const frac = Math.min(1, ly / len);
      pos.setY(k, ly);
      pos.setZ(k, -Math.pow(frac, 1.9) * (tier === 0 ? 1.45 : 0.85));
    }
    card.computeVertexNormals();
    card.rotateX(pitch);
    card.rotateY(yaw);
    card.translate(crownX, crownY, 0);
    frondParts.push(card);
  }

  return {
    trunkGeo,
    frondGeo: mergeSimpleGeometries(frondParts),
  };
}

/** Builds a 3-card crossed scrub grass tuft geometry. */
export function buildScrubGrassGeometry() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(1.35, 0.92);
    p.translate(0, 0.44, 0);
    p.rotateY((i / 3) * Math.PI);
    parts.push(p);
  }
  return mergeSimpleGeometries(parts);
}
