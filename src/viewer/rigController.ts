import * as THREE from 'three';
import {
  createRigFinder,
  forEachFaceTransform,
  mapRig,
  type BoneRest,
  type FaceExpr,
  type HumanoidRig,
  type RigFinder,
  type Vec3,
} from './animations';

/* -------------------------------------------------------------------------- */
/*  Pose Presets & Bone Adjustment Parameters                                 */
/* -------------------------------------------------------------------------- */

export interface PoseParams {
  armDrop: number;      // -30..35 deg (+ lowers arms toward waist)
  armSwing: number;     // -50..50 deg (+ swings arms forward)
  armTwist: number;     // -45..45 deg (+ twists arms outward)
  elbowBend: number;    // -35..75 deg (+ bends elbows inward/up)
  shoulderLift: number; // -15..25 deg (+ shrugs shoulders up)
  torsoLean: number;    // -25..25 deg (+ leans torso forward)
  torsoTwist: number;   // -30..30 deg (+ twists torso left)
  headTilt: number;     // -25..25 deg (+ tilts head right)
  headNod: number;      // -20..20 deg (+ nods head down)
}

export const DEFAULT_POSE_PARAMS: PoseParams = {
  armDrop: 0,
  armSwing: 0,
  armTwist: 0,
  elbowBend: 0,
  shoulderLift: 0,
  torsoLean: 0,
  torsoTwist: 0,
  headTilt: 0,
  headNod: 0,
};

export type PosePresetId = 'neutral' | 'relaxed' | 'energetic' | 'idol' | 'shy' | 'power';

export const POSE_PRESETS: Record<PosePresetId, PoseParams> = {
  neutral: { ...DEFAULT_POSE_PARAMS },
  relaxed: {
    armDrop: 10,
    armSwing: 8,
    armTwist: 6,
    elbowBend: 20,
    shoulderLift: -2,
    torsoLean: 2,
    torsoTwist: 4,
    headTilt: -5,
    headNod: 2,
  },
  energetic: {
    armDrop: -12,
    armSwing: 8,
    armTwist: 12,
    elbowBend: 30,
    shoulderLift: 6,
    torsoLean: 4,
    torsoTwist: -8,
    headTilt: 9,
    headNod: -4,
  },
  idol: {
    armDrop: -20,
    armSwing: 12,
    armTwist: 16,
    elbowBend: 38,
    shoulderLift: 8,
    torsoLean: -4,
    torsoTwist: 12,
    headTilt: -12,
    headNod: -3,
  },
  shy: {
    armDrop: 16,
    armSwing: 26,
    armTwist: -18,
    elbowBend: 48,
    shoulderLift: 9,
    torsoLean: 9,
    torsoTwist: 10,
    headTilt: 14,
    headNod: 10,
  },
  power: {
    armDrop: -14,
    armSwing: -6,
    armTwist: 18,
    elbowBend: 32,
    shoulderLift: 4,
    torsoLean: -6,
    torsoTwist: -10,
    headTilt: -6,
    headNod: -6,
  },
};

/* -------------------------------------------------------------------------- */
/*  Facial Expression Presets & Morph / Bone Parameters                       */
/* -------------------------------------------------------------------------- */

export interface FaceParams {
  smile: number;      // 0..1
  mouthOpen: number;  // 0..1
  pout: number;       // 0..1
  blink: number;      // 0..1
  winkL: number;      // 0..1
  winkR: number;      // 0..1
  smileEyes: number;  // 0..1
  wideEyes: number;   // 0..1
  browUp: number;     // -1..1
  browShy: number;    // 0..1
  gazeX: number;      // -1..1
  gazeY: number;      // -1..1
  lockFace: boolean;  // Overrides clip facial keys when true
  autoBlink: boolean; // Gentle periodic blink when lockFace is active
}

export const DEFAULT_FACE_PARAMS: FaceParams = {
  smile: 0,
  mouthOpen: 0,
  pout: 0,
  blink: 0,
  winkL: 0,
  winkR: 0,
  smileEyes: 0,
  wideEyes: 0,
  browUp: 0,
  browShy: 0,
  gazeX: 0,
  gazeY: 0,
  lockFace: false,
  autoBlink: false,
};

