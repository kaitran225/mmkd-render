import * as THREE from 'three';

/**
 * Energetic procedural skeletal + facial animation builder modeled on the
 * template in server/index.mjs + server/blender/animate_model.py (`find_bone`,
 * `key_rot`, `key_loc`, 30 fps seamless loops).
 *
 * Rotations and translations are authored in character-aligned rest space:
 *   +X = character's left,  +Y = up,  +Z = forward (facing camera)
 *
 * Right-hand rule quick reference:
 *   - Torso/Head/Neck/Ears (+Y): +rx bows/nods forward, +ry turns left, +rz tilts right
 *   - Legs/Knees/Ankles (-Y):    -rx swings forward, +rx swings/bends back, +rx points toe down
 *   - Left Arm/Elbow (+X,-Y):    +rz raises up, -rz lowers to side, -ry swings forward
 *   - Right Arm/Elbow (-X,-Y):   -rz raises up, +rz lowers to side, +ry swings forward
 *   - Raised arm (+Y):           +rx pitches forward in front of head/face
 *   - Tail (-Z):                 +rx curls upward, +ry wags right, -ry wags left
 */

export const ANIM_FPS = 30;

export interface CuteAnimationMeta {
  id: string;
  name: string;
  duration: number;
}

export type Vec3 = [number, number, number];

export interface BoneRest {
  bone: THREE.Object3D;
  localQuat: THREE.Quaternion;
  localPos: THREE.Vector3;
  charQuat: THREE.Quaternion;
  charQuatInv: THREE.Quaternion;
  parentCharQuatInv: THREE.Quaternion;
  parentScale: THREE.Vector3;
}

export interface RigFinder {
  findBone(...patterns: string[]): THREE.Object3D | null;
  findBones(pattern: RegExp): THREE.Object3D[];
  getRest(bone: THREE.Object3D): BoneRest;
}

interface ClipBuilder {
  findBone(...patterns: string[]): THREE.Object3D | null;
  findBones(pattern: RegExp): THREE.Object3D[];
  keyRot(bone: THREE.Object3D | null, frame: number, deg: Vec3): void;
  keyLoc(bone: THREE.Object3D | null, frame: number, meters: Vec3): void;
  keyChainWave(
    chain: THREE.Object3D[],
    frame: number,
    baseDeg: Vec3,
    ampDeg: Vec3,
    phaseRad: number,
    lagPerJoint?: number,
    taper?: number,
  ): void;
  build(name: string, totalFrames: number): THREE.AnimationClip;
}

const _euler = new THREE.Euler();
const _deltaQ = new THREE.Quaternion();
const _tmpQ = new THREE.Quaternion();
const _tmpV = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _worldScale = new THREE.Vector3();
const _parentWorldQ = new THREE.Quaternion();
const _parentWorldS = new THREE.Vector3();

function deg2rad(d: number): number {
  return (d * Math.PI) / 180;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function easeInOut(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** Smooth 0 -> 1 -> 0 envelope with plateau hold for cute expressive poses. */
function poseEnv(t: number, riseEnd = 0.18, fallStart = 0.82): number {
  if (t <= 0 || t >= 1) return 0;
  if (t < riseEnd) return easeInOut(t / riseEnd);
  if (t > fallStart) return easeInOut((1 - t) / (1 - fallStart));
  return 1;
}

/** Quick snappy eye-blink pulse (0 open -> 1 closed -> 0 open) centered at `center`. */
function blinkPulse(t: number, center: number, width = 0.085): number {
  const d = Math.abs(t - center) / Math.max(0.01, width * 0.5);
  if (d >= 1) return 0;
  return easeInOut(1 - d);
}

/** Snappy anime spring wave with slight overshoot feel. */
function snappy(s: number): number {
  return Math.sin(s) + 0.16 * Math.sin(s * 3);
}

export function createRigFinder(rootObject: THREE.Object3D): RigFinder {
  rootObject.updateMatrixWorld(true);

  const rootWorldQ = new THREE.Quaternion();
  rootObject.getWorldQuaternion(rootWorldQ);
  const rootWorldQInv = rootWorldQ.clone().invert();

  const allNodes: THREE.Object3D[] = [];
  const byName = new Map<string, THREE.Object3D>();
  rootObject.traverse((o) => {
    allNodes.push(o);
    if (o.name && !byName.has(o.name)) {
      byName.set(o.name, o);
    }
  });

  const restCache = new Map<THREE.Object3D, BoneRest>();
  const getRest = (bone: THREE.Object3D): BoneRest => {
    let r = restCache.get(bone);
    if (r) return r;
    const boneWorldQ = new THREE.Quaternion();
    bone.getWorldQuaternion(boneWorldQ);
    const charQuat = rootWorldQInv.clone().multiply(boneWorldQ);
    const charQuatInv = charQuat.clone().invert();

    const parent = bone.parent;
    if (parent) {
      parent.matrixWorld.decompose(_worldPos, _parentWorldQ, _parentWorldS);
      const parentCharQ = rootWorldQInv.clone().multiply(_parentWorldQ);
      const parentCharQuatInv = parentCharQ.clone().invert();
      r = {
        bone,
        localQuat: bone.quaternion.clone(),
        localPos: bone.position.clone(),
        charQuat,
        charQuatInv,
        parentCharQuatInv,
        parentScale: new THREE.Vector3(
          Math.abs(_parentWorldS.x) || 1,
          Math.abs(_parentWorldS.y) || 1,
          Math.abs(_parentWorldS.z) || 1,
        ),
      };
    } else {
      bone.matrixWorld.decompose(_worldPos, _parentWorldQ, _worldScale);
      r = {
        bone,
        localQuat: bone.quaternion.clone(),
        localPos: bone.position.clone(),
        charQuat,
        charQuatInv,
        parentCharQuatInv: new THREE.Quaternion(),
        parentScale: new THREE.Vector3(1, 1, 1),
      };
    }
    restCache.set(bone, r);
    return r;
  };

  const findBone = (...patterns: string[]): THREE.Object3D | null => {
    for (const p of patterns) {
      const exact = byName.get(p);
      if (exact) return exact;
    }
    for (const p of patterns) {
      try {
        const rx = new RegExp(p, 'i');
        for (const n of allNodes) {
          if (n.name && rx.test(n.name) && !/Bip002/i.test(n.name)) return n;
        }
      } catch {
        // ignore invalid regex
      }
    }
    return null;
  };

  const findBones = (pattern: RegExp): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [];
    for (const n of allNodes) {
      if (n.name && pattern.test(n.name) && !/Bip002/i.test(n.name)) out.push(n);
    }
    return out;
  };

  return { findBone, findBones, getRest };
}

function createClipBuilder(rootObject: THREE.Object3D): ClipBuilder {
  const { findBone, findBones, getRest } = createRigFinder(rootObject);
  const rotTracks = new Map<THREE.Object3D, Map<number, THREE.Quaternion>>();
  const locTracks = new Map<THREE.Object3D, Map<number, THREE.Vector3>>();

  const keyRot = (bone: THREE.Object3D | null, frame: number, deg: Vec3): void => {
    if (!bone) return;
    const r = getRest(bone);
    _euler.set(deg2rad(deg[0]), deg2rad(deg[1]), deg2rad(deg[2]), 'XYZ');
    _deltaQ.setFromEuler(_euler);
    _tmpQ.copy(r.charQuatInv).multiply(_deltaQ).multiply(r.charQuat);
    const q = r.localQuat.clone().multiply(_tmpQ);

    let frames = rotTracks.get(bone);
    if (!frames) {
      frames = new Map();
      rotTracks.set(bone, frames);
    }
    frames.set(frame, q);
  };

  const keyLoc = (bone: THREE.Object3D | null, frame: number, meters: Vec3): void => {
    if (!bone) return;
    const r = getRest(bone);
    _tmpV.set(meters[0], meters[1], meters[2]).applyQuaternion(r.parentCharQuatInv);
    _tmpV.set(_tmpV.x / r.parentScale.x, _tmpV.y / r.parentScale.y, _tmpV.z / r.parentScale.z);
    const pos = r.localPos.clone().add(_tmpV);

    let frames = locTracks.get(bone);
    if (!frames) {
      frames = new Map();
      locTracks.set(bone, frames);
    }
    frames.set(frame, pos);
  };

  const keyChainWave = (
    chain: THREE.Object3D[],
    frame: number,
    baseDeg: Vec3,
    ampDeg: Vec3,
    phaseRad: number,
    lagPerJoint = 0.28,
    taper = 0.95,
  ): void => {
    if (!chain.length) return;
    const count = Math.min(chain.length, 22);
    const norm = 1 / Math.max(1, count * 0.4);
    for (let i = 0; i < count; i++) {
      const w = Math.pow(taper, i) * norm;
      const s = Math.sin(phaseRad - i * lagPerJoint);
      const s2 = Math.cos(phaseRad - i * lagPerJoint * 0.85);
      keyRot(chain[i], frame, [
        (baseDeg[0] + ampDeg[0] * s2) * w,
        (baseDeg[1] + ampDeg[1] * s) * w,
        (baseDeg[2] + ampDeg[2] * s) * w,
      ]);
    }
  };

  const build = (name: string, totalFrames: number): THREE.AnimationClip => {
    const tracks: THREE.KeyframeTrack[] = [];

    for (const [bone, frameMap] of rotTracks.entries()) {
      const sorted = [...frameMap.entries()].sort((a, b) => a[0] - b[0]);
      if (!sorted.length) continue;
      const times = new Float32Array(sorted.length);
      const values = new Float32Array(sorted.length * 4);
      let prevX = 0;
      let prevY = 0;
      let prevZ = 0;
      let prevW = 1;
      for (let i = 0; i < sorted.length; i++) {
        times[i] = (sorted[i][0] - 1) / ANIM_FPS;
        let { x, y, z, w } = sorted[i][1];
        if (i > 0 && x * prevX + y * prevY + z * prevZ + w * prevW < 0) {
          x = -x;
          y = -y;
          z = -z;
          w = -w;
        }
        prevX = x;
        prevY = y;
        prevZ = z;
        prevW = w;
        values[i * 4] = x;
        values[i * 4 + 1] = y;
        values[i * 4 + 2] = z;
        values[i * 4 + 3] = w;
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.uuid}.quaternion`, times, values));
    }

    for (const [bone, frameMap] of locTracks.entries()) {
      const sorted = [...frameMap.entries()].sort((a, b) => a[0] - b[0]);
      if (!sorted.length) continue;
      const times = new Float32Array(sorted.length);
      const values = new Float32Array(sorted.length * 3);
      for (let i = 0; i < sorted.length; i++) {
        times[i] = (sorted[i][0] - 1) / ANIM_FPS;
        const p = sorted[i][1];
        values[i * 3] = p.x;
        values[i * 3 + 1] = p.y;
        values[i * 3 + 2] = p.z;
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${bone.uuid}.position`, times, values));
    }

    const duration = Math.max(0.05, (totalFrames - 1) / ANIM_FPS);
    return new THREE.AnimationClip(name, duration, tracks);
  };

  return { findBone, findBones, keyRot, keyLoc, keyChainWave, build };
}

