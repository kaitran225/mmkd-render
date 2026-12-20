import * as THREE from 'three';
import type { MaterialRule, ModelDef, Preset, PresetParams } from './models';
import { PRESETS } from './models';

/* -------------------------------------------------------------------------- */
/*  Arknights: Endfield MME Shader (ported from chris0214/Arknights-Endfield- */
/*  MME-Shader, MIT license) — WebGL2 / Three.js port                         */
/* -------------------------------------------------------------------------- */

export type BackdropId = 'studio' | 'concrete' | 'dusk' | 'bright';
export type LookPresetId = 'endfield' | 'gt' | 'crisp' | 'dusk' | 'noir';
export type TonemapMode = 'agx' | 'gt' | 'neutral' | 'aces' | 'log2';

export interface RenderParams {
  // Post-processing (endfield_post.fxsub)
  tonemap: TonemapMode;
  exposureEv: number; // EV stops (-2 .. +2)
  contrast: number; // log-pivot contrast around 0.18
  saturation: number; // linear luminance saturation
  whiteBalance: number; // -1 cool .. +1 warm
  bloom: number; // EF_POST_BLOOM_INTENSITY
  bloomThreshold: number; // EF_POST_BLOOM_THRESHOLD
  sharpen: number; // EF_POST_SHARPEN_STRENGTH

  // Lighting rig
  azimuth: number; // degrees
  elevation: number; // degrees

  // Endfield diffuse / RD / shadow controls
  shadowStrength: number; // EF_*_RD_DARK_STRENGTH (0 = black shadow, 1 = flat)
  shadowSoftness: number; // RD ramp transition width
  shadowColor: string; // chroma tint for shadow branch
  lutStrength: number; // EF_*_LUT_STRENGTH (shadow saturation/hue shift)
  aoDarkStrength: number; // EF_CLOTH_AO_DARK_STRENGTH
  recvShadowAmount: number; // ZMD shadow receiver strength

  // Endfield specular / hair / skin / rim controls
  specular: number; // EF_CLOTH_SPECULAR_STRENGTH (primary direct GGX)
  broadSpec: number; // EF_CLOTH_BROAD_SPECULAR_STRENGTH (broad + aniso cloth)
  hairAniso: number; // EF_HAIR_HIGHLIGHT_INTENSITY (world-space aniso GGX + KK)
  sss: number; // EF_SKIN_SSS_STRENGTH / EF_FACE_SSS_AREA
  rim: number; // EF_*_RIM_STRENGTH (Fresnel + NoLxz rim)
  rimArea: number; // EF_*_RIM_AREA
  normalStrength: number; // EF_CLOTH_NORMAL_STRENGTH
  envStrength: number; // EF_CLOTH_ENV_STRENGTH

  // Outline (endfield_outline.hlsl)
  outlineEnabled: boolean;
  outlinePx: number; // baked pixel width
  outlineColor: string; // manual tint override
  outlineLightFloor: number; // EF_*_OUTLINE_LIGHT_FLOOR

  // Scene toggles
  showHairShadow: boolean;
  showWeapons: boolean;
  backdrop: BackdropId;
}

export const DEFAULT_RENDER_PARAMS: RenderParams = {
  tonemap: 'agx',
  exposureEv: 0.05,
  contrast: 1.08,
  saturation: 1.12,
  whiteBalance: 0.02,
  bloom: 0.06,
  bloomThreshold: 1.35,
  sharpen: 0.28,

  azimuth: -34,
  elevation: 28,

  shadowStrength: 0.62,
  shadowSoftness: 0.14,
  shadowColor: '#8f7d99',
  lutStrength: 0.52,
  aoDarkStrength: 0.65,
  recvShadowAmount: 0.78,

  specular: 0.65,
  broadSpec: 0.55,
  hairAniso: 0.85,
  sss: 0.68,
  rim: 0.42,
  rimArea: 0.42,
  normalStrength: 1.0,
  envStrength: 0.58,

  outlineEnabled: true,
  outlinePx: 1.25,
  outlineColor: '#1f161b',
  outlineLightFloor: 0.68,

  showHairShadow: false,
  showWeapons: false,
  backdrop: 'studio',
};

export const LOOK_PRESETS: Record<LookPresetId, Partial<RenderParams>> = {
  endfield: {
    tonemap: 'agx',
    exposureEv: 0.05,
    contrast: 1.08,
    saturation: 1.12,
    whiteBalance: 0.02,
    bloom: 0.06,
    bloomThreshold: 1.35,
    sharpen: 0.28,
    azimuth: -34,
    elevation: 28,
    shadowStrength: 0.62,
    shadowSoftness: 0.14,
    shadowColor: '#8f7d99',
    lutStrength: 0.52,
    aoDarkStrength: 0.65,
    recvShadowAmount: 0.78,
    specular: 0.65,
    broadSpec: 0.55,
    hairAniso: 0.85,
    sss: 0.68,
    rim: 0.42,
    rimArea: 0.42,
    normalStrength: 1.0,
    envStrength: 0.58,
    outlinePx: 1.25,
    outlineColor: '#1f161b',
    outlineLightFloor: 0.68,
    backdrop: 'studio',
  },
  gt: {
    tonemap: 'gt',
    exposureEv: 0.0,
    contrast: 1.04,
    saturation: 1.10,
    whiteBalance: 0.06,
    bloom: 0.07,
    bloomThreshold: 1.25,
    sharpen: 0.26,
    azimuth: -28,
    elevation: 32,
    shadowStrength: 0.66,
    shadowSoftness: 0.18,
    shadowColor: '#9b8294',
    lutStrength: 0.48,
    aoDarkStrength: 0.58,
    recvShadowAmount: 0.72,
    specular: 0.72,
    broadSpec: 0.65,
    hairAniso: 0.95,
    sss: 0.78,
    rim: 0.50,
    rimArea: 0.46,
    normalStrength: 1.05,
    envStrength: 0.65,
    outlinePx: 1.15,
    outlineColor: '#24181b',
    outlineLightFloor: 0.70,
    backdrop: 'concrete',
  },
  crisp: {
    tonemap: 'neutral',
    exposureEv: 0.08,
    contrast: 1.12,
    saturation: 1.08,
    whiteBalance: 0.0,
    bloom: 0.03,
    bloomThreshold: 1.5,
    sharpen: 0.36,
    azimuth: -40,
    elevation: 26,
    shadowStrength: 0.56,
    shadowSoftness: 0.06,
    shadowColor: '#85789c',
    lutStrength: 0.60,
    aoDarkStrength: 0.72,
    recvShadowAmount: 0.85,
    specular: 0.58,
    broadSpec: 0.42,
    hairAniso: 0.78,
    sss: 0.52,
    rim: 0.36,
    rimArea: 0.38,
    normalStrength: 1.0,
    envStrength: 0.45,
    outlinePx: 1.45,
    outlineColor: '#1a1216',
    outlineLightFloor: 0.62,
    backdrop: 'bright',
  },
  dusk: {
    tonemap: 'agx',
    exposureEv: 0.12,
    contrast: 1.14,
    saturation: 1.18,
    whiteBalance: 0.22,
    bloom: 0.09,
    bloomThreshold: 1.15,
    sharpen: 0.24,
    azimuth: -54,
    elevation: 20,
    shadowStrength: 0.50,
    shadowSoftness: 0.12,
    shadowColor: '#765e94',
    lutStrength: 0.65,
    aoDarkStrength: 0.70,
    recvShadowAmount: 0.86,
    specular: 0.85,
    broadSpec: 0.62,
    hairAniso: 1.05,
    sss: 0.88,
    rim: 0.68,
    rimArea: 0.50,
    normalStrength: 1.1,
    envStrength: 0.72,
    outlinePx: 1.35,
    outlineColor: '#1d1226',
    outlineLightFloor: 0.56,
    backdrop: 'dusk',
  },
  noir: {
    tonemap: 'aces',
    exposureEv: -0.04,
    contrast: 1.22,
    saturation: 0.96,
    whiteBalance: -0.10,
    bloom: 0.07,
    bloomThreshold: 1.2,
    sharpen: 0.34,
    azimuth: 62,
    elevation: 18,
    shadowStrength: 0.40,
    shadowSoftness: 0.08,
    shadowColor: '#565c78',
    lutStrength: 0.72,
    aoDarkStrength: 0.78,
    recvShadowAmount: 0.92,
    specular: 0.95,
    broadSpec: 0.58,
    hairAniso: 0.92,
    sss: 0.42,
    rim: 0.82,
    rimArea: 0.48,
    normalStrength: 1.15,
    envStrength: 0.78,
    outlinePx: 1.5,
    outlineColor: '#0e0f17',
    outlineLightFloor: 0.48,
    backdrop: 'studio',
  },
};

export interface BackdropPalette {
  top: string;
  mid: string;
  bottom: string;
  glow: string;
  ambientSky: [number, number, number];
  ambientGround: [number, number, number];
  keyColor: [number, number, number];
  rimColor: [number, number, number];
  vigStrength: number;
}

