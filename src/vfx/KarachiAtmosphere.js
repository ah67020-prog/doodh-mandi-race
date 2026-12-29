import * as THREE from 'three';

/**
 * Shared reactive atmosphere uniforms read by:
 * - Procedural Rayleigh + Mie Sky Dome
 * - Roadside Dirt Banks & Terrain (aerial perspective height fog + backlit rim scattering)
 * - Neem/Keekar Tree Foliage (sunlit translucent leaf-edge backlit rim)
 * - Kicked-Up Dust Plumes (warm amber-gold forward Mie dust glow)
 * - Planar Canal Water (synced sun specular direction & horizon haze)
 */
export const ATMOS_UNIFORMS = {
  uSunDir: { value: new THREE.Vector3(0.42, 0.22, -0.88).normalize() },
  uSunColor: { value: new THREE.Color('#ffcb7a') },
  uRimColor: { value: new THREE.Color('#ffbe5c') },
  uRimStrength: { value: 1.0 },
  uHazeColor: { value: new THREE.Color('#e8b885') },
  uHazeDensity: { value: 0.0029 },
  uHeightFogFalloff: { value: 0.048 },
};

export const TIME_PRESETS = {
  GOLDEN_HOUR: {
    id: 'GOLDEN_HOUR',
    label: 'Golden Hour',
    skyHorizon: '#f5be82',
    skyMid: '#d6bc9d',
    skyZenith: '#3c74b8',
    sunDir: [0.68, 0.36, -0.63], // Dramatic 3/4 cross-key golden sun -> lights up truck side, gold arches & milk cans!
    sunDiscColor: '#fff4d4',
    mieColor: '#ffba5c',
    mieStrength: 1.15,
    dustBandColor: '#f2ba7e',
    dustBandStrength: 0.58,
    starVisibility: 0.0,
    fogColor: '#dfa66e',
    fogDensity: 0.0020,
    sunLightColor: '#ffd494',
    sunLightIntensity: 3.15,
    hemiSky: '#ffefd6',
    hemiGround: '#7a5b3e',
    hemiIntensity: 0.88,
    fillColor: '#ffe0b2',
    fillIntensity: 0.92,
    rimColor: '#ffbe58',
    rimStrength: 0.92,
    exposure: 1.08,
    headlightOpacity: 0.22,
  },
  KARACHI_NOON: {
    id: 'KARACHI_NOON',
    label: 'Harsh Karachi Noon',
    skyHorizon: '#e9dfc9',
    skyMid: '#aec7de',
    skyZenith: '#3b7ec7',
    sunDir: [0.22, 0.86, -0.46],
    sunDiscColor: '#ffffff',
    mieColor: '#fff1cf',
    mieStrength: 0.58,
    dustBandColor: '#e4d7bd',
    dustBandStrength: 0.45,
    starVisibility: 0.0,
    fogColor: '#dfd2ba',
    fogDensity: 0.0019,
    sunLightColor: '#fff3dc',
    sunLightIntensity: 3.15,
    hemiSky: '#eaf4ff',
    hemiGround: '#8c7557',
    hemiIntensity: 0.96,
    fillColor: '#aad0f7',
    fillIntensity: 0.46,
    rimColor: '#ffe8ba',
    rimStrength: 0.58,
    exposure: 1.10,
    headlightOpacity: 0.05,
  },
  FAJR_DAWN: {
    id: 'FAJR_DAWN',
    label: 'Pre-Dawn Fajr',
    skyHorizon: '#d9845a',
    skyMid: '#565e82',
    skyZenith: '#162340',
    sunDir: [0.54, 0.085, -0.84],
    sunDiscColor: '#ffbe82',
    mieColor: '#f28754',
    mieStrength: 1.18,
    dustBandColor: '#c77c5e',
    dustBandStrength: 0.55,
    starVisibility: 0.72,
    fogColor: '#786876',
    fogDensity: 0.0034,
    sunLightColor: '#ff9d64',
    sunLightIntensity: 1.42,
    hemiSky: '#7d92c9',
    hemiGround: '#322933',
    hemiIntensity: 0.68,
    fillColor: '#6684c9',
    fillIntensity: 0.50,
    rimColor: '#ff9552',
    rimStrength: 1.18,
    exposure: 1.14,
    headlightOpacity: 0.34,
  },
};