export type EmotionPresetId = 'neutral' | 'happy' | 'excited' | 'wink' | 'nya' | 'shy' | 'sleepy';

export const EMOTION_PRESETS: Record<EmotionPresetId, Omit<FaceParams, 'lockFace' | 'autoBlink'>> = {
  neutral: {
    smile: 0,
    mouthOpen: 0,
    pout: 0,
    blink: 0,
    winkL: 0,
    winkR: 0,
    smileEyes: 0,
    wideEyes: 0,
    browUp: 0,
    browShy: 0,
    gazeX: 0,
    gazeY: 0,
  },
  happy: {
    smile: 0.92,
    mouthOpen: 0.14,
    pout: 0,
    blink: 0,
    winkL: 0,
    winkR: 0,
    smileEyes: 0.42,
    wideEyes: 0,
    browUp: 0.25,
    browShy: 0,
    gazeX: 0,
    gazeY: 0.06,
  },
  excited: {
    smile: 1.0,
    mouthOpen: 0.78,
    pout: 0,
    blink: 0,
    winkL: 0,
    winkR: 0,
    smileEyes: 0.18,
    wideEyes: 0.88,
    browUp: 0.85,
    browShy: 0,
    gazeX: 0,
    gazeY: 0.1,
  },
  wink: {
    smile: 0.95,
    mouthOpen: 0.35,
    pout: 0,
    blink: 0,
    winkL: 1.0,
    winkR: 0,
    smileEyes: 0.45,
    wideEyes: 0.18,
    browUp: 0.45,
    browShy: 0,
    gazeX: 0.15,
    gazeY: 0,
  },
  nya: {
    smile: 1.0,
    mouthOpen: 0.56,
    pout: 0,
    blink: 0,
    winkL: 0,
    winkR: 0,
    smileEyes: 0.92,
    wideEyes: 0,
    browUp: 0.5,
    browShy: 0,
    gazeX: 0,
    gazeY: 0.05,
  },
  shy: {
    smile: 0.42,
    mouthOpen: 0,
    pout: 0.18,
    blink: 0,
    winkL: 0,
    winkR: 0,
    smileEyes: 0.15,
    wideEyes: 0,
    browUp: 0,
    browShy: 0.9,
    gazeX: 0.48,
    gazeY: -0.22,
  },
  sleepy: {
    smile: 0.12,
    mouthOpen: 0.3,
    pout: 0,
    blink: 0.72,
    winkL: 0,
    winkR: 0,
    smileEyes: 0.25,
    wideEyes: 0,
    browUp: -0.2,
    browShy: 0.45,
    gazeX: 0,
    gazeY: -0.35,
  },
};

export interface RigInfo {
  hasPoseRig: boolean;
  hasBoneFace: boolean;
  morphCount: number;
  morphNames: string[];
}

interface BoneSnapshot {
  bone: THREE.Object3D;
  baseQuat: THREE.Quaternion;
  basePos: THREE.Vector3;
  dirty: boolean;
}

interface MorphBinding {
  mesh: THREE.Mesh;
  index: number;
  channel:
    | 'smile'
    | 'mouthOpen'
    | 'pout'
    | 'blinkL'
    | 'blinkR'
    | 'smileEyes'
    | 'wideEyes'
    | 'browUp'
    | 'browShy';
  scale: number;
}

const _euler = new THREE.Euler();
const _deltaQ = new THREE.Quaternion();
const _charDeltaQ = new THREE.Quaternion();
const _tmpV = new THREE.Vector3();

