import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelDef } from './models';
import {
  buildMaterial,
  EndfieldMaterial,
  OutlineMaterial,
  resolveRule,
  DEFAULT_RENDER_PARAMS,
  type RenderParams,
} from './materials';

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
}

// 1x1 transparent PNG, used to short-circuit texture loads inside FBX files
// (we wire every texture ourselves with the Endfield shader).
const BLANK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const TEXTURE_URL_RE = /\.(png|jpe?g|tga|dds|bmp|psd|gif|webp|tif?f)(\?.*)?$/i;
const UV_DUPLICATE_RE = /_UV\d+$/i;

export class SceneApp {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private canvas: HTMLCanvasElement;
  private callbacks: SceneCallbacks;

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
  private fillWorld = new THREE.Vector3(0.6, 0.15, 0.55).normalize();
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private activeAction: THREE.AnimationAction | null = null;
  private selectedClip = 0;
  private playing = false;
  private speed = 1;

  private params: RenderParams = { ...DEFAULT_RENDER_PARAMS };
  private lightWorld = new THREE.Vector3(0.4, 0.6, 0.7).normalize();
  private loadToken = 0;
  private clock = new THREE.Clock();
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, callbacks: SceneCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setClearColor(0x000000, 0);

    this.shadowSize = Math.min(2048, this.renderer.capabilities.maxTextureSize || 2048);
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
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.8;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.7;
    this.controls.screenSpacePanning = true;

