import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Single ultra-fast fullscreen filmic finishing pass:
 * - Radial edge speed motion blur (triggers above 100 km/h or during Diesel Boost)
 * - Subtle warm Karachi golden-hour color grading & contrast curve
 * - Cinematic edge vignette
 */
const KARACHI_FILMIC_GRADE_SHADER = {
  name: 'KarachiFilmicGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uSpeedBlur: { value: 0.0 },
    uVignette: { value: 0.28 },
    uWarmTint: { value: new THREE.Vector3(1.035, 0.995, 0.935) },
    uSaturation: { value: 1.07 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedBlur;
    uniform float uVignette;
    uniform vec3 uWarmTint;
    uniform float uSaturation;
    varying vec2 vUv;

    void main() {
      vec2 center = vec2(0.5, 0.48);
      vec2 dir = vUv - center;
      float dist = length(dir);

      vec4 col;
      if (uSpeedBlur > 0.005) {
        // 6-tap radial edge speed blur: keeps center truck razor sharp while streaking passing scenery!
        float edgeWeight = smoothstep(0.18, 0.72, dist) * uSpeedBlur * 0.024;
        vec2 stepVec = dir * edgeWeight;
        vec3 acc = texture2D(tDiffuse, vUv).rgb * 0.34;
        acc += texture2D(tDiffuse, vUv - stepVec * 0.45).rgb * 0.22;
        acc += texture2D(tDiffuse, vUv - stepVec * 0.95).rgb * 0.17;
        acc += texture2D(tDiffuse, vUv - stepVec * 1.50).rgb * 0.13;
        acc += texture2D(tDiffuse, vUv - stepVec * 2.15).rgb * 0.09;
        acc += texture2D(tDiffuse, vUv - stepVec * 2.85).rgb * 0.05;
        col = vec4(acc, 1.0);
      } else {
        col = texture2D(tDiffuse, vUv);
      }

      // Warm Karachi filmic color grading (gentle highlight warmth + crisp shadow depth)
      vec3 rgb = clamp(col.rgb, 0.0, 12.0) * uWarmTint;
      float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      rgb = mix(vec3(luma), rgb, uSaturation);

      // Subtle cinematic vignette (slightly tighter at high speed)
      float vig = smoothstep(0.44, 0.94, dist);
      rgb *= 1.0 - vig * (uVignette + uSpeedBlur * 0.12);

      gl_FragColor = vec4(max(rgb, 0.0), col.a);
    }
  `,
};

/**
 * Core WebGL2 rendering engine for Doodh Mazda Race (Realism Upgrade 12/12).
 * Features ACESFilmicToneMapping, PCFShadowMap, PMREM HDRI IBL, and toggleable
 * HDR EffectComposer (UnrealBloomPass threshold 0.85 + Filmic Grade/Speed-Blur + OutputPass).
 */
export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.isMobile = window.innerWidth < 800 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf2b97e);
    this.scene.fog = new THREE.FogExp2(0xdca46c, 0.0024);
    this.sunDir = new THREE.Vector3(0.42, 0.31, -0.85).normalize();

    // Instant high-contrast outdoor sky-over-earth PMREM (dark earth floor + warm golden horizon + deep blue sky)
    // so chrome, gold, emerald, cobalt, crimson & saffron paint pop with rich outdoor contrast immediately!
    this.buildOutdoorFallbackEnv();

    this.camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / window.innerHeight,
      0.35,
      650
    );

    // Shared loaders
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('/draco/');
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.texLoader = new THREE.TextureLoader();

    this.postProcessingEnabled = true;
    this._lastDrawCalls = 0;

    this.setupLighting();
    this.setupPostProcessing();
    this.loadGoldenHourHDRI();

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xffe7c2, 0x6b533b, 0.78);
    this.scene.add(this.hemiLight);

    // Warm Karachi late-afternoon sun (~18 deg elevation, #ffd296, intensity 3.2, soft PCFShadowMap)
    this.sunLight = new THREE.DirectionalLight(0xffd296, 3.2);
    this.sunLight.position.set(85, 42, -95);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 260;
    const d = 32.5; // Tight 65m x 65m camera-following shadow frustum
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.radius = 3.5;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool sky fill light
    this.fillLight = new THREE.DirectionalLight(0x9bc4f2, 0.45);
    this.fillLight.position.set(-50, 35, 65);
    this.scene.add(this.fillLight);
  }

  setupPostProcessing() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: this.isMobile ? 0 : 2,
    });

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // Selective HDR Bloom: 1.18 threshold so sunlit white cabs & sand stay crisp while emissive lights & glints glow!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      0.28, // clean subtle strength
      0.40, // radius
      1.18  // HDR-only threshold (prevents white-paint washout under RoomEnvironment!)
    );
    // Bulletproof NaN/Inf sanitizer before high-pass bloom extraction so a single bad HDR sample can NEVER poison blur mips
    this.bloomPass.materialHighPassFilter.fragmentShader =
      this.bloomPass.materialHighPassFilter.fragmentShader.replace(
        'vec4 texel = texture2D( tDiffuse, vUv );',
        `vec4 texel = texture2D( tDiffuse, vUv );
        if (!(texel.r >= 0.0 && texel.r < 64000.0)) texel.r = 0.0;
        if (!(texel.g >= 0.0 && texel.g < 64000.0)) texel.g = 0.0;
        if (!(texel.b >= 0.0 && texel.b < 64000.0)) texel.b = 0.0;
        texel.rgb = min(texel.rgb, vec3(16.0));`
      );
    this.bloomPass.materialHighPassFilter.needsUpdate = true;
    this.composer.addPass(this.bloomPass);

    // Combined Vignette + Warm Karachi Color Grading + Radial High-Speed Motion Blur
    this.gradePass = new ShaderPass(KARACHI_FILMIC_GRADE_SHADER);
    this.composer.addPass(this.gradePass);

    // Final ACESFilmicToneMapping + sRGB Output Pass
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setPostProcessing(enabled) {
    this.postProcessingEnabled = Boolean(enabled);
  }

  setSpeedBlur(amount) {
    if (this.gradePass) {
      this.gradePass.uniforms.uSpeedBlur.value = THREE.MathUtils.clamp(amount, 0, 1);
    }
  }

  setColorGradeForTime(timePresetId) {
    if (!this.gradePass) return;
    if (timePresetId === 'FAJR_DAWN') {
      this.gradePass.uniforms.uWarmTint.value.set(0.98, 0.98, 1.05);
      this.gradePass.uniforms.uSaturation.value = 1.09;
      this.gradePass.uniforms.uVignette.value = 0.34;
    } else if (timePresetId === 'KARACHI_NOON') {
      this.gradePass.uniforms.uWarmTint.value.set(1.01, 1.00, 0.98);
      this.gradePass.uniforms.uSaturation.value = 1.03;
      this.gradePass.uniforms.uVignette.value = 0.22;
    } else {
      this.gradePass.uniforms.uWarmTint.value.set(1.035, 0.995, 0.935);
      this.gradePass.uniforms.uSaturation.value = 1.07;
      this.gradePass.uniforms.uVignette.value = 0.28;
    }
  }

  buildOutdoorFallbackEnv() {
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(20, 24, 16);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        varying vec3 vD;
        void main() {
          float y = vD.y;
          vec3 sky = mix(vec3(0.95, 0.70, 0.42), vec3(0.24, 0.44, 0.72), smoothstep(0.0, 0.75, max(y, 0.0)));
          vec3 ground = mix(vec3(0.42, 0.30, 0.18), vec3(0.14, 0.10, 0.06), smoothstep(0.0, 0.55, max(-y, 0.0)));
          vec3 col = y >= 0.0 ? sky : ground;
          // Bright golden sun specular highlight spot for crisp metallic sheen on gold/chrome!
          vec3 sun = normalize(vec3(0.42, 0.31, -0.85));
          col += vec3(3.5, 2.6, 1.5) * pow(max(dot(vD, sun), 0.0), 48.0);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(domeGeo, domeMat));
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    domeGeo.dispose();
    domeMat.dispose();
    pmrem.dispose();
  }

  async loadGoldenHourHDRI() {
    try {
      const rgbe = new RGBELoader();
      const hdrTex = await rgbe.loadAsync('/assets/hdri/karachi_golden_hour.hdr');
      // Clamp extreme/Inf HDR sun pixels so HalfFloat PMREM reflections stay crisp and never overflow into NaN
      if (hdrTex.image && hdrTex.image.data) {
        const arr = hdrTex.image.data;
        for (let i = 0; i < arr.length; i++) {
          const v = arr[i];
          if (!Number.isFinite(v) || v < 0) arr[i] = 0;
          else if (v > 14) arr[i] = 14;
        }
      }
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;

      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const envRT = pmrem.fromEquirectangular(hdrTex);

      this.scene.environment = envRT.texture;
      hdrTex.dispose();
      pmrem.dispose();
    } catch (err) {
      console.warn('HDRI load fallback to outdoor sky-over-earth PMREM:', err.message);
    }
  }

  /** Keep directional sun shadow frustum centered & texel-snapped around the active player/camera target. */
  updateSunAnchor(targetPos) {
    // Texel snapping eliminates shadow-edge swimming on roads & trucks while moving
    const mapSize = this.sunLight.shadow.mapSize.x || 2048;
    const texelSize = 65.0 / mapSize;
    const sx = Math.round(targetPos.x / texelSize) * texelSize;
    const sy = Math.round(targetPos.y / texelSize) * texelSize;
    const sz = Math.round(targetPos.z / texelSize) * texelSize;

    this.sunLight.target.position.set(sx, sy, sz);
    const dist = 115;
    this.sunLight.position.set(
      sx + this.sunDir.x * dist,
      sy + Math.max(18, this.sunDir.y * dist),
      sz + this.sunDir.z * dist
    );
  }

  loadGLB(url) {
    return this.gltfLoader.loadAsync(url);
  }

  loadTexture(url, repeatX = 1, repeatY = 1, isColor = true) {
    const tex = this.texLoader.load(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  setPixelRatioCapped(maxRatio) {
    const pr = Math.min(window.devicePixelRatio, maxRatio);
    this.renderer.setPixelRatio(pr);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.fov = w < h ? 66 : 56;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
  }

  render() {
    this.renderer.info.reset();
    if (this.postProcessingEnabled && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this._lastDrawCalls = this.renderer.info.render.calls;
  }

  getDrawCalls() {
    return this._lastDrawCalls || this.renderer.info.render.calls;
  }
}
