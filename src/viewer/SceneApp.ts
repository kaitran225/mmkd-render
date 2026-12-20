import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { ModelDef } from './models';
import {
  BACKDROPS,
  buildMaterial,
  EndfieldMaterial,
  OutlineMaterial,
  resolveRule,
  DEFAULT_RENDER_PARAMS,
  tonemapModeToIndex,
  type RenderParams,
} from './materials';
import { buildCuteAnimations } from './animations';
import {
  DEFAULT_FACE_PARAMS,
  DEFAULT_POSE_PARAMS,
  RigController,
  type FaceParams,
  type PoseParams,
  type RigInfo,
} from './rigController';

export interface ModelStats {
  name: string;
  meshes: number;
  vertices: number;
  triangles: number;
  bones: number;
  materials: number;
  clips: number;
  loadMs: number;
}

export interface ClipInfo {
  name: string;
  duration: number;
}

export interface SceneCallbacks {
  onLoading?: (loading: boolean, text?: string) => void;
  onError?: (message: string) => void;
  onStats?: (stats: ModelStats | null) => void;
  onClips?: (clips: ClipInfo[]) => void;
  onFrame?: (time: number, duration: number, playing: boolean) => void;
  onRigInfo?: (info: RigInfo | null) => void;
}

// 1x1 transparent PNG, used to short-circuit texture loads inside FBX files
// (we wire every texture ourselves with the Endfield shader).
const BLANK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const TEXTURE_URL_RE = /\.(png|jpe?g|tga|dds|bmp|psd|gif|webp|tif?f)(\?.*)?$/i;
const UV_DUPLICATE_RE = /_UV\d+$/i;

// Pre-allocated frame math helpers (zero per-frame allocations)
const _headFwd = new THREE.Vector3(0, 0, 1);
const _headRight = new THREE.Vector3(1, 0, 0);
const _headUp = new THREE.Vector3(0, 1, 0);
const _bufSize = new THREE.Vector2();
const _shadowTexel = new THREE.Vector2();
const _tmpColor = new THREE.Color();
const _upAxisY = new THREE.Vector3(0, 1, 0);
const _upAxisZ = new THREE.Vector3(0, 0, 1);

const isSoftwareGl = (() => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
})();

/* -------------------------------------------------------------------------- */
/*  Studio Backdrop (full-screen background quad inside HDR pipeline)         */
/* -------------------------------------------------------------------------- */

const BACKDROP_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

