# MMKD Renderer

WebGL2 viewer + Animato-style text-to-animation pipeline for the Endfield / Kay models in `model/`.

## Run

```bash
npm install
npm run server   # terminal 1 — animation backend (headless Blender worker on :8787)
npm run dev      # terminal 2 — viewer on http://127.0.0.1:5173
```

`npm run build && npm run preview` also works; the preview server proxies `/api` and `/generated` to the same backend.

Blender is auto-detected at `E:\Blender\blender.exe`; override with `BLENDER_PATH=/path/to/blender`.

Both servers bind `0.0.0.0`, so other devices on the LAN can open the viewer (e.g. `http://<your-lan-ip>:5173`); Windows Firewall may ask to allow Node once. The API is reachable on port `8787` too — keep it on a trusted network, since `/api/run` executes Python. Set `HOST=127.0.0.1` for the backend and use `npm run dev -- --host 127.0.0.1` to stay local-only. If you need the raw backend port proxied, it already is through Vite (`/api`, `/generated`).

## Renderer

- **Models**: Ellen, Yuzuha, Kuriaki (FBX) and Kay (GLB rig). Original files are served in place from `model/` at `/model/*` — nothing is copied into `public/`.
- **Weapons are hidden by default** (the umbrella / lance mesh is excluded from framing, stats, outline pass and shadow). Tick *Show weapons* to bring them back.
- **Shader** (`src/viewer/materials.ts`): custom GLSL port of `shader/endfield shader 5.0.blend` — base texture + tangent-space normal map (derivative cotangent frame), HSV value/saturation tone split from the `.blend` (`val 1.5` lit / `val 0.7` shadow), toon threshold/softness banding, mask-channel tonal variation (`M_R`), stylized specular band, Fresnel + matcap rim (`Eff_MatCap_*` lookup using the same `normal.xy * 0.49 + 0.5` mapping and thickness/width power-ramp math as the `rim light` group), plus inverted-hull outline with pixel-stable width.
- **Controls**: exposure, key-light azimuth/elevation, shadow threshold/softness, specular, rim, normal strength, outline toggle/width. Keyboard: `1-4` switch model, `R` reset view, `O` toggle outline. Toolbar: Reset view / Outline / PNG snapshot.
- **Stats**: visible meshes, materials, triangles, vertices, unique bones, load time.

## Animation

The viewer has an `AnimationMixer` wired to the clip UI (select / play-pause / stop / scrub / speed). Clips are **added as presets on request** — the in-page prompt/AI UI has been removed. The backend (`server/`) and headless Blender preset baking remain under the hood so new animations can be authored and saved as presets when requested.

### Backend API (kept for preset authoring)

| Method | Route | Body |
| --- | --- | --- |
| GET | `/api/health` | — |
| POST | `/api/run` | `{ model, preset? }` → `{ url, clip, duration, frameStart, frameEnd, code }` |
| GET | `/generated/<id>.glb` | baked animated model |

Scripts run **after** import with globals `bpy`, `math`, `armature`, `scene` and helpers `find_bone`, `key_rot`, `key_loc`, `key_scale`, `key_root_rot`, `key_root_loc`. The worker handles import, orientation normalisation (Kay's GLB arrives lying along Y in Blender), UV-duplicate cleanup, action collection and glTF export (`export_materials=EXPORT`, `export_image_format=NONE` — material names are preserved and textures are re-bound by the web renderer).

Generated/cached runtime data lives in `generated/` and `server/cache/` (both git-ignored).

## Layout

```
index.html, src/main.ts, src/style.css
src/viewer/models.ts       model + material rule table (which textures each material uses)
src/viewer/materials.ts    Endfield ShaderMaterial, outline material, texture loading
src/viewer/SceneApp.ts     three.js app: loading, framing, outlines, mixer, snapshot
server/index.mjs           dependency-free Node API + prompt builder + presets + AI calls
server/blender/*.py        Blender workers (inspect model, animate + export)
shader/                    original Endfield shader .blend files (reference)
model/                     source models + textures (served in place)
```