export const BACKDROPS: Record<BackdropId, BackdropPalette> = {
  studio: {
    top: '#0d1118',
    mid: '#19202e',
    bottom: '#080a0f',
    glow: '#32415c',
    ambientSky: [0.76, 0.82, 0.96],
    ambientGround: [0.34, 0.32, 0.42],
    keyColor: [1.0, 0.98, 0.95],
    rimColor: [0.80, 0.89, 1.0],
    vigStrength: 0.34,
  },
  concrete: {
    top: '#1d222b',
    mid: '#343b46',
    bottom: '#23262c',
    glow: '#626a78',
    ambientSky: [0.82, 0.85, 0.92],
    ambientGround: [0.38, 0.36, 0.40],
    keyColor: [1.0, 0.97, 0.93],
    rimColor: [0.92, 0.95, 1.0],
    vigStrength: 0.30,
  },
  dusk: {
    top: '#161428',
    mid: '#332744',
    bottom: '#120f1a',
    glow: '#8f5550',
    ambientSky: [0.80, 0.68, 0.94],
    ambientGround: [0.40, 0.28, 0.38],
    keyColor: [1.0, 0.89, 0.78],
    rimColor: [1.0, 0.76, 0.86],
    vigStrength: 0.36,
  },
  bright: {
    top: '#64768f',
    mid: '#9aa7b8',
    bottom: '#6f757e',
    glow: '#cfd7e2',
    ambientSky: [0.94, 0.95, 0.99],
    ambientGround: [0.54, 0.54, 0.58],
    keyColor: [1.0, 0.99, 0.97],
    rimColor: [0.96, 0.98, 1.0],
    vigStrength: 0.16,
  },
};

const DOMAIN_INDEX: Record<Preset, number> = {
  cloth: 0,
  face: 1,
  skin: 2,
  hair: 3,
  eye: 4,
  weapon: 5,
};

// Domain-calibrated outline defaults from endfield_cloth/face/skin/shader.hlsl
const DOMAIN_OUTLINE_COLOR: Record<Preset, [number, number, number]> = {
  cloth: [0.065, 0.06, 0.075],
  face: [0.12, 0.075, 0.07],
  skin: [0.08, 0.045, 0.04],
  hair: [0.09, 0.05, 0.05],
  eye: [0.06, 0.03, 0.04],
  weapon: [0.05, 0.055, 0.07],
};

const DOMAIN_OUTLINE_WIDTH: Record<Preset, number> = {
  cloth: 1.0,
  face: 0.65,
  skin: 0.78,
  hair: 0.92,
  eye: 0.45,
  weapon: 1.0,
};

export function tonemapModeToIndex(mode: TonemapMode): number {
  switch (mode) {
    case 'agx':
      return 0;
    case 'gt':
      return 1;
    case 'neutral':
      return 2;
    case 'aces':
      return 3;
    case 'log2':
      return 4;
  }
}

/* -------------------------------------------------------------------------- */
/*  Shared Endfield MME GLSL math (exact port of internal/*.hlsl)             */
/* -------------------------------------------------------------------------- */