export interface FaceRig {
  eyeBallL: THREE.Object3D | null;
  eyeBallR: THREE.Object3D | null;
  upperLidL: THREE.Object3D[];
  upperLidR: THREE.Object3D[];
  lowerLidL: THREE.Object3D[];
  lowerLidR: THREE.Object3D[];
  cornerLidL: THREE.Object3D[];
  cornerLidR: THREE.Object3D[];
  lidFoldL: THREE.Object3D | null;
  lidFoldR: THREE.Object3D | null;
  browsL: THREE.Object3D[];
  browsR: THREE.Object3D[];
  lipCornerL: THREE.Object3D | null;
  lipCornerR: THREE.Object3D | null;
  upperLipL: THREE.Object3D[];
  upperLipR: THREE.Object3D[];
  upperLipMid: THREE.Object3D | null;
  lowerLipL: THREE.Object3D[];
  lowerLipR: THREE.Object3D[];
  lowerLipMid: THREE.Object3D | null;
  jaw: THREE.Object3D | null;
  toothLower: THREE.Object3D | null;
  toothUpper: THREE.Object3D | null;
  cheeksL: THREE.Object3D[];
  cheeksR: THREE.Object3D[];
}

export interface HumanoidRig {
  hips: THREE.Object3D | null;
  spine: THREE.Object3D | null;
  chest: THREE.Object3D | null;
  neck: THREE.Object3D | null;
  head: THREE.Object3D | null;
  lShoulder: THREE.Object3D | null;
  lArm: THREE.Object3D | null;
  lElbow: THREE.Object3D | null;
  lWrist: THREE.Object3D | null;
  rShoulder: THREE.Object3D | null;
  rArm: THREE.Object3D | null;
  rElbow: THREE.Object3D | null;
  rWrist: THREE.Object3D | null;
  lLeg: THREE.Object3D | null;
  lKnee: THREE.Object3D | null;
  lAnkle: THREE.Object3D | null;
  rLeg: THREE.Object3D | null;
  rKnee: THREE.Object3D | null;
  rAnkle: THREE.Object3D | null;
  lEar: THREE.Object3D | null;
  lEarMid: THREE.Object3D | null;
  rEar: THREE.Object3D | null;
  rEarMid: THREE.Object3D | null;
  tail: THREE.Object3D[];
  lFingers: THREE.Object3D[];
  rFingers: THREE.Object3D[];
  lIndex: THREE.Object3D[];
  rIndex: THREE.Object3D[];
  lThumb: THREE.Object3D[];
  rThumb: THREE.Object3D[];
  face: FaceRig;
  /** Kay rests in a ~53.6° A-pose; drop arms cleanly by ~43° to sit naturally at her sides. */
  armRestDrop: number;
}

export function mapRig(b: Pick<RigFinder, 'findBone' | 'findBones'>, isKay: boolean): HumanoidRig {
  const tail = b
    .findBones(/^Tail_Jnt\d+/i)
    .sort((a, c) => {
      const na = parseInt(a.name.match(/Tail_Jnt(\d+)/i)?.[1] ?? '0', 10);
      const nc = parseInt(c.name.match(/Tail_Jnt(\d+)/i)?.[1] ?? '0', 10);
      return na - nc;
    });

  const sortByNum = (list: THREE.Object3D[], rx: RegExp) =>
    list.sort((a, c) => {
      const na = parseInt(a.name.match(rx)?.[1] ?? '0', 10);
      const nc = parseInt(c.name.match(rx)?.[1] ?? '0', 10);
      return na - nc;
    });

  const face: FaceRig = {
    eyeBallL: b.findBone('^Eye_L_013$', '^Eye_L_'),
    eyeBallR: b.findBone('^Eye_R_014$', '^Eye_R_'),
    // Parent eyelid ring bones only (so child bones follow once without double-translate)
    upperLidL: [
      ...b.findBones(/^(Eye2|Eye4|Eye6)_L_/i),
      ...b.findBones(/^Eyelashes[12]_L_/i),
    ],
    upperLidR: [
      ...b.findBones(/^(Eye2|Eye4|Eye6)_R_/i),
      ...b.findBones(/^Eyelashes[12]_R_/i),
    ],
    lowerLidL: [
      ...b.findBones(/^(Eye10|Eye11|Eye12)_L_/i),
      ...b.findBones(/^EyeLine[123]_L_/i),
    ],
    lowerLidR: [
      ...b.findBones(/^(Eye10|Eye11|Eye12)_R_/i),
      ...b.findBones(/^EyeLine[123]_R_/i),
    ],
    cornerLidL: b.findBones(/^(Eye13|Eye8)_L_/i),
    cornerLidR: b.findBones(/^(Eye13|Eye8)_R_/i),
    lidFoldL: b.findBone('^EyeLidLf01Joint_'),
    lidFoldR: b.findBone('^EyeLidRt01Joint_'),
    browsL: sortByNum(b.findBones(/^EyebrowStrand[1-5]_L_/i), /EyebrowStrand(\d+)/i),
    browsR: sortByNum(b.findBones(/^EyebrowStrand[1-5]_R_/i), /EyebrowStrand(\d+)/i),
    lipCornerL: b.findBone('^LipL1Joint_'),
    lipCornerR: b.findBone('^LipR1Joint_'),
    upperLipL: sortByNum(b.findBones(/^BeakUpper[1-7]_L_/i), /BeakUpper(\d+)/i),
    upperLipR: sortByNum(b.findBones(/^BeakUpper[1-7]_R_/i), /BeakUpper(\d+)/i),
    upperLipMid: b.findBone('^BeakUpperMiddle_'),
    lowerLipL: sortByNum(b.findBones(/^BeakLower[1-7]_L_/i), /BeakLower(\d+)/i),
    lowerLipR: sortByNum(b.findBones(/^BeakLower[1-7]_R_/i), /BeakLower(\d+)/i),
    lowerLipMid: b.findBone('^BeakLowerMiddle_'),
    jaw: b.findBone('^FaceMdJawDnJoint_'),
    toothLower: b.findBone('^ToothLower_'),
    toothUpper: b.findBone('^ToothUpper_'),
    cheeksL: b.findBones(/^FaceLfCheekOt(Up|In|Joint)/i),
    cheeksR: b.findBones(/^FaceRtCheekOt(Up|In|Joint)/i),
  };

  return {
    hips: b.findBone('^Hips_07$', '^Bip001 Pelvis$', '^Hips_', '^Skn_Kur_Spine_01$', 'Pelvis'),
    spine: b.findBone('^Spine_08$', '^Bip001 Spine1$', '^Bip001 Spine$', '^Skn_Kur_Spine_02$'),
    chest: b.findBone('^Chest_010$', '^Bip001 Spine2$', '^UpperBody1_09$', '^Chest_'),
    neck: b.findBone('^Neck_011$', '^Bip001 Neck$', '^Skn_Kur_Neck$'),
    head: b.findBone('^Head_012$', '^Bip001 Head$', '^Skn_Kur_Head$'),

    lShoulder: b.findBone('^Left[\\s_]shoulder_', '^Bip001[\\s_]L[\\s_]Clavicle$', '^Skn_L_Kur_Clavicle$'),
    lArm: b.findBone('^Left[\\s_]arm_', '^Bip001[\\s_]L[\\s_]UpperArm$', '^Skn_L_Kur_Arm_01$'),
    lElbow: b.findBone('^Left[\\s_]elbow_', '^Bip001[\\s_]L[\\s_]Forearm$', '^Skn_L_Kur_Arm_02$'),
    lWrist: b.findBone('^Left[\\s_]wrist_', '^Bip001[\\s_]L[\\s_]Hand$', '^Skn_L_Kur_Arm_03$'),

    rShoulder: b.findBone('^Right[\\s_]shoulder_', '^Bip001[\\s_]R[\\s_]Clavicle$', '^Skn_R_Kur_Clavicle$'),
    rArm: b.findBone('^Right[\\s_]arm_', '^Bip001[\\s_]R[\\s_]UpperArm$', '^Skn_R_Kur_Arm_01$'),
    rElbow: b.findBone('^Right[\\s_]elbow_', '^Bip001[\\s_]R[\\s_]Forearm$', '^Skn_R_Kur_Arm_02$'),
    rWrist: b.findBone('^Right[\\s_]wrist_', '^Bip001[\\s_]R[\\s_]Hand$', '^Skn_R_Kur_Arm_03$'),

    lLeg: b.findBone('^Left[\\s_]leg_', '^Bip001[\\s_]L[\\s_]Thigh$', '^Skn_L_Kur_Leg_01$'),
    lKnee: b.findBone('^Left[\\s_]knee_', '^Bip001[\\s_]L[\\s_]Calf$', '^Skn_L_Kur_Leg_02$'),
    lAnkle: b.findBone('^Left[\\s_]ankle_', '^Bip001[\\s_]L[\\s_]Foot$', '^Skn_L_Kur_Leg_03$'),

    rLeg: b.findBone('^Right[\\s_]leg_', '^Bip001[\\s_]R[\\s_]Thigh$', '^Skn_R_Kur_Leg_01$'),
    rKnee: b.findBone('^Right[\\s_]knee_', '^Bip001[\\s_]R[\\s_]Calf$', '^Skn_R_Kur_Leg_02$'),
    rAnkle: b.findBone('^Right[\\s_]ankle_', '^Bip001[\\s_]R[\\s_]Foot$', '^Skn_R_Kur_Leg_03$'),

    lEar: b.findBone('^Ear_L_Animal_A_01_023$', '^Ear_L_Animal_A_01_'),
    lEarMid: b.findBone('^Ear_L_Animal_A_02_026$', '^Ear_L_Animal_A_02_'),
    rEar: b.findBone('^Ear_R_Animal_A_01_030$', '^Ear_R_Animal_A_01_'),
    rEarMid: b.findBone('^Ear_R_Animal_A_02_033$', '^Ear_R_Animal_A_02_'),

    tail,
    lFingers: b.findBones(/^(MiddleFinger|RingFinger|LittleFinger)[12]_L_/i),
    rFingers: b.findBones(/^(MiddleFinger|RingFinger|LittleFinger)[12]_R_/i),
    lIndex: b.findBones(/^IndexFinger[12]_L_/i),
    rIndex: b.findBones(/^IndexFinger[12]_R_/i),
    lThumb: b.findBones(/^Thumb[12]_L_/i),
    rThumb: b.findBones(/^Thumb[12]_R_/i),
    face,
    armRestDrop: isKay ? 43 : 0,
  };
}