const SKY_DOME_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_DOME_FRAG = /* glsl */ `
  uniform vec3 uHorizonColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uZenithColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunDiscColor;
  uniform vec3 uMieColor;
  uniform float uMieStrength;
  uniform vec3 uDustBandColor;
  uniform float uDustBandStrength;
  uniform float uStarVisibility;

  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // Henyey-Greenstein Mie phase function for authentic dusty golden atmospheric scattering
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sun = normalize(uSunDir);
    float elev = clamp(dir.y, 0.0, 1.0);

    // 1. Rayleigh atmospheric elevation gradient: Horizon (#f2b97e) -> Dusty Mid (#d9c5a8) -> Zenith (#5c8ec4)
    float midT = smoothstep(0.0, 0.24, elev);
    float zenithT = smoothstep(0.16, 0.78, pow(max(elev, 0.0001), 0.82));
    vec3 sky = mix(uHorizonColor, uMidSkyColor, midT);
    sky = mix(sky, uZenithColor, zenithT);

    // Below horizon blends smoothly into warm dusty ground haze (important for planar reflections & valleys)
    if (dir.y < 0.0) {
      float underT = clamp(-dir.y * 4.0, 0.0, 1.0);
      sky = mix(uHorizonColor, uDustBandColor * 0.68, underT);
    }

    // 2. Karachi coastal dust & warm horizon atmospheric haze band
    float cosTheta = dot(dir, sun);
    float dustBand = exp(-abs(dir.y) * 9.5) * uDustBandStrength;
    float sunAzimuthBoost = 0.55 + 0.45 * clamp(cosTheta, 0.0, 1.0);
    sky = mix(sky, uDustBandColor, clamp(dustBand * sunAzimuthBoost * 0.72, 0.0, 0.85));

    // Dramatic multi-layered golden-hour coastal clouds (sunlit amber undersides + cool slate tops!)
    if (dir.y > 0.025) {
      vec2 cloudUv = dir.xz / (dir.y + 0.16) * 0.95;
      float c1 = noise2(cloudUv * 1.15);
      float c2 = noise2(cloudUv * 2.55 + vec2(3.7, 1.4));
      float c3 = noise2(cloudUv * 5.20 - vec2(1.9, 4.3));
      float cloudField = c1 * 0.54 + c2 * 0.31 + c3 * 0.15;
      float cloudMask = smoothstep(0.49, 0.80, cloudField)
        * smoothstep(0.03, 0.18, dir.y)
        * (1.0 - smoothstep(0.58, 0.94, dir.y));
      // Sunlit golden rim on cloud edges facing the sun, deeper atmospheric body on thick cores
      float coreShade = smoothstep(0.54, 0.82, cloudField);
      vec3 cloudRimCol = mix(uMidSkyColor * 1.12, uMieColor * 1.38, pow(clamp(cosTheta * 0.5 + 0.5, 0.0, 1.0), 1.4));
      vec3 cloudCoreCol = mix(uZenithColor * 0.88, uHorizonColor * 0.92, 0.45);
      vec3 cloudCol = mix(cloudRimCol, cloudCoreCol, coreShade * 0.55);
      sky = mix(sky, cloudCol, cloudMask * 0.56);
    }

    // Subtle distant Karachi desert ridge & hazy skyline silhouette along the horizon (0 extra draw calls!)
    if (dir.y > -0.01 && dir.y < 0.055) {
      float az = atan(dir.x, -dir.z);
      float ridgeH = 0.012 + 0.014 * noise2(vec2(az * 4.5, 1.2)) + 0.006 * noise2(vec2(az * 13.0, 3.7));
      // Distant Karachi city towers/minarets clustered ahead toward the Mandi (-Z azimuth)
      float cityMask = smoothstep(0.45, 0.92, cos(az));
      float towerCell = floor(az * 58.0);
      float towerH = step(0.62, noise2(vec2(towerCell, 7.1))) * (0.012 + 0.022 * noise2(vec2(towerCell, 13.4))) * cityMask;
      float silH = max(ridgeH, towerH);
      float silMask = (1.0 - smoothstep(silH - 0.003, silH + 0.003, dir.y)) * smoothstep(-0.008, 0.002, dir.y);
      vec3 silCol = mix(uDustBandColor * 0.52, uHorizonColor * 0.68, clamp(cosTheta * 0.5 + 0.5, 0.0, 1.0));
      sky = mix(sky, silCol, silMask * 0.62);
    }

    // 3. Mie forward-scattering golden solar aureole + crisp glowing sun disc
    float mieBroad = hgPhase(cosTheta, 0.68) * 0.55;
    float mieTight = hgPhase(cosTheta, 0.93) * 0.22;
    float horizonFade = smoothstep(-0.08, 0.06, dir.y);
    sky += uMieColor * (mieBroad + mieTight) * uMieStrength * horizonFade;

    float sunDisc = smoothstep(0.9988, 0.99965, cosTheta) * smoothstep(-0.02, 0.02, dir.y);
    sky += uSunDiscColor * sunDisc * 3.2;

    // 4. Subtle pre-dawn stars (visible only in Fajr preset high above dusty horizon)
    if (uStarVisibility > 0.01 && dir.y > 0.15) {
      vec3 starCell = floor(dir * 260.0);
      float starRand = hash31(starCell);
      float starDot = smoothstep(0.9965, 0.9998, starRand);
      sky += vec3(0.85, 0.90, 1.0) * starDot * uStarVisibility * smoothstep(0.15, 0.55, dir.y) * 0.85;
    }

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Injects warm sunlit backlit leaf-edge rim scattering + Mie aerial perspective
 * onto Karachi neem/keekar tree canopy materials.
 */
export function enhanceFoliageBacklitMaterial(mat) {
  if (!mat || mat.userData?.backlitPatched) return;
  mat.userData.backlitPatched = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = ATMOS_UNIFORMS.uSunDir;
    shader.uniforms.uRimColor = ATMOS_UNIFORMS.uRimColor;
    shader.uniforms.uRimStrength = ATMOS_UNIFORMS.uRimStrength;
    shader.uniforms.uHazeColor = ATMOS_UNIFORMS.uHazeColor;
    shader.uniforms.uHazeDensity = ATMOS_UNIFORMS.uHazeDensity;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAtmWPos;\nvarying vec3 vAtmWNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vAtmWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vAtmWNorm = normalize(mat3(modelMatrix) * objectNormal);`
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
        varying vec3 vAtmWPos;
        varying vec3 vAtmWNorm;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 atmView = normalize(vAtmWPos - cameraPosition + vec3(0.00001));
        float atmSunAlign = pow(clamp(dot(atmView, normalize(uSunDir)), 0.0001, 1.0), 3.0);
        float atmRim = pow(clamp(1.0 - abs(dot(normalize(vAtmWNorm + vec3(0.0, 0.0001, 0.0)), -atmView)), 0.0001, 1.0), 1.9);
        // Translucent warm golden-green backlit foliage glow when sun sits ahead of camera
        gl_FragColor.rgb += uRimColor * (atmSunAlign * (0.28 + 0.62 * atmRim)) * uRimStrength * 0.42;
        // Subtle sun-tinted aerial perspective depth mist
        float atmDist = length(vAtmWPos - cameraPosition);
        float atmHaze = (1.0 - exp(-pow(atmDist * uHazeDensity * 0.65, 2.0))) * atmSunAlign * 0.35;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeColor * 1.08, clamp(atmHaze, 0.0, 0.45));
        #include <dithering_fragment>`
      );
  };
  mat.needsUpdate = true;
}