function deg2rad(d: number): number {
  return (d * Math.PI) / 180;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hasAnyPoseOffset(p: PoseParams): boolean {
  return (
    Math.abs(p.armDrop) > 0.01 ||
    Math.abs(p.armSwing) > 0.01 ||
    Math.abs(p.armTwist) > 0.01 ||
    Math.abs(p.elbowBend) > 0.01 ||
    Math.abs(p.shoulderLift) > 0.01 ||
    Math.abs(p.torsoLean) > 0.01 ||
    Math.abs(p.torsoTwist) > 0.01 ||
    Math.abs(p.headTilt) > 0.01 ||
    Math.abs(p.headNod) > 0.01
  );
}

function hasAnyFaceOffset(f: FaceParams): boolean {
  return (
    f.smile > 0.001 ||
    f.mouthOpen > 0.001 ||
    f.pout > 0.001 ||
    f.blink > 0.001 ||
    f.winkL > 0.001 ||
    f.winkR > 0.001 ||
    f.smileEyes > 0.001 ||
    f.wideEyes > 0.001 ||
    Math.abs(f.browUp) > 0.001 ||
    f.browShy > 0.001 ||
    Math.abs(f.gazeX) > 0.001 ||
    Math.abs(f.gazeY) > 0.001
  );
}

/**
 * Maps common MMD / VRM / ARKit / Blender shape-key names to expression channels
 * so the facial expression controller seamlessly supports morph-target rigs as well
 * as Kay's 91-bone facial rig.
 */
function classifyMorphName(name: string): { channel: MorphBinding['channel']; scale: number } | null {
  const n = name.toLowerCase();
  if (/wink.*(l|left)|blink.*(l|left)|eye_close_l|ウィンク左|まばたき左/.test(n)) {
    return { channel: 'blinkL', scale: 1 };
  }
  if (/wink.*(r|right)|blink.*(r|right)|eye_close_r|ウィンク右|まばたき右/.test(n)) {
    return { channel: 'blinkR', scale: 1 };
  }
  if (/^(wink|ウィンク)$/.test(n)) return { channel: 'blinkL', scale: 1 };
  if (/blink|eye_close|eyes_closed|close_eye|まばたき/.test(n)) return { channel: 'blinkL', scale: 1 };
  if (/eye_smile|smile_eye|joy_eye|happy_eye|笑い|にこり/.test(n)) return { channel: 'smileEyes', scale: 1 };
  if (/wide|surpris|shock|びっくり|見開き/.test(n)) return { channel: 'wideEyes', scale: 1 };
  if (/mouth_open|jaw_open|^(a|aa|ah)$|あ/.test(n)) return { channel: 'mouthOpen', scale: 1 };
  if (/pout|pucker|funnel|^(o|ou|oo|u)$|お|う/.test(n)) return { channel: 'pout', scale: 1 };
  if (/smile|happy|joy|grin|mouth_smile|にっこり|スマイル|嬉/.test(n)) return { channel: 'smile', scale: 1 };
  if (/brow.*(up|raise)|上/.test(n)) return { channel: 'browUp', scale: 1 };
  if (/brow.*(down|angry|sad|shy|worry)|困る|悲|怒/.test(n)) return { channel: 'browShy', scale: 1 };
  return null;
}

/**
 * Live post-mixer pose & facial expression controller.
 *
 * Guarantees zero runaway accumulation/drift whether playing, paused, scrubbed,
 * or stopped by restoring exact pre-offset bone transforms in `beginUpdate()`
 * before the AnimationMixer writes the next frame, then cleanly applying the
 * pose deltas + facial expressions (bone rig and/or vertex morph targets) in
 * `endUpdate(dt)`.
 */
export class RigController {
  private finder: RigFinder;
  private rig: HumanoidRig;
  private snapshots = new Map<THREE.Object3D, BoneSnapshot>();
  private morphBindings: MorphBinding[] = [];
  private morphMeshes: THREE.Mesh[] = [];
  private baseMorphs = new Map<THREE.Mesh, number[]>();
  private morphDirty = false;
  private morphCount = 0;
  private morphNames: string[] = [];
  private hasBoneFace = false;
  private hasPoseRig = false;

  private pose: PoseParams = { ...DEFAULT_POSE_PARAMS };
  private face: FaceParams = { ...DEFAULT_FACE_PARAMS };
  private blinkTimer = 0;
  private nextBlinkAt = 2.8;

  constructor(modelId: string, rootObject: THREE.Object3D) {
    this.finder = createRigFinder(rootObject);
    this.rig = mapRig(this.finder, modelId === 'kay');

    const r = this.rig;
    this.hasPoseRig = Boolean(
      r.lArm || r.rArm || r.lElbow || r.rElbow || r.spine || r.chest || r.neck || r.head,
    );

    const f = r.face;
    const faceBoneCount =
      (f.eyeBallL ? 1 : 0) +
      (f.eyeBallR ? 1 : 0) +
      f.upperLidL.length +
      f.upperLidR.length +
      f.lowerLidL.length +
      f.lowerLidR.length +
      f.browsL.length +
      f.browsR.length +
      (f.lipCornerL ? 1 : 0) +
      (f.lipCornerR ? 1 : 0) +
      f.upperLipL.length +
      f.upperLipR.length +
      f.lowerLipL.length +
      f.lowerLipR.length +
      (f.jaw ? 1 : 0);
    this.hasBoneFace = faceBoneCount > 0;

    // Scan vertex morph targets on all non-outline meshes
    const uniqueNames = new Set<string>();
    rootObject.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || mesh.name.endsWith('__outline')) return;
      const dict = mesh.morphTargetDictionary;
      const inf = mesh.morphTargetInfluences;
      if (!dict || !inf || !inf.length) return;
      this.morphMeshes.push(mesh);
      this.baseMorphs.set(mesh, inf.slice());
      for (const [mName, index] of Object.entries(dict)) {
        uniqueNames.add(mName);
        const cls = classifyMorphName(mName);
        if (cls) {
          this.morphBindings.push({ mesh, index, channel: cls.channel, scale: cls.scale });
        }
        // Handle symmetric blink morphs (apply to both eyes using max)
        if (/blink|eye_close|eyes_closed|close_eye|まばたき/.test(mName.toLowerCase()) && !/(l|r|left|right|左|右)/.test(mName.toLowerCase())) {
          this.morphBindings.push({ mesh, index, channel: 'blinkR', scale: 1 });
        }
      }
    });
    this.morphNames = [...uniqueNames];
    this.morphCount = this.morphNames.length;
  }

  getInfo(): RigInfo {
    return {
      hasPoseRig: this.hasPoseRig,
      hasBoneFace: this.hasBoneFace,
      morphCount: this.morphCount,
      morphNames: this.morphNames,
    };
  }

  setPoseParams(p: PoseParams): void {
    this.pose = { ...p };
  }

  setFaceParams(f: FaceParams): void {
    this.face = { ...f };
  }

  /** Restores clean pre-offset bone & morph values before AnimationMixer runs. */
  beginUpdate(): void {
    for (const snap of this.snapshots.values()) {
      if (!snap.dirty) continue;
      snap.bone.quaternion.copy(snap.baseQuat);
      snap.bone.position.copy(snap.basePos);
      snap.dirty = false;
    }
    if (this.morphDirty) {
      for (const mesh of this.morphMeshes) {
        const base = this.baseMorphs.get(mesh);
        const inf = mesh.morphTargetInfluences;
        if (base && inf) {
          for (let i = 0; i < base.length && i < inf.length; i++) {
            inf[i] = base[i];
          }
        }
      }
      this.morphDirty = false;
    }
  }

  /** Applies live pose deltas + facial expressions after AnimationMixer runs. */
  endUpdate(dt: number): void {
    // Advance optional gentle auto-blink timer
    let autoBlinkAmt = 0;
    if (this.face.autoBlink && this.face.lockFace) {
      this.blinkTimer += Math.max(0, dt);
      if (this.blinkTimer >= this.nextBlinkAt) {
        const phase = (this.blinkTimer - this.nextBlinkAt) / 0.16;
        if (phase >= 1) {
          this.blinkTimer = 0;
          this.nextBlinkAt = 2.6 + Math.random() * 2.4;
        } else {
          autoBlinkAmt = Math.sin(phase * Math.PI);
        }
      }
    } else {
      this.blinkTimer = 0;
    }

    // 1. Dynamic upper-body / arm bone pose offsets (always layered cleanly on top)
    if (this.hasPoseRig && hasAnyPoseOffset(this.pose)) {
      const p = this.pose;
      const r = this.rig;
      this.applyAdditiveRot(r.lShoulder, [0, 0, p.shoulderLift]);
      this.applyAdditiveRot(r.rShoulder, [0, 0, -p.shoulderLift]);

      // Verified Kay right-hand rule: -rz lowers left arm, -ry/-rx swings forward
      this.applyAdditiveRot(r.lArm, [
        -p.armSwing * 0.65,
        -p.armSwing * 0.72 + p.armTwist * 0.5,
        -p.armDrop,
      ]);
      this.applyAdditiveRot(r.rArm, [
        -p.armSwing * 0.65,
        p.armSwing * 0.72 - p.armTwist * 0.5,
        p.armDrop,
      ]);
      this.applyAdditiveRot(r.lElbow, [
        -p.elbowBend * 0.48,
        -p.elbowBend * 0.52,
        p.elbowBend * 0.24,
      ]);
      this.applyAdditiveRot(r.rElbow, [
        -p.elbowBend * 0.48,
        p.elbowBend * 0.52,
        -p.elbowBend * 0.24,
      ]);
      this.applyAdditiveRot(r.lWrist, [0, 0, -p.elbowBend * 0.14]);
      this.applyAdditiveRot(r.rWrist, [0, 0, p.elbowBend * 0.14]);

      this.applyAdditiveRot(r.spine, [p.torsoLean * 0.55, p.torsoTwist * 0.55, 0]);
      this.applyAdditiveRot(r.chest, [p.torsoLean * 0.45, p.torsoTwist * 0.45, 0]);
      this.applyAdditiveRot(r.neck, [p.headNod * 0.4, 0, p.headTilt * 0.35]);
      this.applyAdditiveRot(r.head, [p.headNod * 0.6, 0, p.headTilt * 0.65]);
    }

    // 2. Facial expression solver (bone rig + vertex morph targets)
    const f = this.face;
    const faceActive = f.lockFace || hasAnyFaceOffset(f) || autoBlinkAmt > 0.001;
    if (!faceActive) return;

    const expr: FaceExpr = {
      blinkL: clamp01(Math.max(f.blink, f.winkL, autoBlinkAmt)),
      blinkR: clamp01(Math.max(f.blink, f.winkR, autoBlinkAmt)),
      smileEyes: clamp01(f.smileEyes),
      wideEyes: clamp01(f.wideEyes),
      smile: clamp01(f.smile),
      mouthOpen: clamp01(f.mouthOpen),
      pout: clamp01(f.pout),
      browUp: f.browUp,
      browShy: clamp01(f.browShy),
      gazeX: f.gazeX,
      gazeY: f.gazeY,
    };

    // Snapshot & apply 91-bone facial rig
    if (this.hasBoneFace) {
      if (f.lockFace) {
        forEachFaceTransform(
          this.rig,
          expr,
          (bone, deg) => this.applyAbsoluteRot(bone, deg),
          (bone, meters) => this.applyAbsoluteLoc(bone, meters),
        );
      } else {
        forEachFaceTransform(
          this.rig,
          expr,
          (bone, deg) => this.applyAdditiveRot(bone, deg),
          (bone, meters) => this.applyAdditiveLoc(bone, meters),
        );
      }
    }

    // Snapshot & apply vertex morph targets (for models with blendshapes)
    if (this.morphMeshes.length) {
      for (const mesh of this.morphMeshes) {
        const inf = mesh.morphTargetInfluences;
        if (inf) this.baseMorphs.set(mesh, inf.slice());
      }
      if (this.morphBindings.length) {
        const channelValues: Record<MorphBinding['channel'], number> = {
          smile: expr.smile ?? 0,
          mouthOpen: expr.mouthOpen ?? 0,
          pout: expr.pout ?? 0,
          blinkL: expr.blinkL ?? 0,
          blinkR: expr.blinkR ?? 0,
          smileEyes: expr.smileEyes ?? 0,
          wideEyes: expr.wideEyes ?? 0,
          browUp: Math.max(0, expr.browUp ?? 0),
          browShy: clamp01((expr.browShy ?? 0) + Math.max(0, -(expr.browUp ?? 0))),
        };
        for (const bind of this.morphBindings) {
          const inf = bind.mesh.morphTargetInfluences;
          if (!inf) continue;
          const v = clamp01(channelValues[bind.channel] * bind.scale);
          inf[bind.index] = f.lockFace ? v : clamp01(Math.max(inf[bind.index] ?? 0, v));
        }
        this.morphDirty = true;
      }
    }
  }

  /** Immediate refresh for paused/stopped slider drags & preset clicks. */
  applyImmediate(): void {
    this.beginUpdate();
    this.endUpdate(0);
  }

  private getSnapshot(bone: THREE.Object3D): BoneSnapshot {
    let snap = this.snapshots.get(bone);
    if (!snap) {
      snap = {
        bone,
        baseQuat: bone.quaternion.clone(),
        basePos: bone.position.clone(),
        dirty: false,
      };
      this.snapshots.set(bone, snap);
    } else if (!snap.dirty) {
      snap.baseQuat.copy(bone.quaternion);
      snap.basePos.copy(bone.position);
    }
    return snap;
  }

  private computeCharDeltaQuat(rest: BoneRest, deg: Vec3): THREE.Quaternion {
    _euler.set(deg2rad(deg[0]), deg2rad(deg[1]), deg2rad(deg[2]), 'XYZ');
    _deltaQ.setFromEuler(_euler);
    return _charDeltaQ.copy(rest.charQuatInv).multiply(_deltaQ).multiply(rest.charQuat);
  }

  private applyAdditiveRot(bone: THREE.Object3D | null, deg: Vec3): void {
    if (!bone) return;
    if (Math.abs(deg[0]) < 1e-4 && Math.abs(deg[1]) < 1e-4 && Math.abs(deg[2]) < 1e-4) return;
    const snap = this.getSnapshot(bone);
    const rest = this.finder.getRest(bone);
    const dq = this.computeCharDeltaQuat(rest, deg);
    bone.quaternion.copy(snap.baseQuat).multiply(dq);
    snap.dirty = true;
  }

  private applyAbsoluteRot(bone: THREE.Object3D | null, deg: Vec3): void {
    if (!bone) return;
    const snap = this.getSnapshot(bone);
    const rest = this.finder.getRest(bone);
    const dq = this.computeCharDeltaQuat(rest, deg);
    bone.quaternion.copy(rest.localQuat).multiply(dq);
    snap.dirty = true;
  }

  private computeLocalOffset(rest: BoneRest, meters: Vec3): THREE.Vector3 {
    _tmpV.set(meters[0], meters[1], meters[2]).applyQuaternion(rest.parentCharQuatInv);
    _tmpV.set(
      _tmpV.x / rest.parentScale.x,
      _tmpV.y / rest.parentScale.y,
      _tmpV.z / rest.parentScale.z,
    );
    return _tmpV;
  }

  private applyAdditiveLoc(bone: THREE.Object3D | null, meters: Vec3): void {
    if (!bone) return;
    if (Math.abs(meters[0]) < 1e-6 && Math.abs(meters[1]) < 1e-6 && Math.abs(meters[2]) < 1e-6) return;
    const snap = this.getSnapshot(bone);
    const rest = this.finder.getRest(bone);
    const off = this.computeLocalOffset(rest, meters);
    bone.position.copy(snap.basePos).add(off);
    snap.dirty = true;
  }

  private applyAbsoluteLoc(bone: THREE.Object3D | null, meters: Vec3): void {
    if (!bone) return;
    const snap = this.getSnapshot(bone);
    const rest = this.finder.getRest(bone);
    const off = this.computeLocalOffset(rest, meters);
    bone.position.copy(rest.localPos).add(off);
    snap.dirty = true;
  }

  dispose(): void {
    this.beginUpdate();
    this.snapshots.clear();
    this.morphBindings = [];
    this.morphMeshes = [];
    this.baseMorphs.clear();
  }
}
