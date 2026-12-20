import * as THREE from 'three';
import type { MaterialRule, ModelDef, PresetParams } from './models';
import { PRESETS } from './models';

/* -------------------------------------------------------------------------- */
/*  Renderer-wide params                                                      */
/* -------------------------------------------------------------------------- */

export interface RenderParams {
  exposure: number;
  azimuth: number; // degrees
  elevation: number; // degrees
  shadowThreshold: number;
  shadowSoftness: number;
  specular: number;
  rim: number;
  normalStrength: number;
  outlineEnabled: boolean;
  outlinePx: number;
  showHairShadow: boolean;
  showWeapons: boolean;
}

export const DEFAULT_RENDER_PARAMS: RenderParams = {
  exposure: 1.0,
  azimuth: -42,
  elevation: 30,
  shadowThreshold: 0.12,
  shadowSoftness: 0.1,
  specular: 0.65,
  rim: 0.9,
  normalStrength: 1.0,
  outlineEnabled: true,
  outlinePx: 1.7,
  showHairShadow: false,
  showWeapons: false,
};

/* -------------------------------------------------------------------------- */
/*  Shader sources                                                            */
/* -------------------------------------------------------------------------- */

const ENDFIELD_VERT = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec3 vWorldPos;
varying vec3 vNormalWorld;