    this.resize();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas.parentElement ?? canvas);

    this.loop();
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

      // animation rig (clips baked into the file, if any)
      this.mixer = new THREE.AnimationMixer(object);
      this.clips = animations;
      this.selectedClip = 0;
      this.playing = false;
      this.activeAction = null;
      if (this.clips.length) {
        this.selectClip(0, !!override?.autoplay);
      }
      this.callbacks.onClips?.(this.clips.map((c) => ({ name: c.name, duration: c.duration })));
      this.callbacks.onStats?.(stats);

      // push current params to fresh materials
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
    for (const m of this.materials) m.applyParams(this.params);
    for (const o of this.outlineMats) {
      o.uniforms.uOutlinePx.value = this.params.outlineEnabled ? this.params.outlinePx : 0;
    }
    for (const w of this.weaponMeshes) w.visible = this.params.showWeapons;
    for (const oc of this.outlineMeshes) {
      oc.visible = this.params.outlineEnabled && (this.params.showWeapons || !oc.userData.isWeapon);
    }

    const az = THREE.MathUtils.degToRad(this.params.azimuth);
    const el = THREE.MathUtils.degToRad(this.params.elevation);
    this.lightWorld.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    // fill light roughly opposite the key, slightly to the side
    const faz = az + Math.PI * 0.78;
    const fel = THREE.MathUtils.degToRad(12);
    this.fillWorld.set(Math.cos(fel) * Math.sin(faz), Math.sin(fel), Math.cos(fel) * Math.cos(faz)).normalize();
  }

  resetView(): void {
    if (!this.root) return;
    this.frameModel(this.root, true);
  }

  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
  }

  /** Bounding box of the visible character (weapons excluded when a body exists). */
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
    this.selectedClip = index;
    this.activeAction?.fadeOut(0.15);
    this.activeAction = this.mixer.clipAction(this.clips[index]);
    this.activeAction.reset().fadeIn(0.15).play();
    this.activeAction.paused = !play;
    this.playing = play;
    this.activeAction.time = 0;
  }

  setPlaying(play: boolean): void {
    this.playing = play;
    if (this.activeAction) this.activeAction.paused = !play;
  }

  stopAnimation(): void {
    this.playing = false;
    if (this.activeAction) {
      this.activeAction.stop();
      this.activeAction.time = 0;
      this.activeAction.paused = true;
      this.activeAction.play();
    }
  }

  scrubTo(t: number): void {
    if (this.activeAction) {
      this.activeAction.time = t;
      if (this.mixer) this.mixer.update(0);
    }
  }

  setSpeed(s: number): void {
    this.speed = s;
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
    const source = sourceOverride ?? def.source;
    if (sourceOverride || def.format === 'glb') {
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
  }

  private async setupMeshes(def: ModelDef, object: THREE.Object3D, isGltf: boolean, texFlipY: boolean): Promise<void> {
    const tasks: Promise<void>[] = [];
    const matCache = new Map<string, Promise<EndfieldMaterial>>();
    const outlineMatsByKey = new Map<string, OutlineMaterial>();
    const outlineGroup: THREE.Mesh[] = [];

    const getOutlineMat = (key: string) => {
      let m = outlineMatsByKey.get(key);
      if (!m) {
        m = new OutlineMaterial();
        outlineMatsByKey.set(key, m);
      }
      return m;
    };

    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;

      // Duplicate meshes that only carry UV1/UV2/UV3 — the base mesh already renders fine.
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

    // Second pass: assign materials and clone outline shells.
    object.traverse((o) => {
      const mesh = o as THREE.Mesh & { __endfield?: EndfieldMaterial[] };
      if (!mesh.isMesh || !mesh.__endfield) return;
      const built = mesh.__endfield;
      for (const m of built) {
        if (!this.materials.includes(m)) this.materials.push(m);
      }
      mesh.material = (Array.isArray(mesh.material) ? built : built[0]) as unknown as THREE.Material | THREE.Material[];
      mesh.frustumCulled = false;

      // Weapons (umbrella, lance, …) are excluded from the render by default.
      const isWeapon = built.every((m) => m.rule.preset === 'weapon');
      mesh.userData.isWeapon = isWeapon;
      mesh.visible = isWeapon ? this.params.showWeapons : true;
      if (isWeapon) this.weaponMeshes.push(mesh);

      if (built.some((m) => m.rule.transparent)) {
        // transparent shells (lace, alpha cloth) look wrong with an inverted hull
        mesh.userData.noOutline = true;
        this.transparentMeshes.push(mesh);
        return;
      }

      // Smooth averaged normals for the outline shell: avoids cracks / spikes at
      // UV seams where the base mesh has split vertices with hard normals.
      ensureOutlineNormals(mesh.geometry);

      const outlineMat = getOutlineMat(built[0].rule.preset);
      if (!this.outlineMats.includes(outlineMat)) this.outlineMats.push(outlineMat);

      // Outline shell is a child with identity transform, so it inherits the
      // base mesh transform (including any animation on the node itself).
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
    const dist = Math.max(distV, distH) * 1.3;

    this.controls.minDistance = radius * 0.35;
    this.controls.maxDistance = radius * 10;
    this.controls.target.copy(center);

    const az = THREE.MathUtils.degToRad(18);
    const el = THREE.MathUtils.degToRad(4);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.camera.position.copy(center).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.001, dist * 0.01);
    this.camera.far = dist * 30 + radius * 10;
    this.camera.updateProjectionMatrix();
    this.controls.update();

    // Shadow-map frustum follows the character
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

    // Contact shadow under the feet
    if (this.ground) {
      this.scene.remove(this.ground);
      (this.ground.material as THREE.Material).dispose();
      (this.ground.geometry as THREE.BufferGeometry).dispose();
      this.ground = null;
    }
    const shadowSize = Math.max(size.x, size.z) * 1.9;
    const shadowTex = makeRadialShadowTexture();
    const groundMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.62,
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
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const m of this.outlineMats) m.uniforms.uResolution.value.set(w, h);
  }

  private loop = (): void => {
    if (this.disposed) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);

    // resolution uniform may be new if resize happened before outline mats existed
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    for (const m of this.outlineMats) m.uniforms.uResolution.value.copy(size);

    if (this.mixer && this.playing) {
      this.mixer.update(dt * this.speed);
    }

    this.controls.update();

    // shadow depth pass first, then main pass with view-space light uniforms
    this.renderShadowPass();

    const lightView = this.lightWorld.clone().transformDirection(this.camera.matrixWorldInverse);
    const fillView = this.fillWorld.clone().transformDirection(this.camera.matrixWorldInverse);
    const upView = new THREE.Vector3(0, 1, 0).transformDirection(this.camera.matrixWorldInverse);
    for (const m of this.materials) {
      m.uniforms.uLightDirView.value.copy(lightView);
      m.uniforms.uFillDirView.value.copy(fillView);
      m.uniforms.uUpView.value.copy(upView);
    }

    this.renderer.render(this.scene, this.camera);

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
    const up = Math.abs(this.lightWorld.y) > 0.985 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    cam.up.copy(up);
    cam.lookAt(this.shadowCenter);
    cam.updateMatrixWorld();
    this.shadowMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    // temporarily hide non-casters (outline shells, transparent shells, ground)
    const hidden: Array<{ o: THREE.Object3D; v: boolean }> = [];
    const hide = (o: THREE.Object3D | null | undefined) => {
      if (o && o.visible) {
        hidden.push({ o, v: o.visible });
        o.visible = false;
      }
    };
    for (const oc of this.outlineMeshes) hide(oc);
    for (const tm of this.transparentMeshes) hide(tm);
    hide(this.ground);

    const prevOverride = this.scene.overrideMaterial;
    const prevColor = this.renderer.getClearColor(new THREE.Color());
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

    const texel = new THREE.Vector2(1 / this.shadowSize, 1 / this.shadowSize);
    const normalBias = this.shadowRadius * 0.012;
    for (const m of this.materials) {
      const u = m.uniforms;
      u.uShadowMap.value = this.shadowTarget.texture;
      u.uShadowMatrix.value.copy(this.shadowMatrix);
      u.uShadowTexel.value.copy(texel);
      u.uShadowNormalBias.value = normalBias;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearModel();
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
  g.addColorStop(0.35, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.7, 'rgba(0,0,0,0.16)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
