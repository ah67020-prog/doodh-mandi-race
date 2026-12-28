import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { ATMOS_UNIFORMS } from './KarachiAtmosphere.js';

const KARACHI_PLANAR_WATER_SHADER = {
  name: 'KarachiPlanarWaterShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.34, -0.82).normalize() },
    uMudTint: { value: new THREE.Color('#4f4b3c') },
    uDeepTint: { value: new THREE.Color('#273732') },
    uFogColor: { value: new THREE.Color(0xdba878) },
    uFogDensity: { value: 0.0028 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    attribute vec3 aWaterMeta; // x = roadMask, y = shoreEdge, z = depthFactor

    varying vec4 vUv;
    varying vec3 vWorldPos;
    varying vec3 vMeta;
    varying float vFogDepth;

    #include <common>
    #include <logdepthbuf_pars_vertex>

    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPosition.xyz;
      vMeta = aWaterMeta;

      vec4 mvPosition = viewMatrix * worldPosition;
      vFogDepth = -mvPosition.z;
      gl_Position = projectionMatrix * mvPosition;

      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uMudTint;
    uniform vec3 uDeepTint;
    uniform vec3 uFogColor;
    uniform float uFogDensity;

    varying vec4 vUv;
    varying vec3 vWorldPos;
    varying vec3 vMeta;
    varying float vFogDepth;

    #include <logdepthbuf_pars_fragment>

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    // Dual-octave scrolling monsoon wind-ripple heightfield
    float rippleHeight(vec2 p, float t) {
      // Octave 1: broad slow wind swell across the flooded canal
      vec2 p1 = p * 0.42 + vec2(t * 0.48, -t * 0.34);
      float w1 = sin(p1.x * 2.1 + cos(p1.y * 1.7 + t * 0.6)) * 0.55;
      w1 += (vnoise(p1 * 1.45) - 0.5) * 0.75;

      // Octave 2: crisp fine capillary wind ripples crossing at an angle
      vec2 p2 = p * 1.35 + vec2(-t * 0.92, t * 0.78);
      float w2 = sin(p2.y * 3.4 - p2.x * 1.9 + t * 1.4) * 0.28;
      w2 += (vnoise(p2 * 2.1) - 0.5) * 0.42;

      return w1 * 0.62 + w2 * 0.38;
    }

    void main() {
      #include <logdepthbuf_fragment>

      float roadMask = vMeta.x;
      float shoreEdge = vMeta.y;
      float depthFactor = vMeta.z;

      // Finite-difference ripple normal in world XZ
      float eps = 0.14;
      vec2 wp = vWorldPos.xz;
      float hC = rippleHeight(wp, uTime);
      float hX = rippleHeight(wp + vec2(eps, 0.0), uTime);
      float hZ = rippleHeight(wp + vec2(0.0, eps), uTime);
      float rippleAmp = mix(0.24, 0.16, roadMask);
      vec2 grad = vec2(hX - hC, hZ - hC) / eps;
      vec3 N = normalize(vec3(-grad.x * rippleAmp, 1.0, -grad.y * rippleAmp));

      // Projective planar mirror sampling with perspective-correct ripple distortion
      vec4 projUv = vUv;
      float distort = mix(0.026, 0.015, roadMask) * projUv.w;
      projUv.x += N.x * distort;
      projUv.y += N.z * distort * 0.85;

      // Clamp projected coords softly to prevent edge bleed artifacts
      vec2 sampleUv = clamp(projUv.xy / max(projUv.w, 0.0001), 0.003, 0.997);
      vec3 reflColor = texture2D(tDiffuse, sampleUv).rgb;

      // Physical Schlick Fresnel:
      // Grazing angle ahead of truck -> razor-sharp mirror reflection
      // Steep angle right under wheels -> translucent so submerged muddy ruts remain visible!
      vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.00001));
      float NdotV = clamp(dot(N, V), 0.0, 1.0);
      float fresnel = 0.10 + 0.90 * pow(max(1.0 - NdotV, 0.0001), 3.4);

      // Muddy brown-teal (#4f4b3c) tint strongest where tires enter/exit & along shallow banks
      float mudNoise = vnoise(wp * 0.32 + vec2(2.4, -1.7));
      float mudWeight = clamp(shoreEdge * 0.78 + (1.0 - depthFactor) * 0.55 + mudNoise * 0.22, 0.0, 1.0);
      vec3 waterBody = mix(uDeepTint, uMudTint, mudWeight);

      // Blend crisp planar reflection with muddy canal body via Fresnel
      float reflStrength = clamp(fresnel * mix(0.95, 0.76, shoreEdge * 0.65), 0.18, 0.94);
      vec3 finalColor = mix(waterBody, reflColor * mix(vec3(1.0), color, 0.18), reflStrength);

      // Golden-hour sun specular shimmer across wind-rippled crests
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);
      float spec = pow(max(dot(N, H), 0.0001), 110.0) * (0.65 + 0.45 * fresnel);
      finalColor += vec3(1.0, 0.84, 0.54) * spec * 1.15;

      // Subtle golden shoreline silt foam where tires churn into/out of the flooded dip
      float foam = smoothstep(0.55, 0.95, shoreEdge) * smoothstep(0.45, 0.85, mudNoise);
      finalColor = mix(finalColor, uMudTint * 1.32, foam * 0.28);

      // Exponential distance fog matching Karachi golden haze
      float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
      finalColor = mix(finalColor, uFogColor, clamp(fogFactor, 0.0, 1.0));

      // Steep-angle transparency over submerged roadbed so dual-tire ruts show clearly right under wheels,
      // ramping smoothly to crisp mirror opacity ahead and softly feathering to 0 at dry entry/exit shorelines
      float baseRoadAlpha = mix(0.42, 0.92, fresnel);
      float baseCanalAlpha = mix(0.76, 0.96, fresnel);
      float alpha = mix(baseCanalAlpha, baseRoadAlpha, roadMask);
      alpha *= smoothstep(0.0, 0.22, depthFactor);

      gl_FragColor = vec4(finalColor, clamp(alpha, 0.0, 0.96));

      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

