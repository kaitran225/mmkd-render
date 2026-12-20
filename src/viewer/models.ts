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
}

export const PRESETS: Record<Preset, PresetParams> = {
  face: {
    litVal: 1.06,
    shadowVal: 0.84,
    shadowSat: 1.1,
    shadowSoft: 2.6,
    shadowTh: 0.08,
    normalStrength: 0.0,
    specStrength: 0.04,
    specPower: 24,
    rimStrength: 0.26,
    rimOffset: 0.0,
    ambient: 1.0,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.55,
    gradMix: 0.85,
  },
  eye: {
    litVal: 1.05,
    shadowVal: 0.85,
    shadowSat: 1.1,
    shadowSoft: 2.0,
    shadowTh: 0.1,
    normalStrength: 0.0,
    specStrength: 0.3,
    specPower: 48,
    rimStrength: 0.3,
    rimOffset: 0.0,
    ambient: 1.0,
    unlit: 0.5,
    alphaCutoff: 0.35,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.3,
    gradMix: 0.6,
  },
  skin: {
    litVal: 1.08,
    shadowVal: 0.8,
    shadowSat: 1.15,
    shadowSoft: 1.9,
    shadowTh: 0.04,
    normalStrength: 0.65,
    specStrength: 0.2,
    specPower: 32,
    rimStrength: 0.45,
    rimOffset: 0.0,
    ambient: 0.98,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.45,
    gradMix: 0.7,
  },
  hair: {
    litVal: 1.16,
    shadowVal: 0.62,
    shadowSat: 1.26,
    shadowSoft: 1.0,
    shadowTh: 0.0,
    normalStrength: 0.85,
    specStrength: 1.15,
    specPower: 64,
    rimStrength: 0.95,
    rimOffset: 0.0,
    ambient: 0.95,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.18,
    gradMix: 0.25,
  },
  cloth: {
    litVal: 1.14,
    shadowVal: 0.66,
    shadowSat: 1.2,
    shadowSoft: 1.0,
    shadowTh: 0.0,
    normalStrength: 1.0,
    specStrength: 0.5,
    specPower: 32,
    rimStrength: 0.8,
    rimOffset: 0.0,
    ambient: 0.9,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.2,
    gradMix: 0.3,
  },
  weapon: {
    litVal: 1.18,
    shadowVal: 0.55,
    shadowSat: 1.22,
    shadowSoft: 0.8,
    shadowTh: -0.04,
    normalStrength: 1.0,
    specStrength: 1.15,
    specPower: 64,
    rimStrength: 1.05,
    rimOffset: 0.0,
    ambient: 0.9,
    unlit: 0.0,
    alphaCutoff: 0.0,
    opacity: 1.0,
    lightMapStrength: 0.0,
    wrap: 0.08,
    gradMix: 0.15,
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
        tex: { d: `${Y}Yuzuha_Face_D.png`, matcap: `${Y}Eff_MatCap_043.png` },
      },
      {
        match: /MAT_Yuzuha_Eyebrows/i,
        preset: 'eye',
        tex: { d: `${Y}Yuzuha_Face_D.png` },
        alphaTest: 0.02,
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
    flipY: true,
    description: 'Kay (Rave urbaine & Gui) — textured GLB rig',
    rules: [
      { match: /^Cloth1(?:\.001)?$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_01_D.png` }, doubleSided: true },
      { match: /^Cloth1Alpha$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_01_D.png` }, transparent: true, alphaTest: 0.05, doubleSided: true },
      { match: /^Cloth2(?:\.001)?$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_02_D.png` }, doubleSided: true },
      { match: /^Cloth2Alpha$/i, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_cloth_02_D.png` }, transparent: true, alphaTest: 0.05, doubleSided: true, overrides: { opacity: 0.95 } },
      { match: /^\.002_1$/i, preset: 'hair', tex: { d: `${M}Kay/textures/T_actor_sweetpie_hair_01_D.png` }, doubleSided: true },
      { match: /^\.002_2$/i, preset: 'skin', tex: { d: `${M}Kay/textures/T_actor_sweetpie_body_01_D.png` } },
      { match: /^\.002_0$|^HL\.001$/i, preset: 'eye', tex: { d: `${M}Kay/textures/T_actor_sweetpie_iris_01_D.png` }, overrides: { unlit: 1.0 } },
      {
        match: /^\.00[12]$|^material$|^\.001_0$|^\.001_1$/i,
        preset: 'face',
        tex: { d: `${M}Kay/textures/T_actor_sweetpie_face_01_D.png` },
      },
      { match: /.*/, preset: 'cloth', tex: { d: `${M}Kay/textures/T_actor_sweetpie_body_01_D.png` } },
    ],
  },
];
