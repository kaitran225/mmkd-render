export type Preset = 'face' | 'eye' | 'skin' | 'hair' | 'cloth' | 'weapon';

export interface TexSet {
  d?: string;
  n?: string;
  mR?: string;
  mG?: string;
  mB?: string;
  aR?: string;
  aG?: string;
  aB?: string;
  matcap?: string;
  lightmap?: string;
}

export interface MaterialRule {
  match: RegExp;
  preset: Preset;
  tex?: TexSet;
  /** Uses the texture already embedded in a GLB material instead of `tex`. */
  useSourceMap?: boolean;
  alphaTest?: number;
  transparent?: boolean;
  doubleSided?: boolean;
  hidden?: boolean;
  /** Extra tone tweaks on top of the preset. */
  overrides?: Partial<PresetParams>;
}

export interface PresetParams {
  litVal: number;
  shadowVal: number;
  shadowSat: number;
  shadowSoft: number;
  shadowTh: number;
  normalStrength: number;
  specStrength: number;
  specPower: number;
  rimStrength: number;
  rimOffset: number;
  ambient: number;
  unlit: number; // 0..1, 1 = ignore lighting completely
  alphaCutoff: number;
  opacity: number;
  lightMapStrength: number;
  wrap: number;
  gradMix: number;
  // Advanced Endfield++ parameters
  sssStrength: number;
  sssColor: [number, number, number];
  shadowTint: [number, number, number];
  hairSheen: number;
  iridescence: number;
  metalBoost: number;
  sheenStrength: number;
  emissiveBoost: number;
  outlineColor: [number, number, number];
  outlineScale: number;
}

export const PRESETS: Record<Preset, PresetParams> = {
  face: {
    litVal: 0.98,
    shadowVal: 0.78,
    shadowSat: 1.14,
    shadowSoft: 1.6,
    shadowTh: 0.0,
    normalStrength: 0.0,
    specStrength: 0.03,
    specPower: 32,
    rimStrength: 0.10,
    rimOffset: 0.0,
    ambient: 0.86,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.45,
    wrap: 0.48,
    gradMix: 0.85,
    sssStrength: 0.28,
    sssColor: [1.0, 0.45, 0.36],
    shadowTint: [0.98, 0.82, 0.84],
    hairSheen: 0.0,
    iridescence: 0.0,
    metalBoost: 0.0,
    sheenStrength: 0.0,
    emissiveBoost: 0.0,
    outlineColor: [0.22, 0.11, 0.11],
    outlineScale: 0.58,
  },
  eye: {
    litVal: 1.02,
    shadowVal: 0.88,
    shadowSat: 1.15,
    shadowSoft: 1.5,
    shadowTh: 0.0,
    normalStrength: 0.0,
    specStrength: 0.28,
    specPower: 72,
    rimStrength: 0.08,
    rimOffset: 0.0,
    ambient: 0.90,
    unlit: 0.86,
    alphaCutoff: 0.35,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.4,
    gradMix: 0.7,
    sssStrength: 0.0,
    sssColor: [1.0, 0.5, 0.6],
    shadowTint: [0.92, 0.84, 0.94],
    hairSheen: 0.0,
    iridescence: 0.0,
    metalBoost: 0.0,
    sheenStrength: 0.0,
    emissiveBoost: 0.04,
    outlineColor: [0.16, 0.06, 0.08],
    outlineScale: 0.45,
  },
  skin: {
    litVal: 0.98,
    shadowVal: 0.72,
    shadowSat: 1.18,
    shadowSoft: 1.4,
    shadowTh: 0.02,
    normalStrength: 0.45,
    specStrength: 0.12,
    specPower: 38,
    rimStrength: 0.14,
    rimOffset: 0.0,
    ambient: 0.84,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.42,
    gradMix: 0.72,
    sssStrength: 0.34,
    sssColor: [1.0, 0.42, 0.30],
    shadowTint: [0.98, 0.78, 0.80],
    hairSheen: 0.0,
    iridescence: 0.0,
    metalBoost: 0.0,
    sheenStrength: 0.03,
    emissiveBoost: 0.0,
    outlineColor: [0.22, 0.10, 0.10],
    outlineScale: 0.76,
  },
  hair: {
    litVal: 1.02,
    shadowVal: 0.58,
    shadowSat: 1.24,
    shadowSoft: 0.95,
    shadowTh: 0.02,
    normalStrength: 0.92,
    specStrength: 0.55,
    specPower: 76,
    rimStrength: 0.24,
    rimOffset: 0.0,
    ambient: 0.82,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.18,
    gradMix: 0.35,
    sssStrength: 0.18,
    sssColor: [1.0, 0.62, 0.38],
    shadowTint: [0.84, 0.70, 0.76],
    hairSheen: 0.85,
    iridescence: 0.06,
    metalBoost: 0.15,
    sheenStrength: 0.05,
    emissiveBoost: 0.0,
    outlineColor: [0.14, 0.07, 0.07],
    outlineScale: 0.90,
  },
  cloth: {
    litVal: 0.97,
    shadowVal: 0.58,
    shadowSat: 1.18,
    shadowSoft: 0.95,
    shadowTh: 0.02,
    normalStrength: 1.05,
    specStrength: 0.22,
    specPower: 42,
    rimStrength: 0.18,
    rimOffset: 0.0,
    ambient: 0.78,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.15,
    gradMix: 0.30,
    sssStrength: 0.08,
    sssColor: [0.98, 0.66, 0.50],
    shadowTint: [0.76, 0.78, 0.92],
    hairSheen: 0.0,
    iridescence: 0.48,
    metalBoost: 1.0,
    sheenStrength: 0.08,
    emissiveBoost: 0.0,
    outlineColor: [0.09, 0.08, 0.12],
    outlineScale: 0.96,
  },
  weapon: {
    litVal: 1.04,
    shadowVal: 0.50,
    shadowSat: 1.22,
    shadowSoft: 0.75,
    shadowTh: -0.02,
    normalStrength: 1.1,
    specStrength: 0.85,
    specPower: 84,
    rimStrength: 0.32,
    rimOffset: 0.0,
    ambient: 0.78,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.08,
    gradMix: 0.18,
    sssStrength: 0.0,
    sssColor: [0.85, 0.92, 1.0],
    shadowTint: [0.70, 0.74, 0.92],
    hairSheen: 0.0,
    iridescence: 0.95,
    metalBoost: 1.35,
    sheenStrength: 0.0,
    emissiveBoost: 0.02,
    outlineColor: [0.05, 0.06, 0.10],
    outlineScale: 1.0,
  },
};