export interface FaceExpr {
  blinkL?: number;      // 0..1 close left eye
  blinkR?: number;      // 0..1 close right eye
  smileEyes?: number;   // 0..1 happy crescent ^ ^ eyes
  wideEyes?: number;    // 0..1 excited wide eyes
  smile?: number;       // 0..1 upturned smile corners
  mouthOpen?: number;   // 0..1 open happy/laugh/yawn mouth
  pout?: number;        // 0..1 cute kiss / "o" mouth
  browUp?: number;      // -1..+1 raise/lower brows
  browShy?: number;     // 0..1 inner brows raised (cute/shy/worried)
  gazeX?: number;       // -1..+1 horizontal eye gaze (+X = left)
  gazeY?: number;       // -1..+1 vertical eye gaze (+Y = up)
}

/** Shared facial rig solver (head-aligned degree rotations & meter offsets). */
export function forEachFaceTransform(
  rig: HumanoidRig,
  expr: FaceExpr,
  onRot: (bone: THREE.Object3D | null, deg: Vec3) => void,
  onLoc: (bone: THREE.Object3D | null, meters: Vec3) => void,
): void {
  const f = rig.face;
  const blL = clamp01(expr.blinkL ?? 0);
  const blR = clamp01(expr.blinkR ?? 0);
  const smE = clamp01(expr.smileEyes ?? 0);
  const wide = clamp01(expr.wideEyes ?? 0);
  const smile = clamp01(expr.smile ?? 0);
  const open = clamp01(expr.mouthOpen ?? 0);
  const pout = clamp01(expr.pout ?? 0);
  const browUp = expr.browUp ?? 0;
  const browShy = clamp01(expr.browShy ?? 0);
  const gazeX = expr.gazeX ?? 0;
  const gazeY = expr.gazeY ?? 0;

  // Eyeball gaze tracking
  onRot(f.eyeBallL, [-gazeY * 12, gazeX * 14, 0]);
  onRot(f.eyeBallR, [-gazeY * 12, gazeX * 14, 0]);

  // Eyelids: drop upper ring strongly for blink/wink/happy crescent, lift slightly when excited
  const upL = -0.0175 * blL - 0.0042 * smE + 0.0038 * wide * (1 - blL);
  const upR = -0.0175 * blR - 0.0042 * smE + 0.0038 * wide * (1 - blR);
  const loL = 0.0052 * blL + 0.0068 * smE - 0.0018 * wide;
  const loR = 0.0052 * blR + 0.0068 * smE - 0.0018 * wide;
  const corL = -0.0045 * blL + 0.002 * smE;
  const corR = -0.0045 * blR + 0.002 * smE;

  for (const bone of f.upperLidL) onLoc(bone, [0, upL, 0.0012 * blL]);
  for (const bone of f.upperLidR) onLoc(bone, [0, upR, 0.0012 * blR]);
  for (const bone of f.lowerLidL) onLoc(bone, [0, loL, 0.0008 * smE]);
  for (const bone of f.lowerLidR) onLoc(bone, [0, loR, 0.0008 * smE]);
  for (const bone of f.cornerLidL) onLoc(bone, [0, corL, 0]);
  for (const bone of f.cornerLidR) onLoc(bone, [0, corR, 0]);
  onLoc(f.lidFoldL, [0, upL * 0.48, 0]);
  onLoc(f.lidFoldR, [0, upR * 0.48, 0]);

  // Cheeks lift gently on smiles / laughing eyes
  const cheekY = 0.0038 * Math.max(smile, smE);
  for (const bone of f.cheeksL) onLoc(bone, [0.0012 * smile, cheekY, 0.0015 * Math.max(smile, smE)]);
  for (const bone of f.cheeksR) onLoc(bone, [-0.0012 * smile, cheekY, 0.0015 * Math.max(smile, smE)]);

  // Eyebrows: 5 strands from inner (i=0) to outer (i=4)
  for (let i = 0; i < f.browsL.length; i++) {
    const t = f.browsL.length > 1 ? i / (f.browsL.length - 1) : 0.5;
    const y = 0.0065 * browUp + 0.0045 * wide + (0.006 * (1 - t) - 0.0035 * t) * browShy - 0.003 * blL * (1 - wide);
    onLoc(f.browsL[i], [0, y, 0.0005 * browUp]);
  }
  for (let i = 0; i < f.browsR.length; i++) {
    const t = f.browsR.length > 1 ? i / (f.browsR.length - 1) : 0.5;
    const y = 0.0065 * browUp + 0.0045 * wide + (0.006 * (1 - t) - 0.0035 * t) * browShy - 0.003 * blR * (1 - wide);
    onLoc(f.browsR[i], [0, y, 0.0005 * browUp]);
  }

  // Mouth corners: smile lifts outward/up & gently forward so teeth stay cleanly behind lips
  const cX = 0.0036 * smile - 0.0052 * pout;
  const cY = 0.0052 * smile - 0.0014 * open + 0.0012 * pout;
  const cZ = 0.0032 * pout + 0.0018 * smile;
  onLoc(f.lipCornerL, [cX, cY, cZ]);
  onLoc(f.lipCornerR, [-cX, cY, cZ]);

  // Upper lip curve (1 = corner -> 7 = center)
  for (let i = 0; i < f.upperLipL.length; i++) {
    const midW = (i + 1) / Math.max(1, f.upperLipL.length);
    const edgeW = 1 - midW;
    const x = (0.003 * smile - 0.0042 * pout) * edgeW;
    const y = 0.0048 * smile * edgeW + 0.0042 * open * midW + 0.0012 * pout * midW;
    const z = 0.0028 * pout + 0.0022 * smile + 0.0014 * open;
    onLoc(f.upperLipL[i], [x, y, z]);
  }
  for (let i = 0; i < f.upperLipR.length; i++) {
    const midW = (i + 1) / Math.max(1, f.upperLipR.length);
    const edgeW = 1 - midW;
    const x = (-0.003 * smile + 0.0042 * pout) * edgeW;
    const y = 0.0048 * smile * edgeW + 0.0042 * open * midW + 0.0012 * pout * midW;
    const z = 0.0028 * pout + 0.0022 * smile + 0.0014 * open;
    onLoc(f.upperLipR[i], [x, y, z]);
  }
  onLoc(f.upperLipMid, [0, 0.0045 * open + 0.0012 * pout + 0.001 * smile, 0.0032 * pout + 0.0024 * smile + 0.0014 * open]);

  // Lower lip + jaw drop for cheerful open "D" smile, "nya!", laughs & yawns
  const lowerSmileLift = smile * (1 - open * 0.72);
  for (let i = 0; i < f.lowerLipL.length; i++) {
    const midW = (i + 1) / Math.max(1, f.lowerLipL.length);
    const edgeW = 1 - midW;
    const x = (0.0028 * smile - 0.0042 * pout) * edgeW;
    const y = 0.0038 * lowerSmileLift * edgeW - 0.0125 * open * (0.32 + 0.68 * midW) - 0.0042 * pout * midW;
    const z = 0.0028 * pout + 0.0022 * smile - 0.0012 * open;
    onLoc(f.lowerLipL[i], [x, y, z]);
  }
  for (let i = 0; i < f.lowerLipR.length; i++) {
    const midW = (i + 1) / Math.max(1, f.lowerLipR.length);
    const edgeW = 1 - midW;
    const x = (-0.0028 * smile + 0.0042 * pout) * edgeW;
    const y = 0.0038 * lowerSmileLift * edgeW - 0.0125 * open * (0.32 + 0.68 * midW) - 0.0042 * pout * midW;
    const z = 0.0028 * pout + 0.0022 * smile - 0.0012 * open;
    onLoc(f.lowerLipR[i], [x, y, z]);
  }
  onLoc(f.lowerLipMid, [0, -0.0138 * open - 0.0048 * pout + 0.001 * lowerSmileLift, 0.003 * pout + 0.002 * smile - 0.0012 * open]);
  onLoc(f.jaw, [0, -0.0085 * open - 0.0025 * pout, -0.002 * open]);
  const teethBack = -0.0032 - 0.0006 * open;
  onLoc(f.toothLower, [0, -0.0105 * open, teethBack]);
  onLoc(f.toothUpper, [0, 0.0016 * open, teethBack]);
}

/** Animates Kay's 91-bone facial rig cleanly in head-aligned meter offsets. */
function keyFace(b: ClipBuilder, rig: HumanoidRig, frame: number, expr: FaceExpr): void {
  forEachFaceTransform(
    rig,
    expr,
    (bone, deg) => b.keyRot(bone, frame, deg),
    (bone, meters) => b.keyLoc(bone, frame, meters),
  );
}