/**
 * Realism Upgrade 7/12 (Layer 6):
 * Real-time Planar Water Reflection for Zone 2 (Karachi Flooded Canal / Monsoon Crossing).
 * - Uses Three.js Reflector at 512x512 (desktop) / 384x384 (mobile) for 60 FPS.
 * - Custom shader blends crisp mirror reflections of sky, neem trees, poles & Mazdas
 *   with dual-octave scrolling wind ripples, Schlick Fresnel grazing reflectivity,
 *   and muddy brown-teal (#4f4b3c) shoreline tinting.
 * - Automatically culls the reflector render pass when player is >250m outside Zone 2.
 */
export class PlanarWater {
  constructor(track) {
    this.track = track;
    this.group = new THREE.Group();
    this.group.name = 'PlanarCanalReflection';

    this.waterY = -0.11;
    this.cullDistance = 250;
    this.enabled = true;
    this.isReflectorActive = false;
    this.reflector = null;
    this.canalBox = new THREE.Box3();
    this.isMobile = window.innerWidth < 800 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

    this.buildMirror();
  }

  buildMirror() {
    // Build a 100% coplanar horizontal ribbon geometry (in local XY so rotation.x = -PI/2 maps to world XZ at y = waterY)
    // spanning the entire Zone 2 flooded dip (u: 0.38 -> 0.62) with road/bank/depth metadata per vertex.
    const iStart = Math.round(0.38 * this.track.samples);
    const iEnd = Math.round(0.62 * this.track.samples);
    const rows = iEnd - iStart + 1;

    const rw = this.track.roadHalfWidth;
    const latOffsets = [-42, -(rw + 1.8), -rw * 0.45, rw * 0.45, rw + 1.8, 42];
    const cols = latOffsets.length;

    const positions = new Float32Array(rows * cols * 3);
    const waterMeta = new Float32Array(rows * cols * 3);
    const indices = [];

    const smoothstep = (e0, e1, x) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    const tmpWorld = new THREE.Vector3();
    this.canalBox.makeEmpty();

    for (let r = 0; r < rows; r++) {
      const f = this.track.frames[iStart + r];
      const u = f.u;
      const roadDepth = this.waterY - f.pos.y; // > 0 when road is submerged below water surface

      // Shoreline entry/exit muddy zone (highest right where road crosses water level)
      const entryExitEdge = 1.0 - smoothstep(0.02, 0.24, Math.max(0, roadDepth));
      const endFade = smoothstep(0.385, 0.415, u) * (1.0 - smoothstep(0.585, 0.615, u));

      for (let c = 0; c < cols; c++) {
        const lat = latOffsets[c];
        const absLat = Math.abs(lat);
        const wx = f.pos.x + f.right.x * lat;
        const wz = f.pos.z + f.right.z * lat;

        // Expand exact Zone 2 world bounding box for 250m distance culling
        if (absLat <= rw + 6) {
          tmpWorld.set(wx, this.waterY, wz);
          this.canalBox.expandByPoint(tmpWorld);
        }

        // Local XY coordinates for Reflector (rotation.x = -PI/2 maps (lx, ly, 0) -> world (lx, waterY, -ly))
        const vi = r * cols + c;
        positions[vi * 3] = wx;
        positions[vi * 3 + 1] = -wz;
        positions[vi * 3 + 2] = 0;

        // aWaterMeta: x = roadMask, y = shoreEdge, z = depthFactor
        const isRoad = absLat <= rw + 0.2 ? 1.0 : 0.0;
        const isBank = absLat > rw + 0.2 && absLat <= rw + 3.0 ? 1.0 : 0.0;

        // Over the road, depth feathers naturally to 0 as road climbs above waterY;
        // Outside the road in the sunken canal channel, water remains full depth until canal ends
        const localDepth = isRoad > 0.5
          ? smoothstep(-0.04, 0.24, roadDepth) * endFade
          : endFade;

        const shoreMask = Math.min(1.0, Math.max(entryExitEdge * isRoad, isBank * 0.85) + (1.0 - endFade) * 0.9);

        waterMeta[vi * 3] = isRoad;
        waterMeta[vi * 3 + 1] = shoreMask;
        waterMeta[vi * 3 + 2] = localDepth;
      }

      if (r < rows - 1) {
        for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c;
          const b = a + 1;
          const d = a + cols;
          const e = d + 1;
          // Winding faces local +Z -> world +Y after rotation.x = -PI/2
          indices.push(a, b, d, b, e, d);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aWaterMeta', new THREE.BufferAttribute(waterMeta, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const rtRes = this.isMobile ? 384 : 512;
    this.reflector = new Reflector(geo, {
      clipBias: 0.004,
      textureWidth: rtRes,
      textureHeight: rtRes,
      color: 0xd8cdb8,
      shader: KARACHI_PLANAR_WATER_SHADER,
      multisample: this.isMobile ? 0 : 2,
    });

    this.reflector.material.transparent = true;
    this.reflector.material.depthWrite = false;
    this.reflector.renderOrder = 2;
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.set(0, this.waterY, 0);
    this.reflector.name = 'KarachiCanalReflector';
    // Start culled until player approaches within 250m of Zone 2
    this.reflector.visible = false;

    this.group.add(this.reflector);
    this.syncFallbackWater(true);
  }

  /**
   * Advances wind ripples, syncs atmospheric fog, and automatically culls the reflector
   * render pass whenever the player is >250m outside Zone 2 for locked 60 FPS in Zones 1 & 3.
   */
  update(dt, playerPos, sceneFog = null) {
    if (!this.reflector) return;

    const dist = playerPos ? this.canalBox.distanceToPoint(playerPos) : 9999;
    const shouldRender = this.enabled && dist <= this.cullDistance;
    this.isReflectorActive = shouldRender;

    if (this.reflector.visible !== shouldRender) {
      this.reflector.visible = shouldRender;
      this.syncFallbackWater(!shouldRender);
    }

    if (!shouldRender) return;

    const u = this.reflector.material.uniforms;
    u.uTime.value += dt;
    u.uSunDir.value.copy(ATMOS_UNIFORMS.uSunDir.value);
    if (sceneFog) {
      u.uFogColor.value.copy(sceneFog.color);
      u.uFogDensity.value = sceneFog.density ?? 0.0029;
    }
  }

  syncFallbackWater(showFallback) {
    for (const m of this.track.waterMeshes || []) {
      m.visible = showFallback;
    }
    if (this.track.waterMat) {
      this.track.waterMat.opacity = showFallback ? 0.80 : 0.0;
    }
  }

  setEnabled(flag) {
    this.enabled = flag;
    if (!flag && this.reflector) {
      this.reflector.visible = false;
      this.isReflectorActive = false;
      this.syncFallbackWater(true);
    }
  }
}