const M = '/model/';

function set(dir: string, base: string, matcap?: string, extras: Partial<TexSet> = {}): TexSet {
  return {
    d: `${dir}${base}_D.png`,
    n: `${dir}${base}_N.png`,
    mR: `${dir}${base}_M_R.png`,
    mG: `${dir}${base}_M_G.png`,
    mB: `${dir}${base}_M_B.png`,
    aR: `${dir}${base}_A_R.png`,
    aG: `${dir}${base}_A_G.png`,
    aB: `${dir}${base}_A_B.png`,
    matcap,
    ...extras,
  };
}

export interface ModelDef {
  id: string;
  name: string;
  tag: string;
  format: 'fbx' | 'glb';
  source: string;
  /** For FBX: directory prefix used by texture sets in rules. */
  rules: MaterialRule[];
  /** Model orientation correction (radians, around Y). */
  yaw?: number;
  /** External textures use bottom-up orientation even for glTF-sourced rigs (Kay). */
  flipY?: boolean;
  /** Optional remote fallback URL if the local model file was omitted during import. */
  fallbackSource?: string;
  description: string;
}

const E = `${M}Ellen/`;
const Y = `${M}Yuzuha/Yuzuha/`;
const YK = `${M}Yuzuha/Yuzuha/Objects/Kuriaki/`;

const ellenMatcap = `${E}Eff_MatCap_019.png`;

