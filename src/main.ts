import './style.css';
import { SceneApp } from './viewer/SceneApp';
import { MODELS, type ModelDef } from './viewer/models';
import {
  DEFAULT_RENDER_PARAMS,
  LOOK_PRESETS,
  type BackdropId,
  type LookPresetId,
  type RenderParams,
  type TonemapMode,
} from './viewer/materials';
import {
  DEFAULT_FACE_PARAMS,
  DEFAULT_POSE_PARAMS,
  EMOTION_PRESETS,
  POSE_PRESETS,
  type EmotionPresetId,
  type FaceParams,
  type PoseParams,
  type PosePresetId,
} from './viewer/rigController';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('canvas');
const modelList = $<HTMLDivElement>('model-list');
const loadingEl = $<HTMLDivElement>('loading');
const loadingText = $<HTMLDivElement>('loading-text');
const errorEl = $<HTMLDivElement>('error');
const statsEl = $<HTMLDivElement>('stats');

const params: RenderParams = { ...DEFAULT_RENDER_PARAMS };
const poseParams: PoseParams = { ...DEFAULT_POSE_PARAMS };
const faceParams: FaceParams = { ...DEFAULT_FACE_PARAMS };

const app = new SceneApp(canvas, {
  onLoading(loading, text) {
    loadingEl.classList.toggle('hidden', !loading);
    if (text) loadingText.textContent = text;
  },
  onError(message) {
    errorEl.textContent = message;
    errorEl.classList.toggle('hidden', !message);
  },
  onStats(stats) {
    if (!stats) {
      statsEl.textContent = '—';
      return;
    }
    statsEl.innerHTML = [
      `<b>${stats.name}</b> · ${stats.meshes} meshes · ${stats.materials} mats`,
      `${stats.triangles.toLocaleString()} tris · ${stats.vertices.toLocaleString()} verts · ${stats.bones} bones · ${stats.loadMs} ms`,
    ].join('<br>');
  },
  onClips(clips) {
    const empty = $<HTMLDivElement>('anim-empty');
    const controls = $<HTMLDivElement>('anim-controls');
    const select = $<HTMLSelectElement>('clip-select');
    const grid = $<HTMLDivElement>('anim-presets');
    select.innerHTML = '';
    grid.innerHTML = '';
    if (!clips.length) {
      empty.classList.remove('hidden');
      controls.classList.add('hidden');
      return;
    }
    empty.classList.add('hidden');
    controls.classList.remove('hidden');
    clips.forEach((c, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `${c.name} (${c.duration.toFixed(2)}s)`;
      select.appendChild(opt);

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `chip anim-chip${i === 0 ? ' active' : ''}`;
      chip.dataset.index = String(i);
      chip.textContent = c.name;
      chip.title = `${c.name} (${c.duration.toFixed(2)}s)`;
      chip.addEventListener('click', () => {
        select.value = String(i);
        app.selectClip(i, true);
        syncActiveAnimChip(i);
      });
      grid.appendChild(chip);
    });
  },
  onFrame(time, duration, playing) {
    const scrub = $<HTMLInputElement>('anim-scrub');
    if (document.activeElement !== scrub) scrub.value = String(duration > 0 ? time / duration : 0);
    $('anim-time').textContent = `${time.toFixed(2)}s`;
    $('anim-play').textContent = playing ? 'Pause' : 'Play';
  },
  onRigInfo(info) {
    const note = $('face-mode-note');
    if (!info) {
      note.textContent = 'Waiting for rig…';
      return;
    }
    const parts: string[] = [];
    if (info.hasBoneFace) parts.push('Bone facial rig');
    if (info.morphCount > 0) parts.push(`${info.morphCount} morph targets`);
    note.textContent = parts.length ? parts.join(' + ') : 'No facial rig detected';
  },
});

// Debug / automation hook (used by tests and the future animation pipeline).
(window as unknown as { __mmkd: SceneApp; __mmkdModels: typeof MODELS }).__mmkd = app;
(window as unknown as { __mmkdModels: typeof MODELS }).__mmkdModels = MODELS;