/** Natural graceful finger curl (never flat stiff paddles!). */
function keyHandCurl(
  b: ClipBuilder,
  rig: HumanoidRig,
  frame: number,
  leftAmt: number,
  rightAmt: number,
  keepIndexOpen = false,
): void {
  const lc = clamp01(leftAmt);
  const rc = clamp01(rightAmt);
  for (const f of rig.lFingers) b.keyRot(f, frame, [0, 0, -40 * lc]);
  for (const f of rig.rFingers) b.keyRot(f, frame, [0, 0, 40 * rc]);
  if (!keepIndexOpen) {
    for (const f of rig.lIndex) b.keyRot(f, frame, [0, 0, -32 * lc]);
    for (const f of rig.rIndex) b.keyRot(f, frame, [0, 0, 32 * rc]);
  }
  for (const f of rig.lThumb) b.keyRot(f, frame, [0, -16 * lc, -22 * lc]);
  for (const f of rig.rThumb) b.keyRot(f, frame, [0, 16 * rc, 22 * rc]);
}

function keyEars(b: ClipBuilder, rig: HumanoidRig, frame: number, lRx: number, lRz: number, rRx: number, rRz: number): void {
  b.keyRot(rig.lEar, frame, [lRx, 0, lRz]);
  b.keyRot(rig.lEarMid, frame, [lRx * 0.52, 0, lRz * 0.52]);
  b.keyRot(rig.rEar, frame, [rRx, 0, rRz]);
  b.keyRot(rig.rEarMid, frame, [rRx * 0.52, 0, rRz * 0.52]);
}

type AnimRecipe = (b: ClipBuilder, rig: HumanoidRig, f: number, t: number) => void;

interface AnimDef {
  id: string;
  name: string;
  frames: number;
  fn: AnimRecipe;
}

const TAU = Math.PI * 2;