const BACKDROP_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uBottom;
uniform vec3 uGlow;
uniform vec2 uLightScreen;
uniform float uToneInline;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  float y = vUv.y;
  vec3 col = y > 0.48
    ? mix(uMid, uTop, smoothstep(0.48, 1.0, y))
    : mix(uBottom, uMid, smoothstep(0.0, 0.48, y));

  // Subtle architectural band/grid depth hint (very soft, out-of-focus concrete feel)
  float band = smoothstep(0.18, 0.42, y) * (1.0 - smoothstep(0.55, 0.85, y));
  float softDiag = sin((vUv.x * 2.2 + vUv.y * 1.4) * 3.14159) * 0.5 + 0.5;
  col = mix(col, col * 1.08, band * softDiag * 0.35);

  // Soft studio key glow behind character
  vec2 d = vUv - uLightScreen;
  float glow = exp(-dot(d, d) * 4.2);
  col += uGlow * glow * 0.36;

  // Fine subtle radial center lift
  float center = 1.0 - smoothstep(0.15, 0.95, length((vUv - vec2(0.5, 0.52)) * vec2(1.0, 1.15)));
  col *= 0.84 + 0.24 * center;

  // Tiny anti-banding dither
  col += (hash21(gl_FragCoord.xy) - 0.5) * 0.004;

  if (uToneInline > 0.5) {
    col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  Endfield MME Post-Processing Pass (ported from endfield_post.fxsub)       */
/* -------------------------------------------------------------------------- */

const ENDFIELD_POST_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTonemapMode: { value: 0 },
    uExposureEv: { value: DEFAULT_RENDER_PARAMS.exposureEv },
    uContrast: { value: DEFAULT_RENDER_PARAMS.contrast },
    uSaturation: { value: DEFAULT_RENDER_PARAMS.saturation },
    uWhiteBalance: { value: DEFAULT_RENDER_PARAMS.whiteBalance },
    uSharpen: { value: DEFAULT_RENDER_PARAMS.sharpen },
    uVigStrength: { value: 0.34 },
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
    uniform float uTonemapMode;
    uniform float uExposureEv;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uWhiteBalance;
    uniform float uSharpen;
    uniform float uVigStrength;
    varying vec2 vUv;

    float efLum(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    vec3 linearToSRGB(vec3 c) {
      c = max(c, vec3(0.0));
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(1.0e-6)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    // Port of endfield_post.fxsub::EfPostApplyWhiteBalance
    float efStdIlluminantY(float x) {
      return 2.87 * x - 3.0 * x * x - 0.27509507;
    }

    vec3 efCieXyToLms(float x, float y) {
      float safeY = max(y, 1.0e-4);
      float X = x / safeY;
      float Y = 1.0;
      float Z = (1.0 - x - y) / safeY;
      return vec3(
        0.7328 * X + 0.4296 * Y - 0.1624 * Z,
        -0.7036 * X + 1.6975 * Y + 0.0061 * Z,
        0.0030 * X + 0.0136 * Y + 0.9834 * Z
      );
    }

    vec3 efApplyWhiteBalance(vec3 color, float temp) {
      float t = temp * (10.0 / 6.0);
      float x = 0.31271 - t * (t < 0.0 ? 0.10 : 0.05);
      float y = efStdIlluminantY(x);
      vec3 targetWhite = efCieXyToLms(x, y);
      vec3 balance = vec3(0.949237, 1.03542, 1.08728) / max(targetWhite, vec3(1.0e-4));
      const mat3 rgbToLms = mat3(
        0.390405, 0.070842, 0.023109,
        0.549941, 0.963172, 0.128021,
        0.008926, 0.001358, 0.936245
      );
      const mat3 lmsToRgb = mat3(
        2.85847, -0.210182, -0.041812,
        -1.62879, 1.15820, -0.118169,
        -0.024891, 0.000324, 1.06867
      );
      return max(lmsToRgb * ((rgbToLms * max(color, vec3(0.0))) * balance), vec3(0.0));
    }

    // Port of endfield_post.fxsub::EfPostApplyCommonGrade
    vec3 efApplyCommonGrade(vec3 color) {
      color = max(color, vec3(0.0)) * exp2(uExposureEv);
      color = efApplyWhiteBalance(color, uWhiteBalance * 0.25);
      float logPivot = log2(0.18);
      vec3 logCol = log2(max(color, vec3(1.0e-5)));
      color = exp2((logCol - logPivot) * uContrast + logPivot);
      float lum = efLum(color);
      return max(mix(vec3(lum), color, uSaturation), vec3(0.0));
    }

    // Port of endfield_post.fxsub::EfPostAgxTonemap
    vec3 efAgxSigmoid(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    }

    vec3 efAgxTonemap(vec3 color) {
      // Column-major GLSL matrices matching endfield_post.fxsub::EfPostAgxTonemap
      const mat3 inset = mat3(
        0.842479, 0.042328, 0.042376,
        0.078434, 0.878469, 0.078434,
        0.079224, 0.079166, 0.879143
      );
      const mat3 outset = mat3(
        1.196879, -0.052897, -0.052972,
        -0.098021, 1.151903, -0.098043,
        -0.099030, -0.098961, 1.151074
      );
      vec3 enc = inset * max(color, vec3(0.0));
      enc = (log2(max(enc, vec3(1.0e-10))) + 12.47393) / 16.5;
      enc = efAgxSigmoid(clamp(enc, 0.0, 1.0));
      float l = efLum(enc);
      enc = mix(vec3(l), enc, 1.12);
      enc = pow(max(enc, vec3(1.0e-5)), vec3(1.08));
      // AgX sigmoid outputs gamma-2.2 encoded display values -> decode to linear before sRGB encode
      return pow(clamp(outset * enc, 0.0, 1.0), vec3(2.2));
    }

    // Port of endfield_post.fxsub::EfPostGtTonemap
    vec3 efGtTonemap(vec3 color) {
      const float maxD = 1.0;
      const float linStart = 0.22;
      const float contrast = 1.05;
      const float linLen = 0.40;
      const float blackT = 1.33;
      float shLen = ((maxD - linStart) * linLen) / contrast;
      float shStart = linStart + shLen;
      float shLinEnd = linStart + contrast * shLen;
      float shScale = (contrast * maxD) / max(maxD - shLinEnd, 1.0e-5);
      float shExp = -shScale / maxD;
      vec3 x = max(color, vec3(0.0));
      vec3 wToe = 1.0 - smoothstep(0.0, linStart, x);
      vec3 wSh = step(shStart, x);
      vec3 wLin = 1.0 - wToe - wSh;
      vec3 toe = linStart * pow(max(x / linStart, vec3(0.0)), vec3(blackT));
      vec3 lin = linStart + contrast * (x - linStart);
      vec3 sh = maxD - (maxD - shLinEnd) * exp(shExp * (x - shStart));
      return clamp(toe * wToe + lin * wLin + sh * wSh, 0.0, 1.0);
    }

    // Port of endfield_post.fxsub::EfPostNeutralTonemap
    vec3 efNeutralTonemap(vec3 color) {
      float minC = min(color.r, min(color.g, color.b));
      float off = minC < 0.08 ? minC - 6.25 * minC * minC : 0.04;
      color = max(color - off, vec3(0.0));
      float peak = max(color.r, max(color.g, color.b));
      const float compStart = 0.76;
      if (peak < compStart) return clamp(color, 0.0, 1.0);
      float dist = 1.0 - compStart;
      float newPeak = 1.0 - dist * dist / max(peak + dist - compStart, 1.0e-5);
      color *= newPeak / max(peak, 1.0e-5);
      float desatW = 1.0 - 1.0 / (0.15 * max(peak - newPeak, 0.0) + 1.0);
      return clamp(mix(color, vec3(newPeak), desatW), 0.0, 1.0);
    }

    // Port of endfield_post.fxsub::EfPostAcesTonemap
    vec3 efAcesTonemap(vec3 color) {
      color = max(color, vec3(0.0));
      vec3 num = color * (2.51 * color + 0.03);
      vec3 den = color * (2.43 * color + 0.59) + 0.14;
      return clamp(num / max(den, vec3(1.0e-5)), 0.0, 1.0);
    }

    // Port of endfield_post.fxsub::EfPostLog2Tonemap
    vec3 efLog2Tonemap(vec3 color) {
      float peak = max(color.r, max(color.g, color.b));
      float mapped = log2(1.0 + 3.0 * peak) / log2(4.0);
      return clamp(color * (mapped / max(peak, 1.0e-5)), 0.0, 1.0);
    }

    vec3 efSelectTonemap(vec3 color) {
      if (uTonemapMode < 0.5) return efAgxTonemap(color);
      if (uTonemapMode < 1.5) return efGtTonemap(color);
      if (uTonemapMode < 2.5) return efNeutralTonemap(color);
      if (uTonemapMode < 3.5) return efAcesTonemap(color);
      return efLog2Tonemap(color);
    }

    // Port of endfield_post.fxsub::EfPostInterleavedGradientNoise
    float efIgn(vec2 px) {
      return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
    }

    // Port of endfield_post.fxsub::EfPostApplyAdaptiveSharpen (luminance-adaptive, halo-free)
    vec3 efAdaptiveSharpen(vec2 uv) {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec3 c = texture2D(tDiffuse, uv).rgb;
      if (uSharpen <= 1.0e-4) return c;
      vec3 n = texture2D(tDiffuse, uv + vec2(0.0, -texel.y)).rgb;
      vec3 s = texture2D(tDiffuse, uv + vec2(0.0, texel.y)).rgb;
      vec3 w = texture2D(tDiffuse, uv + vec2(-texel.x, 0.0)).rgb;
      vec3 e = texture2D(tDiffuse, uv + vec2(texel.x, 0.0)).rgb;
      vec3 lo = min(c, min(min(n, s), min(w, e)));
      vec3 hi = max(c, max(max(n, s), max(w, e)));
      vec3 rng = max(hi - lo, vec3(1.0e-5));
      float localC = efLum(rng);
      float adapt = 1.0 / (1.0 + localC * 4.0);
      vec3 avg = (n + s + w + e) * 0.25;
      vec3 sharp = c + (c - avg) * uSharpen * adapt;
      vec3 over = rng * (0.08 * uSharpen);
      return clamp(sharp, lo - over, hi + over);
    }

    void main() {
      vec3 hdr = max(efAdaptiveSharpen(vUv), vec3(0.0));
      hdr = efApplyCommonGrade(hdr);
      vec3 col = efSelectTonemap(hdr);

      // Gentle radial vignette matched to backdrop palette
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      col *= 1.0 - smoothstep(0.22, 0.94, r2 * 2.15) * uVigStrength;

      // sRGB encode + IGN anti-banding dither (endfield_post.fxsub)
      vec3 outSrgb = linearToSRGB(clamp(col, 0.0, 1.0));
      float dither = (efIgn(floor(vUv * max(uResolution, vec2(1.0)))) - 0.5) / 255.0;
      gl_FragColor = vec4(clamp(outSrgb + dither, 0.0, 1.0), 1.0);
    }
  `,
};

export class SceneApp {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private canvas: HTMLCanvasElement;
  private callbacks: SceneCallbacks;

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private useComposer = false;

  private backdropMesh: THREE.Mesh;
  private backdropMat: THREE.ShaderMaterial;

  private root: THREE.Group | null = null;
  private outlineMats: OutlineMaterial[] = [];
  private outlineMeshes: THREE.Mesh[] = [];
  private weaponMeshes: THREE.Mesh[] = [];
  private transparentMeshes: THREE.Mesh[] = [];
  private materials: EndfieldMaterial[] = [];
  private ground: THREE.Mesh | null = null;

  // manual shadow-map pass (key light depth, RGBA-packed)
  private shadowTarget!: THREE.WebGLRenderTarget;
  private shadowCamera!: THREE.OrthographicCamera;
  private shadowMaterial!: THREE.MeshDepthMaterial;
  private shadowSize = 2048;
  private shadowCenter = new THREE.Vector3(0, 0.8, 0);
  private shadowRadius = 1.2;
  private shadowMatrix = new THREE.Matrix4();
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private activeAction: THREE.AnimationAction | null = null;
  private selectedClip = 0;
  private playing = false;
  private speed = 1;
  private rigController: RigController | null = null;
  private poseParams: PoseParams = { ...DEFAULT_POSE_PARAMS };
  private faceParams: FaceParams = { ...DEFAULT_FACE_PARAMS };

  private params: RenderParams = { ...DEFAULT_RENDER_PARAMS };
  private lightWorld = new THREE.Vector3(-0.4, 0.5, 0.7).normalize();
  private loadToken = 0;
  private clock = new THREE.Clock();
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, callbacks: SceneCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x0b0e14, 1);

    // Fullscreen HDR studio backdrop quad
    const initPal = BACKDROPS[this.params.backdrop];
    this.backdropMat = new THREE.ShaderMaterial({
      vertexShader: BACKDROP_VERT,
      fragmentShader: BACKDROP_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uTop: { value: new THREE.Color(initPal.top) },
        uMid: { value: new THREE.Color(initPal.mid) },
        uBottom: { value: new THREE.Color(initPal.bottom) },
        uGlow: { value: new THREE.Color(initPal.glow) },
        uLightScreen: { value: new THREE.Vector2(0.32, 0.68) },
        uToneInline: { value: 0.0 },
      },
    });
    this.backdropMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.backdropMat);
    this.backdropMesh.name = '__backdrop';
    this.backdropMesh.frustumCulled = false;
    this.backdropMesh.renderOrder = -100;
    this.scene.add(this.backdropMesh);

    this.shadowSize = isSoftwareGl ? 1024 : Math.min(2048, this.renderer.capabilities.maxTextureSize || 2048);
    this.shadowTarget = new THREE.WebGLRenderTarget(this.shadowSize, this.shadowSize, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.shadowTarget.texture.generateMipmaps = false;
    this.shadowCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 10);
    this.shadowMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      side: THREE.DoubleSide,
    });

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.01, 5000);
    this.camera.position.set(0, 1.2, 4);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !isSoftwareGl;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.8;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.7;
    this.controls.screenSpacePanning = true;

    // GPU HDR EffectComposer pipeline (skipped on software WebGL for smooth pacing)
    if (!isSoftwareGl) {
      this.setupComposer();
    }

    this.resize();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas.parentElement ?? canvas);

    this.applyParams(this.params);
    this.loop();
  }

  private setupComposer(): void {
    const parent = this.canvas.parentElement;
    const w = Math.max(1, parent?.clientWidth ?? window.innerWidth);
    const h = Math.max(1, parent?.clientHeight ?? window.innerHeight);
    const pr = this.renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(Math.round(w * pr), Math.round(h * pr), {
      type: THREE.HalfFloatType,
      samples: 4,
      depthBuffer: true,
      stencilBuffer: false,
    });
    const composer = new EffectComposer(this.renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);

    composer.addPass(new RenderPass(this.scene, this.camera));

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))),
      this.params.bloom,
      0.34,
      this.params.bloomThreshold,
    );
    composer.addPass(bloom);

    const grade = new ShaderPass(ENDFIELD_POST_SHADER);
    grade.uniforms.uResolution.value.set(w * pr, h * pr);
    composer.addPass(grade);

    this.composer = composer;
    this.bloomPass = bloom;
    this.gradePass = grade;
    this.useComposer = true;
  }

  /* ---------------------------------------------------------------------- */
  /*  Public API                                                            */
  /* ---------------------------------------------------------------------- */

  async loadModel(def: ModelDef, override?: { source: string; autoplay?: boolean }): Promise<void> {
    const token = ++this.loadToken;
    this.callbacks.onError?.('');
    this.callbacks.onLoading?.(true, `Loading ${def.name}…`);
    const t0 = performance.now();

    try {
      const { object, animations, isGltf } = await this.loadSource(def, override?.source);
      if (token !== this.loadToken) return;

      this.clearModel();

      const group = new THREE.Group();
      group.name = `model:${def.id}`;
      group.add(object);
      if (def.yaw) group.rotation.y = def.yaw;
      this.scene.add(group);
      this.root = group;

      // External PNGs are bottom-up for the original rips (incl. Kay's GLB);
      // GLBs baked back out of Blender (animated overrides) use glTF UV orientation.
      const texFlipY = override ? false : (def.flipY ?? true);
      await this.setupMeshes(def, object, isGltf, texFlipY);
      if (token !== this.loadToken) return;

      group.updateMatrixWorld(true);
      const stats = this.computeStats(def, object, animations.length, performance.now() - t0);
      this.frameModel(group);

      // animation rig (embedded clips + 20 cute procedural preset clips)
      this.mixer = new THREE.AnimationMixer(object);
      const presetClips = override ? [] : buildCuteAnimations(def.id, object);
      this.clips = [...animations, ...presetClips];
      this.selectedClip = 0;
      this.playing = false;
      this.activeAction = null;

      // live post-mixer pose + facial expression controller
      this.rigController = new RigController(def.id, object);
      this.rigController.setPoseParams(this.poseParams);
      this.rigController.setFaceParams(this.faceParams);
      this.callbacks.onRigInfo?.(this.rigController.getInfo());

      if (this.clips.length) {
        this.selectClip(0, override ? !!override.autoplay : true);
      } else {
        this.rigController.applyImmediate();
      }
      this.callbacks.onClips?.(this.clips.map((c) => ({ name: c.name, duration: c.duration })));
      this.callbacks.onStats?.(stats);

      this.applyParams(this.params);
      if (token === this.loadToken) this.callbacks.onLoading?.(false);
    } catch (err) {
      console.error(err);
      if (token === this.loadToken) {
        this.callbacks.onLoading?.(false);
        this.callbacks.onError?.(err instanceof Error ? err.message : String(err));
      }
    }
  }

  applyParams(params: RenderParams): void {
    this.params = { ...params };
    const toneInline = !this.useComposer;
    for (const m of this.materials) m.applyParams(this.params, toneInline);
    for (const o of this.outlineMats) {
      o.applyParams(this.params, toneInline);
    }
    for (const w of this.weaponMeshes) w.visible = this.params.showWeapons;
    for (const oc of this.outlineMeshes) {
      oc.visible = this.params.outlineEnabled && (this.params.showWeapons || !oc.userData.isWeapon);
    }

    const az = THREE.MathUtils.degToRad(this.params.azimuth);
    const el = THREE.MathUtils.degToRad(this.params.elevation);
    this.lightWorld.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();

    // Sync backdrop palette & Endfield post-processing uniforms
    const pal = BACKDROPS[this.params.backdrop];
    this.backdropMat.uniforms.uTop.value.set(pal.top);
    this.backdropMat.uniforms.uMid.value.set(pal.mid);
    this.backdropMat.uniforms.uBottom.value.set(pal.bottom);
    this.backdropMat.uniforms.uGlow.value.set(pal.glow);
    const lx = 0.5 + Math.sin(az) * 0.28;
    const ly = 0.52 + Math.sin(el) * 0.24;
    this.backdropMat.uniforms.uLightScreen.value.set(lx, ly);
    this.backdropMat.uniforms.uToneInline.value = toneInline ? 1.0 : 0.0;

    if (this.bloomPass) {
      this.bloomPass.strength = this.params.bloom;
      this.bloomPass.threshold = this.params.bloomThreshold;
      this.bloomPass.enabled = this.params.bloom > 0.005;
    }
    if (this.gradePass) {
      const gu = this.gradePass.uniforms;
      gu.uTonemapMode.value = tonemapModeToIndex(this.params.tonemap);
      gu.uExposureEv.value = this.params.exposureEv;
      gu.uContrast.value = this.params.contrast;
      gu.uSaturation.value = this.params.saturation;
      gu.uWhiteBalance.value = this.params.whiteBalance;
      gu.uSharpen.value = this.params.sharpen;
      gu.uVigStrength.value = pal.vigStrength;
    }
  }

  resetView(): void {
    if (!this.root) return;
    this.frameModel(this.root, true);
  }

  snapshot(): string {
    if (this.useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    return this.canvas.toDataURL('image/png');
  }

  computeBox(): THREE.Box3 | null {
    if (!this.root) return null;
    return this.computeFitBox(this.root);
  }

  private computeFitBox(root: THREE.Object3D): THREE.Box3 | null {
    root.updateMatrixWorld(true);
    const bodyBox = new THREE.Box3();
    const fullBox = new THREE.Box3();
    let hasBody = false;
    let hasFull = false;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh & { __endfield?: EndfieldMaterial[] };
      if (!mesh.isMesh || !mesh.visible || mesh.name.endsWith('__outline')) return;
      const b = new THREE.Box3().setFromObject(mesh);
      if (b.isEmpty() || !isFinite(b.min.x) || !isFinite(b.max.x)) return;
      fullBox.union(b);
      hasFull = true;
      const isWeapon = mesh.__endfield?.[0]?.rule.preset === 'weapon';
      if (!isWeapon) {
        if (!hasBody) {
          bodyBox.copy(b);
          hasBody = true;
        } else bodyBox.union(b);
      }
    });
    if (hasBody) return bodyBox;
    return hasFull ? fullBox : null;
  }

  /* Animation playback ---------------------------------------------------- */

  selectClip(index: number, play = true): void {
    if (!this.mixer || !this.clips[index]) return;
    this.rigController?.beginUpdate();
    this.selectedClip = index;
    const prev = this.activeAction;
    const next = this.mixer.clipAction(this.clips[index]);
    next.setLoop(THREE.LoopRepeat, Infinity);
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
    if (prev && prev !== next) {
      next.crossFadeFrom(prev, 0.2, false);
    } else {
      next.setEffectiveWeight(1);
    }
    next.play();
    next.paused = !play;
    this.activeAction = next;
    this.playing = play;
    this.mixer.update(0);
    this.rigController?.endUpdate(0);
  }

  setPlaying(play: boolean): void {
    this.playing = play;
    if (this.activeAction) this.activeAction.paused = !play;
  }

  stopAnimation(): void {
    this.playing = false;
    this.rigController?.beginUpdate();
    if (this.activeAction) {
      this.activeAction.stop();
      this.activeAction.time = 0;
      this.activeAction.paused = true;
      this.activeAction.play();
      if (this.mixer) this.mixer.update(0);
    }
    this.rigController?.endUpdate(0);
  }

  scrubTo(t: number): void {
    if (this.activeAction) {
      this.rigController?.beginUpdate();
      this.activeAction.time = t;
      if (this.mixer) this.mixer.update(0);
      this.rigController?.endUpdate(0);
    }
  }

  setSpeed(s: number): void {
    this.speed = s;
  }

  setPoseParams(p: PoseParams): void {
    this.poseParams = { ...p };
    if (this.rigController) {
      this.rigController.setPoseParams(this.poseParams);
      this.rigController.applyImmediate();
    }
  }

  setFaceParams(f: FaceParams): void {
    this.faceParams = { ...f };
    if (this.rigController) {
      this.rigController.setFaceParams(this.faceParams);
      this.rigController.applyImmediate();
    }
  }

  getRigInfo(): RigInfo | null {
    return this.rigController?.getInfo() ?? null;
  }

  get clipDuration(): number {
    return this.clips[this.selectedClip]?.duration ?? 0;
  }

  /* ---------------------------------------------------------------------- */
  /*  Loading                                                               */
  /* ---------------------------------------------------------------------- */

  private async loadSource(
    def: ModelDef,
    sourceOverride?: string,
  ): Promise<{ object: THREE.Object3D; animations: THREE.AnimationClip[]; isGltf: boolean }> {
    const candidates = sourceOverride
      ? [sourceOverride]
      : def.fallbackSource
        ? [def.source, def.fallbackSource]
        : [def.source];
    const isGltf = !!sourceOverride || def.format === 'glb';

    let lastErr: unknown;
    for (const source of candidates) {
      try {
        if (isGltf) {
          const loader = new GLTFLoader();
          const gltf = await loader.loadAsync(source);
          return { object: gltf.scene, animations: gltf.animations ?? [], isGltf: true };
        }

        const manager = new THREE.LoadingManager();
        manager.setURLModifier((url) => (TEXTURE_URL_RE.test(url) ? BLANK_PNG : url));
        const loader = new FBXLoader(manager);
        const object = (await loader.loadAsync(source)) as THREE.Group;
        const animations = (object as THREE.Group & { animations?: THREE.AnimationClip[] }).animations ?? [];
        return { object, animations, isGltf: false };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  private async setupMeshes(def: ModelDef, object: THREE.Object3D, isGltf: boolean, texFlipY: boolean): Promise<void> {
    const tasks: Promise<void>[] = [];
    const matCache = new Map<string, Promise<EndfieldMaterial>>();
    const outlineMatsByKey = new Map<string, OutlineMaterial>();
    const outlineGroup: THREE.Mesh[] = [];

    const getOutlineMat = (mat: EndfieldMaterial) => {
      const key = `${mat.rule.preset}|${mat.diffuseTexture.uuid}`;
      let m = outlineMatsByKey.get(key);
      if (!m) {
        m = new OutlineMaterial(
          mat.diffuseTexture,
          mat.rule.preset,
          mat.preset.outlineScale,
        );
        outlineMatsByKey.set(key, m);
      }
      return m;
    };

    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;

      if (UV_DUPLICATE_RE.test(mesh.name)) {
        mesh.visible = false;
        return;
      }
      if (def.format === 'glb' && (!mesh.material || /^Icosphere$/i.test(mesh.name))) {
        mesh.visible = false;
        return;
      }

      const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (!srcMats.length || !srcMats[0]) {
        mesh.visible = false;
        return;
      }

      const rules = srcMats.map((sm) => resolveRule(def, sm?.name ?? ''));
      if (rules.every((r) => !r || r.hidden)) {
        mesh.visible = false;
        return;
      }

      tasks.push(
        (async () => {
          const built = await Promise.all(
            srcMats.map(async (sm, i) => {
              const rule = rules[i] ?? rules[rules.length - 1] ?? { match: /.*/, preset: 'cloth' as const, useSourceMap: isGltf };
              const key = `${rule.preset}|${rule.match.source}|${rule.useSourceMap ? sm.uuid : (rule.tex?.d ?? '')}`;
              let p = matCache.get(key);
              if (!p) {
                p = buildMaterial(rule, sm, texFlipY);
                matCache.set(key, p);
              }
              return p;
            }),
          );
          (mesh as THREE.Mesh & { __endfield?: EndfieldMaterial[] }).__endfield = built;
        })(),
      );
    });

    await Promise.all(tasks);

    object.traverse((o) => {
      const mesh = o as THREE.Mesh & { __endfield?: EndfieldMaterial[] };
      if (!mesh.isMesh || !mesh.__endfield) return;
      const built = mesh.__endfield;
      for (const m of built) {
        if (!this.materials.includes(m)) this.materials.push(m);
      }
      mesh.material = (Array.isArray(mesh.material) ? built : built[0]) as unknown as THREE.Material | THREE.Material[];
      mesh.frustumCulled = false;

      const isWeapon = built.every((m) => m.rule.preset === 'weapon');
      mesh.userData.isWeapon = isWeapon;
      mesh.visible = isWeapon ? this.params.showWeapons : true;
      if (isWeapon) this.weaponMeshes.push(mesh);

      if (built.some((m) => m.rule.transparent)) {
        mesh.userData.noOutline = true;
        this.transparentMeshes.push(mesh);
        return;
      }

      ensureOutlineNormals(mesh.geometry);

      const outlineMat = getOutlineMat(built[0]);
      if (!this.outlineMats.includes(outlineMat)) this.outlineMats.push(outlineMat);

      let outline: THREE.Mesh;
      const sm = mesh as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh) {
        const oc = new THREE.SkinnedMesh(sm.geometry, outlineMat);
        oc.name = `${mesh.name}__outline`;
        oc.bindMatrix.copy(sm.bindMatrix);
        oc.bindMatrixInverse.copy(sm.bindMatrixInverse);
        oc.skeleton = sm.skeleton;
        if (sm.morphTargetInfluences) {
          oc.morphTargetInfluences = sm.morphTargetInfluences;
          oc.morphTargetDictionary = sm.morphTargetDictionary;
        }
        outline = oc;
      } else {
        outline = new THREE.Mesh(mesh.geometry, outlineMat);
        outline.name = `${mesh.name}__outline`;
      }
      outline.frustumCulled = false;
      outline.renderOrder = -1;
      outline.userData.isWeapon = isWeapon;
      mesh.add(outline);
      outlineGroup.push(outline);
    });

    this.outlineMeshes = outlineGroup;
    for (const oc of this.outlineMeshes) {
      oc.visible = this.params.outlineEnabled && (this.params.showWeapons || !oc.userData.isWeapon);
    }
  }

  private computeStats(def: ModelDef, object: THREE.Object3D, clipCount: number, loadMs: number): ModelStats {
    let meshes = 0;
    let vertices = 0;
    let triangles = 0;
    const bones = new Set<string>();
    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || mesh.name.endsWith('__outline')) return;
      meshes++;
      const pos = mesh.geometry.getAttribute('position');
      vertices += pos ? pos.count : 0;
      const idx = mesh.geometry.getIndex();
      triangles += idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
      const sm = mesh as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh && sm.skeleton) for (const b of sm.skeleton.bones) bones.add(b.name);
    });
    return {
      name: def.name,
      meshes,
      vertices,
      triangles: Math.round(triangles),
      bones: bones.size,
      materials: this.materials.length,
      clips: clipCount,
      loadMs: Math.round(loadMs),
    };
  }

  /* ---------------------------------------------------------------------- */
  /*  Framing / ground                                                      */
  /* ---------------------------------------------------------------------- */

  private frameModel(group: THREE.Object3D, resetControls = false): void {
    const box = this.computeFitBox(group);
    if (!box || box.isEmpty()) return;

    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const height = Math.max(size.y, 0.001);
    const radius = Math.max(size.length() * 0.5, 0.001);

    const fitFov = THREE.MathUtils.degToRad(this.camera.fov);
    const distV = height / (2 * Math.tan(fitFov / 2));
    const distH = (Math.max(size.x, size.z) * 0.82) / (2 * Math.tan((fitFov * this.camera.aspect) / 2));
    const dist = Math.max(distV, distH) * 1.28;

    this.controls.minDistance = radius * 0.28;
    this.controls.maxDistance = radius * 10;
    this.controls.target.copy(center);

    const az = THREE.MathUtils.degToRad(16);
    const el = THREE.MathUtils.degToRad(4);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.camera.position.copy(center).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.001, dist * 0.01);
    this.camera.far = dist * 30 + radius * 10;
    this.camera.updateProjectionMatrix();
    this.controls.update();

    this.shadowCenter.copy(center);
    this.shadowRadius = Math.max(radius * 1.18, 0.01);
    const sc = this.shadowCamera;
    sc.left = -this.shadowRadius;
    sc.right = this.shadowRadius;
    sc.top = this.shadowRadius;
    sc.bottom = -this.shadowRadius;
    sc.near = this.shadowRadius * 0.1;
    sc.far = this.shadowRadius * 8;
    sc.updateProjectionMatrix();

    if (this.ground) {
      this.scene.remove(this.ground);
      (this.ground.material as THREE.Material).dispose();
      (this.ground.geometry as THREE.BufferGeometry).dispose();
      this.ground = null;
    }
    const shadowSize = Math.max(size.x, size.z) * 1.95;
    const shadowTex = makeRadialShadowTexture();
    const groundMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      toneMapped: false,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(shadowSize, shadowSize), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(center.x, box.min.y - height * 0.004, center.z);
    ground.renderOrder = -2;
    this.scene.add(ground);
    this.ground = ground;
  }

  private clearModel(): void {
    if (this.rigController) {
      this.rigController.dispose();
      this.rigController = null;
      this.callbacks.onRigInfo?.(null);
    }
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.clips = [];
    this.activeAction = null;
    if (this.root) {
      this.scene.remove(this.root);
      this.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
        }
      });
      this.root = null;
    }
    for (const m of this.materials) m.dispose();
    for (const o of this.outlineMats) o.dispose();
    this.materials = [];
    this.outlineMats = [];
    this.outlineMeshes = [];
    this.weaponMeshes = [];
    this.transparentMeshes = [];
  }

  private resize(): void {
    const parent = this.canvas.parentElement;
    const w = Math.max(1, parent?.clientWidth ?? window.innerWidth);
    const h = Math.max(1, parent?.clientHeight ?? window.innerHeight);
    const pr = this.renderer.getPixelRatio();
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uResolution.value.set(w * pr, h * pr);
    }
    for (const m of this.outlineMats) m.uniforms.uResolution.value.set(w * pr, h * pr);
  }

  private loop = (): void => {
    if (this.disposed) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);

    this.renderer.getDrawingBufferSize(_bufSize);
    for (const m of this.outlineMats) m.uniforms.uResolution.value.copy(_bufSize);

    if (this.rigController) {
      this.rigController.beginUpdate();
      if (this.mixer && this.playing) {
        this.mixer.update(dt * this.speed);
      }
      this.rigController.endUpdate(dt);
    } else if (this.mixer && this.playing) {
      this.mixer.update(dt * this.speed);
    }

    this.controls.update();
    this.renderShadowPass();

    // Derive head basis from root yaw (models face +Z in world space)
    const yaw = this.root?.rotation.y ?? 0;
    _headFwd.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    _headRight.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
    _headUp.set(0, 1, 0);

    for (const m of this.materials) {
      const u = m.uniforms;
      u.uCameraPosWorld.value.copy(this.camera.position);
      u.uLightDirWorld.value.copy(this.lightWorld);
      u.uHeadFrontWorld.value.copy(_headFwd);
      u.uHeadRightWorld.value.copy(_headRight);
      u.uHeadUpWorld.value.copy(_headUp);
    }
    for (const o of this.outlineMats) {
      o.uniforms.uLightDirWorld.value.copy(this.lightWorld);
    }

    if (this.useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.activeAction && this.mixer) {
      const dur = this.clips[this.selectedClip]?.duration ?? 0;
      const t = this.activeAction.time % (dur || 1);
      this.callbacks.onFrame?.(t, dur, this.playing);
    }
  };

  private renderShadowPass(): void {
    if (!this.root || !this.materials.length) return;
    this.root.updateMatrixWorld(true);
    const cam = this.shadowCamera;
    cam.position.copy(this.shadowCenter).addScaledVector(this.lightWorld, this.shadowRadius * 3.0);
    cam.up.copy(Math.abs(this.lightWorld.y) > 0.985 ? _upAxisZ : _upAxisY);
    cam.lookAt(this.shadowCenter);
    cam.updateMatrixWorld();
    this.shadowMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    const hidden: Array<{ o: THREE.Object3D; v: boolean }> = [];
    const hide = (o: THREE.Object3D | null | undefined) => {
      if (o && o.visible) {
        hidden.push({ o, v: o.visible });
        o.visible = false;
      }
    };
    hide(this.backdropMesh);
    for (const oc of this.outlineMeshes) hide(oc);
    for (const tm of this.transparentMeshes) hide(tm);
    hide(this.ground);

    const prevOverride = this.scene.overrideMaterial;
    const prevColor = this.renderer.getClearColor(_tmpColor);
    const prevAlpha = this.renderer.getClearAlpha();
    const prevTarget = this.renderer.getRenderTarget();

    this.scene.overrideMaterial = this.shadowMaterial;
    this.renderer.setRenderTarget(this.shadowTarget);
    this.renderer.setClearColor(0xffffff, 1);
    this.renderer.clear();
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevColor, prevAlpha);
    this.scene.overrideMaterial = prevOverride;
    for (const h of hidden) h.o.visible = h.v;

    _shadowTexel.set(1 / this.shadowSize, 1 / this.shadowSize);
    const normalBias = this.shadowRadius * 0.011;
    for (const m of this.materials) {
      const u = m.uniforms;
      u.uShadowMap.value = this.shadowTarget.texture;
      u.uShadowMatrix.value.copy(this.shadowMatrix);
      u.uShadowTexel.value.copy(_shadowTexel);
      u.uShadowNormalBias.value = normalBias;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearModel();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}

/**
 * Builds a per-position averaged normal attribute (`aOutlineNormal`) so the
 * inverted-hull outline stays watertight across duplicated UV-seam vertices.
 */
function ensureOutlineNormals(geometry: THREE.BufferGeometry): void {
  if (geometry.getAttribute('aOutlineNormal')) return;
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const nor = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!pos || !nor) return;

  const accum = new Map<string, number[]>();
  const keys: string[] = new Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key =
      Math.round(pos.getX(i) * 10000) + ',' + Math.round(pos.getY(i) * 10000) + ',' + Math.round(pos.getZ(i) * 10000);
    keys[i] = key;
    let a = accum.get(key);
    if (!a) {
      a = [0, 0, 0];
      accum.set(key, a);
    }
    a[0] += nor.getX(i);
    a[1] += nor.getY(i);
    a[2] += nor.getZ(i);
  }

  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const a = accum.get(keys[i])!;
    const len = Math.hypot(a[0], a[1], a[2]) || 1;
    out[i * 3] = a[0] / len;
    out[i * 3 + 1] = a[1] / len;
    out[i * 3 + 2] = a[2] / len;
  }
  geometry.setAttribute('aOutlineNormal', new THREE.BufferAttribute(out, 3));
}

function makeRadialShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.35, 'rgba(0,0,0,0.52)');
  g.addColorStop(0.7, 'rgba(0,0,0,0.14)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