/* -------------------------------------------------------------------------- */
/*  Model picker                                                              */
/* -------------------------------------------------------------------------- */

let activeModelId = '';

function selectModel(def: ModelDef): void {
  if (def.id === activeModelId) return;
  activeModelId = def.id;
  document.querySelectorAll<HTMLButtonElement>('.model-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.id === def.id);
  });
  history.replaceState(null, '', `?model=${def.id}`);
  void app.loadModel(def);
}

for (const def of MODELS) {
  const btn = document.createElement('button');
  btn.className = 'model-item';
  btn.dataset.id = def.id;
  btn.type = 'button';
  btn.innerHTML = `
    <span class="mi-main">
      <span class="mi-name">${def.name}</span>
      <span class="mi-tag">${def.tag}</span>
    </span>
    <span class="mi-desc">${def.description}</span>
  `;
  btn.addEventListener('click', () => {
    selectModel(def);
    if (mobileQuery.matches) setDrawer(false);
  });
  modelList.appendChild(btn);
}

/* -------------------------------------------------------------------------- */
/*  Mobile drawer                                                             */
/* -------------------------------------------------------------------------- */

const panelEl = $<HTMLElement>('panel');
const backdropEl = $<HTMLElement>('backdrop');
const menuToggleBtn = $<HTMLButtonElement>('menu-toggle');
const mobileQuery = window.matchMedia('(max-width: 860px), (max-height: 520px) and (pointer: coarse)');

function setDrawer(open: boolean): void {
  panelEl.classList.toggle('open', open);
  backdropEl.classList.toggle('open', open);
  menuToggleBtn.setAttribute('aria-expanded', String(open));
}

menuToggleBtn.addEventListener('click', () => {
  setDrawer(!panelEl.classList.contains('open'));
});
$('panel-close').addEventListener('click', () => setDrawer(false));
backdropEl.addEventListener('click', () => setDrawer(false));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && panelEl.classList.contains('open')) setDrawer(false);
});
// Leaving the mobile breakpoint closes the drawer state cleanly.
mobileQuery.addEventListener('change', () => {
  if (!mobileQuery.matches) setDrawer(false);
});

/* -------------------------------------------------------------------------- */
/*  Slider wiring                                                             */
/* -------------------------------------------------------------------------- */

function bindRange(
  id: string,
  outId: string,
  apply: (v: number) => void,
  format: (v: number) => string = (v) => v.toFixed(2),
): void {
  const input = $<HTMLInputElement>(id);
  const out = $<HTMLOutputElement>(outId);
  const update = () => {
    const v = parseFloat(input.value);
    out.textContent = format(v);
    apply(v);
    app.applyParams(params);
  };
  input.addEventListener('input', update);
  update();
}

function bindColor(id: string, outId: string, apply: (v: string) => void): void {
  const input = $<HTMLInputElement>(id);
  const out = $<HTMLOutputElement>(outId);
  const update = () => {
    const v = input.value.toLowerCase();
    out.textContent = v;
    apply(v);
    app.applyParams(params);
  };
  input.addEventListener('input', update);
  update();
}

const fmtEv = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
const fmtDeg = (v: number) => `${Math.round(v)}°`;
const fmtSoft = (v: number) => v.toFixed(3).replace(/0$/, '');

bindRange('exposure-ev', 'exposure-ev-out', (v) => (params.exposureEv = v), fmtEv);
bindRange('key-az', 'key-az-out', (v) => (params.azimuth = v), fmtDeg);
bindRange('key-el', 'key-el-out', (v) => (params.elevation = v), fmtDeg);
bindRange('shadow-str', 'shadow-str-out', (v) => (params.shadowStrength = v));
bindRange('shadow-soft', 'shadow-soft-out', (v) => (params.shadowSoftness = v), fmtSoft);
bindColor('shadow-color', 'shadow-color-out', (v) => (params.shadowColor = v));