const RECIPES: AnimDef[] = [
  // 01. Happy Idle — lively anime idol idle! Arms relaxed near waist, bouncy knees, hip sway, blinks & smile
  {
    id: 'happy-idle',
    name: '01 · Happy Idle',
    frames: 73,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const w = Math.sin(t * TAU);
      const wLag = Math.sin(t * TAU - 0.55);
      const bounce = Math.abs(Math.sin(t * TAU * 2));
      const blink = Math.max(blinkPulse(t, 0.28, 0.11), blinkPulse(t, 0.78, 0.11));
      const twitch = Math.pow(Math.max(0, Math.sin(t * TAU * 2 - 0.6)), 8);

      b.keyLoc(r.hips, f, [0.036 * w, -0.022 * (1 - bounce) + 0.012 * bounce, 0.008 * bounce]);
      b.keyRot(r.hips, f, [3 * (1 - bounce), 9 * w, -6.5 * w]);
      b.keyRot(r.spine, f, [3.5 * (1 - bounce), -6 * wLag, 4.5 * wLag]);
      b.keyRot(r.chest, f, [-3 * bounce, -5 * wLag, 4 * wLag]);
      b.keyRot(r.neck, f, [2 * (1 - bounce), 3 * wLag, -3.5 * wLag]);
      b.keyRot(r.head, f, [3 * (1 - bounce) - 2 * bounce, -5 * wLag, -9 * wLag]);

      // Bouncy knees & natural contrapposto weight shift
      b.keyRot(r.lLeg, f, [-6 * (1 - bounce) - 4 * Math.max(0, w), 0, -3 * Math.max(0, w)]);
      b.keyRot(r.lKnee, f, [14 * (1 - bounce) + 8 * Math.max(0, w), 0, 0]);
      b.keyRot(r.rLeg, f, [-6 * (1 - bounce) - 4 * Math.max(0, -w), 0, 3 * Math.max(0, -w)]);
      b.keyRot(r.rKnee, f, [14 * (1 - bounce) + 8 * Math.max(0, -w), 0, 0]);

      // Clavicles bounce joyfully, arms hang cleanly by waist with playful bent elbows!
      b.keyRot(r.lShoulder, f, [0, 0, 5 * bounce + 3 * w]);
      b.keyRot(r.rShoulder, f, [0, 0, -5 * bounce + 3 * w]);
      b.keyRot(r.lArm, f, [-14 - 12 * w, -16 - 8 * wLag, -d + 8 + 7 * bounce]);
      b.keyRot(r.lElbow, f, [-16, -34 - 10 * wLag, -6 + 10 * bounce]);
      b.keyRot(r.lWrist, f, [6 * wLag, 0, -10 + 10 * bounce]);

      b.keyRot(r.rArm, f, [-14 + 12 * w, 16 - 8 * wLag, d - 8 - 7 * bounce]);
      b.keyRot(r.rElbow, f, [-16, 34 - 10 * wLag, 6 - 10 * bounce]);
      b.keyRot(r.rWrist, f, [-6 * wLag, 0, 10 - 10 * bounce]);
      keyHandCurl(b, r, f, 0.48 + 0.14 * bounce, 0.48 + 0.14 * bounce);

      keyEars(b, r, f, 10 * (1 - bounce) + 14 * twitch, -8 * w - 14 * twitch, 10 * (1 - bounce), -8 * w + 8 * bounce);
      b.keyChainWave(r.tail, f, [24, 0, 0], [10, 34, 0], t * TAU * 3, 0.25, 0.95);
      keyFace(b, r, f, {
        blinkL: blink,
        blinkR: blink,
        smileEyes: 0.25 + 0.18 * bounce,
        smile: 0.78 + 0.12 * bounce,
        mouthOpen: 0.02 + 0.06 * bounce,
        browUp: 0.25 * bounce,
        gazeX: -0.25 * wLag,
        gazeY: 0.08 * bounce,
      });
    },
  },

  // 02. Cheerful Wave — energetic raised wave + playful wink + joyful hip bounce
  {
    id: 'cheerful-wave',
    name: '02 · Cheerful Wave',
    frames: 65,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.16, 0.84);
      const wave = snappy(t * TAU * 4);
      const bob = Math.sin(t * TAU * 2);
      const wink = poseEnv(t, 0.24, 0.76);

      b.keyLoc(r.hips, f, [-0.032 * e * bob, 0.022 * Math.abs(bob) * e - 0.015 * (1 - Math.abs(bob)) * e, 0.01 * e]);
      b.keyRot(r.hips, f, [2 * e, -12 * e + 6 * bob * e, 6 * e * bob]);
      b.keyRot(r.spine, f, [-3 * e, -6 * e, -5 * e]);
      b.keyRot(r.chest, f, [-4 * e, -5 * e, -5 * e * bob]);
      b.keyRot(r.head, f, [-2 * e + 3 * bob * e, 8 * e, 12 * e + 5 * wave * e]);

      b.keyRot(r.lKnee, f, [10 * (1 - Math.abs(bob)) * e, 0, 0]);
      b.keyRot(r.rLeg, f, [-10 * e, 0, 3 * e]);
      b.keyRot(r.rKnee, f, [20 * e, 0, 0]);

      // Left hand posed playfully on hip
      b.keyRot(r.lShoulder, f, [0, 0, 6 * e]);
      b.keyRot(r.lArm, f, [4 * e, 8 * e, -d + 22 * e]);
      b.keyRot(r.lElbow, f, [-14 * e, -54 * e, 18 * e]);
      b.keyRot(r.lWrist, f, [0, 0, -14 * e]);

      // Right arm raised cleanly in frame, lively energetic wave
      b.keyRot(r.rShoulder, f, [0, 0, -8 * e]);
      b.keyRot(r.rArm, f, [24 * e, 10 * e, d * (1 - e) - 64 * e + 8 * bob * e]);
      b.keyRot(r.rElbow, f, [14 * e, 12 * e, -46 * e + 24 * wave * e]);
      b.keyRot(r.rWrist, f, [0, 0, -26 * wave * e]);
      keyHandCurl(b, r, f, 0.72 * e, 0.08 * e);

      keyEars(b, r, f, -8 * e + 10 * Math.abs(wave) * e, 12 * e, -8 * e - 10 * wave * e, -12 * e);
      b.keyChainWave(r.tail, f, [28, 0, 0], [12, 42, 0], t * TAU * 4, 0.24, 0.95);
      keyFace(b, r, f, {
        blinkL: wink,
        smileEyes: 0.55 * e,
        wideEyes: 0.35 * e * (1 - wink),
        smile: 0.95 * e,
        mouthOpen: 0.55 * e + 0.15 * Math.abs(bob) * e,
        browUp: 0.55 * e,
        gazeX: 0.18 * bob * e,
      });
    },
  },

  // 03. Cat Paw Bounce — super bouncy "nya!" alternating paws + open D-smile + happy crescent eyes
  {
    id: 'cat-paw-bounce',
    name: '03 · Cat Paw Bounce',
    frames: 55,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.14, 0.86);
      const hop = Math.abs(Math.sin(t * TAU * 2));
      const alt = Math.sin(t * TAU * 2);
      const altLag = Math.sin(t * TAU * 2 - 0.5);

      b.keyLoc(r.hips, f, [0.04 * alt * e, -0.042 * (1 - hop) * e + 0.028 * hop * e, 0.015 * hop * e]);
      b.keyRot(r.hips, f, [8 * e, 10 * alt * e, -7 * alt * e]);
      b.keyRot(r.spine, f, [7 * e, -6 * alt * e, 5 * alt * e]);
      b.keyRot(r.chest, f, [4 * e, 0, 5 * altLag * e]);
      b.keyRot(r.head, f, [-3 * e + 6 * hop * e, -6 * altLag * e, -14 * altLag * e]);

      // Energetic bouncy knee bend
      b.keyRot(r.lLeg, f, [-16 * (1 - hop) * e, 0, -4 * Math.max(0, alt) * e]);
      b.keyRot(r.lKnee, f, [32 * (1 - hop) * e, 0, 0]);
      b.keyRot(r.rLeg, f, [-16 * (1 - hop) * e, 0, 4 * Math.max(0, -alt) * e]);
      b.keyRot(r.rKnee, f, [32 * (1 - hop) * e, 0, 0]);

      // Raised alternating cat paws curled near cheeks!
      b.keyRot(r.lShoulder, f, [0, 0, 8 * e + 5 * alt * e]);
      b.keyRot(r.rShoulder, f, [0, 0, -8 * e + 5 * alt * e]);
      b.keyRot(r.lArm, f, [-56 * e - 16 * alt * e, -34 * e, -d + 22 * e + 12 * alt * e]);
      b.keyRot(r.lElbow, f, [0, -64 * e, 64 * e + 18 * altLag * e]);
      b.keyRot(r.lWrist, f, [46 * e + 18 * altLag * e, 0, 14 * e]);
      b.keyRot(r.rArm, f, [-56 * e + 16 * alt * e, 34 * e, d - 22 * e + 12 * alt * e]);
      b.keyRot(r.rElbow, f, [0, 64 * e, -64 * e + 18 * altLag * e]);
      b.keyRot(r.rWrist, f, [46 * e - 18 * altLag * e, 0, -14 * e]);
      keyHandCurl(b, r, f, 0.92 * e, 0.92 * e);

      keyEars(b, r, f, 18 * hop * e, -18 * alt * e, 18 * (1 - hop) * e, -18 * alt * e);
      b.keyChainWave(r.tail, f, [38, 0, 0], [14, 46, 0], t * TAU * 4, 0.22, 0.95);
      keyFace(b, r, f, {
        smileEyes: 0.9 * e,
        smile: 1.0 * e,
        mouthOpen: 0.62 * e + 0.18 * hop * e,
        browUp: 0.6 * e,
        gazeX: -0.25 * alt * e,
      });
    },
  },

  // 04. Heart Pose — big energetic overhead heart arch + sweet double-blink / smile
  {
    id: 'heart-pose',
    name: '04 · Heart Pose',
    frames: 79,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.18, 0.82);
      const sway = Math.sin(t * TAU * 2);
      const bounce = Math.abs(Math.sin(t * TAU * 2));
      const blink = blinkPulse(t, 0.5, 0.11);

      b.keyLoc(r.hips, f, [0.038 * sway * e, -0.015 * (1 - bounce) * e + 0.016 * bounce * e, 0]);
      b.keyRot(r.hips, f, [-2 * e, 8 * sway * e, -6.5 * sway * e]);
      b.keyRot(r.spine, f, [-3 * e, 0, 4 * sway * e]);
      b.keyRot(r.chest, f, [-4 * e, 0, 4 * sway * e]);
      b.keyRot(r.head, f, [-2 * e, -4 * sway * e, -12 * sway * e]);
      b.keyRot(r.lKnee, f, [10 * (1 - bounce) * e, 0, 0]);
      b.keyRot(r.rKnee, f, [10 * (1 - bounce) * e, 0, 0]);

      // Overhead rounded heart arch held cleanly in front of her head
      b.keyRot(r.lShoulder, f, [0, 0, 12 * e]);
      b.keyRot(r.rShoulder, f, [0, 0, -12 * e]);
      b.keyRot(r.lArm, f, [24 * e, -8 * e, -d * (1 - e) + 86 * e + 4 * bounce * e]);
      b.keyRot(r.lElbow, f, [18 * e, -12 * e, 62 * e]);
      b.keyRot(r.lWrist, f, [0, 0, 22 * e]);
      b.keyRot(r.rArm, f, [24 * e, 8 * e, d * (1 - e) - 86 * e - 4 * bounce * e]);
      b.keyRot(r.rElbow, f, [18 * e, 12 * e, -62 * e]);
      b.keyRot(r.rWrist, f, [0, 0, -22 * e]);
      keyHandCurl(b, r, f, 0.32 * e, 0.32 * e);

      keyEars(b, r, f, -8 * e + 8 * bounce * e, 12 * e - 8 * sway * e, -8 * e + 8 * bounce * e, -12 * e - 8 * sway * e);
      b.keyChainWave(r.tail, f, [32, 0, 0], [10, 36, 0], t * TAU * 3, 0.25, 0.95);
      keyFace(b, r, f, {
        blinkL: blink,
        blinkR: blink,
        smileEyes: 0.72 * e,
        smile: 1.0 * e,
        mouthOpen: 0.38 * e,
        browUp: 0.45 * e,
      });
    },
  },

  // 05. Shy Sway — bashful twist, shy glancing eyes, furrowed-cute brows & soft fists
  {
    id: 'shy-sway',
    name: '05 · Shy Sway',
    frames: 85,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.18, 0.82);
      const sway = Math.sin(t * TAU * 2);
      const blink = blinkPulse(t, 0.46, 0.12);

      b.keyLoc(r.hips, f, [0.036 * sway * e, -0.018 * e, 0]);
      b.keyRot(r.hips, f, [5 * e, 18 * sway * e, -7 * sway * e]);
      b.keyRot(r.spine, f, [7 * e, 10 * sway * e, 4 * sway * e]);
      b.keyRot(r.chest, f, [5 * e, 6 * sway * e, 3.5 * sway * e]);
      b.keyRot(r.neck, f, [6 * e, -8 * sway * e, -5 * sway * e]);
      b.keyRot(r.head, f, [9 * e, -12 * sway * e, -13 * e + 7 * sway * e]);

      b.keyRot(r.lLeg, f, [-6 * e, -10 * e, -5 * e]);
      b.keyRot(r.rLeg, f, [-6 * e, 10 * e, 5 * e]);
      b.keyRot(r.lKnee, f, [12 * e, 0, 0]);
      b.keyRot(r.rKnee, f, [12 * e, 0, 0]);

      b.keyRot(r.lShoulder, f, [6 * e, -10 * e, 6 * e]);
      b.keyRot(r.rShoulder, f, [6 * e, 10 * e, -6 * e]);
      b.keyRot(r.lArm, f, [-34 * e, -34 * e, -d + 4 * e]);
      b.keyRot(r.lElbow, f, [-12 * e, -62 * e, 24 * e]);
      b.keyRot(r.rArm, f, [-34 * e, 34 * e, d - 4 * e]);
      b.keyRot(r.rElbow, f, [-12 * e, 62 * e, -24 * e]);
      keyHandCurl(b, r, f, 0.72 * e, 0.72 * e);

      keyEars(b, r, f, 16 * e, -18 * e, 16 * e, 18 * e);
      b.keyChainWave(r.tail, f, [-14, 0, 0], [5, 22, 0], t * TAU * 2, 0.28, 0.95);
      keyFace(b, r, f, {
        blinkL: blink,
        blinkR: blink,
        smile: 0.45 * e,
        browShy: 0.85 * e,
        gazeX: 0.55 * sway * e,
        gazeY: -0.25 * e,
      });
    },
  },

  // 06. Excited Hop — huge joyful star-jump hops with wide beaming eyes & open laugh!
  {
    id: 'excited-hop',
    name: '06 · Excited Hop',
    frames: 55,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const cycle = (t * 2) % 1;
      const air = Math.sin(cycle * Math.PI);
      const isSquat = cycle < 0.16 || cycle > 0.84;
      const squat = isSquat ? Math.sin((cycle < 0.16 ? cycle / 0.16 : (1 - cycle) / 0.16) * Math.PI) : 0;
      const y = 0.125 * air - 0.068 * squat;
      const tilt = Math.sin(t * TAU);

      b.keyLoc(r.hips, f, [0.024 * tilt, y, 0]);
      b.keyRot(r.hips, f, [10 * squat - 6 * air, 9 * tilt, 6 * tilt]);
      b.keyRot(r.spine, f, [8 * squat - 7 * air, 0, 4 * tilt]);
      b.keyRot(r.chest, f, [-6 * air, 0, 0]);
      b.keyRot(r.head, f, [-4 * air + 8 * squat, 0, -9 * tilt]);

      const legBend = 38 * squat + 26 * air;
      b.keyRot(r.lLeg, f, [-legBend * 0.78, 0, -5 * air]);
      b.keyRot(r.rLeg, f, [-legBend * 0.78, 0, 5 * air]);
      b.keyRot(r.lKnee, f, [legBend * 1.4, 0, 0]);
      b.keyRot(r.rKnee, f, [legBend * 1.4, 0, 0]);
      b.keyRot(r.lAnkle, f, [28 * air - 16 * squat, 0, 0]);
      b.keyRot(r.rAnkle, f, [28 * air - 16 * squat, 0, 0]);

      // Arms burst wide & high overhead on jump, pump down on squat!
      b.keyRot(r.lShoulder, f, [0, 0, 14 * air - 6 * squat]);
      b.keyRot(r.rShoulder, f, [0, 0, -14 * air + 6 * squat]);
      b.keyRot(r.lArm, f, [18 * air - 20 * squat, 0, -d + 98 * air]);
      b.keyRot(r.rArm, f, [18 * air - 20 * squat, 0, d - 98 * air]);
      b.keyRot(r.lElbow, f, [8 * air - 30 * squat, -10 * air, 22 * air]);
      b.keyRot(r.rElbow, f, [8 * air - 30 * squat, 10 * air, -22 * air]);
      keyHandCurl(b, r, f, 0.75 * squat + 0.1 * air, 0.75 * squat + 0.1 * air);

      keyEars(b, r, f, -20 * air + 26 * squat, -22 * air + 14 * squat, -20 * air + 26 * squat, 22 * air - 14 * squat);
      b.keyChainWave(r.tail, f, [34 - 28 * air, 0, 0], [18, 42, 0], t * TAU * 4, 0.22, 0.95);
      keyFace(b, r, f, {
        wideEyes: 0.9 * air,
        smileEyes: 0.7 * squat,
        smile: 1.0,
        mouthOpen: 0.85 * air + 0.3 * squat,
        browUp: 0.9 * air,
      });
    },
  },

  // 07. Curious Tilt — expressive big head tilt, tracking eyes, pondering hand near chin
  {
    id: 'curious-tilt',
    name: '07 · Curious Tilt',
    frames: 85,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.16, 0.84);
      const lookSide = Math.sin(t * TAU);
      const blink = blinkPulse(t, 0.5, 0.11);

      b.keyLoc(r.hips, f, [0.025 * lookSide * e, -0.012 * e, 0]);
      b.keyRot(r.hips, f, [3 * e, -7 * lookSide * e, -5 * lookSide * e]);
      b.keyRot(r.spine, f, [4 * e, 0, 5 * lookSide * e]);
      b.keyRot(r.chest, f, [3 * e, 6 * lookSide * e, 6 * lookSide * e]);
      b.keyRot(r.neck, f, [4 * e, -6 * lookSide * e, 10 * lookSide * e]);
      b.keyRot(r.head, f, [4 * e, -12 * lookSide * e, 24 * lookSide * e]);

      b.keyRot(r.rArm, f, [-54 * e, 28 * e, d - 16 * e]);
      b.keyRot(r.rElbow, f, [0, 62 * e, -78 * e]);
      b.keyRot(r.rWrist, f, [12 * e, 0, -18 * e]);
      keyHandCurl(b, r, f, 0.45 * e, 0.65 * e, true);

      b.keyRot(r.lArm, f, [-8 * e, -10 * e, -d + 8 * e]);
      b.keyRot(r.lElbow, f, [-22 * e, -24 * e, 0]);

      keyEars(b, r, f, 8 * e + 14 * lookSide * e, -14 * e + 14 * lookSide * e, 8 * e - 14 * lookSide * e, 14 * e + 14 * lookSide * e);
      b.keyChainWave(r.tail, f, [22, 0, 0], [10, 28, 0], t * TAU * 2, 0.28, 0.95);
      keyFace(b, r, f, {
        blinkL: blink,
        blinkR: blink,
        wideEyes: 0.4 * e,
        pout: 0.45 * e,
        browUp: 0.3 * e,
        browShy: 0.35 * e,
        gazeX: -0.75 * lookSide * e,
        gazeY: 0.25 * e,
      });
    },
  },

  // 08. Twirl Spin — snappy ballet 360° spin with floating arms, sweeping tail & happy face
  {
    id: 'twirl-spin',
    name: '08 · Twirl Spin',
    frames: 67,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const s = easeInOut(t);
      const air = Math.sin(t * Math.PI);

      b.keyLoc(r.hips, f, [0, 0.048 * air, 0]);
      b.keyRot(r.hips, f, [3 * air, 360 * s, 0]);
      b.keyRot(r.spine, f, [-5 * air, 14 * air, 0]);
      b.keyRot(r.chest, f, [-6 * air, 16 * air, 0]);
      b.keyRot(r.head, f, [-4 * air, -14 * air, 8 * air]);

      b.keyRot(r.lArm, f, [12 * air, -10 * air, -d + 72 * air]);
      b.keyRot(r.rArm, f, [12 * air, 10 * air, d - 72 * air]);
      b.keyRot(r.lElbow, f, [0, -18 * air, 16 * air]);
      b.keyRot(r.rElbow, f, [0, 18 * air, -16 * air]);
      keyHandCurl(b, r, f, 0.22 * air, 0.22 * air);

      b.keyRot(r.lAnkle, f, [22 * air, 0, 0]);
      b.keyRot(r.rKnee, f, [24 * air, 0, 0]);
      b.keyRot(r.rAnkle, f, [26 * air, 0, 0]);

      keyEars(b, r, f, -10 * air, -14 * air, -10 * air, 14 * air);
      b.keyChainWave(r.tail, f, [24, -36 * air, 0], [10, 28, 0], t * TAU * 3, 0.24, 0.95);
      keyFace(b, r, f, {
        smileEyes: 0.78 * air,
        smile: 1.0 * air,
        mouthOpen: 0.52 * air,
        browUp: 0.5 * air,
      });
    },
  },

  // 09. Blow a Kiss — hand to lips with cute wink & pout, then opens forward with beaming smile
  {
    id: 'blow-kiss',
    name: '09 · Blow a Kiss',
    frames: 79,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const kissIn = poseEnv(Math.min(1, t * 2), 0.3, 0.7);
      const blowOut = poseEnv(Math.max(0, (t - 0.38) / 0.62), 0.25, 0.75);
      const lean = poseEnv(t, 0.18, 0.82);

      b.keyLoc(r.hips, f, [0.02 * lean, -0.01 * blowOut, 0.036 * blowOut]);
      b.keyRot(r.hips, f, [5 * blowOut, -12 * kissIn + 9 * blowOut, -5 * lean]);
      b.keyRot(r.spine, f, [6 * blowOut, 0, 3.5 * lean]);
      b.keyRot(r.chest, f, [-4 * kissIn + 5 * blowOut, 0, 3.5 * lean]);
      b.keyRot(r.head, f, [5 * kissIn - 5 * blowOut, 7 * kissIn, 12 * lean]);

      b.keyRot(r.rArm, f, [-68 * kissIn - 72 * blowOut, 26 * kissIn + 6 * blowOut, d - 12 * kissIn - 20 * blowOut]);
      b.keyRot(r.rElbow, f, [0, 58 * kissIn + 14 * blowOut, -78 * kissIn + 8 * blowOut]);
      b.keyRot(r.rWrist, f, [18 * kissIn - 28 * blowOut, 0, -10 * kissIn + 10 * blowOut]);

      b.keyRot(r.lArm, f, [4 * lean, 8 * lean, -d + 20 * lean]);
      b.keyRot(r.lElbow, f, [-14 * lean, -48 * lean, 16 * lean]);
      keyHandCurl(b, r, f, 0.6 * lean, 0.18 * kissIn);

      keyEars(b, r, f, 8 * kissIn - 14 * blowOut, -12 * lean, 8 * kissIn - 14 * blowOut, 12 * lean);
      b.keyChainWave(r.tail, f, [30, 0, 0], [10, 38, 0], t * TAU * 3, 0.24, 0.95);
      keyFace(b, r, f, {
        blinkR: kissIn * 0.95,
        blinkL: blowOut * 0.9,
        smileEyes: 0.45 * lean,
        pout: 0.95 * kissIn,
        smile: 0.95 * blowOut,
        mouthOpen: 0.32 * blowOut,
        browUp: 0.4 * blowOut,
      });
    },
  },

  // 10. Victory Pose — big energetic hop into bright idol peace pose with wink & laugh!
  {
    id: 'victory-peace',
    name: '10 · Victory Pose',
    frames: 73,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.16, 0.84);
      const pop = t < 0.25 ? Math.sin((t / 0.25) * Math.PI) : 0;
      const bounce = Math.sin(t * TAU * 2) * e;

      b.keyLoc(r.hips, f, [-0.025 * e, 0.072 * pop + 0.018 * Math.abs(bounce), 0.01 * e]);
      b.keyRot(r.hips, f, [-3 * e, 14 * e, 6 * e]);
      b.keyRot(r.spine, f, [-5 * e, 0, -5 * e]);
      b.keyRot(r.chest, f, [-5 * e, 0, -3.5 * e]);
      b.keyRot(r.head, f, [-5 * e + 4 * bounce, -8 * e, -14 * e]);

      b.keyRot(r.rShoulder, f, [0, 0, -10 * e]);
      b.keyRot(r.rArm, f, [20 * e, 14 * e, d * (1 - e) - 68 * e]);
      b.keyRot(r.rElbow, f, [14 * e, 22 * e, -64 * e + 10 * bounce]);
      b.keyRot(r.rWrist, f, [0, -14 * e, 10 * e]);

      b.keyRot(r.lArm, f, [6 * e, 12 * e, -d + 24 * e]);
      b.keyRot(r.lElbow, f, [-14 * e, -56 * e, 22 * e]);
      keyHandCurl(b, r, f, 0.78 * e, 0.82 * e, true);

      b.keyRot(r.rLeg, f, [-16 * e, 0, -6 * e]);
      b.keyRot(r.rKnee, f, [28 * e, 0, 0]);
      b.keyRot(r.rAnkle, f, [14 * e, 0, 0]);

      keyEars(b, r, f, -14 * e + 10 * bounce, 14 * e, -14 * e, -14 * e);
      b.keyChainWave(r.tail, f, [34, 0, 0], [12, 42, 0], t * TAU * 4, 0.24, 0.95);
      keyFace(b, r, f, {
        blinkL: e,
        wideEyes: 0.45 * e,
        smile: 1.0 * e,
        mouthOpen: 0.65 * e,
        browUp: 0.65 * e,
      });
    },
  },

  // 11. Sleepy Stretch — big morning stretch overhead, squeezed-shut eyes & cute yawn!
  {
    id: 'sleepy-stretch',
    name: '11 · Sleepy Stretch',
    frames: 97,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.22, 0.78);
      const wiggle = Math.sin(t * TAU * 2) * e;
      const yawn = poseEnv(t, 0.28, 0.72);

      b.keyLoc(r.hips, f, [0, 0.028 * e, 0]);
      b.keyRot(r.hips, f, [-5 * e, 0, 4 * wiggle]);
      b.keyRot(r.spine, f, [-10 * e, 0, 4 * wiggle]);
      b.keyRot(r.chest, f, [-12 * e, 0, 3 * wiggle]);
      b.keyRot(r.neck, f, [-8 * e, 0, 0]);
      b.keyRot(r.head, f, [-14 * e, 0, -8 * wiggle]);

      b.keyRot(r.lShoulder, f, [0, 0, 14 * e]);
      b.keyRot(r.rShoulder, f, [0, 0, -14 * e]);
      b.keyRot(r.lArm, f, [14 * e, 0, -d * (1 - e) + 98 * e + 8 * wiggle]);
      b.keyRot(r.rArm, f, [14 * e, 0, d * (1 - e) - 98 * e + 8 * wiggle]);
      b.keyRot(r.lElbow, f, [6 * e, -10 * e, 16 * e]);
      b.keyRot(r.rElbow, f, [6 * e, 10 * e, -16 * e]);
      keyHandCurl(b, r, f, 0.3 * e, 0.3 * e);

      b.keyRot(r.lAnkle, f, [18 * e, 0, 0]);
      b.keyRot(r.rAnkle, f, [18 * e, 0, 0]);

      const earPerk = Math.sin(t * TAU - 0.8);
      keyEars(b, r, f, -18 * e + 12 * earPerk * e, -14 * e, -18 * e + 12 * earPerk * e, 14 * e);
      b.keyChainWave(r.tail, f, [28, 0, 0], [12, 24, 0], t * TAU * 2, 0.30, 0.95);
      keyFace(b, r, f, {
        blinkL: yawn,
        blinkR: yawn,
        smileEyes: 0.45 * e,
        mouthOpen: 0.95 * yawn,
        browShy: 0.5 * yawn,
      });
    },
  },

  // 12. Playful Kick — high bouncy alternating front kicks with big grin & swinging arms!
  {
    id: 'playful-kick',
    name: '12 · Playful Kick',
    frames: 65,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.12, 0.88);
      const lKick = Math.max(0, Math.sin(t * TAU)) * e;
      const rKick = Math.max(0, -Math.sin(t * TAU)) * e;
      const sw = Math.sin(t * TAU) * e;
      const bounce = Math.abs(Math.sin(t * TAU * 2));

      b.keyLoc(r.hips, f, [-0.04 * sw, -0.015 * (lKick + rKick) + 0.02 * bounce * e, 0]);
      b.keyRot(r.hips, f, [-8 * (lKick + rKick), -15 * sw, 9 * sw]);
      b.keyRot(r.spine, f, [6 * (lKick + rKick), 12 * sw, -6 * sw]);
      b.keyRot(r.head, f, [2 * (lKick + rKick), -6 * sw, -12 * sw]);

      b.keyRot(r.lLeg, f, [-52 * lKick, 0, -6 * lKick]);
      b.keyRot(r.lKnee, f, [18 * lKick, 0, 0]);
      b.keyRot(r.lAnkle, f, [24 * lKick, 0, 0]);

      b.keyRot(r.rLeg, f, [-52 * rKick, 0, 6 * rKick]);
      b.keyRot(r.rKnee, f, [18 * rKick, 0, 0]);
      b.keyRot(r.rAnkle, f, [24 * rKick, 0, 0]);

      b.keyRot(r.lArm, f, [18 * sw, 0, -d + 36 * e]);
      b.keyRot(r.rArm, f, [-18 * sw, 0, d - 36 * e]);
      b.keyRot(r.lElbow, f, [-10 * e, -26 * e, 24 * e]);
      b.keyRot(r.rElbow, f, [-10 * e, 26 * e, -24 * e]);
      keyHandCurl(b, r, f, 0.5 * e, 0.5 * e);

      keyEars(b, r, f, 14 * (lKick + rKick), -12 * sw, 14 * (lKick + rKick), -12 * sw);
      b.keyChainWave(r.tail, f, [32, 0, 0], [12, 42, 0], t * TAU * 3, 0.25, 0.95);
      keyFace(b, r, f, {
        smileEyes: 0.72 * e,
        smile: 1.0 * e,
        mouthOpen: 0.58 * (lKick + rKick),
        browUp: 0.55 * e,
        gazeX: -0.35 * sw,
      });
    },
  },

  // 13. Shy Peek-a-Boo — hide face behind hands, then burst out with surprised wide eyes & "Boo!"
  {
    id: 'peek-a-boo',
    name: '13 · Peek-a-Boo',
    frames: 85,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const cover = poseEnv(Math.min(1, t / 0.54), 0.25, 0.75);
      const peek = poseEnv(Math.max(0, (t - 0.46) / 0.54), 0.18, 0.82);
      const side = Math.sin(t * TAU);

      b.keyLoc(r.hips, f, [0.032 * side * peek, -0.034 * cover + 0.032 * peek, 0.025 * peek]);
      b.keyRot(r.hips, f, [10 * cover - 4 * peek, 10 * side * peek, -6 * side * peek]);
      b.keyRot(r.spine, f, [10 * cover - 5 * peek, 0, 4 * side * peek]);
      b.keyRot(r.head, f, [12 * cover - 6 * peek, -10 * side * peek, -14 * side * peek]);
      b.keyRot(r.lKnee, f, [18 * cover, 0, 0]);
      b.keyRot(r.rKnee, f, [18 * cover, 0, 0]);

      b.keyRot(r.lArm, f, [-72 * cover - 18 * peek, -34 * cover + 12 * peek, -d + 32 * cover + 56 * peek]);
      b.keyRot(r.lElbow, f, [0, -68 * cover - 14 * peek, 78 * cover + 26 * peek]);
      b.keyRot(r.rArm, f, [-72 * cover - 18 * peek, 34 * cover - 12 * peek, d - 32 * cover - 56 * peek]);
      b.keyRot(r.rElbow, f, [0, 68 * cover + 14 * peek, -78 * cover - 26 * peek]);
      keyHandCurl(b, r, f, 0.15 * cover, 0.15 * cover);

      keyEars(b, r, f, 20 * cover - 18 * peek, -16 * cover + 16 * peek, 20 * cover - 18 * peek, 16 * cover - 16 * peek);
      b.keyChainWave(r.tail, f, [14 + 26 * peek, 0, 0], [12, 42 * (0.4 + 0.6 * peek), 0], t * TAU * 4, 0.24, 0.95);
      keyFace(b, r, f, {
        blinkL: cover,
        blinkR: cover,
        wideEyes: 0.9 * peek,
        smile: 0.95 * peek,
        mouthOpen: 0.78 * peek,
        browUp: 0.85 * peek,
        browShy: 0.45 * cover,
      });
    },
  },

  // 14. Happy Dance — super energetic idol groove! Big hip swings, knee hops, alternating arm pumps & singing mouth
  {
    id: 'happy-dance',
    name: '14 · Happy Dance',
    frames: 65,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const sw = snappy(t * TAU * 2);
      const swLag = Math.sin(t * TAU * 2 - 0.5);
      const bounce = Math.abs(Math.sin(t * TAU * 4));

      b.keyLoc(r.hips, f, [0.082 * sw, -0.045 * (1 - bounce) + 0.028 * bounce, 0.015 * bounce]);
      b.keyRot(r.hips, f, [6 * (1 - bounce), 18 * sw, -10 * sw]);
      b.keyRot(r.spine, f, [4 * (1 - bounce), -12 * sw, 8 * swLag]);
      b.keyRot(r.chest, f, [-5 * bounce, -10 * swLag, 8 * swLag]);
      b.keyRot(r.head, f, [6 * (1 - bounce) - 5 * bounce, 10 * swLag, -14 * swLag]);

      b.keyRot(r.lLeg, f, [-14 * (1 - bounce) - 12 * Math.max(0, sw), 0, -6 * Math.max(0, sw)]);
      b.keyRot(r.lKnee, f, [28 * (1 - bounce) + 18 * Math.max(0, sw), 0, 0]);
      b.keyRot(r.rLeg, f, [-14 * (1 - bounce) - 12 * Math.max(0, -sw), 0, 6 * Math.max(0, -sw)]);
      b.keyRot(r.rKnee, f, [28 * (1 - bounce) + 18 * Math.max(0, -sw), 0, 0]);

      b.keyRot(r.lShoulder, f, [0, 0, 10 * bounce + 6 * sw]);
      b.keyRot(r.rShoulder, f, [0, 0, -10 * bounce + 6 * sw]);
      b.keyRot(r.lArm, f, [-30 - 28 * sw, -20, -d + 44 + 34 * sw]);
      b.keyRot(r.lElbow, f, [0, -44, 48 + 24 * swLag]);
      b.keyRot(r.rArm, f, [-30 + 28 * sw, 20, d - 44 + 34 * sw]);
      b.keyRot(r.rElbow, f, [0, 44, -48 + 24 * swLag]);
      keyHandCurl(b, r, f, 0.85, 0.85);

      keyEars(b, r, f, -12 * bounce + 16 * (1 - bounce), -16 * sw, -12 * bounce + 16 * (1 - bounce), -16 * sw);
      b.keyChainWave(r.tail, f, [34, 0, 0], [14, 48, 0], t * TAU * 4, 0.22, 0.95);
      keyFace(b, r, f, {
        smileEyes: 0.85,
        smile: 1.0,
        mouthOpen: 0.42 + 0.36 * bounce,
        browUp: 0.55 * bounce,
        gazeX: -0.3 * sw,
      });
    },
  },

  // 15. Polite Bow — graceful greeting bow with eyes softly closed & warm smile
  {
    id: 'polite-bow',
    name: '15 · Polite Bow',
    frames: 85,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.26, 0.74);

      b.keyLoc(r.hips, f, [0, -0.02 * e, -0.036 * e]);
      b.keyRot(r.hips, f, [16 * e, 0, 0]);
      b.keyRot(r.spine, f, [20 * e, 0, 0]);
      b.keyRot(r.chest, f, [14 * e, 0, 0]);
      b.keyRot(r.neck, f, [8 * e, 0, 0]);
      b.keyRot(r.head, f, [10 * e, 0, 0]);

      b.keyRot(r.lLeg, f, [-10 * e, 0, 0]);
      b.keyRot(r.rLeg, f, [-10 * e, 0, 0]);
      b.keyRot(r.lKnee, f, [10 * e, 0, 0]);
      b.keyRot(r.rKnee, f, [10 * e, 0, 0]);

      b.keyRot(r.lArm, f, [-26 * e, -42 * e, -d + 2 * e]);
      b.keyRot(r.lElbow, f, [-12 * e, -58 * e, 12 * e]);
      b.keyRot(r.rArm, f, [-26 * e, 42 * e, d - 2 * e]);
      b.keyRot(r.rElbow, f, [-12 * e, 58 * e, -12 * e]);
      keyHandCurl(b, r, f, 0.22 * e, 0.22 * e);

      keyEars(b, r, f, 18 * e, -8 * e, 18 * e, 8 * e);
      b.keyChainWave(r.tail, f, [-10 * e, 0, 0], [4, 14, 0], t * TAU, 0.28, 0.95);
      keyFace(b, r, f, {
        blinkL: e,
        blinkR: e,
        smileEyes: 0.65 * e,
        smile: 0.85 * e,
      });
    },
  },

  // 16. Ear Wiggle Joy — super expressive alternating ear flops, bouncy shrug & beaming face
  {
    id: 'ear-wiggle',
    name: '16 · Ear Wiggle Joy',
    frames: 55,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.14, 0.86);
      const w = snappy(t * TAU * 4);
      const w2 = Math.sin(t * TAU * 2);

      b.keyLoc(r.hips, f, [0.025 * w2 * e, 0.022 * Math.abs(w) * e, 0]);
      b.keyRot(r.hips, f, [0, 8 * w2 * e, -5 * w2 * e]);
      b.keyRot(r.spine, f, [-3 * e, 0, 4 * w2 * e]);
      b.keyRot(r.head, f, [-5 * e + 5 * w * e, 8 * w2 * e, -12 * w2 * e]);
      b.keyRot(r.lKnee, f, [14 * (1 - Math.abs(w)) * e, 0, 0]);
      b.keyRot(r.rKnee, f, [14 * (1 - Math.abs(w)) * e, 0, 0]);

      b.keyRot(r.lShoulder, f, [0, 0, 14 * e + 6 * w * e]);
      b.keyRot(r.rShoulder, f, [0, 0, -14 * e - 6 * w * e]);
      b.keyRot(r.lArm, f, [-18 * e, -18 * e, -d + 14 * e]);
      b.keyRot(r.rArm, f, [-18 * e, 18 * e, d - 14 * e]);
      b.keyRot(r.lElbow, f, [-16 * e, -38 * e, 24 * e]);
      b.keyRot(r.rElbow, f, [-16 * e, 38 * e, -24 * e]);
      keyHandCurl(b, r, f, 0.72 * e, 0.72 * e);

      keyEars(b, r, f, 26 * w * e, -32 * Math.abs(w) * e, -26 * w * e, 32 * Math.abs(w) * e);
      b.keyChainWave(r.tail, f, [40, 0, 0], [14, 52, 0], t * TAU * 5, 0.22, 0.95);
      keyFace(b, r, f, {
        smileEyes: 0.9 * e,
        smile: 1.0 * e,
        mouthOpen: 0.45 * e + 0.22 * Math.abs(w) * e,
        browUp: 0.6 * e,
      });
    },
  },

  // 17. Finger Heart — cheeky wink, hip pop, forward finger heart gesture!
  {
    id: 'finger-heart',
    name: '17 · Finger Heart',
    frames: 79,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.18, 0.82);
      const sw = Math.sin(t * TAU * 2) * e;
      const wink = poseEnv(t, 0.25, 0.75);

      b.keyLoc(r.hips, f, [-0.028 * e, 0.012 * sw, 0]);
      b.keyRot(r.hips, f, [0, -12 * e, 7 * e]);
      b.keyRot(r.spine, f, [-3 * e, 6 * e, -4 * e]);
      b.keyRot(r.chest, f, [-3 * e, 6 * e, -3.5 * e]);
      b.keyRot(r.head, f, [-2 * e, -8 * e, -13 * e + 4 * sw]);

      b.keyRot(r.lArm, f, [6 * e, 14 * e, -d + 26 * e]);
      b.keyRot(r.lElbow, f, [-12 * e, -56 * e, 24 * e]);
      b.keyRot(r.rArm, f, [-60 * e, 24 * e, d - 16 * e]);
      b.keyRot(r.rElbow, f, [0, 38 * e, -58 * e + 6 * sw]);
      b.keyRot(r.rWrist, f, [12 * e, 0, -14 * e]);
      keyHandCurl(b, r, f, 0.75 * e, 0.92 * e, true);

      keyEars(b, r, f, -8 * e + 8 * sw, 12 * e, -8 * e, -12 * e);
      b.keyChainWave(r.tail, f, [28, 0, 0], [10, 34, 0], t * TAU * 3, 0.26, 0.95);
      keyFace(b, r, f, {
        blinkR: wink,
        smileEyes: 0.6 * e,
        smile: 0.95 * e,
        mouthOpen: 0.28 * e,
        browUp: 0.45 * e,
      });
    },
  },

  // 18. Tiptoe Look — curious forward lean on tiptoes scanning side to side with live tracking eyes!
  {
    id: 'tiptoe-look',
    name: '18 · Tiptoe Look',
    frames: 85,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.18, 0.82);
      const scan = Math.sin(t * TAU);

      b.keyLoc(r.hips, f, [0.02 * scan * e, 0.036 * e, 0.048 * e]);
      b.keyRot(r.hips, f, [12 * e, 14 * scan * e, 0]);
      b.keyRot(r.spine, f, [12 * e, 12 * scan * e, 0]);
      b.keyRot(r.chest, f, [6 * e, 8 * scan * e, 0]);
      b.keyRot(r.head, f, [-14 * e, 22 * scan * e, -9 * scan * e]);

      b.keyRot(r.lAnkle, f, [28 * e, 0, 0]);
      b.keyRot(r.rAnkle, f, [28 * e, 0, 0]);
      b.keyRot(r.lKnee, f, [8 * e, 0, 0]);
      b.keyRot(r.rKnee, f, [8 * e, 0, 0]);

      b.keyRot(r.lArm, f, [26 * e, 12 * e, -d + 28 * e]);
      b.keyRot(r.rArm, f, [26 * e, -12 * e, d - 28 * e]);
      b.keyRot(r.lElbow, f, [0, -24 * e, 40 * e]);
      b.keyRot(r.rElbow, f, [0, 24 * e, -40 * e]);
      keyHandCurl(b, r, f, 0.78 * e, 0.78 * e);

      keyEars(b, r, f, 20 * e, 12 * scan * e, 20 * e, 12 * scan * e);
      b.keyChainWave(r.tail, f, [46, 0, 0], [10, 28, 0], t * TAU * 3, 0.24, 0.95);
      keyFace(b, r, f, {
        wideEyes: 0.8 * e,
        pout: 0.55 * e,
        browUp: 0.65 * e,
        gazeX: 0.85 * scan * e,
        gazeY: 0.25 * e,
      });
    },
  },

  // 19. Clap Applause — snappy rhythmic clapping right in front of chest with excited bounce & laugh!
  {
    id: 'clap-applause',
    name: '19 · Clap Applause',
    frames: 55,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const e = poseEnv(t, 0.12, 0.88);
      const clap = Math.sin(t * TAU * 4);
      const hit = Math.max(0, clap);
      const open = Math.max(0, -clap);
      const sway = Math.sin(t * TAU * 2);

      b.keyLoc(r.hips, f, [0.025 * sway * e, -0.026 * open * e + 0.02 * hit * e, 0]);
      b.keyRot(r.hips, f, [4 * e, 6 * sway * e, 5 * sway * e]);
      b.keyRot(r.spine, f, [3 * e, -4 * sway * e, -4 * sway * e]);
      b.keyRot(r.head, f, [8 * hit * e - 4 * open * e, 0, -8 * sway * e]);
      b.keyRot(r.lKnee, f, [18 * open * e, 0, 0]);
      b.keyRot(r.rKnee, f, [18 * open * e, 0, 0]);

      b.keyRot(r.lArm, f, [-42 * e, -38 * e - 10 * hit * e + 12 * open * e, -d + 4 * e]);
      b.keyRot(r.lElbow, f, [-14 * e, -62 * e - 12 * hit * e + 18 * open * e, 12 * e]);
      b.keyRot(r.lWrist, f, [0, 0, -24 * e]);
      b.keyRot(r.rArm, f, [-42 * e, 38 * e + 10 * hit * e - 12 * open * e, d - 4 * e]);
      b.keyRot(r.rElbow, f, [-14 * e, 62 * e + 12 * hit * e - 18 * open * e, -12 * e]);
      b.keyRot(r.rWrist, f, [0, 0, 24 * e]);
      keyHandCurl(b, r, f, 0.08 * e, 0.08 * e);

      keyEars(b, r, f, -10 * hit * e + 12 * open * e, -12 * open * e, -10 * hit * e + 12 * open * e, 12 * open * e);
      b.keyChainWave(r.tail, f, [32, 0, 0], [12, 42, 0], t * TAU * 4, 0.24, 0.95);
      keyFace(b, r, f, {
        smileEyes: 0.72 * e + 0.25 * hit * e,
        smile: 1.0 * e,
        mouthOpen: 0.65 * hit * e + 0.25 * open * e,
        browUp: 0.5 * e,
      });
    },
  },

  // 20. Goodnight Nod — drowsy nodding off with heavy drooping eyelids & startled wake-up!
  {
    id: 'goodnight-nod',
    name: '20 · Goodnight Nod',
    frames: 103,
    fn(b, r, f, t) {
      const d = r.armRestDrop;
      const sway = Math.sin(t * TAU);
      const droop = Math.pow(Math.sin(t * TAU * 0.5), 2);
      const wake = Math.pow(Math.max(0, Math.sin(t * TAU - 2.3)), 10);

      b.keyLoc(r.hips, f, [0.025 * sway, -0.018 * droop, 0]);
      b.keyRot(r.hips, f, [4 * droop, 5 * sway, -4 * sway]);
      b.keyRot(r.spine, f, [8 * droop - 6 * wake, 0, 3 * sway]);
      b.keyRot(r.chest, f, [8 * droop - 6 * wake, 0, 2.5 * sway]);
      b.keyRot(r.neck, f, [12 * droop - 10 * wake, 0, 4 * sway]);
      b.keyRot(r.head, f, [22 * droop - 16 * wake, 6 * sway, 12 * sway]);

      b.keyRot(r.lArm, f, [8 * droop, -8, -d + 4 + 3 * sway]);
      b.keyRot(r.rArm, f, [8 * droop, 8, d - 4 + 3 * sway]);
      b.keyRot(r.lElbow, f, [-18, -28, -4]);
      b.keyRot(r.rElbow, f, [-18, 28, 4]);
      keyHandCurl(b, r, f, 0.65, 0.65);

      keyEars(b, r, f, 24 * droop - 18 * wake, -18 * droop + 14 * wake, 24 * droop - 18 * wake, 18 * droop - 14 * wake);
      b.keyChainWave(r.tail, f, [-12 * droop, 0, 0], [4, 16, 0], t * TAU, 0.32, 0.95);
      keyFace(b, r, f, {
        blinkL: clamp01(droop * 1.15 - wake),
        blinkR: clamp01(droop * 1.15 - wake),
        wideEyes: wake * 0.95,
        mouthOpen: 0.35 * wake + 0.15 * droop,
        smile: 0.25 * (1 - wake),
        browShy: 0.4 * droop,
        browUp: 0.85 * wake,
      });
    },
  },
];

export const CUTE_ANIMATION_LIST: CuteAnimationMeta[] = RECIPES.map((r) => ({
  id: r.id,
  name: r.name,
  duration: (r.frames - 1) / ANIM_FPS,
}));

/**
 * Generates all 20 energetic cute skeletal + facial AnimationClips for the loaded Three.js rig.
 */
export function buildCuteAnimations(modelId: string, rootObject: THREE.Object3D): THREE.AnimationClip[] {
  const isKay = modelId === 'kay';
  const clips: THREE.AnimationClip[] = [];

  for (const def of RECIPES) {
    const builder = createClipBuilder(rootObject);
    const rig = mapRig(builder, isKay);
    if (!rig.hips && !rig.spine && !rig.head) {
      return [];
    }
    const total = def.frames;
    for (let f = 1; f <= total; f++) {
      const t = (f - 1) / (total - 1);
      def.fn(builder, rig, f, t);
    }
    clips.push(builder.build(def.name, total));
  }

  return clips;
}