const ENDFIELD_COMMON_GLSL = /* glsl */ `
float efLuminance(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 efSrgbToLinear(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c / 12.92;
  vec3 hi = pow(max((c + 0.055) / 1.055, vec3(1.0e-6)), vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}

vec3 efLinearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(1.0e-6)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

vec3 efNormalizeOr(vec3 v, vec3 fallback) {
  float lenSq = dot(v, v);
  return lenSq > 1.0e-8 ? v * inversesqrt(lenSq) : fallback;
}

// Port of endfield_lighting.hlsl::EfApplyRampColor
vec3 efApplyRampColor(vec3 diffuse, vec3 rampRgb) {
  float rampMax = max(max(rampRgb.r, rampRgb.g), rampRgb.b);
  float rampMin = min(min(rampRgb.r, rampRgb.g), rampRgb.b);
  float rampSat = clamp(rampMax - rampMin, 0.0, 1.0);
  vec3 rampEff = rampRgb * rampSat + (1.0 - rampSat);
  vec3 diffRamp = diffuse * rampEff;
  float brdfStr = efLuminance(diffuse);
  float brdfRStr = efLuminance(diffRamp);
  float rampCtrl = clamp(brdfStr / max(0.01, brdfRStr), 0.0, 1.5);
  return diffRamp * rampCtrl;
}

// Analytic equivalent of Endfield's T_actor_common_*_lut_D shadow color LUT:
// deepens value slightly while shifting shadow chroma richer (cool for cloth, warm for skin)
vec3 efShadowLutSrgb(vec3 albedoSrgb, float domain, vec3 shadowTintSrgb) {
  float lum = efLuminance(albedoSrgb);
  vec3 chroma = albedoSrgb - vec3(lum);
  // Warm/rich shadow shift for face (1), skin (2), hair (3); crisp cool shift for cloth (0)/weapon (5)
  float isWarm = (domain > 0.5 && domain < 3.5) ? 1.0 : 0.0;
  float satBoost = mix(1.18, 1.24, isWarm);
  float valScale = mix(0.76, 0.84, isWarm);
  vec3 rich = clamp(vec3(lum) + chroma * satBoost, 0.0, 1.0) * valScale;
  vec3 tinted = rich * mix(vec3(1.0), shadowTintSrgb, mix(0.55, 0.42, isWarm));
  // Subtle hue push: peach-rose in skin shadow, slate-violet in cloth shadow
  vec3 warmBias = vec3(1.04, 0.91, 0.93);
  vec3 coolBias = vec3(0.93, 0.93, 1.04);
  tinted *= mix(coolBias, warmBias, isWarm);
  // Preserve luminance balance on near-white sweaters so folds stay clean, never muddy brown
  return clamp(tinted, 0.0, 1.0);
}

// Port of endfield_specular.hlsl::EfFresnelRimContrast
float efRimApplyContrast(float mask, float contrast) {
  return pow(clamp(mask, 0.0, 1.0), max(contrast, 1.0e-4));
}

vec3 efFresnelRimContrast(
  float noV,
  vec3 diffLight,
  float ao,
  float rimArea,
  vec3 rimColor,
  float rimStrength,
  float rimDiffuseEffect,
  float rimContrast
) {
  float rStart = rimArea * -0.6 + 0.8;
  float rEnd = rimArea * -0.4 + 0.9;
  float rt = clamp(((1.0 - noV) - rStart) / max(rEnd - rStart, 1.0e-5), 0.0, 1.0);
  float rArea = rt * rt * (3.0 - 2.0 * rt);
  rArea = efRimApplyContrast(rArea, rimContrast);
  vec3 rLight = rArea * rimColor * rimStrength;
  vec3 rEff = rLight * (ao * 0.5 + 0.5);
  vec3 rBRDF = mix(vec3(0.25), diffLight, rimDiffuseEffect);
  return rBRDF * rEff;
}

// Port of endfield_specular.hlsl::EfNoLxzRim
vec3 efNoLxzRim(
  vec3 N,
  vec3 lightDirXZ,
  float noV,
  vec3 lightColor,
  vec3 diffLight,
  float ao,
  float noLxzStrength
) {
  float noLxz = dot(N, lightDirXZ);
  float noLxzRef = clamp(0.5 - (0.5 * noLxz - 1.0) * noLxz, 0.0, 1.0);
  float t = clamp(5.0 * (0.4 - noV), 0.0, 1.0);
  float noVMask = t * t * (3.0 - 2.0 * t);
  return lightColor * noLxzRef * noVMask * (ao * 0.5 + 0.5) * max(vec3(0.15), diffLight) * noLxzStrength;
}

// Port of endfield_cloth.hlsl::EfClothSmithJointGgxVisibility
float efSmithJointGgxVis(float noV, float noL, float roughness) {
  noV = max(clamp(noV, 0.0, 1.0), 1.0e-4);
  noL = max(clamp(noL, 0.0, 1.0), 1.0e-4);
  float alpha = max(roughness * roughness, 0.0078125);
  float alpha2 = alpha * alpha;
  float lambdaV = noL * sqrt(max(noV * noV * (1.0 - alpha2) + alpha2, 1.0e-6));
  float lambdaL = noV * sqrt(max(noL * noL * (1.0 - alpha2) + alpha2, 1.0e-6));
  return 0.5 / max(lambdaV + lambdaL, 1.0e-5);
}

// Port of endfield_cloth.hlsl::EfClothPrimaryDirectGgx
vec3 efClothPrimaryDirectGgx(
  vec3 normalWS,
  vec3 halfDirWS,
  vec3 viewDirWS,
  vec3 lightDirWS,
  float roughness,
  vec3 f0,
  float specMax
) {
  float noH = clamp(dot(normalWS, halfDirWS), 0.0, 1.0);
  float noV = clamp(dot(normalWS, viewDirWS), 0.0, 1.0);
  float noL = clamp(dot(normalWS, lightDirWS), 0.0, 1.0);
  float roughness2 = max(roughness * roughness, 0.0078125);
  float a2 = roughness2 * roughness2;
  float denom = noH * noH * (a2 - 1.0) + 1.0;
  float dist = a2 / max(denom * denom, 1.0e-5);
  float vis = efSmithJointGgxVis(noV, noL, roughness);
  float dv = min(dist * vis, max(specMax, 0.0));
  float lDotH = clamp(dot(lightDirWS, halfDirWS), 0.0, 1.0);
  float fresnelF = pow(1.0 - lDotH, 5.0);
  vec3 F = f0 + (1.0 - f0) * fresnelF;
  return dv * F;
}

// Port of endfield_cloth.hlsl::EfClothDirectGgx (broad stylized lobe)
vec3 efClothBroadGgx(
  vec3 normalWS,
  vec3 halfDirWS,
  vec3 viewDirWS,
  float roughness,
  vec3 f0,
  float specMax
) {
  float noH = clamp(dot(normalWS, halfDirWS), 0.0, 1.0);
  float noV = clamp(dot(normalWS, viewDirWS), 0.0, 1.0);
  float roughness2 = max(roughness * roughness, 0.0078125);
  float a2 = roughness2 * roughness2;
  float denom = noH * noH * (a2 - 1.0) + 1.0;
  float dist = a2 / max(denom * denom, 1.0e-5);
  float vis = 0.5 / max(noV * 2.0 + roughness2, 1.0e-5);
  float dv = min(dist * vis, max(specMax, 0.0));
  float fresnelF = pow(1.0 - noV, 5.0);
  vec3 F = f0 + (1.0 - f0) * fresnelF;
  return dv * F;
}

// Port of endfield_cloth.hlsl::EfClothDAnisotropicGgx & EfClothVAnisotropicGgx
float efDAnisoGgx(float tDotH, float bDotH, float nDotH, float roughT, float roughB) {
  const float invPi = 0.31830988618;
  float a2 = roughT * roughB;
  vec3 v = vec3(roughB * tDotH, roughT * bDotH, a2 * nDotH);
  float s = dot(v, v);
  float k = a2 / max(s, 1.0e-6);
  return invPi * a2 * k * k;
}

float efVAnisoGgx(
  float tDotV, float bDotV, float nDotV,
  float tDotL, float bDotL, float nDotL,
  float roughT, float roughB
) {
  float lambdaV = nDotL * length(vec3(roughT * tDotV, roughB * bDotV, nDotV));
  float lambdaL = nDotV * length(vec3(roughT * tDotL, roughB * bDotL, nDotL));
  return 0.5 / max(lambdaV + lambdaL, 1.0e-5);
}

// Port of endfield_hair_ggx.hlsl::EfHairAnisoGGX (camera-stable world-space band)
vec3 efHairAnisoGgx(
  vec3 N,
  vec3 viewDirWS,
  vec3 lightDirWS,
  vec3 f0,
  float reflec,
  float smoothness,
  float anisoAmount,
  vec3 upAxisWS,
  float ggxClamp
) {
  vec3 up = efNormalizeOr(upAxisWS, vec3(0.0, 1.0, 0.0));
  vec3 T = up - N * dot(N, up);
  float tl = dot(T, T);
  T = tl > 1.0e-5 ? T * inversesqrt(tl) : efNormalizeOr(cross(N, vec3(0.0, 0.0, 1.0)), vec3(1.0, 0.0, 0.0));
  vec3 B = efNormalizeOr(cross(N, T), vec3(0.0, 0.0, 1.0));
  vec3 H = viewDirWS + lightDirWS;
  float hl = dot(H, H);
  if (hl < 1.0e-8) return vec3(0.0);
  H *= inversesqrt(hl);

  float tDotH = dot(T, H);
  float bDotH = dot(B, H);
  float nDotH = dot(N, H);
  float nDotL = clamp(dot(N, lightDirWS), 0.0, 1.0);
  float nDotV = clamp(dot(N, viewDirWS), 0.0, 1.0) + 1.0e-4;
  float tDotV = dot(T, viewDirWS);
  float bDotV = dot(B, viewDirWS);
  float tDotL = dot(T, lightDirWS);
  float bDotL = dot(B, lightDirWS);

  float rough = max(1.0 - smoothness, 0.06);
  float roughT = max(rough * (1.0 - anisoAmount), 0.015);
  float roughB = max(rough, 0.08);
  float D = efDAnisoGgx(tDotH, bDotH, nDotH, roughT, roughB);
  float V = efVAnisoGgx(tDotV, bDotV, nDotV, tDotL, bDotL, nDotL, roughT, roughB);
  float spec = min(D * V, ggxClamp) * nDotL;
  return f0 * spec * max(reflec, 0.02);
}

// Inline studio environment LD approximation (neutral, clean softbox bands)
vec3 efEvalEnvironment(vec3 R, float roughness, vec3 upWS, vec3 lightWS, vec3 skyCol, vec3 gndCol, vec3 keyCol, vec3 rimCol) {
  float up = clamp(dot(R, upWS) * 0.5 + 0.5, 0.0, 1.0);
  vec3 env = mix(gndCol * 0.55, skyCol * 0.72, smoothstep(0.18, 0.88, up));
  float soft1 = pow(max(dot(R, efNormalizeOr(lightWS + upWS * 0.5, upWS)), 0.0), mix(34.0, 2.5, roughness));
  env += keyCol * soft1 * mix(1.15, 0.25, roughness);
  vec3 sideDir = efNormalizeOr(cross(upWS, lightWS) * 0.85 + upWS * 0.25, vec3(1.0, 0.0, 0.0));
  float soft2 = pow(max(dot(R, sideDir), 0.0), mix(20.0, 2.0, roughness));
  env += rimCol * soft2 * mix(0.68, 0.16, roughness);
  return env;
}

// Analytic split-sum DFG approximation (Karis)
vec3 efEnvBrdf(float roughness, float noV, vec3 f0) {
  vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * noV)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}

// Inline Endfield post tonemappers for software WebGL fallback
vec3 efPostAgxSigmoid(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 efInlineTonemap(vec3 color, float mode, float exposureEv, float contrast, float saturation) {
  color = max(color, vec3(0.0)) * exp2(exposureEv);
  float logPivot = log2(0.18);
  vec3 logCol = log2(max(color, vec3(1.0e-5)));
  color = exp2((logCol - logPivot) * contrast + logPivot);
  float lum = efLuminance(color);
  color = max(mix(vec3(lum), color, saturation), vec3(0.0));

  if (mode < 0.5) {
    // AgX (matches endfield_post.fxsub::EfPostAgxTonemap; column-major GLSL matrices)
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
    vec3 enc = inset * color;
    enc = (log2(max(enc, vec3(1.0e-10))) + 12.47393) / 16.5;
    enc = efPostAgxSigmoid(clamp(enc, 0.0, 1.0));
    float l2 = efLuminance(enc);
    enc = mix(vec3(l2), enc, 1.12);
    enc = pow(max(enc, vec3(1.0e-5)), vec3(1.08));
    // AgX sigmoid outputs gamma-2.2 encoded display values -> decode to linear before sRGB encode
    return pow(clamp(outset * enc, 0.0, 1.0), vec3(2.2));
  } else if (mode < 1.5) {
    // GT (Gran Turismo)
    const float P = 1.0;
    const float a = 1.05;
    const float m = 0.22;
    const float l = 0.4;
    const float c = 1.33;
    float l0 = ((P - m) * l) / a;
    float S0 = m + l0;
    float S1 = m + a * l0;
    float C2 = (a * P) / (P - S1);
    float CP = -C2 / P;
    vec3 w0 = 1.0 - smoothstep(0.0, m, color);
    vec3 w2 = step(m + l0, color);
    vec3 w1 = 1.0 - w0 - w2;
    vec3 T = m * pow(max(color / m, vec3(0.0)), vec3(c));
    vec3 S = P - (P - S1) * exp(CP * (color - S0));
    vec3 L = m + a * (color - m);
    return clamp(T * w0 + L * w1 + S * w2, 0.0, 1.0);
  } else if (mode < 2.5) {
    // Neutral (Khronos PBR Neutral)
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color = max(color - offset, vec3(0.0));
    float peak = max(color.r, max(color.g, color.b));
    const float startC = 0.76;
    if (peak < startC) return clamp(color, 0.0, 1.0);
    float d = 1.0 - startC;
    float newPeak = 1.0 - d * d / max(peak + d - startC, 1.0e-5);
    color *= newPeak / max(peak, 1.0e-5);
    float g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
    return clamp(mix(color, vec3(newPeak), g), 0.0, 1.0);
  } else if (mode < 3.5) {
    // ACES
    vec3 num = color * (2.51 * color + 0.03);
    vec3 den = color * (2.43 * color + 0.59) + 0.14;
    return clamp(num / max(den, vec3(1.0e-5)), 0.0, 1.0);
  } else {
    // Log2
    float peak = max(color.r, max(color.g, color.b));
    float mapped = log2(1.0 + 3.0 * peak) / log2(4.0);
    return clamp(color * (mapped / max(peak, 1.0e-5)), 0.0, 1.0);
  }
}
`;

/* -------------------------------------------------------------------------- */
/*  Main Vertex & Fragment Shader (Endfield MME unified per-domain core)      */
/* -------------------------------------------------------------------------- */

const ENDFIELD_VERT = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>

varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;
varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  vUv = uv;

  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>

  vNormalWorld = normalize(mat3(modelMatrix) * objectNormal);
  vNormalView = normalize(normalMatrix * objectNormal);

  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>

  vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = worldPos.xyz;

  vec4 mvPos = viewMatrix * worldPos;
  vViewPos = mvPos.xyz;
  gl_Position = projectionMatrix * mvPos;
}
`;

const ENDFIELD_FRAG = /* glsl */ `
#include <common>
#include <packing>
${ENDFIELD_COMMON_GLSL}

uniform sampler2D uDiffuseMap;
uniform sampler2D uNormalMap;
uniform sampler2D uMaskRMap;
uniform sampler2D uMaskGMap;
uniform sampler2D uMaskBMap;
uniform sampler2D uAttrGMap;
uniform sampler2D uAttrBMap;
uniform sampler2D uMatcapMap;
uniform sampler2D uLightMap;
uniform sampler2D uShadowMap;