bindRange('lut-str', 'lut-str-out', (v) => (params.lutStrength = v));
bindRange('ao-dark', 'ao-dark-out', (v) => (params.aoDarkStrength = v));
bindRange('recv-shadow', 'recv-shadow-out', (v) => (params.recvShadowAmount = v));
bindRange('spec', 'spec-out', (v) => (params.specular = v));
bindRange('broad-spec', 'broad-spec-out', (v) => (params.broadSpec = v));
bindRange('hair-aniso', 'hair-aniso-out', (v) => (params.hairAniso = v));
bindRange('sss', 'sss-out', (v) => (params.sss = v));
bindRange('rim', 'rim-out', (v) => (params.rim = v));
bindRange('rim-area', 'rim-area-out', (v) => (params.rimArea = v));
bindRange('env-str', 'env-str-out', (v) => (params.envStrength = v));
bindRange('normal-str', 'normal-str-out', (v) => (params.normalStrength = v));

bindRange('contrast', 'contrast-out', (v) => (params.contrast = v));
bindRange('saturation', 'saturation-out', (v) => (params.saturation = v));
bindRange('white-bal', 'white-bal-out', (v) => (params.whiteBalance = v));
bindRange('bloom', 'bloom-out', (v) => (params.bloom = v));
bindRange('bloom-th', 'bloom-th-out', (v) => (params.bloomThreshold = v));
bindRange('sharpen', 'sharpen-out', (v) => (params.sharpen = v));

bindRange('outline-px', 'outline-px-out2', (v) => {
  params.outlinePx = v;
  $('outline-px-out').textContent = v.toFixed(1);
}, (v) => v.toFixed(1));
bindColor('outline-color', 'outline-color-out', (v) => (params.outlineColor = v));
bindRange('outline-floor', 'outline-floor-out', (v) => (params.outlineLightFloor = v));

$('outline-px-out').textContent = params.outlinePx.toFixed(1);

const backdropSelect = $<HTMLSelectElement>('backdrop-select');
backdropSelect.addEventListener('change', () => {
  params.backdrop = backdropSelect.value as BackdropId;
  app.applyParams(params);
});

const tonemapSelect = $<HTMLSelectElement>('tonemap-select');
tonemapSelect.addEventListener('change', () => {
  params.tonemap = tonemapSelect.value as TonemapMode;
  app.applyParams(params);
});

const sliderMap: Array<[string, string, keyof RenderParams, (v: number) => string]> = [
  ['exposure-ev', 'exposure-ev-out', 'exposureEv', fmtEv],
  ['key-az', 'key-az-out', 'azimuth', fmtDeg],
  ['key-el', 'key-el-out', 'elevation', fmtDeg],
  ['shadow-str', 'shadow-str-out', 'shadowStrength', (v) => v.toFixed(2)],
  ['shadow-soft', 'shadow-soft-out', 'shadowSoftness', fmtSoft],
  ['lut-str', 'lut-str-out', 'lutStrength', (v) => v.toFixed(2)],
  ['ao-dark', 'ao-dark-out', 'aoDarkStrength', (v) => v.toFixed(2)],
  ['recv-shadow', 'recv-shadow-out', 'recvShadowAmount', (v) => v.toFixed(2)],
  ['spec', 'spec-out', 'specular', (v) => v.toFixed(2)],
  ['broad-spec', 'broad-spec-out', 'broadSpec', (v) => v.toFixed(2)],
  ['hair-aniso', 'hair-aniso-out', 'hairAniso', (v) => v.toFixed(2)],
  ['sss', 'sss-out', 'sss', (v) => v.toFixed(2)],
  ['rim', 'rim-out', 'rim', (v) => v.toFixed(2)],
  ['rim-area', 'rim-area-out', 'rimArea', (v) => v.toFixed(2)],
  ['env-str', 'env-str-out', 'envStrength', (v) => v.toFixed(2)],
  ['normal-str', 'normal-str-out', 'normalStrength', (v) => v.toFixed(2)],
  ['contrast', 'contrast-out', 'contrast', (v) => v.toFixed(2)],
  ['saturation', 'saturation-out', 'saturation', (v) => v.toFixed(2)],
  ['white-bal', 'white-bal-out', 'whiteBalance', (v) => v.toFixed(2)],
  ['bloom', 'bloom-out', 'bloom', (v) => v.toFixed(2)],
  ['bloom-th', 'bloom-th-out', 'bloomThreshold', (v) => v.toFixed(2)],
  ['sharpen', 'sharpen-out', 'sharpen', (v) => v.toFixed(2)],
  ['outline-px', 'outline-px-out2', 'outlinePx', (v) => v.toFixed(1)],
  ['outline-floor', 'outline-floor-out', 'outlineLightFloor', (v) => v.toFixed(2)],
];