/**
 * Realism Upgrade 8/12:
 * Procedural Rayleigh + Mie Karachi Sky Dome, Aerial Perspective Height Fog,
 * and Time-of-Day Preset Orchestrator (Golden Hour / Harsh Noon / Pre-Dawn Fajr).
 */
export class KarachiAtmosphere {
  constructor(engine) {
    this.engine = engine;
    this.presetId = 'GOLDEN_HOUR';
    this.glowEnabled = true;
    this._transition = null;
    this._tmpColorA = new THREE.Color();
    this._tmpColorB = new THREE.Color();
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();

    const geo = new THREE.SphereGeometry(560, 32, 20);
    this.skyMat = new THREE.ShaderMaterial({
      name: 'KarachiRayleighMieSky',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uHorizonColor: { value: new THREE.Color('#f2b97e') },
        uMidSkyColor: { value: new THREE.Color('#d9c5a8') },
        uZenithColor: { value: new THREE.Color('#5c8ec4') },
        uSunDir: ATMOS_UNIFORMS.uSunDir,
        uSunDiscColor: { value: new THREE.Color('#fff1cc') },
        uMieColor: { value: new THREE.Color('#ffbe66') },
        uMieStrength: { value: 1.05 },
        uDustBandColor: { value: new THREE.Color('#f2be86') },
        uDustBandStrength: { value: 0.62 },
        uStarVisibility: { value: 0.0 },
      },
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
    });