uniform mat4 uShadowMatrix;
uniform float uShadowBias;
uniform float uShadowNormalBias;
uniform vec2 uShadowTexel;

// Scene & camera uniforms
uniform vec3 uCameraPosWorld;
uniform vec3 uLightDirWorld;
uniform vec3 uLightColor;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uRimColor;
uniform vec3 uHeadFrontWorld;
uniform vec3 uHeadRightWorld;
uniform vec3 uHeadUpWorld;

// Domain: 0=cloth, 1=face, 2=skin, 3=hair, 4=eye, 5=weapon
uniform float uDomain;

// Global Endfield MME parameters
uniform float uShadowStrength;
uniform float uShadowSoftness;
uniform vec3 uShadowColor;
uniform float uLutStrength;
uniform float uAoDarkStrength;
uniform float uRecvShadowAmount;
uniform float uSpecGlobal;
uniform float uBroadSpecGlobal;
uniform float uHairAnisoGlobal;
uniform float uSssGlobal;
uniform float uRimGlobal;
uniform float uRimArea;
uniform float uNormalGlobal;
uniform float uEnvGlobal;

// Inline post fallback (software WebGL)
uniform float uToneInline;
uniform float uTonemapMode;
uniform float uExposureEv;
uniform float uContrast;
uniform float uSaturation;

// Per-material overrides
uniform float uNormalStrength;
uniform float uAlphaCutoff;
uniform float uOpacity;
uniform float uUseDiffuseAlpha;
uniform float uUnlit;
uniform float uLightMapStrength;
uniform vec3 uSssColor;
uniform float uMetalBoost;
uniform float uEmissiveBoost;

varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;
varying vec3 vNormalView;
varying vec3 vViewPos;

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

// 9-tap rotated Poisson PCF shadow (soft anime contact shadow)
float sampleZmdShadow(vec3 worldPos, vec3 worldNormal, vec3 lightDirWS, float isFace) {
  float posOff = mix(0.025, 0.16, isFace);
  vec3 p = worldPos + lightDirWS * posOff + worldNormal * uShadowNormalBias;
  vec4 sc = uShadowMatrix * vec4(p, 1.0);
  sc.xyz = sc.xyz * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;

  float depth = sc.z - uShadowBias;
  float angle = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
  float ca = cos(angle);
  float sa = sin(angle);
  mat2 rot = mat2(ca, -sa, sa, ca);
  vec2 spread = uShadowTexel * 1.85;

  vec2 disk[9];
  disk[0] = vec2(0.0, 0.0);
  disk[1] = vec2(-0.68, -0.22);
  disk[2] = vec2(0.54, -0.58);
  disk[3] = vec2(-0.24, 0.72);
  disk[4] = vec2(0.82, 0.34);
  disk[5] = vec2(-0.88, 0.44);
  disk[6] = vec2(0.18, -0.92);
  disk[7] = vec2(0.32, 0.88);
  disk[8] = vec2(-0.46, -0.82);

  float sum = 0.0;
  for (int i = 0; i < 9; i++) {
    float d = unpackRGBAToDepth(texture2D(uShadowMap, sc.xy + (rot * disk[i]) * spread));
    sum += step(depth, d);
  }
  return sum / 9.0;
}

// Port of endfield_eye.hlsl::EfEyeIrisParallaxUv
vec2 efEyeParallaxUv(vec2 uv, vec3 posWS, vec3 normalWS, vec3 camPosWS, vec3 neutralViewDir) {
  float depth = 0.065;
  vec3 dpdx = dFdx(posWS);
  vec3 dpdy = dFdy(posWS);
  vec2 duvdx = dFdx(uv);
  vec2 duvdy = dFdy(uv);
  float det = duvdx.x * duvdy.y - duvdx.y * duvdy.x;
  if (abs(det) <= 1.0e-8) return uv;
  float invDet = 1.0 / det;
  vec3 tanRaw = (dpdx * duvdy.y - dpdy * duvdx.y) * invDet;
  vec3 bitRaw = (dpdy * duvdx.x - dpdx * duvdy.x) * invDet;
  vec3 N = efNormalizeOr(normalWS, vec3(0.0, 0.0, 1.0));
  vec3 T = efNormalizeOr(tanRaw - N * dot(N, tanRaw), vec3(1.0, 0.0, 0.0));
  vec3 Baxis = efNormalizeOr(cross(N, T), vec3(0.0, 1.0, 0.0));
  float hand = dot(Baxis, bitRaw) < 0.0 ? -1.0 : 1.0;
  vec3 B = Baxis * hand;

  vec3 viewDir = efNormalizeOr(camPosWS - posWS, N);
  vec3 neutDir = efNormalizeOr(neutralViewDir, N);
  vec2 vTS = vec2(dot(viewDir, T), dot(viewDir, B));
  vec2 nTS = vec2(dot(neutDir, T), dot(neutDir, B));
  vec2 off = (vTS - nTS) * depth;
  float offLen = length(off);
  if (offLen > 0.035) off *= 0.035 / offLen;
  float rMask = 1.0 - smoothstep(0.18, 0.46, length(uv - vec2(0.5)));
  return clamp(uv + off * rMask, 0.001, 0.999);
}

// Kajiya-Kay ring helper for Endfield hair dual-color A/B glint
float efHairKkLobe(vec3 T, vec3 H, float power) {
  float tDotH = dot(T, H);
  float sinTH = sqrt(max(1.0 - tDotH * tDotH, 0.0));
  return pow(sinTH, power);
}