document.querySelectorAll<HTMLButtonElement>('#look-presets .chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const id = chip.dataset.look as LookPresetId | undefined;
    if (!id || !LOOK_PRESETS[id]) return;
    Object.assign(params, LOOK_PRESETS[id]);
    for (const [elId, outId, key, fmt] of sliderMap) {
      const val = params[key];
      if (typeof val === 'number') {
        $<HTMLInputElement>(elId).value = String(val);
        $<HTMLOutputElement>(outId).textContent = fmt(val);
      }
    }
    $<HTMLInputElement>('shadow-color').value = params.shadowColor;
    $<HTMLOutputElement>('shadow-color-out').textContent = params.shadowColor;
    $<HTMLInputElement>('outline-color').value = params.outlineColor;
    $<HTMLOutputElement>('outline-color-out').textContent = params.outlineColor;
    $('outline-px-out').textContent = params.outlinePx.toFixed(1);
    backdropSelect.value = params.backdrop;
    tonemapSelect.value = params.tonemap;
    document.querySelectorAll<HTMLButtonElement>('#look-presets .chip').forEach((c) => {
      c.classList.toggle('active', c === chip);
    });
    app.applyParams(params);
  });
});

const weaponToggle = $<HTMLInputElement>('weapon-toggle');
function setWeapons(on: boolean): void {
  params.showWeapons = on;
  weaponToggle.checked = on;
  weaponToggle.nextElementSibling!.textContent = on ? 'shown' : 'hidden';
  app.applyParams(params);
}
weaponToggle.addEventListener('change', () => setWeapons(weaponToggle.checked));
setWeapons(params.showWeapons);

const outlineToggle = $<HTMLInputElement>('outline-toggle');
const outlineQuick = $<HTMLButtonElement>('outline-quick');

function setOutline(enabled: boolean): void {
  params.outlineEnabled = enabled;
  outlineToggle.checked = enabled;
  outlineQuick.textContent = enabled ? 'Outline on' : 'Outline off';
  outlineQuick.classList.toggle('off', !enabled);
  app.applyParams(params);
}
outlineToggle.addEventListener('change', () => setOutline(outlineToggle.checked));
outlineQuick.addEventListener('click', () => setOutline(!params.outlineEnabled));
setOutline(params.outlineEnabled);

/* -------------------------------------------------------------------------- */
/*  Toolbar                                                                   */
/* -------------------------------------------------------------------------- */