    this.skyDome = new THREE.Mesh(geo, this.skyMat);
    this.skyDome.name = 'KarachiSkyDome';
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.engine.scene.add(this.skyDome);

    this.applyPreset('GOLDEN_HOUR');
  }

  applyPreset(presetId) {
    this._transition = null;
    const p = TIME_PRESETS[presetId] || TIME_PRESETS.GOLDEN_HOUR;
    this.presetId = p.id;
    this._applyBlended(p, p, 1.0);
  }

  /** Smoothly glides sky, sun arc, stars, fog & lighting into a new Time of Day over durationSec! */
  transitionToPreset(presetId, durationSec = 2.2) {
    const target = TIME_PRESETS[presetId] || TIME_PRESETS.GOLDEN_HOUR;
    const from = TIME_PRESETS[this.presetId] || TIME_PRESETS.GOLDEN_HOUR;
    this.presetId = target.id;
    if (from.id === target.id || durationSec <= 0.05) {
      this._transition = null;
      this._applyBlended(target, target, 1.0);
      return;
    }
    this._transition = { from, to: target, elapsed: 0, duration: durationSec };
  }

  _applyBlended(a, b, rawT) {
    const t = rawT * rawT * (3 - 2 * rawT); // smoothstep easing
    const lerpCol = (targetCol, hexA, hexB) => {
      this._tmpColorA.set(hexA);
      this._tmpColorB.set(hexB);
      targetCol.copy(this._tmpColorA).lerp(this._tmpColorB, t);
    };
    const lerpNum = (nA, nB) => nA + (nB - nA) * t;

    lerpCol(this.skyMat.uniforms.uHorizonColor.value, a.skyHorizon, b.skyHorizon);
    lerpCol(this.skyMat.uniforms.uMidSkyColor.value, a.skyMid, b.skyMid);
    lerpCol(this.skyMat.uniforms.uZenithColor.value, a.skyZenith, b.skyZenith);
    lerpCol(this.skyMat.uniforms.uSunDiscColor.value, a.sunDiscColor, b.sunDiscColor);
    lerpCol(this.skyMat.uniforms.uMieColor.value, a.mieColor, b.mieColor);
    const mieStr = lerpNum(a.mieStrength, b.mieStrength);
    this.skyMat.uniforms.uMieStrength.value = this.glowEnabled ? mieStr : mieStr * 0.25;
    lerpCol(this.skyMat.uniforms.uDustBandColor.value, a.dustBandColor, b.dustBandColor);
    const dustStr = lerpNum(a.dustBandStrength, b.dustBandStrength);
    this.skyMat.uniforms.uDustBandStrength.value = this.glowEnabled ? dustStr : dustStr * 0.2;
    this.skyMat.uniforms.uStarVisibility.value = lerpNum(a.starVisibility, b.starVisibility);

    this._tmpVecA.set(a.sunDir[0], a.sunDir[1], a.sunDir[2]).normalize();
    this._tmpVecB.set(b.sunDir[0], b.sunDir[1], b.sunDir[2]).normalize();
    ATMOS_UNIFORMS.uSunDir.value.copy(this._tmpVecA).lerp(this._tmpVecB, t).normalize();
    lerpCol(ATMOS_UNIFORMS.uSunColor.value, a.sunLightColor, b.sunLightColor);
    lerpCol(ATMOS_UNIFORMS.uRimColor.value, a.rimColor, b.rimColor);
    ATMOS_UNIFORMS.uRimStrength.value = this.glowEnabled ? lerpNum(a.rimStrength, b.rimStrength) : 0.0;
    lerpCol(ATMOS_UNIFORMS.uHazeColor.value, a.fogColor, b.fogColor);
    const fogDens = lerpNum(a.fogDensity, b.fogDensity);
    ATMOS_UNIFORMS.uHazeDensity.value = this.glowEnabled ? fogDens : 0.0005;

    if (!this.engine.scene.background || !this.engine.scene.background.isColor) {
      this.engine.scene.background = new THREE.Color(b.skyHorizon);
    }
    lerpCol(this.engine.scene.background, a.skyHorizon, b.skyHorizon);
    lerpCol(this.engine.scene.fog.color, a.fogColor, b.fogColor);
    this.engine.scene.fog.density = this.glowEnabled ? fogDens : 0.0005;

    this.engine.sunDir.copy(ATMOS_UNIFORMS.uSunDir.value);
    lerpCol(this.engine.sunLight.color, a.sunLightColor, b.sunLightColor);
    this.engine.sunLight.intensity = lerpNum(a.sunLightIntensity, b.sunLightIntensity);
    lerpCol(this.engine.hemiLight.color, a.hemiSky, b.hemiSky);
    lerpCol(this.engine.hemiLight.groundColor, a.hemiGround, b.hemiGround);
    this.engine.hemiLight.intensity = lerpNum(a.hemiIntensity, b.hemiIntensity);
    lerpCol(this.engine.fillLight.color, a.fillColor, b.fillColor);
    this.engine.fillLight.intensity = lerpNum(a.fillIntensity, b.fillIntensity);
    const exp = lerpNum(a.exposure, b.exposure);
    this.engine.renderer.toneMappingExposure = this.glowEnabled ? exp : Math.max(0.95, exp - 0.1);
  }

  setGlowEnabled(flag) {
    this.glowEnabled = flag;
    this.applyPreset(this.presetId);
  }

  getActivePreset() {
    return TIME_PRESETS[this.presetId] || TIME_PRESETS.GOLDEN_HOUR;
  }

  /** Keep sky dome centered on camera and advance any smooth Time-of-Day transition. */
  update(cameraPos, dt = 0.016) {
    this.skyDome.position.copy(cameraPos);
    if (this._transition) {
      this._transition.elapsed += dt;
      const frac = Math.min(1, this._transition.elapsed / this._transition.duration);
      this._applyBlended(this._transition.from, this._transition.to, frac);
      if (frac >= 1) this._transition = null;
    }
  }
}