void main() {
  bool isFace = uDomain > 0.5 && uDomain < 1.5;
  bool isSkin = uDomain > 1.5 && uDomain < 2.5;
  bool isHair = uDomain > 2.5 && uDomain < 3.5;
  bool isEye = uDomain > 3.5 && uDomain < 4.5;
  bool isWeapon = uDomain > 4.5;

  vec3 geomN = efNormalizeOr(vNormalWorld, vec3(0.0, 1.0, 0.0));
  if (!gl_FrontFacing) geomN = -geomN;

  vec3 V = efNormalizeOr(uCameraPosWorld - vWorldPos, geomN);
  vec3 L = efNormalizeOr(uLightDirWorld, vec3(0.0, 1.0, 0.0));
  vec3 upWS = vec3(0.0, 1.0, 0.0);
  vec3 lightDirXZ = efNormalizeOr(vec3(L.x, 0.0, L.z) + vec3(0.0, 0.0, 1.0e-5), vec3(0.0, 0.0, 1.0));

  // Iris parallax UV for eye domain (endfield_eye.hlsl)
  vec2 sampleUv = vUv;
  if (isEye) {
    sampleUv = efEyeParallaxUv(vUv, vWorldPos, geomN, uCameraPosWorld, uHeadFrontWorld);
  }

  vec4 baseTex = texture2D(uDiffuseMap, sampleUv);
  float texAlpha = baseTex.a;
  if (uAlphaCutoff > 0.0 && texAlpha < uAlphaCutoff) discard;

  // uDiffuseMap is SRGBColorSpace -> already scene-linear in WebGL
  vec3 albedoLin = max(baseTex.rgb, vec3(0.0));
  vec3 albedoSrgb = efLinearToSrgb(albedoLin);

  // Tangent basis & normal map
  mat3 tbnW = cotangentFrame(geomN, vWorldPos, vUv);
  vec3 N = geomN;
#ifdef HAS_NORMAL
  vec3 mapN = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
  float nStr = uNormalStrength * uNormalGlobal;
  mapN.xy *= nStr;
  N = efNormalizeOr(tbnW * mapN, geomN);
#endif

  // Endfield mask channels
  float propertyAo = 1.0;
#ifdef HAS_MASK_R
  propertyAo = clamp(texture2D(uMaskRMap, vUv).r, 0.0, 1.0);
#endif
  float metallic = 0.0;
#ifdef HAS_MASK_G
  metallic = clamp(texture2D(uMaskGMap, vUv).r * uMetalBoost, 0.0, 1.0);
#endif
  float smoothness = isHair ? 0.58 : (isWeapon ? 0.65 : (isSkin ? 0.32 : 0.28));
#ifdef HAS_MASK_B
  smoothness = clamp(texture2D(uMaskBMap, vUv).r, 0.0, 1.0);
#endif
  float attrG = 0.45;
#ifdef HAS_ATTR_G
  attrG = texture2D(uAttrGMap, vUv).r;
#endif
  float attrB = 0.0;
#ifdef HAS_ATTR_B
  attrB = texture2D(uAttrBMap, vUv).r;
#endif

  float roughness = clamp(1.0 - smoothness * 0.85, 0.08, 0.94);
  float noV = clamp(dot(N, V), 0.001, 1.0);
  float noVGeom = clamp(dot(geomN, V), 0.001, 1.0);
  float noL = dot(N, L);
  float noLGeom = clamp(dot(geomN, L), 0.0, 1.0);
  vec3 H = efNormalizeOr(L + V, N);
  // Stylized Endfield half vector softens specular tracking on grazing limbs
  vec3 stylH = efNormalizeOr(mix(H, V, 0.22), N);

  float lightIntensity = max(0.001, efLuminance(uLightColor));
  vec3 keyLightHue = uLightColor / lightIntensity;
  vec3 shadowTintSrgb = efLinearToSrgb(clamp(uShadowColor, 0.0, 1.0));

  float sceneShadow = sampleZmdShadow(vWorldPos, geomN, L, isFace ? 1.0 : 0.0);
  float zmdVis = mix(1.0, sceneShadow, uRecvShadowAmount);

  vec3 litColor = albedoLin;

  /* ====================================================================== */
  /*  DOMAIN 4: EYE (endfield_eye.hlsl + endfield_eye_white.hlsl)           */
  /* ====================================================================== */
  if (isEye) {
    float hl = clamp(dot(geomN, L) * 0.5 + 0.5, 0.0, 1.0);
    hl = pow(hl, 0.72);
    float eyeVal = mix(0.86, 1.04, hl);
    vec3 eyeLin = albedoLin * eyeVal * mix(vec3(1.0), keyLightHue, 0.12);

    // MatCap05 gleam (normalVS * 0.5 + 0.5)
    vec3 nVS = efNormalizeOr(vNormalView, vec3(0.0, 0.0, 1.0));
    vec2 mcUv = clamp(nVS.xy * 0.48 + 0.5, 0.001, 0.999);
    vec3 mcCol = texture2D(uMatcapMap, mcUv).rgb;
    float mcLum = efLuminance(mcCol);
    eyeLin *= (1.0 + mcLum * 0.18);

    // Alpha emission lift & subtle crisp specular glint
    eyeLin += albedoLin * (uEmissiveBoost * 0.35 + 0.04 * texAlpha);
    float eyeSpec = pow(max(dot(geomN, H), 0.0), 96.0) * 0.45 * uSpecGlobal;
    eyeLin += vec3(1.0, 0.98, 0.96) * eyeSpec;

    // Slight iris saturation lift
    float lum = efLuminance(eyeLin);
    litColor = mix(albedoLin * eyeVal, max(mix(vec3(lum), eyeLin, 1.12), vec3(0.0)), mix(0.85, 1.0, uUnlit));
  }

  /* ====================================================================== */
  /*  DOMAIN 1: FACE (endfield_face.hlsl — Goo angular SDF + RD + 3S)       */
  /* ====================================================================== */
  else if (isFace) {
    vec3 hFwd = efNormalizeOr(uHeadFrontWorld, vec3(0.0, 0.0, 1.0));
    vec3 hRight = efNormalizeOr(uHeadRightWorld, vec3(1.0, 0.0, 0.0));
    vec3 hUp = efNormalizeOr(uHeadUpWorld, vec3(0.0, 1.0, 0.0));

    float faceWeight = clamp(dot(geomN, L) * 0.5 + 0.5, 0.0, 1.0);
    // Smooth angular SDF face shadow (exact Goo Chen Qianyu formula)
#ifdef HAS_LIGHTMAP
    vec3 projL = L - dot(L, hUp) * hUp;
    float pLenSq = dot(projL, projL);
    if (pLenSq > 1.0e-6) {
      projL *= inversesqrt(pLenSq);
      float sX = dot(projL, hRight);
      float sZ = dot(projL, hFwd);
      float mirrorFlag = step(0.0, sX);
      vec2 sdfUv = vec2(mix(1.0 - vUv.x, vUv.x, mirrorFlag), vUv.y);
      vec4 sdfSample = texture2D(uLightMap, sdfUv);
      float sdfAvg = clamp(0.5 * (sdfSample.r + sdfSample.g), 0.0, 1.0);
      float angle01 = clamp(abs(atan(sX, sZ)) * (1.0 / PI), 0.0, 1.0);
      float gooCenter = angle01 + 0.06;
      float gooExp = clamp(-16.0 * (sdfAvg - gooCenter), -12.0, 12.0);
      float gooMask = clamp(1.0 / (1.0 + exp(gooExp)), 0.0, 1.0);
      faceWeight = mix(faceWeight, gooMask, clamp(uLightMapStrength, 0.0, 1.0));
    }
#endif
    // Gentle transition so face stays luminous & clean
    float soft = max(0.08, uShadowSoftness * 1.6);
    float diffWeight = smoothstep(0.40 - soft, 0.48 + soft, faceWeight);
    diffWeight = min(diffWeight, mix(0.68, 1.0, zmdVis));

    // Exact LUT dark branch vs authored bright skin
    vec3 lutDarkSrgb = mix(albedoSrgb, efShadowLutSrgb(albedoSrgb, uDomain, shadowTintSrgb), clamp(uLutStrength * 0.85, 0.0, 1.0));
    vec3 diffSrgb = mix(lutDarkSrgb, albedoSrgb, diffWeight);
    float lightVal = mix(mix(uShadowStrength, 1.0, 0.48), 1.02, diffWeight);
    vec3 diffLin = efSrgbToLinear(diffSrgb) * lightVal;
    litColor = efApplyRampColor(diffLin, mix(uShadowColor, vec3(1.0), diffWeight));

    // Multiplicative warm 3S cheek/edge tint (endfield_face.hlsl — zero fog blowout!)
    float sssNoV = noVGeom * 0.85 + 0.15;
    float sssArea = clamp((1.0 - sssNoV) * 0.65 * uSssGlobal, 0.0, 0.65);
    litColor *= mix(vec3(1.0), uSssColor, sssArea);

    // Subtle delicate edge rim
    vec3 faceRim = efFresnelRimContrast(noVGeom, litColor, 1.0, uRimArea * 0.65, uRimColor, uRimGlobal * 0.22, 0.6, 1.2);
    litColor += faceRim * keyLightHue;
  }

  /* ====================================================================== */
  /*  DOMAIN 2: SKIN (endfield_skin.hlsl — RD + LUT + Mult SSS + GGX)       */
  /* ====================================================================== */
  else if (isSkin) {
    float hl = clamp(noL * 0.5 + 0.5, 0.0, 1.0);
    float soft = max(0.05, uShadowSoftness * 1.15);
    float diffWeight = smoothstep(0.46 - soft, 0.50 + soft, hl);
    diffWeight = min(diffWeight, zmdVis);

    vec3 lutDarkSrgb = mix(albedoSrgb, efShadowLutSrgb(albedoSrgb, uDomain, shadowTintSrgb), clamp(uLutStrength, 0.0, 1.0));
    vec3 diffSrgb = mix(lutDarkSrgb, albedoSrgb, diffWeight);
    float lightVal = mix(mix(uShadowStrength, 1.0, 0.28), 1.02, diffWeight);
    vec3 diffLin = efSrgbToLinear(diffSrgb) * lightVal;
    litColor = efApplyRampColor(diffLin, mix(uShadowColor, vec3(1.0), diffWeight));

    // Exact multiplicative compressed-Fresnel SSS from endfield_skin.hlsl
    float sssNoV = noV * 0.85 + 0.15;
    float sssArea = clamp(0.62 * (1.0 - sssNoV) * uSssGlobal, 0.0, 0.85);
    litColor *= mix(vec3(1.0), uSssColor, sssArea);

    // Broad direct GGX micro-specular gated by light-side mask
    float specLightMask = smoothstep(0.0, 0.30, noL) * diffWeight;
    vec3 skinSpec = efClothPrimaryDirectGgx(N, H, V, L, 0.56, vec3(0.032), 0.75);
    litColor += skinSpec * vec3(1.0, 0.94, 0.92) * keyLightHue * 0.28 * uSpecGlobal * specLightMask;

    // Exact EfFresnelRimContrast
    vec3 skinRim = efFresnelRimContrast(noVGeom, litColor, propertyAo, uRimArea * 0.75, uRimColor, uRimGlobal * 0.30, 0.55, 1.15);
    litColor += skinRim * keyLightHue;
  }

  /* ====================================================================== */
  /*  DOMAIN 3: HAIR (endfield_shader.hlsl + hair_ggx + hair_specular)      */
  /* ====================================================================== */
  else if (isHair) {
    float hl = clamp(noL * 0.5 + 0.5, 0.0, 1.0);
    float soft = max(0.03, uShadowSoftness * 0.9);
    float rampW = smoothstep(0.45 - soft, 0.49 + soft, hl);
    // 3-layer Endfield diffuse BRDF (EfGetDiffuseBRDF: dark_attn -> dark -> light)
    float aoHair = mix(1.0, smoothstep(0.06, 0.70, propertyAo), clamp(uAoDarkStrength * 0.65, 0.0, 1.0));
    float minShadow = min(min(aoHair, zmdVis), rampW);
    vec3 lutDarkSrgb = mix(albedoSrgb, efShadowLutSrgb(albedoSrgb, uDomain, shadowTintSrgb), clamp(uLutStrength * 1.1, 0.0, 1.0));
    vec3 darkLin = efSrgbToLinear(lutDarkSrgb) * max(uShadowStrength, 0.28);
    vec3 darkAttnLin = darkLin * 0.68;
    vec3 lightLin = albedoLin * 1.02;
    vec3 darkLerp = mix(darkAttnLin, darkLin, clamp(aoHair * zmdVis * 0.6 + rampW, 0.0, 1.0));
    vec3 baseDiff = mix(darkLerp, lightLin, minShadow);
    litColor = efApplyRampColor(baseDiff, mix(uShadowColor, vec3(1.0), minShadow));

    // Hair Top Light cone (EF_HAIR_TOP_LIGHT_COLOR)
    float topCone = smoothstep(0.35, 0.85, dot(N, upWS) - 0.12);
    litColor += litColor * vec3(0.92, 0.96, 1.0) * topCone * 0.10 * zmdVis;

    // 1. Analytic world-space anisotropic GGX (camera-stable horizontal band!)
    vec3 hairF0 = mix(vec3(0.04), mix(albedoLin, vec3(1.0), 0.35), 0.65);
    vec3 anisoGgx = efHairAnisoGgx(
      geomN, V, L, hairF0,
      0.55,
      clamp(0.42 + smoothness * 0.38, 0.25, 0.85),
      0.72,
      upWS,
      1.35
    );

    // 2. Stylized Goo A/B color Kajiya-Kay ring (cool slate + warm peach-gold)
    vec3 hairB = efNormalizeOr(cross(geomN, tbnW[0]), vec3(0.0, 1.0, 0.0));
    float strandN = sin(vUv.x * 160.0 + N.x * 3.5) * 0.5 + sin(vUv.x * 360.0 - vUv.y * 6.0) * 0.22;
    vec3 T1 = efNormalizeOr(hairB + geomN * (0.14 + strandN * 0.08 + (attrG - 0.5) * 0.14), hairB);
    vec3 T2 = efNormalizeOr(hairB + geomN * (-0.18 + strandN * 0.06), hairB);
    float kk1 = efHairKkLobe(T1, stylH, 76.0);
    float kk2 = efHairKkLobe(T2, stylH, 24.0);
    vec3 gooColA = vec3(0.132, 0.132, 0.157);
    vec3 gooColB = vec3(1.0, 0.645, 0.437);
    float kkGate = smoothstep(-0.15, 0.55, dot(geomN, L + upWS * 0.28)) * mix(0.32, 1.0, zmdVis);
    vec3 kkBand = (mix(albedoLin * 1.4, gooColB, 0.32) * kk1 * 0.34 + mix(gooColA, albedoLin, 0.55) * kk2 * 0.14) * kkGate;

    float hairSpecAO = mix(0.45, 1.0, propertyAo);
    litColor += (anisoGgx * 0.62 + kkBand) * keyLightHue * uHairAnisoGlobal * hairSpecAO;

    // Dark-line subtle edge darkening to hold crisp strand separation
    float darkLine = pow(1.0 - noVGeom, 3.8);
    litColor *= mix(1.0, 0.84, darkLine * 0.35 * (1.0 - max(kk1, 0.0)));

    // Hair Fresnel + directional NoLxz rim
    vec3 hRim = efFresnelRimContrast(noVGeom, litColor, propertyAo, uRimArea * 0.82, mix(uRimColor, albedoLin, 0.28), uRimGlobal * 0.46, 0.55, 1.25);
    vec3 hDirRim = efNoLxzRim(geomN, lightDirXZ, noVGeom, keyLightHue, litColor, propertyAo, uRimGlobal * 0.18);
    litColor += (hRim + hDirRim) * mix(0.42, 1.0, zmdVis);
  }

  /* ====================================================================== */
  /*  DOMAIN 0 / 5: CLOTH & WEAPON (endfield_cloth.hlsl)                    */
  /* ====================================================================== */
  else {
    float hl = clamp(noL * 0.5 + 0.5, 0.0, 1.0);
    float soft = max(0.025, uShadowSoftness);
    float diffWeight = smoothstep(0.46 - soft, 0.50 + soft, hl);

    float darkAo = mix(1.0, smoothstep(0.04, 0.65, propertyAo), clamp(uAoDarkStrength, 0.0, 1.0));
    float diffWithAo = min(min(diffWeight, darkAo), zmdVis);
    float lightAo = mix(1.0, smoothstep(0.04, 0.55, propertyAo), 0.25);
    float branchLightAo = mix(1.0, lightAo, diffWithAo);

    vec3 lutDarkSrgb = mix(albedoSrgb, efShadowLutSrgb(albedoSrgb, uDomain, shadowTintSrgb), clamp(uLutStrength, 0.0, 1.0));
    vec3 diffSrgb = mix(lutDarkSrgb, albedoSrgb, diffWithAo);
    float lightVal = mix(uShadowStrength, 1.0, diffWithAo);

    // Metallic diffuse attenuation (exact endfield_cloth.hlsl)
    vec3 diffBaseLin = efSrgbToLinear(diffSrgb) * lightVal * branchLightAo * (1.0 - metallic * 0.88);
    litColor = efApplyRampColor(diffBaseLin, mix(uShadowColor, vec3(1.0), diffWithAo));

    // Subtle emissive accents for weapon / glowing trims
    litColor += albedoLin * (uEmissiveBoost + attrB * 0.08 * metallic);

    float dielectricF0 = 0.048 * mix(0.65, 1.0, smoothness);
    vec3 f0 = vec3(dielectricF0) + metallic * (albedoLin - vec3(dielectricF0));
    // Exact Endfield silver/hardware neutralization: prevents gray metal turning muddy brown
    float neutralMetalVal = max(f0.r, max(f0.g, f0.b));
    vec3 directMetalF0 = mix(vec3(neutralMetalVal), f0, 0.08);
    vec3 directF0 = mix(f0, directMetalF0, metallic);

    float specLightWeight = mix(0.05, 1.0, noLGeom) * (propertyAo * 0.5 + 0.5) * mix(0.32, 1.0, zmdVis);
    vec3 specLightCol = keyLightHue * specLightWeight;

    // 1. Primary Direct GGX (Smith-Joint visibility + physical lDotH Fresnel)
    vec3 primarySpec = efClothPrimaryDirectGgx(N, H, V, L, roughness, directF0, 1.5);
    primarySpec *= specLightCol * (isWeapon ? 0.85 : 0.42) * uSpecGlobal * mix(0.55, 1.45, metallic);

    // 2. Broad Specular Lobe on smoothed geometric normal (metallic rejected)
    vec3 broadN = efNormalizeOr(mix(N, geomN, 0.85), geomN);
    float broadRough = max(roughness, 0.50);
    vec3 broadF0 = mix(vec3(0.036), albedoLin, 0.08);
    vec3 broadSpec = efClothBroadGgx(broadN, stylH, V, broadRough, broadF0, 0.95);
    float broadNonMetal = pow(clamp(1.0 - metallic, 0.0, 1.0), 2.0);
    broadSpec *= specLightCol * broadNonMetal * mix(0.28, 0.65, smoothness) * 0.36 * uBroadSpecGlobal;

    // 3. Anisotropic Fabric GGX (elongated weave streak along UV tangent)
    vec3 anisoN = efNormalizeOr(mix(N, geomN, 0.65), geomN);
    vec3 anisoT = efNormalizeOr(tbnW[0] - anisoN * dot(anisoN, tbnW[0]), vec3(1.0, 0.0, 0.0));
    vec3 anisoB = efNormalizeOr(cross(anisoN, anisoT), vec3(0.0, 0.0, 1.0));
    float anisoRoughT = max(roughness * 0.45, 0.14);
    float anisoRoughB = max(roughness, 0.30);
    float dA = efDAnisoGgx(dot(anisoT, stylH), dot(anisoB, stylH), clamp(dot(anisoN, stylH), 0.0, 1.0), anisoRoughT, anisoRoughB);
    float vA = efVAnisoGgx(dot(anisoT, V), dot(anisoB, V), max(dot(anisoN, V), 1.0e-4), dot(anisoT, L), dot(anisoB, L), clamp(dot(anisoN, L), 0.0, 1.0), anisoRoughT, anisoRoughB);
    float anisoMask = broadNonMetal * smoothstep(0.15, 0.45, noV) * mix(0.25, 0.85, attrG);
    vec3 anisoSpec = min(dA * vA, 0.95) * mix(vec3(0.032), albedoLin, 0.08) * specLightCol * anisoMask * 0.34 * uBroadSpecGlobal;

    // 4. Layered Dielectric Coat (crisp boot/leather strap highlights driven by smoothness)
    float coatPresence = (1.0 - metallic) * mix(0.12, 0.85, smoothstep(0.32, 0.72, smoothness));
    float coatRough = mix(0.34, 0.14, smoothstep(0.32, 0.72, smoothness));
    vec3 coatSpec = efClothPrimaryDirectGgx(N, H, V, L, coatRough, vec3(0.04), 1.15);
    coatSpec *= specLightCol * coatPresence * 0.24 * uSpecGlobal;

    // 5. Controlled Environment IBL (DFG approximation, mostly neutral)
    vec3 R = reflect(-V, N);
    float envF0Lum = efLuminance(f0);
    vec3 envF0 = mix(vec3(envF0Lum), f0, 0.18);
    vec3 envDfg = efEnvBrdf(roughness, noV, envF0);
    vec3 envLd = efEvalEnvironment(R, roughness, upWS, L, uAmbientSky, uAmbientGround, keyLightHue, uRimColor);
    float envWeight = mix(0.08, 0.92, metallic) * (propertyAo * 0.5 + 0.5) * mix(0.35, 1.0, zmdVis) * uEnvGlobal;
    vec3 envSpec = envLd * envDfg * envWeight * 0.55;

    litColor += primarySpec + broadSpec + anisoSpec + coatSpec + envSpec;

    // 6. Controlled Cloth Fresnel Rim with metal retention
    float rimRetention = mix(1.0, 0.55, metallic);
    vec3 rimCol = mix(uRimColor, albedoLin, 0.22);
    vec3 clothRim = efFresnelRimContrast(
      noVGeom, litColor, propertyAo,
      uRimArea, rimCol,
      uRimGlobal * (isWeapon ? 0.52 : 0.34) * rimRetention,
      0.55, 1.25
    );
    litColor += clothRim * keyLightHue * mix(0.45, 1.0, zmdVis);
  }

  float alpha = mix(1.0, texAlpha, step(0.5, uUseDiffuseAlpha)) * uOpacity;

  // Software WebGL fallback: apply Endfield tonemap + sRGB encode inline
  if (uToneInline > 0.5) {
    litColor = efInlineTonemap(litColor, uTonemapMode, uExposureEv, uContrast, uSaturation);
    litColor = efLinearToSrgb(litColor);
  }

  gl_FragColor = vec4(max(litColor, vec3(0.0)), alpha);
}
`;

/* -------------------------------------------------------------------------- */
/*  Endfield Outline Shader (exact port of endfield_outline.hlsl)             */
/* -------------------------------------------------------------------------- */

const ENDFIELD_OUTLINE_VERT = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>

attribute vec3 aOutlineNormal;

uniform float uOutlineWidth;
uniform float uOutlineScale;
uniform float uOutlineFarScale;
uniform float uOutlineZBias;
uniform vec2 uResolution;

varying vec2 vUv;
varying vec3 vNormalWorld;

void main() {
  vUv = uv;

  #include <beginnormal_vertex>
  objectNormal = aOutlineNormal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  vNormalWorld = normalize(mat3(modelMatrix) * objectNormal);

  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>

  vec4 posCS = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);

  // Port of endfield_outline.hlsl::EfOutlineClipOffset
  vec2 safeViewport = max(uResolution, vec2(1.0));
  float nLenSq = dot(aOutlineNormal, aOutlineNormal);
  vec3 unitN = nLenSq > 1.0e-8 ? aOutlineNormal * inversesqrt(nLenSq) : vec3(0.0);
  float probeDist = min(max(abs(posCS.w) * 1.0e-3, 1.0e-3), 0.1);
  vec4 probeCS = projectionMatrix * modelViewMatrix * vec4(transformed + unitN * probeDist, 1.0);

  float baseInvW = (1.0 / max(abs(posCS.w), 1.0e-6)) * (posCS.w < 0.0 ? -1.0 : 1.0);
  float probeInvW = (1.0 / max(abs(probeCS.w), 1.0e-6)) * (probeCS.w < 0.0 ? -1.0 : 1.0);
  vec2 pixelDelta = (probeCS.xy * probeInvW - posCS.xy * baseInvW) * safeViewport;
  float pxLenSq = dot(pixelDelta, pixelDelta);
  vec2 pxDir = pxLenSq > 1.0e-8 ? pixelDelta * inversesqrt(pxLenSq) : vec2(0.0);

  float distScale = mix(1.0, clamp(uOutlineFarScale, 0.25, 1.0), smoothstep(1.0, 12.0, abs(posCS.w)));
  float widthPx = max(0.0, uOutlineWidth * uOutlineScale) * distScale;

  posCS.xy += pxDir * (2.0 * widthPx / safeViewport) * posCS.w;
  posCS.z += uOutlineZBias * posCS.w;
  gl_Position = posCS;
}
`;