$('reset-view').addEventListener('click', () => app.resetView());
$('snapshot').addEventListener('click', () => {
  const dataUrl = app.snapshot();
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${activeModelId || 'render'}.png`;
  a.click();
});

/* -------------------------------------------------------------------------- */
/*  Animation controls                                                        */
/* -------------------------------------------------------------------------- */

const clipSelect = $<HTMLSelectElement>('clip-select');
function syncActiveAnimChip(index: number): void {
  document.querySelectorAll<HTMLButtonElement>('#anim-presets .anim-chip').forEach((c) => {
    c.classList.toggle('active', Number(c.dataset.index) === index);
  });
}
clipSelect.addEventListener('change', () => {
  const idx = parseInt(clipSelect.value, 10);
  app.selectClip(idx, true);
  syncActiveAnimChip(idx);
});

$('anim-play').addEventListener('click', () => {
  const playBtn = $('anim-play');
  const next = playBtn.textContent === 'Pause' ? false : true;
  app.setPlaying(next);
  playBtn.textContent = next ? 'Pause' : 'Play';
});

$('anim-stop').addEventListener('click', () => {
  app.stopAnimation();
  $('anim-play').textContent = 'Play';
  $<HTMLInputElement>('anim-scrub').value = '0';
  $('anim-time').textContent = '0.00s';
});

$<HTMLInputElement>('anim-scrub').addEventListener('input', (e) => {
  const v = parseFloat((e.target as HTMLInputElement).value);
  app.scrubTo(v * app.clipDuration);
});

$<HTMLInputElement>('anim-speed').addEventListener('input', (e) => {
  const v = parseFloat((e.target as HTMLInputElement).value);
  onSpeed(v);
});

function onSpeed(v: number): void {
  $('anim-speed-out').textContent = `${v.toFixed(2)}×`;
  app.setSpeed(v);
}

/* -------------------------------------------------------------------------- */
/*  Pose & Rig controls                                                       */
/* -------------------------------------------------------------------------- */

const poseSliderMap: Array<[string, string, keyof PoseParams]> = [
  ['pose-arm-drop', 'pose-arm-drop-out', 'armDrop'],
  ['pose-arm-swing', 'pose-arm-swing-out', 'armSwing'],
  ['pose-arm-twist', 'pose-arm-twist-out', 'armTwist'],
  ['pose-elbow-bend', 'pose-elbow-bend-out', 'elbowBend'],
  ['pose-shoulder-lift', 'pose-shoulder-lift-out', 'shoulderLift'],
  ['pose-torso-lean', 'pose-torso-lean-out', 'torsoLean'],
  ['pose-torso-twist', 'pose-torso-twist-out', 'torsoTwist'],
  ['pose-head-tilt', 'pose-head-tilt-out', 'headTilt'],
  ['pose-head-nod', 'pose-head-nod-out', 'headNod'],
];

function syncPoseUI(): void {
  for (const [elId, outId, key] of poseSliderMap) {
    const v = poseParams[key];
    $<HTMLInputElement>(elId).value = String(v);
    $<HTMLOutputElement>(outId).textContent = fmtDeg(v);
  }
}

function clearActivePoseChips(): void {
  document.querySelectorAll<HTMLButtonElement>('#pose-presets .chip').forEach((c) => {
    c.classList.remove('active');
  });
}

for (const [elId, outId, key] of poseSliderMap) {
  const input = $<HTMLInputElement>(elId);
  const out = $<HTMLOutputElement>(outId);
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    poseParams[key] = v;
    out.textContent = fmtDeg(v);
    clearActivePoseChips();
    app.setPoseParams(poseParams);
  });
}

document.querySelectorAll<HTMLButtonElement>('#pose-presets .chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const id = chip.dataset.pose as PosePresetId | undefined;
    if (!id || !POSE_PRESETS[id]) return;
    Object.assign(poseParams, POSE_PRESETS[id]);
    syncPoseUI();
    document.querySelectorAll<HTMLButtonElement>('#pose-presets .chip').forEach((c) => {
      c.classList.toggle('active', c === chip);
    });
    app.setPoseParams(poseParams);
  });
});

$('pose-reset').addEventListener('click', () => {
  Object.assign(poseParams, DEFAULT_POSE_PARAMS);
  syncPoseUI();
  document.querySelectorAll<HTMLButtonElement>('#pose-presets .chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.pose === 'neutral');
  });
  app.setPoseParams(poseParams);
});

/* -------------------------------------------------------------------------- */
/*  Face Expression controls                                                  */
/* -------------------------------------------------------------------------- */

type FaceNumericKey = Exclude<keyof FaceParams, 'lockFace' | 'autoBlink'>;

const faceSliderMap: Array<[string, string, FaceNumericKey]> = [
  ['face-smile', 'face-smile-out', 'smile'],
  ['face-mouth-open', 'face-mouth-open-out', 'mouthOpen'],
  ['face-pout', 'face-pout-out', 'pout'],
  ['face-blink', 'face-blink-out', 'blink'],
  ['face-wink-l', 'face-wink-l-out', 'winkL'],
  ['face-wink-r', 'face-wink-r-out', 'winkR'],
  ['face-smile-eyes', 'face-smile-eyes-out', 'smileEyes'],
  ['face-wide-eyes', 'face-wide-eyes-out', 'wideEyes'],
  ['face-brow-up', 'face-brow-up-out', 'browUp'],
  ['face-brow-shy', 'face-brow-shy-out', 'browShy'],
  ['face-gaze-x', 'face-gaze-x-out', 'gazeX'],
  ['face-gaze-y', 'face-gaze-y-out', 'gazeY'],
];

const faceLockToggle = $<HTMLInputElement>('face-lock-toggle');
const faceAutoBlinkToggle = $<HTMLInputElement>('face-autoblink-toggle');

function syncFaceTogglesUI(): void {
  faceLockToggle.checked = faceParams.lockFace;
  $('face-lock-out').textContent = faceParams.lockFace ? 'locked' : 'blend';
  faceAutoBlinkToggle.checked = faceParams.autoBlink;
  $('face-autoblink-out').textContent = faceParams.autoBlink ? 'on' : 'off';
}

function syncFaceUI(): void {
  for (const [elId, outId, key] of faceSliderMap) {
    const v = faceParams[key];
    $<HTMLInputElement>(elId).value = String(v);
    $<HTMLOutputElement>(outId).textContent = v.toFixed(2);
  }
  syncFaceTogglesUI();
}

function clearActiveEmotionChips(): void {
  document.querySelectorAll<HTMLButtonElement>('#emotion-presets .chip').forEach((c) => {
    c.classList.remove('active');
  });
}

for (const [elId, outId, key] of faceSliderMap) {
  const input = $<HTMLInputElement>(elId);
  const out = $<HTMLOutputElement>(outId);
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    faceParams[key] = v;
    out.textContent = v.toFixed(2);
    if (!faceParams.lockFace) {
      faceParams.lockFace = true;
      syncFaceTogglesUI();
    }
    clearActiveEmotionChips();
    app.setFaceParams(faceParams);
  });
}

faceLockToggle.addEventListener('change', () => {
  faceParams.lockFace = faceLockToggle.checked;
  syncFaceTogglesUI();
  app.setFaceParams(faceParams);
});

faceAutoBlinkToggle.addEventListener('change', () => {
  faceParams.autoBlink = faceAutoBlinkToggle.checked;
  if (faceParams.autoBlink && !faceParams.lockFace) {
    faceParams.lockFace = true;
  }
  syncFaceTogglesUI();
  app.setFaceParams(faceParams);
});

document.querySelectorAll<HTMLButtonElement>('#emotion-presets .chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const id = chip.dataset.emotion as EmotionPresetId | undefined;
    if (!id || !EMOTION_PRESETS[id]) return;
    Object.assign(faceParams, EMOTION_PRESETS[id]);
    faceParams.lockFace = id !== 'neutral';
    syncFaceUI();
    document.querySelectorAll<HTMLButtonElement>('#emotion-presets .chip').forEach((c) => {
      c.classList.toggle('active', c === chip);
    });
    app.setFaceParams(faceParams);
  });
});

$('face-reset').addEventListener('click', () => {
  Object.assign(faceParams, DEFAULT_FACE_PARAMS);
  syncFaceUI();
  document.querySelectorAll<HTMLButtonElement>('#emotion-presets .chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.emotion === 'neutral');
  });
  app.setFaceParams(faceParams);
});

/* -------------------------------------------------------------------------- */
/*  Keyboard shortcuts                                                        */
/* -------------------------------------------------------------------------- */

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'r' || e.key === 'R') app.resetView();
  if (e.key === 'o' || e.key === 'O') setOutline(!params.outlineEnabled);
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= MODELS.length) selectModel(MODELS[n - 1]);
});

/* -------------------------------------------------------------------------- */
/*  Boot                                                                      */
/* -------------------------------------------------------------------------- */

const urlModel = new URLSearchParams(location.search).get('model');
const initial = MODELS.find((m) => m.id === urlModel) ?? MODELS.find((m) => m.id === 'kay') ?? MODELS[0];
selectModel(initial);
