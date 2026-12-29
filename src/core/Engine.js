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
 * Single ultra-fast fullscreen AAA arcade filmic finishing pass:
 * - Subtle 4-tap unsharp mask on center truck & road for razor-crisp texture/metal detail
 * - Radial edge speed motion blur + subtle high-speed RGB chromatic split during boost
 * - Warm-highlight / cool-shadow filmic S-curve color grading & punchy saturation
 * - Dynamic cinematic edge vignette
 */
const KARACHI_FILMIC_GRADE_SHADER = {
  name: 'KarachiFilmicGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
    uSpeedBlur: { value: 0.0 },
    uVignette: { value: 0.26 },
    uWarmTint: { value: new THREE.Vector3(1.045, 1.005, 0.945) },
    uSaturation: { value: 1.13 },
    uContrast: { value: 1.06 },
    uSharpen: { value: 0.12 },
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
    uniform vec2 uResolution;
    uniform float uSpeedBlur;
    uniform float uVignette;
    uniform vec3 uWarmTint;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uSharpen;
    varying vec2 vUv;

    void main() {
      vec2 center = vec2(0.5, 0.48);
      vec2 dir = vUv - center;
      float dist = length(dir);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      vec4 col;
      if (uSpeedBlur > 0.005) {
        // 6-tap radial edge speed blur + subtle arcade RGB edge dispersion during turbo rush!
        float edgeWeight = smoothstep(0.20, 0.74, dist) * uSpeedBlur * 0.026;
        vec2 stepVec = dir * edgeWeight;
        vec3 acc = texture2D(tDiffuse, vUv).rgb * 0.34;
        acc += texture2D(tDiffuse, vUv - stepVec * 0.45).rgb * 0.22;
        acc += texture2D(tDiffuse, vUv - stepVec * 0.95).rgb * 0.17;
        acc += texture2D(tDiffuse, vUv - stepVec * 1.50).rgb * 0.13;
        acc += texture2D(tDiffuse, vUv - stepVec * 2.15).rgb * 0.09;
        acc += texture2D(tDiffuse, vUv - stepVec * 2.85).rgb * 0.05;

        // Very subtle chromatic edge hint on turbo (dialed back 60% so Zone 3 gantries/buildings never fringe!)
        float ca = smoothstep(0.42, 0.92, dist) * uSpeedBlur * 0.0011;
        acc.r = mix(acc.r, texture2D(tDiffuse, vUv + dir * ca).r, 0.40);
        acc.b = mix(acc.b, texture2D(tDiffuse, vUv - dir * ca).b, 0.40);
        col = vec4(acc, 1.0);
      } else {
        col = texture2D(tDiffuse, vUv);
      }

      vec3 rgb = clamp(col.rgb, 0.0, 12.0);

      // Crisp 4-tap unsharp mask concentrated on the hero truck & road center
      if (uSharpen > 0.01) {
        float sharpMask = uSharpen * (1.0 - smoothstep(0.38, 0.78, dist) * uSpeedBlur);
        vec3 blur4 = (
          texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb +
          texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb +
          texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb +
          texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb
        ) * 0.25;
        rgb = max(vec3(0.0), rgb + (rgb - clamp(blur4, 0.0, 12.0)) * sharpMask);
      }

      // Filmic split-tone: subtle cool teal-blue depth in dark shadows + warm golden highlights
      float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.95, 0.98, 1.05);
      vec3 gradeTint = mix(shadowTint, uWarmTint, smoothstep(0.06, 0.62, luma));
      rgb *= gradeTint;

      // Punchy filmic S-curve contrast + rich arcade saturation
      rgb = mix(vec3(luma), rgb, uSaturation);
      rgb = (rgb - 0.5) * uContrast + 0.5;
      // Lift deepest shadows slightly so dark rear panels & tire treads stay readable
      rgb = max(rgb, vec3(0.0)) + vec3(0.008, 0.007, 0.006);

      // Subtle cinematic vignette (slightly tighter at high speed)
      float vig = smoothstep(0.46, 0.96, dist);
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
    this.isMobile =
      window.innerWidth < 860 ||
      window.matchMedia?.('(pointer: coarse)')?.matches ||
      /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobile,
      powerPreference: this.isMobile ? 'default' : 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isMobile ? 0.85 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = !this.isMobile;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;

    // Graceful WebGL context-loss recovery so low-RAM mobile browsers never stay frozen black!
    this.contextLost = false;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      console.warn('[WebGL] Context lost — pausing render loop until restored');
    }, false);
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.buildOutdoorFallbackEnv();
      console.info('[WebGL] Context restored cleanly');
    }, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf2b97e);
    this.scene.fog = new THREE.FogExp2(0xdca46c, 0.0024);
    this.sunDir = new THREE.Vector3(0.42, 0.31, -0.85).normalize();

    // Instant high-contrast outdoor sky-over-earth PMREM (zero network / HDR RAM cost on mobile!)
    this.buildOutdoorFallbackEnv();

    this.camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / window.innerHeight,
      0.35,
      this.isMobile ? 360 : 650
    );

    // Shared loaders (limit Draco WASM workers to 1 on mobile so parallel decoding NEVER OOM-crashes phones!)
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('/draco/');
    this.dracoLoader.setWorkerLimit(this.isMobile ? 1 : 2);
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.texLoader = new THREE.TextureLoader();

    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.gradePass = null;
    this.outputPass = null;
    this.postProcessingEnabled = !this.isMobile;
    this._lastDrawCalls = 0;

    this.setupLighting();
    // Lazy-build EffectComposer ONLY on desktop (or when user explicitly enables post-FX!) -> saves ~50MB VRAM on mobile!
    if (!this.isMobile) {
      this.setupPostProcessing();
      this.loadGoldenHourHDRI();
    }

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  setupLighting() {
    // Rich warm golden sky / sunlit sand bounce hemisphere light so rear truck surfaces never turn pitch black!
    this.hemiLight = new THREE.HemisphereLight(0xffefd6, 0x7c5e40, 0.88);
    this.scene.add(this.hemiLight);

    // Warm Karachi 3/4 cross-key sun (carves crisp diagonal shadows + lights up side & metallic arches!)
    this.sunLight = new THREE.DirectionalLight(0xffd496, 3.25);
    this.sunLight.position.set(95, 52, -82);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 260;
    const d = 27.0; // Tight 54m x 54m camera-following shadow frustum -> razor-sharp contact & wheel shadows!
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.radius = 2.8;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Warm Chase Bounce Fill Light (behind-left-above) -> makes rear GUJJAR art, gold arches & milk cans GLEAM!
    this.fillLight = new THREE.DirectionalLight(0xffe0b2, 0.92);
    this.fillLight.position.set(-48, 34, 78);
    this.scene.add(this.fillLight);

    // Crisp Cool Sky Rim Light (Forza-style warm-key / cool-shadow color separation!)
    this.coolRimLight = new THREE.DirectionalLight(0x8ec5ff, 0.48);
    this.coolRimLight.position.set(-72, 46, -42);
    this.scene.add(this.coolRimLight);
  }

  setupPostProcessing() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: this.isMobile ? 0 : 4,
    });

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // Selective HDR Bloom: 1.08 threshold so sunlit water glints, chrome highlights & lights bloom richly!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      0.34, // crisp cinematic glow
      0.46, // smooth halo radius
      1.08  // HDR-only threshold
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
    if (this.postProcessingEnabled && !this.composer) {
      this.setupPostProcessing();
    }
  }

  setSpeedBlur(amount) {
    if (this.gradePass) {
      this.gradePass.uniforms.uSpeedBlur.value = THREE.MathUtils.clamp(amount, 0, 1);
    }
  }

  setColorGradeForTime(timePresetId) {
    if (!this.gradePass) return;
    if (timePresetId === 'FAJR_DAWN') {
      this.gradePass.uniforms.uWarmTint.value.set(0.98, 0.99, 1.07);
      this.gradePass.uniforms.uSaturation.value = 1.14;
      this.gradePass.uniforms.uVignette.value = 0.32;
    } else if (timePresetId === 'KARACHI_NOON') {
      this.gradePass.uniforms.uWarmTint.value.set(1.02, 1.01, 0.98);
      this.gradePass.uniforms.uSaturation.value = 1.10;
      this.gradePass.uniforms.uVignette.value = 0.20;
    } else {
      this.gradePass.uniforms.uWarmTint.value.set(1.045, 1.005, 0.945);
      this.gradePass.uniforms.uSaturation.value = 1.15;
      this.gradePass.uniforms.uVignette.value = 0.26;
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
          vec3 sky = mix(vec3(1.05, 0.78, 0.48), vec3(0.24, 0.48, 0.82), smoothstep(0.0, 0.72, max(y, 0.0)));
          vec3 ground = mix(vec3(0.54, 0.39, 0.24), vec3(0.20, 0.14, 0.09), smoothstep(0.0, 0.55, max(-y, 0.0)));
          vec3 col = y >= 0.0 ? sky : ground;
          // Bright golden sun + warm rear sky reflection panel so metallic gold, chrome & aluminum milk cans gleam!
          vec3 sun = normalize(vec3(0.68, 0.36, -0.63));
          vec3 bounce = normalize(vec3(-0.45, 0.32, 0.82));
          col += vec3(4.2, 3.1, 1.7) * pow(max(dot(vD, sun), 0.0), 42.0);
          col += vec3(0.85, 0.68, 0.48) * pow(max(dot(vD, bounce), 0.0), 6.0);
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
    const texelSize = 54.0 / mapSize;
    const sx = Math.round(targetPos.x / texelSize) * texelSize;
    const sy = Math.round(targetPos.y / texelSize) * texelSize;
    const sz = Math.round(targetPos.z / texelSize) * texelSize;

    this.sunLight.target.position.set(sx, sy, sz);
    const dist = 115;
    this.sunLight.position.set(
      sx + this.sunDir.x * dist,
      sy + Math.max(22, this.sunDir.y * dist),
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
    if (this.gradePass?.uniforms?.uResolution) {
      this.gradePass.uniforms.uResolution.value.set(w, h);
    }
  }

  render() {
    if (this.contextLost) return;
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