const ENDFIELD_OUTLINE_FRAG = /* glsl */ `
#include <common>
${ENDFIELD_COMMON_GLSL}

uniform sampler2D uDiffuseMap;
uniform vec3 uOutlineColor;
uniform vec3 uDomainOutlineColor;
uniform vec3 uLightDirWorld;
uniform float uOutlineLightFloor;
uniform float uToneInline;
uniform float uTonemapMode;
uniform float uExposureEv;
uniform float uContrast;
uniform float uSaturation;

varying vec2 vUv;
varying vec3 vNormalWorld;

void main() {
  vec3 albedoLin = max(texture2D(uDiffuseMap, vUv).rgb, vec3(0.0));
  vec3 N = efNormalizeOr(vNormalWorld, vec3(0.0, 1.0, 0.0));
  vec3 L = efNormalizeOr(uLightDirWorld, vec3(0.0, 1.0, 0.0));

  // Port of endfield_outline.hlsl::EfOutlineLightShade
  float noL = clamp(dot(N, L), 0.0, 1.0);
  float shade = mix(clamp(uOutlineLightFloor, 0.0, 1.0), 1.0, noL);

  // Domain-calibrated crisp ink blended slightly with darkened albedo
  vec3 tint = mix(uDomainOutlineColor, uOutlineColor, 0.55);
  vec3 outLin = tint * mix(vec3(0.45), albedoLin * 1.15, 0.35) * shade * 0.72;

  if (uToneInline > 0.5) {
    outLin = efInlineTonemap(outLin, uTonemapMode, uExposureEv, uContrast, uSaturation);
    outLin = efLinearToSrgb(outLin);
  }
  gl_FragColor = vec4(max(outLin, vec3(0.0)), 1.0);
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

const WHITE_TEX = makeSolidTexture(255, 255, 255);
const FLAT_NORMAL_TEX = makeSolidTexture(128, 128, 255);
const MID_GRAY_TEX = makeSolidTexture(128, 128, 128);
const BLACK_TEX = makeSolidTexture(0, 0, 0);

function loadTextureOnce(url: string, srgb: boolean, flipY: boolean): Promise<THREE.Texture> {
  return new Promise<THREE.Texture>((resolve, reject) => {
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
}

export function loadTexture(url: string, srgb: boolean, flipY = true): Promise<THREE.Texture> {
  const key = `${srgb ? 's' : 'l'}:${flipY ? 'f' : 'n'}:${url}`;
  let p = textureCache.get(key);
  if (!p) {
    p = loadTextureOnce(url, srgb, flipY)
      .catch(() => new Promise<THREE.Texture>((resolve, reject) => {
        setTimeout(() => {
          loadTextureOnce(url, srgb, flipY).then(resolve, reject);
        }, 250);
      }))
      .catch((err) => {
        textureCache.delete(key);
        throw err;
      });
    textureCache.set(key, p);
  }
  return p;
}

export function createDefaultMatcap(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const r = Math.sqrt(u * u + v * v) * 2.0;
      const d = Math.sqrt((u + 0.06) * (u + 0.06) + (v - 0.18) * (v - 0.18)) * 2.0;
      let val = Math.max(0, 1.0 - d * 1.25);
      val = Math.pow(val, 1.8) * 0.92;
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

export interface MaterialTextureBundle {
  diffuse: THREE.Texture;
  normal: THREE.Texture | null;
  maskR: THREE.Texture | null;
  maskG: THREE.Texture | null;
  maskB: THREE.Texture | null;
  attrG: THREE.Texture | null;
  attrB: THREE.Texture | null;
  matcap: THREE.Texture;
  lightmap?: THREE.Texture | null;
}

export class EndfieldMaterial extends THREE.ShaderMaterial {
  readonly rule: MaterialRule;
  readonly preset: PresetParams;
  readonly diffuseTexture: THREE.Texture;

  constructor(rule: MaterialRule, textures: MaterialTextureBundle) {
    const preset = { ...PRESETS[rule.preset], ...(rule.overrides ?? {}) };
    const useAlpha = rule.transparent || (rule.alphaTest ?? 0) > 0 || rule.preset === 'eye';
    const pal = BACKDROPS[DEFAULT_RENDER_PARAMS.backdrop];
    const domainIdx = DOMAIN_INDEX[rule.preset];

    super({
      name: `EndfieldMME::${rule.preset}`,
      vertexShader: ENDFIELD_VERT,
      fragmentShader: ENDFIELD_FRAG,
      defines: {
        ...(textures.normal ? { HAS_NORMAL: '' } : {}),
        ...(textures.maskR ? { HAS_MASK_R: '' } : {}),
        ...(textures.maskG ? { HAS_MASK_G: '' } : {}),
        ...(textures.maskB ? { HAS_MASK_B: '' } : {}),
        ...(textures.attrG ? { HAS_ATTR_G: '' } : {}),
        ...(textures.attrB ? { HAS_ATTR_B: '' } : {}),
        ...(textures.lightmap ? { HAS_LIGHTMAP: '' } : {}),
      },
      uniforms: {
        uDiffuseMap: { value: textures.diffuse },
        uNormalMap: { value: textures.normal ?? FLAT_NORMAL_TEX },
        uMaskRMap: { value: textures.maskR ?? WHITE_TEX },
        uMaskGMap: { value: textures.maskG ?? BLACK_TEX },
        uMaskBMap: { value: textures.maskB ?? MID_GRAY_TEX },
        uAttrGMap: { value: textures.attrG ?? MID_GRAY_TEX },
        uAttrBMap: { value: textures.attrB ?? BLACK_TEX },
        uMatcapMap: { value: textures.matcap },
        uLightMap: { value: textures.lightmap ?? WHITE_TEX },
        uShadowMap: { value: WHITE_TEX },

        uShadowMatrix: { value: new THREE.Matrix4() },
        uShadowBias: { value: 0.0012 },
        uShadowNormalBias: { value: 0.012 },
        uShadowTexel: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },

        uCameraPosWorld: { value: new THREE.Vector3(0, 1.2, 4) },
        uLightDirWorld: { value: new THREE.Vector3(-0.4, 0.5, 0.7).normalize() },
        uLightColor: { value: new THREE.Color(...pal.keyColor) },
        uAmbientSky: { value: new THREE.Color(...pal.ambientSky) },
        uAmbientGround: { value: new THREE.Color(...pal.ambientGround) },
        uRimColor: { value: new THREE.Color(...pal.rimColor) },
        uHeadFrontWorld: { value: new THREE.Vector3(0, 0, 1) },
        uHeadRightWorld: { value: new THREE.Vector3(1, 0, 0) },
        uHeadUpWorld: { value: new THREE.Vector3(0, 1, 0) },

        uDomain: { value: domainIdx },

        uShadowStrength: { value: DEFAULT_RENDER_PARAMS.shadowStrength },
        uShadowSoftness: { value: DEFAULT_RENDER_PARAMS.shadowSoftness },
        uShadowColor: { value: new THREE.Color(DEFAULT_RENDER_PARAMS.shadowColor) },
        uLutStrength: { value: DEFAULT_RENDER_PARAMS.lutStrength },
        uAoDarkStrength: { value: DEFAULT_RENDER_PARAMS.aoDarkStrength },
        uRecvShadowAmount: { value: DEFAULT_RENDER_PARAMS.recvShadowAmount },
        uSpecGlobal: { value: DEFAULT_RENDER_PARAMS.specular },
        uBroadSpecGlobal: { value: DEFAULT_RENDER_PARAMS.broadSpec },
        uHairAnisoGlobal: { value: DEFAULT_RENDER_PARAMS.hairAniso },
        uSssGlobal: { value: DEFAULT_RENDER_PARAMS.sss },
        uRimGlobal: { value: DEFAULT_RENDER_PARAMS.rim },
        uRimArea: { value: DEFAULT_RENDER_PARAMS.rimArea },
        uNormalGlobal: { value: DEFAULT_RENDER_PARAMS.normalStrength },
        uEnvGlobal: { value: DEFAULT_RENDER_PARAMS.envStrength },

        uToneInline: { value: 0.0 },
        uTonemapMode: { value: tonemapModeToIndex(DEFAULT_RENDER_PARAMS.tonemap) },
        uExposureEv: { value: DEFAULT_RENDER_PARAMS.exposureEv },
        uContrast: { value: DEFAULT_RENDER_PARAMS.contrast },
        uSaturation: { value: DEFAULT_RENDER_PARAMS.saturation },

        uNormalStrength: { value: preset.normalStrength },
        uAlphaCutoff: { value: rule.alphaTest ?? 0 },
        uOpacity: { value: preset.opacity },
        uUseDiffuseAlpha: { value: useAlpha ? 1 : 0 },
        uUnlit: { value: preset.unlit },
        uLightMapStrength: { value: preset.lightMapStrength },
        // Endfield scene-linear warm skin SSS default: (0.8229, 0.6692, 0.6484)
        uSssColor: {
          value:
            rule.preset === 'face' || rule.preset === 'skin'
              ? new THREE.Color(0.822936, 0.66917, 0.648409)
              : new THREE.Color(...preset.sssColor),
        },
        uMetalBoost: { value: preset.metalBoost },
        uEmissiveBoost: { value: preset.emissiveBoost },
      },
      side: rule.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      transparent: !!rule.transparent,
      depthWrite: !rule.transparent,
      alphaToCoverage: false,
    });

    this.rule = rule;
    this.preset = preset;
    this.diffuseTexture = textures.diffuse;
    if (rule.transparent) {
      this.blending = THREE.NormalBlending;
    }
    this.toneMapped = false;
  }

  applyParams(p: RenderParams, toneInline: boolean): void {
    const u = this.uniforms;
    const pal = BACKDROPS[p.backdrop];
    u.uShadowStrength.value = p.shadowStrength;
    u.uShadowSoftness.value = p.shadowSoftness;
    u.uShadowColor.value.set(p.shadowColor);
    u.uLutStrength.value = p.lutStrength;
    u.uAoDarkStrength.value = p.aoDarkStrength;
    u.uRecvShadowAmount.value = p.recvShadowAmount;
    u.uSpecGlobal.value = p.specular;
    u.uBroadSpecGlobal.value = p.broadSpec;
    u.uHairAnisoGlobal.value = p.hairAniso;
    u.uSssGlobal.value = p.sss;
    u.uRimGlobal.value = p.rim;
    u.uRimArea.value = p.rimArea;
    u.uNormalGlobal.value = p.normalStrength;
    u.uEnvGlobal.value = p.envStrength;

    u.uLightColor.value.setRGB(pal.keyColor[0], pal.keyColor[1], pal.keyColor[2]);
    u.uAmbientSky.value.setRGB(pal.ambientSky[0], pal.ambientSky[1], pal.ambientSky[2]);
    u.uAmbientGround.value.setRGB(pal.ambientGround[0], pal.ambientGround[1], pal.ambientGround[2]);
    u.uRimColor.value.setRGB(pal.rimColor[0], pal.rimColor[1], pal.rimColor[2]);

    u.uToneInline.value = toneInline ? 1.0 : 0.0;
    u.uTonemapMode.value = tonemapModeToIndex(p.tonemap);
    u.uExposureEv.value = p.exposureEv;
    u.uContrast.value = p.contrast;
    u.uSaturation.value = p.saturation;
  }
}

export class OutlineMaterial extends THREE.ShaderMaterial {
  constructor(
    diffuseMap: THREE.Texture,
    preset: Preset = 'cloth',
    customScale = 1.0,
  ) {
    const domCol = DOMAIN_OUTLINE_COLOR[preset];
    const domW = DOMAIN_OUTLINE_WIDTH[preset];
    super({
      name: `EndfieldMME::Outline::${preset}`,
      vertexShader: ENDFIELD_OUTLINE_VERT,
      fragmentShader: ENDFIELD_OUTLINE_FRAG,
      uniforms: {
        uDiffuseMap: { value: diffuseMap },
        uOutlineWidth: { value: DEFAULT_RENDER_PARAMS.outlinePx },
        uOutlineScale: { value: domW * customScale },
        uOutlineFarScale: { value: 0.48 },
        uOutlineZBias: { value: preset === 'face' ? 0.0012 : 0.0005 },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uOutlineColor: { value: new THREE.Color(DEFAULT_RENDER_PARAMS.outlineColor) },
        uDomainOutlineColor: { value: new THREE.Color(domCol[0], domCol[1], domCol[2]) },
        uLightDirWorld: { value: new THREE.Vector3(-0.4, 0.5, 0.7).normalize() },
        uOutlineLightFloor: { value: DEFAULT_RENDER_PARAMS.outlineLightFloor },
        uToneInline: { value: 0.0 },
        uTonemapMode: { value: tonemapModeToIndex(DEFAULT_RENDER_PARAMS.tonemap) },
        uExposureEv: { value: DEFAULT_RENDER_PARAMS.exposureEv },
        uContrast: { value: DEFAULT_RENDER_PARAMS.contrast },
        uSaturation: { value: DEFAULT_RENDER_PARAMS.saturation },
      },
      side: THREE.BackSide,
      depthWrite: true,
    });
    this.toneMapped = false;
  }

  applyParams(p: RenderParams, toneInline: boolean): void {
    const u = this.uniforms;
    u.uOutlineWidth.value = p.outlineEnabled ? p.outlinePx : 0;
    u.uOutlineColor.value.set(p.outlineColor);
    u.uOutlineLightFloor.value = p.outlineLightFloor;
    u.uToneInline.value = toneInline ? 1.0 : 0.0;
    u.uTonemapMode.value = tonemapModeToIndex(p.tonemap);
    u.uExposureEv.value = p.exposureEv;
    u.uContrast.value = p.contrast;
    u.uSaturation.value = p.saturation;
  }
}

export interface LoadedMaterial {
  material: EndfieldMaterial;
  rule: MaterialRule;
}

const defaultMatcap = createDefaultMatcap();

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
      maskR: null,
      maskG: null,
      maskB: null,
      attrG: null,
      attrB: null,
      matcap: defaultMatcap,
    });
  }

  const t = rule.tex ?? {};
  const opt = (url: string | undefined, srgb = false) =>
    url
      ? loadTexture(url, srgb, flipY).catch((e) => {
          console.warn(e.message);
          return null;
        })
      : Promise.resolve(null);

  const srcMap = (sourceMat as (THREE.Material & { map?: THREE.Texture | null }) | undefined)?.map ?? null;
  const [diffuse, normal, maskR, maskG, maskB, attrG, attrB, matcap, lightmap] = await Promise.all([
    opt(t.d, true).then((x) => {
      if (x) return x;
      if (srcMap) {
        srcMap.colorSpace = THREE.SRGBColorSpace;
        srcMap.needsUpdate = true;
        return srcMap;
      }
      return makeSolidTexture(210, 210, 210);
    }),
    opt(t.n, false),
    opt(t.mR, false),
    opt(t.mG, false),
    opt(t.mB, false),
    opt(t.aG, false),
    opt(t.aB, false),
    t.matcap ? loadTexture(t.matcap, false, flipY).catch(() => defaultMatcap) : Promise.resolve(defaultMatcap),
    opt(t.lightmap, false),
  ]);

  return new EndfieldMaterial(rule, { diffuse, normal, maskR, maskG, maskB, attrG, attrB, matcap, lightmap });
}

export function resolveRule(def: ModelDef, matName: string): MaterialRule | undefined {
  return def.rules.find((r) => r.match.test(matName));
}
