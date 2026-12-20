import './style.css';
import { SceneApp } from './viewer/SceneApp';
import { MODELS, type ModelDef } from './viewer/models';
import { DEFAULT_RENDER_PARAMS, type RenderParams } from './viewer/materials';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('canvas');
const modelList = $<HTMLDivElement>('model-list');
const loadingEl = $<HTMLDivElement>('loading');
const loadingText = $<HTMLDivElement>('loading-text');
const errorEl = $<HTMLDivElement>('error');
const statsEl = $<HTMLDivElement>('stats');

const params: RenderParams = { ...DEFAULT_RENDER_PARAMS };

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
    select.innerHTML = '';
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
    });
  },
  onFrame(time, duration, playing) {
    const scrub = $<HTMLInputElement>('anim-scrub');
    if (document.activeElement !== scrub) scrub.value = String(duration > 0 ? time / duration : 0);
    $('anim-time').textContent = `${time.toFixed(2)}s`;
    $('anim-play').textContent = playing ? 'Pause' : 'Play';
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

bindRange('exposure', 'exposure-out', (v) => (params.exposure = v));
bindRange('key-az', 'key-az-out', (v) => (params.azimuth = v), (v) => `${Math.round(v)}°`);
bindRange('key-el', 'key-el-out', (v) => (params.elevation = v), (v) => `${Math.round(v)}°`);
bindRange('shadow-th', 'shadow-th-out', (v) => (params.shadowThreshold = v));
bindRange('shadow-soft', 'shadow-soft-out', (v) => (params.shadowSoftness = v));
bindRange('spec', 'spec-out', (v) => (params.specular = v));
bindRange('rim', 'rim-out', (v) => (params.rim = v));
bindRange('normal-str', 'normal-str-out', (v) => (params.normalStrength = v));
bindRange('outline-px', 'outline-px-out2', (v) => (params.outlinePx = v), (v) => v.toFixed(1));

$('outline-px-out').textContent = params.outlinePx.toFixed(1);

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
clipSelect.addEventListener('change', () => app.selectClip(parseInt(clipSelect.value, 10), true));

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
const initial = MODELS.find((m) => m.id === urlModel) ?? MODELS.find((m) => m.id === 'yuzuha') ?? MODELS[0];
selectModel(initial);