export const MODELS: ModelDef[] = [
  {
    id: 'ellen',
    name: 'Ellen',
    tag: 'Endfield',
    format: 'fbx',
    source: `${E}EllenCostume.fbx`,
    description: 'Ellen On Campus — body, face, weapon',
    rules: [
      {
        match: /MAT_EllenOnCampus_Body_1/i,
        preset: 'cloth',
        tex: set(E, 'EllenOnCampus_Body_1', ellenMatcap),
      },
      {
        match: /MAT_EllenOnCampus_Body_2/i,
        preset: 'cloth',
        tex: set(E, 'EllenOnCampus_Body_2', ellenMatcap),
      },
      {
        match: /MAT_EllenOnCampus_Body_3/i,
        preset: 'cloth',
        tex: set(E, 'EllenOnCampus_Body_3', `${E}Eff_Matcap_Socks.png`),
      },
      {
        match: /MAT_Ellen_Face/i,
        preset: 'face',
        tex: {
          d: `${E}Ellen_Face_D.png`,
          matcap: ellenMatcap,
          lightmap: `${E}Female_Face_Lightmap_R.png`,
        },
      },
      {
        match: /MAT_Ellen_Eye/i,
        preset: 'eye',
        tex: {
          d: `${E}Ellen_Face_D_Alpha.png`,
        },
      },
      {
        match: /MAT_Ellen_Weapon/i,
        preset: 'weapon',
        tex: set(E, 'Ellen_Weapon', ellenMatcap),
      },
      { match: /MAT_HairShadow/i, preset: 'face', hidden: true },
    ],
  },
  {
    id: 'yuzuha',
    name: 'Yuzuha',
    tag: 'Endfield',
    format: 'fbx',
    source: `${Y}Yuzuha.fbx`,
    fallbackSource: 'https://raw.githubusercontent.com/kaitran225/mmkd-render/main/model/Yuzuha/Yuzuha/Yuzuha.fbx',
    description: 'Yuzuha — body, hair, face, weapon',
    rules: [
      {
        match: /MAT_Yuzuha_Body_1(_Skirt)?/i,
        preset: 'cloth',
        tex: set(Y, 'Yuzuha_Body_Map1', `${Y}Eff_MatCap_043.png`),
      },
      {
        match: /MAT_Yuzuha_Body_2|MAT_Yuzuha_Hair_T/i,
        preset: 'hair',
        tex: set(Y, 'Yuzuha_Body_Map2', `${Y}Eff_MatCap_076.png`),
      },
      {
        match: /MAT_Yuzuha_Face/i,
        preset: 'face',
        tex: {
          d: `${Y}Yuzuha_Face_D.png`,
          matcap: `${Y}Eff_MatCap_043.png`,
          lightmap: `${Y}Female_Face_Lightmap_R.png`,
        },
      },
      {
        match: /MAT_Yuzuha_Eyebrows/i,
        preset: 'eye',
        tex: { d: `${Y}Yuzuha_Face_D.png` },
        alphaTest: 0.02,
        overrides: { emissiveBoost: 0.0, unlit: 0.25 },
      },
      {
        match: /MAT_Yuzuha_Eye/i,
        preset: 'eye',
        tex: { d: `${Y}Yuzuha_Face_D_Alpha.png` },
      },
      {
        match: /MAT_Yuzuha_Weapon/i,
        preset: 'weapon',
        tex: set(Y, 'Yuzuha_Weapon', `${Y}Eff_MatCap_015.png`),
      },
      { match: /MAT_HairShadow/i, preset: 'face', hidden: true },
    ],
  },
  {
    id: 'kuriaki',
    name: 'Kuriaki',
    tag: 'Yuzuha · object',
    format: 'fbx',
    source: `${YK}Kuriaki.fbx`,
    description: 'Companion object extracted from Yuzuha',
    rules: [
      {
        match: /MAT_Yuzuha_Body_1|MAT_Yuzuha_Body_2/i,
        preset: 'cloth',
        tex: set(YK, 'Yuzuha_Body_Map1', `${YK}Eff_MatCap_043.png`),
      },
      { match: /MAT_HairShadow/i, preset: 'face', hidden: true },
    ],
  },
  {
    id: 'kay',
    name: 'Kay',
    tag: 'GLB rig',
    format: 'glb',
    source: `${M}Kay/source/kay.glb`,
    fallbackSource: 'https://raw.githubusercontent.com/kaitran225/mmkd-render/main/model/Kay/source/kay.glb',
    flipY: true,
    description: 'Kay (Rave urbaine & Gui) — textured GLB rig',
    rules: [
      { match: /^Cloth1(?:\.001)?$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_01_D.png` }, doubleSided: true },
      { match: /^Cloth1Alpha$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_01_D.png` }, transparent: true, alphaTest: 0.05, doubleSided: true, overrides: { iridescence: 0.65 } },
      { match: /^Cloth2(?:\.001)?$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_02_D.png` }, doubleSided: true },
      { match: /^Cloth2Alpha$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_02_D.png` }, transparent: true, alphaTest: 0.05, doubleSided: true, overrides: { opacity: 0.95, iridescence: 0.72 } },
      { match: /^\.002_1$/i, preset: 'hair', tex: { d: `${M}Kay/textures/T_actor_sweetpie_hair_01_D.png` }, doubleSided: true },
      { match: /^\.002_2$/i, preset: 'skin', tex: { d: `${M}Kay/textures/T_actor_sweetpie_body_01_D.png` } },
      { match: /^\.002_0$|^HL\.001$/i, preset: 'eye', tex: { d: `${M}Kay/textures/T_actor_sweetpie_iris_01_D.png` }, overrides: { unlit: 0.92, emissiveBoost: 0.25 } },
      {
        match: /^\.00[12]$|^material$|^\.001_0$|^\.001_1$/i,
        preset: 'face',
        tex: { d: `${M}Kay/textures/T_actor_sweetpie_face_01_D.png` },
        doubleSided: true,
      },
      { match: /.*/, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_body_01_D.png` } },
    ],
  },
];