void main() {
  vUv = uv;

  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>

  vec3 transformedNormal = normalMatrix * objectNormal;
  vNormalView = normalize(transformedNormal);
  vNormalWorld = normalize(mat3(modelMatrix) * objectNormal);

  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>

  vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = worldPos.xyz;

  vec4 mvPosition = viewMatrix * worldPos;
  vViewPos = mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const ENDFIELD_FRAG = /* glsl */ `
#include <common>
#include <packing>

uniform sampler2D uDiffuseMap;
uniform sampler2D uNormalMap;
uniform sampler2D uMaskMap;
uniform sampler2D uMatcapMap;
uniform sampler2D uLightMap;
uniform sampler2D uShadowMap;

uniform mat4 uShadowMatrix;
uniform float uShadowBias;
uniform float uShadowNormalBias;
uniform float uShadowStrength;
uniform vec2 uShadowTexel;

uniform vec3 uLightDirView;
uniform vec3 uFillDirView;
uniform vec3 uFillColor;
uniform vec3 uUpView;
uniform vec3 uLightColor;
uniform vec3 uAmbientColor;
uniform vec3 uAmbientGround;
uniform vec3 uRimColor;
uniform vec3 uSpecColor;
uniform float uExposure;
uniform float uRimWidth;
uniform float uRimThickness;
uniform float uRimOrientation;
uniform float uNormalGlobal;
uniform float uSpecGlobal;
uniform float uRimGlobal;
uniform float uShadowThresholdGlobal;
uniform float uShadowSoftnessGlobal;

uniform float uLitVal;
uniform float uShadowVal;
uniform float uShadowSat;
uniform float uShadowSoft;
uniform float uShadowTh;
uniform float uNormalStrength;
uniform float uSpecStrength;
uniform float uSpecPower;
uniform float uRimStrength;
uniform float uAmbient;
uniform float uUnlit;
uniform float uAlphaCutoff;
uniform float uOpacity;
uniform float uUseDiffuseAlpha;
uniform float uLightMapStrength;
uniform float uWrap;
uniform float uGradMix;

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec3 vWorldPos;
varying vec3 vNormalWorld;

/* HSV helpers (value/saturation shifts from the Blender Endfield shader). */
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec3 hsvShift(vec3 c, float sat, float val) {
  vec3 hsv = rgb2hsv(c);
  hsv.y = clamp(hsv.y * sat, 0.0, 1.5);
  hsv.z = hsv.z * val;
  return hsv2rgb(hsv);
}

/* Derivative-based cotangent frame (tangent space normal mapping without tangents). */
mat3 cotangentFrame(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p);
  vec3 dp2 = dFdy(p);
  vec2 duv1 = dFdx(uv);
  vec2 duv2 = dFdy(uv);

  vec3 dp2perp = cross(dp2, N);
  vec3 dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;

  float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1.0e-12);
  return mat3(T * invmax, B * invmax, N);
}

float sampleShadow(vec3 worldPos, vec3 worldNormal) {
  vec4 sc = uShadowMatrix * vec4(worldPos + worldNormal * uShadowNormalBias, 1.0);
  sc.xyz = sc.xyz * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float depth = sc.z - uShadowBias;
  float sum = 0.0;
  for (int xi = -1; xi <= 1; xi++) {
    for (int yi = -1; yi <= 1; yi++) {
      vec2 uv = sc.xy + vec2(float(xi), float(yi)) * uShadowTexel * 1.15;
      float d = unpackRGBAToDepth(texture2D(uShadowMap, uv));
      sum += step(depth, d);
    }
  }
  return sum / 9.0;
}

void main() {
  vec4 baseTex = texture2D(uDiffuseMap, vUv);
  float texAlpha = baseTex.a;
  if (uAlphaCutoff > 0.0 && texAlpha < uAlphaCutoff) discard;

  vec3 base = baseTex.rgb;

  /* --- Normal ---------------------------------------------------------- */
  vec3 geomN = normalize(vNormalView);
  if (!gl_FrontFacing) geomN = -geomN;

  vec3 N = geomN;
#ifdef HAS_NORMAL
  vec3 mapN = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
  mapN.xy *= uNormalStrength * uNormalGlobal;
  mat3 tbn = cotangentFrame(N, vViewPos, vUv);
  N = normalize(tbn * mapN);
#endif

  vec3 V = normalize(-vViewPos);
  vec3 L = normalize(uLightDirView);
  float ndl = dot(N, L);

  /* --- Mask texture (M_R) ---------------------------------------------- */
  float mask = 0.5;
#ifdef HAS_MASK
  mask = texture2D(uMaskMap, vUv).r;
#endif

  /* --- Cast shadows (depth map from the key light) --------------------- */
  vec3 worldN = normalize(vNormalWorld);
  if (!gl_FrontFacing) worldN = -worldN;
  float shadow = sampleShadow(vWorldPos, worldN);
  shadow = mix(1.0, shadow, uShadowStrength);

  /* --- Tones from the .blend (HSV value/saturation shifts) ------------- */
  vec3 baseLit = hsvShift(base, 1.0, uLitVal);
  vec3 baseDark = hsvShift(base, uShadowSat, uShadowVal);

  float maskShade = 1.0 - smoothstep(0.3, 0.78, mask);
  vec3 litTone = mix(baseLit, baseDark, maskShade * 0.22);
  vec3 shadowTone = mix(baseDark, hsvShift(base, 1.0, uShadowVal * 1.08), 0.25);

  /* --- Soft toon band + wrapped diffuse -------------------------------- */
  float th = uShadowTh + uShadowThresholdGlobal;
  float soft = max(0.02, uShadowSoft * uShadowSoftnessGlobal);
  float ndlBias = ndl + (mask - 0.5) * 0.06;
  float grad = smoothstep(th - soft, th + soft, ndlBias);
  float ndlWrapped = clamp((ndlBias + uWrap) / (1.0 + uWrap), 0.0, 1.0);
  float lightMix = mix(grad, ndlWrapped, uGradMix);
  float lit = lightMix * shadow;

  /* --- Ambient hemisphere + key light ---------------------------------- */
  float upN = clamp(dot(N, normalize(uUpView)) * 0.5 + 0.5, 0.0, 1.0);
  vec3 ambCol = mix(uAmbientGround, uAmbientColor, upN);

  vec3 shadowCol = shadowTone * ambCol * uAmbient;
  vec3 lightCol = litTone * uLightColor;
  vec3 color = mix(shadowCol, lightCol, lit);

  // soft glow near the terminator, lifts the shadow side of the key light
  float wrapGlow = smoothstep(th - 0.85, th, ndlBias) * 0.07;
  color += litTone * uLightColor * wrapGlow * mix(0.25, 1.0, shadow);

  // fill light (opposite the key) lights the shadow side
  float fillN = clamp(dot(N, normalize(uFillDirView)) * 0.5 + 0.5, 0.0, 1.0);
  color += mix(shadowTone, baseLit, 0.4) * uFillColor * fillN * 0.35;

  /* --- Face lightmap contour ------------------------------------------- */
#ifdef HAS_LIGHTMAP
  float lm = texture2D(uLightMap, vUv).r;
  color *= mix(1.0, 0.7 + 0.45 * lm, uLightMapStrength);
#endif

  /* --- Specular -------------------------------------------------------- */
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float spSharp = pow(ndh, uSpecPower);
  float spBand = smoothstep(0.3, 0.58, spSharp);
  float spSoft = pow(ndh, max(uSpecPower * 0.2, 2.0)) * 0.35;
  float specVis = smoothstep(th - 0.3, th + 0.15, ndl) * mix(0.65, 1.0, smoothstep(0.25, 0.75, mask)) * mix(0.15, 1.0, shadow);
  float spec = (spBand * 0.9 + spSoft) * uSpecStrength * uSpecGlobal * specVis;
  color += mix(uSpecColor, baseLit, 0.25) * spec;

  /* --- Rim: matcap lookup (blend 'rim light' group) + fresnel halo ----- */
  float ca = cos(uRimOrientation);
  float sa = sin(uRimOrientation);
  mat2 rot = mat2(ca, -sa, sa, ca);
  vec2 ruv = rot * (geomN.xy * 0.49 * (0.75 + 0.45 * uRimWidth)) + 0.5;
  vec3 mcTex = texture2D(uMatcapMap, clamp(ruv, 0.001, 0.999)).rgb;
  float mc = dot(mcTex, vec3(0.299, 0.587, 0.114));
  float thickness = max(0.12, 1.0 - 0.9 * uRimThickness);
  float offset = uRimWidth * 0.3 - 0.3;
  float mval = max(mc + offset, 0.0);
  float cosNV = clamp(dot(geomN, V), 0.0, 1.0);
  float fresPow = pow(1.0 - cosNV, 2.4);
  float rimCore = pow(mval, thickness) * fresPow;
  float rimF = smoothstep(0.045, 0.26, rimCore * 1.25);
  float halo = smoothstep(0.12, 0.85, rimCore) * 0.35;

  float fresRim = pow(1.0 - cosNV, 3.2);
  float broadRim = smoothstep(0.25, 0.9, fresRim) * (0.45 + 0.55 * clamp(mc * 1.4, 0.0, 1.0));

  vec3 rimCol = uRimColor * mix(vec3(1.0), baseLit, 0.18);
  float rimMask = clamp(rimF + halo + broadRim * 0.65, 0.0, 1.6);
  color += rimCol * rimMask * uRimStrength * uRimGlobal;

  /* --- Unlit blend (eyes etc.) ----------------------------------------- */
  vec3 unlitCol = hsvShift(base, 1.03, 1.08) * uLightColor;
  color = mix(color, unlitCol, clamp(uUnlit, 0.0, 1.0));

  /* --- Exposure + output ----------------------------------------------- */
  color *= uExposure;
  float alpha = mix(1.0, texAlpha, step(0.5, uUseDiffuseAlpha)) * uOpacity;

  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const OUTLINE_VERT = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>

attribute vec3 aOutlineNormal;

uniform float uOutlinePx;
uniform vec2 uResolution;

void main() {
  #include <beginnormal_vertex>
  objectNormal = aOutlineNormal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>

  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>

  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vec4 clip = projectionMatrix * mvPosition;

  vec3 nView = normalize(normalMatrix * objectNormal);
  vec4 nClip = projectionMatrix * vec4(nView, 0.0);
  vec2 dir = nClip.xy;
  float len = length(dir);
  if (len > 1.0e-6 && uOutlinePx > 0.0) {
    dir /= len;
    clip.xy += dir * uOutlinePx * clip.w * (2.0 / uResolution.y);
  }
  gl_Position = clip;
}
`;

const OUTLINE_FRAG = /* glsl */ `
#include <common>

uniform vec3 uOutlineColor;

void main() {
  gl_FragColor = vec4(uOutlineColor, 1.0);
  #include <colorspace_fragment>
}
`;

/* -------------------------------------------------------------------------- */
/*  Texture loading                                                           */
/* -------------------------------------------------------------------------- */

const textureLoader = new THREE.TextureLoader();
const textureCache = new Map<string, Promise<THREE.Texture>>();

function makeSolidTexture(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export function loadTexture(url: string, srgb: boolean, flipY = true): Promise<THREE.Texture> {
  const key = `${srgb ? 's' : 'l'}:${flipY ? 'f' : 'n'}:${url}`;
  let p = textureCache.get(key);
  if (!p) {
    p = new Promise<THREE.Texture>((resolve, reject) => {
      textureLoader.load(
        url,
        (tex) => {
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.flipY = flipY;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.anisotropy = 8;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        () => reject(new Error(`Failed to load texture ${url}`)),
      );
    });
    textureCache.set(key, p);
  }
  return p;
}

/** Soft studio matcap used by models that don't ship an Eff_MatCap texture. */
export function createDefaultMatcap(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const r = Math.sqrt(u * u + v * v) * 2.0;
      // soft highlight slightly above center, fades to black rim
      const d = Math.sqrt((u + 0.05) * (u + 0.05) + (v - 0.16) * (v - 0.16)) * 2.0;
      let val = Math.max(0, 1.0 - d * 1.25);
      val = Math.pow(val, 1.6) * 0.95;
      if (r > 1.0) val = 0.0;
      const b = Math.max(0, Math.min(255, Math.round(val * 255)));
      const i = (y * size + x) * 4;
      data[i] = b;
      data[i + 1] = b;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.flipY = true;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/* -------------------------------------------------------------------------- */
/*  Materials                                                                 */
/* -------------------------------------------------------------------------- */

export class EndfieldMaterial extends THREE.ShaderMaterial {
  readonly rule: MaterialRule;
  readonly preset: PresetParams;

  constructor(
    rule: MaterialRule,
    textures: {
      diffuse: THREE.Texture;
      normal: THREE.Texture | null;
      mask: THREE.Texture | null;
      matcap: THREE.Texture;
      lightmap?: THREE.Texture | null;
    },
  ) {
    const preset = { ...PRESETS[rule.preset], ...(rule.overrides ?? {}) };
    const hasNormal = !!textures.normal;
    const hasMask = !!textures.mask;
    const hasLightMap = !!textures.lightmap;
    const useAlpha = rule.transparent || (rule.alphaTest ?? 0) > 0 || rule.preset === 'eye';
    // Skin/face shadows stay warm/neutral; cloth, hair & weapons get a cool sky fill.
    const warmSkin = rule.preset === 'face' || rule.preset === 'eye' || rule.preset === 'skin';

    super({
      name: `Endfield::${rule.preset}`,
      vertexShader: ENDFIELD_VERT,
      fragmentShader: ENDFIELD_FRAG,
      defines: {
        ...(hasNormal ? { HAS_NORMAL: '' } : {}),
        ...(hasMask ? { HAS_MASK: '' } : {}),
        ...(hasLightMap ? { HAS_LIGHTMAP: '' } : {}),
      },
      uniforms: {
        uDiffuseMap: { value: textures.diffuse },
        uNormalMap: { value: textures.normal ?? makeSolidTexture(128, 128, 255) },
        uMaskMap: { value: textures.mask ?? makeSolidTexture(128, 128, 128) },
        uMatcapMap: { value: textures.matcap },
        uLightMap: { value: textures.lightmap ?? makeSolidTexture(255, 255, 255) },
        uShadowMap: { value: makeSolidTexture(255, 255, 255, 255) },

        uShadowMatrix: { value: new THREE.Matrix4() },
        uShadowBias: { value: 0.0012 },
        uShadowNormalBias: { value: 0.012 },
        uShadowStrength: { value: 1.0 },
        uShadowTexel: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },

        uLightDirView: { value: new THREE.Vector3(0.4, 0.6, 0.7).normalize() },
        uFillDirView: { value: new THREE.Vector3(0.6, 0.15, 0.55).normalize() },
        uFillColor: { value: new THREE.Color(0.36, 0.43, 0.62) },
        uUpView: { value: new THREE.Vector3(0, 1, 0) },
        uLightColor: { value: new THREE.Color(1.0, 0.985, 0.96) },
        uAmbientColor: { value: warmSkin ? new THREE.Color(1.0, 0.95, 0.95) : new THREE.Color(0.64, 0.74, 0.98) },
        uAmbientGround: { value: warmSkin ? new THREE.Color(0.86, 0.75, 0.8) : new THREE.Color(0.34, 0.33, 0.44) },
        uRimColor: { value: new THREE.Color(0.64, 0.82, 1.0) },
        uSpecColor: { value: new THREE.Color(1.0, 0.98, 0.94) },
        uExposure: { value: 1.0 },
        uRimWidth: { value: 1.1 },
        uRimThickness: { value: 0.28 },
        uRimOrientation: { value: 0.0 },
        uNormalGlobal: { value: 1.0 },
        uSpecGlobal: { value: 0.55 },
        uRimGlobal: { value: 0.8 },

        // global control values injected each frame
        uShadowThresholdGlobal: { value: 0.0 },
        uShadowSoftnessGlobal: { value: 0.12 },

        // preset params
        uLitVal: { value: preset.litVal },
        uShadowVal: { value: preset.shadowVal },
        uShadowSat: { value: preset.shadowSat },
        uShadowSoft: { value: preset.shadowSoft },
        uShadowTh: { value: preset.shadowTh },
        uNormalStrength: { value: preset.normalStrength },
        uSpecStrength: { value: preset.specStrength },
        uSpecPower: { value: preset.specPower },
        uRimStrength: { value: preset.rimStrength },
        uAmbient: { value: preset.ambient },
        uUnlit: { value: preset.unlit },
        uAlphaCutoff: { value: rule.alphaTest ?? 0 },
        uOpacity: { value: preset.opacity },
        uUseDiffuseAlpha: { value: useAlpha ? 1 : 0 },
        uLightMapStrength: { value: preset.lightMapStrength ?? 0.0 },
        uWrap: { value: preset.wrap ?? 0.25 },
        uGradMix: { value: preset.gradMix ?? 0.3 },
      },
      side: rule.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      transparent: !!rule.transparent,
      depthWrite: !rule.transparent,
      alphaToCoverage: false,
    });

    this.rule = rule;
    this.preset = preset;
    if (rule.transparent) {
      this.blending = THREE.NormalBlending;
    }
    this.toneMapped = true;
  }

  applyParams(p: RenderParams): void {
    const u = this.uniforms;
    u.uExposure.value = p.exposure;
    u.uShadowThresholdGlobal.value = p.shadowThreshold;
    u.uShadowSoftnessGlobal.value = p.shadowSoftness;
    u.uSpecGlobal.value = p.specular;
    u.uRimGlobal.value = p.rim;
    u.uNormalGlobal.value = p.normalStrength;
  }
}

export class OutlineMaterial extends THREE.ShaderMaterial {
  constructor() {
    super({
      name: 'Endfield::Outline',
      vertexShader: OUTLINE_VERT,
      fragmentShader: OUTLINE_FRAG,
      uniforms: {
        uOutlinePx: { value: 2.0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uOutlineColor: { value: new THREE.Color(0.055, 0.045, 0.055) },
      },
      side: THREE.BackSide,
      depthWrite: true,
    });
    this.toneMapped = false;
  }
}

export interface LoadedMaterial {
  material: EndfieldMaterial;
  rule: MaterialRule;
}

const defaultMatcap = createDefaultMatcap();

/**
 * Resolves a rule's texture set into an EndfieldMaterial.
 * `sourceMat` is the original FBX/GLB material (used for GLB-embedded maps).
 */
export async function buildMaterial(
  rule: MaterialRule,
  sourceMat: THREE.Material | undefined,
  flipY = true,
): Promise<EndfieldMaterial> {
  if (rule.useSourceMap) {
    const src = sourceMat as (THREE.Material & { map?: THREE.Texture | null }) | undefined;
    const map = src?.map ?? null;
    const diffuse = map ?? makeSolidTexture(200, 200, 200);
    return new EndfieldMaterial(rule, {
      diffuse,
      normal: null,
      mask: null,
      matcap: defaultMatcap,
    });
  }

  const t = rule.tex ?? {};
  const [diffuse, normal, mask, matcap, lightmap] = await Promise.all([
    t.d
      ? loadTexture(t.d, true, flipY).catch((e) => {
          console.warn(e.message);
          return makeSolidTexture(210, 210, 210);
        })
      : Promise.resolve(makeSolidTexture(210, 210, 210)),
    t.n
      ? loadTexture(t.n, false, flipY).catch((e) => {
          console.warn(e.message);
          return null;
        })
      : Promise.resolve(null),
    t.mR
      ? loadTexture(t.mR, false, flipY).catch((e) => {
          console.warn(e.message);
          return null;
        })
      : Promise.resolve(null),
    t.matcap ? loadTexture(t.matcap, false, flipY).catch(() => defaultMatcap) : Promise.resolve(defaultMatcap),
    t.lightmap
      ? loadTexture(t.lightmap, false, flipY).catch(() => null)
      : Promise.resolve(null),
  ]);

  return new EndfieldMaterial(rule, { diffuse, normal, mask, matcap, lightmap });
}

export function resolveRule(def: ModelDef, matName: string): MaterialRule | undefined {
  return def.rules.find((r) => r.match.test(matName));
}
