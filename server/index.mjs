#!/usr/bin/env node
/**
 * MMKD text-to-animation backend (Animato-style, local only).
 *
 *   POST /api/prompt   { model, prompt }                → builds the full bpy prompt
 *   POST /api/run      { model, code?, preset? }        → runs a bpy script in headless Blender, returns animated GLB URL
 *   POST /api/animate  { model, prompt, provider, ... } → prompt → LLM → bpy script → run
 *   GET  /api/health
 *   GET  /generated/<file>.glb
 *
 * Zero npm dependencies: plain node:http + node:child_process + fetch.
 * The bpy script runs in a separate headless Blender process (E:\Blender by default,
 * override with BLENDER_PATH). Generated models are saved under ./generated.
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8787);
// Bind to all interfaces so the viewer can reach the API over the LAN.
// Set HOST=127.0.0.1 to keep it local-only. NOTE: /api/run executes Python by design.
const HOST = process.env.HOST || '0.0.0.0';
const GENERATED_DIR = path.join(ROOT, 'generated');
const CACHE_DIR = path.join(ROOT, 'server', 'cache');
const WORKER = path.join(ROOT, 'server', 'blender', 'animate_model.py');
const INSPECTOR = path.join(ROOT, 'server', 'blender', 'inspect_model.py');

await fsp.mkdir(GENERATED_DIR, { recursive: true });
await fsp.mkdir(CACHE_DIR, { recursive: true });

const MODELS = {
  ellen: { source: 'model/Ellen/EllenCostume.fbx', label: 'Ellen' },
  yuzuha: { source: 'model/Yuzuha/Yuzuha/Yuzuha.fbx', label: 'Yuzuha' },
  kuriaki: { source: 'model/Yuzuha/Yuzuha/Objects/Kuriaki/Kuriaki.fbx', label: 'Kuriaki' },
  kay: { source: 'model/Kay/source/kay.glb', label: 'Kay' },
};

function resolveBlender() {
  if (process.env.BLENDER_PATH && fs.existsSync(process.env.BLENDER_PATH)) return process.env.BLENDER_PATH;
  for (const p of ['E:/Blender/blender.exe', 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe']) {
    if (fs.existsSync(p)) return p;
  }
  return 'blender';
}
const BLENDER = resolveBlender();

/* -------------------------------------------------------------------------- */
/*  Blender worker plumbing                                                   */
/* -------------------------------------------------------------------------- */

function runBlender(script, args, timeoutMs = 300000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const proc = spawn(BLENDER, ['-b', '--python', script, '--', ...args], { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill();
    }, timeoutMs);
    proc.stdout.on('data', (d) => (stdout += d.toString()));
    proc.stderr.on('data', (d) => (stderr += d.toString()));
    proc.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}\n${err.message}`, timedOut, ms: Date.now() - started });
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, ms: Date.now() - started });
    });
  });
}

async function ensureSkeleton(modelId) {
  const cacheFile = path.join(CACHE_DIR, `${modelId}.json`);
  if (!fs.existsSync(cacheFile)) {
    const model = MODELS[modelId];
    const res = await runBlender(INSPECTOR, [model.source, path.relative(ROOT, cacheFile)], 180000);
    if (!fs.existsSync(cacheFile)) {
      throw new Error(`Skeleton inspection failed (exit ${res.code}): ${(res.stderr || res.stdout).slice(-800)}`);
    }
  }
  return JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
}

/* -------------------------------------------------------------------------- */
/*  Prompt builder                                                            */
/* -------------------------------------------------------------------------- */

const SKIP_BONE = /(finger|thumb|index|middle|ring|pinky|toe\d|nail|hair|skirt|tail|ear_|ear\d|eye|teeth|tongue|brow|lid|lip|cheek|mouth|jaw|nose|cloth|sleeve|ribbon|shoelace|uniform|metal|chain|strap|button|belt|accessor|ornament|jewel|glass|zipper|knot|tassel|feather|fur|wing|cape|scarf|coat|badge|pocket|jiggle|spring|dynamic|snake|tie|veil|shade|twist|fix|adv|shake|kuri|kur_|skin|sock|skirt|robe|dress|apron|lace|pleat)/i;
const CORE_BONE = /(^Bip001$|^Bip001 (Pelvis|Spine\d?|Neck|Head|R Clavicle|L Clavicle|R UpperArm|L UpperArm|R Forearm|L Forearm|R Hand|L Hand|R Thigh|L Thigh|R Calf|L Calf|R Foot|L Foot)$|^Hips|^Spine_|^UpperBody|^Chest_|^Neck_|^Head_|shoulder|arm_|elbow|wrist|hand_|leg_|knee|ankle|foot|^_rootJoint|^Bone_Root|^Skn_Kur_(Head|Neck|Spine|Arm|Leg|Clavicle)|^Skn_[LR]_Kur_(Arm|Leg|Clavicle))/i;

function fmtVec(v, n = 3) {
  return '[' + v.slice(0, 3).map((x) => Number(x).toFixed(n)).join(', ') + ']';
}

async function buildPrompt(modelId, userPrompt) {
  const skel = await ensureSkeleton(modelId);
  const model = MODELS[modelId];
  const arm = skel.armatures.reduce((a, b) => (a.bones.length >= b.bones.length ? a : b), skel.armatures[0]);
  const bones = arm.bones;
  const byName = new Map(bones.map((b) => [b.name, b]));

  // Hierarchy tree (indented).
  const roots = bones.filter((b) => !b.parent);
  const treeLines = [];
  const walk = (b, depth) => {
    if (treeLines.length < 420) treeLines.push('  '.repeat(depth) + b.name);
    for (const c of b.children) {
      const cb = byName.get(c);
      if (cb) walk(cb, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);

  const keyBones = bones.filter((b) => CORE_BONE.test(b.name) && !SKIP_BONE.test(b.name));
  const keyLines = keyBones.map(
    (b) =>
      `- ${b.name} | parent=${b.parent ?? 'none'} | head=${fmtVec(b.head)} tail=${fmtVec(b.tail)} | ` +
      `X=${fmtVec(b.local_x)} Y=${fmtVec(b.local_y)} Z=${fmtVec(b.local_z)}`,
  );

  const isYuzuha = modelId === 'yuzuha';
  const facing = 'The character stands upright, +Z is up, and it faces roughly -Y (Blender).';

  return `You are an expert Blender Python (bpy) animator. Write ONE short, safe bpy script that animates an already-imported rigged character.

## USER REQUEST
"${userPrompt}"

## SCENE STATE
- Model: ${model.label} (${model.source})
- The model is already imported. Do NOT import, export, create, delete or rename any objects/materials/meshes. Do NOT call bpy.ops export/import.
- Frame rate: 30 fps. ${facing}
- Primary armature object global: \`armature\` (name "${arm.name}", ${bones.length} bones, rest pose, all pose bones reset to identity).
${isYuzuha ? '- This rig contains TWO skeletons: use **Bip001 ...** bones for the main character. The "Bip002 ..." bones are a companion rig — ignore them.\n' : ''}- Other useful globals: \`scene\`, \`math\`.
- Helper functions already available in your script:
  - \`find_bone("regex or exact name", ...)\` → returns a pose bone (first match) or None. Always use this / lookup by name and skip None safely.
  - \`key_rot(pose_bone, frame, (rx, ry, rz))\` → sets bone.rotation_mode="XYZ", applies LOCAL delta euler rotation in DEGREES and inserts a keyframe.
  - \`key_loc(pose_bone, frame, (x, y, z))\` → sets pose-bone local translation and inserts a keyframe.
  - \`key_root_rot(frame, (rx, ry, rz))\` / \`key_root_loc(frame, (x, y, z))\` → world-space rotation (degrees) / location of the whole armature object (use for turns/steps/hops).
  - \`key_scale(pose_bone, frame, (sx, sy, sz))\`.

## HOW TO ROTATE BONES
- All rotations are LOCAL deltas relative to the rest pose (0,0,0 = rest).
- Each bone's local axes in world/armature space at rest are listed below: X, Y (along the bone head→tail), Z.
  To move a limb in a desired world direction, pick the local axis whose listed world vector is the rotation axis you want (right-hand rule).
- Helper example: \`key_rot(find_bone("^Bip001 R UpperArm$"), 1, (0, 0, 0))\`.
- To make a seamless loop, keyframe identical poses on the first and last frame.
- 30 fps: 2 seconds = frames 1..61, 3 seconds = frames 1..91. Animation duration is taken from the first/last keyframe.
- Keep angles plausible: body parts ±5..35°, limbs up to ±120°. Do not produce exploding deformation.

## BONE HIERARCHY (${bones.length} bones total${treeLines.length < bones.length ? `, first ${treeLines.length} shown` : ''})
${treeLines.join('\n')}

## KEY BONES — rest geometry (armature space, meters; local axes in world space)
${keyLines.join('\n')}

## OUTPUT
Return ONLY one Python code block (no prose) containing the complete script. It will be exec'd directly in the prepared namespace above.`;
}

/* -------------------------------------------------------------------------- */
/*  Built-in preset scripts (work without any AI key)                         */
/* -------------------------------------------------------------------------- */

function makePresetScript(modelId, preset, skeleton) {
  const arm = skeleton.armatures.reduce((a, b) => (a.bones.length >= b.bones.length ? a : b), skeleton.armatures[0]);
  const names = new Set(arm.bones.map((b) => b.name));
  const pick = (...pats) => {
    for (const p of pats) {
      if (names.has(p)) return p;
      try {
        const rx = new RegExp(p, 'i');
        for (const n of names) if (rx.test(n) && !/Bip002/i.test(n)) return n;
      } catch {}
    }
    return null;
  };
  const q = (n) => (n ? JSON.stringify(n) : 'null');
  const isKay = modelId === 'kay';

  // Root bone + which of its local axes points along the character's up axis.
  const rootBone = arm.bones.find((b) => !b.parent) || arm.bones[0];
  const mw = arm.matrix_world || [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  const mul3 = (m, v) => [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
  const rootAxes = {
    x: mul3(mw, rootBone.local_x),
    y: mul3(mw, rootBone.local_y),
    z: mul3(mw, rootBone.local_z),
  };
  // "up" = direction from pelvis to head in armature world space.
  const pelvisB = pick('^Bip001 Pelvis$', '^Hips_', '^Bone_Root$', '^Skn_Kur_Spine_01$');
  const headB = pick('^Bip001 Head$', '^Head_', '^Skn_Kur_Head$');
  let up = [0, 0, 1];
  if (pelvisB && headB) {
    const pb = arm.bones.find((b) => b.name === pelvisB);
    const hb = arm.bones.find((b) => b.name === headB);
    if (pb && hb) {
      const d = [hb.head_world[0] - pb.head_world[0], hb.head_world[1] - pb.head_world[1], hb.head_world[2] - pb.head_world[2]];
      const len = Math.hypot(...d) || 1;
      up = d.map((v) => v / len);
    }
  }
  let spinAxis = 'z';
  let spinSign = 1;
  let best = -1;
  for (const ax of ['x', 'y', 'z']) {
    const d = rootAxes[ax][0] * up[0] + rootAxes[ax][1] * up[1] + rootAxes[ax][2] * up[2];
    if (Math.abs(d) > best) {
      best = Math.abs(d);
      spinAxis = ax;
      spinSign = d >= 0 ? 1 : -1;
    }
  }
  // Python expression building a tuple with `expr` placed on the chosen local axis.
  const axisTuple = (expr) =>
    spinAxis === 'x' ? `(${expr}, 0, 0)` : spinAxis === 'y' ? `(0, ${expr}, 0)` : `(0, 0, ${expr})`;

  if (preset === 'spin') {
    // Spin the root bone around the character's vertical local axis.
    return `# built-in preset: spin (root bone '${rootBone.name}' around its local ${spinAxis} axis)
rootb = find_bone(${q(rootBone.name)})
for f, a in [(1, 0), (31, 180), (61, 360)]:
    key_rot(rootb, f, ${axisTuple(`${spinSign} * a`)})
`;
  }

  if (preset === 'bounce') {
    const bSpine = pick('^Bip001 Spine1$', '^Spine_08$', '^Bip001 Spine$', '^Skn_Kur_Spine_02$');
    return `# built-in preset: bounce (root bone '${rootBone.name}' hops vertically)
rootb = find_bone(${q(rootBone.name)})
spine = find_bone(${q(bSpine)})
for f in range(1, 49):
    t = (f - 1) / 48.0
    s = math.sin(t * math.pi * 2.0)
    key_loc(rootb, f, ${axisTuple(`0.06 * abs(s) * ${spinSign}`)})
    key_rot(spine, f, (0, 0, -2.5 * s))
`;
  }

  // Humanoid bones
  const spine = pick('^Bip001 Spine1$', '^Spine_08$', '^Bip001 Spine$', '^Skn_Kur_Spine_02$');
  const chest = pick('^Bip001 Spine2$', '^UpperBody1_09$', '^Chest_010$');
  const neck = pick('^Bip001 Neck$', '^Neck_011$', '^Skn_Kur_Neck$');
  const head = pick('^Bip001 Head$', '^Head_012$', '^Skn_Kur_Head$');
  const pelvis = pick('^Bip001 Pelvis$', '^Hips_07$', '^Bone_Root$', '^Skn_Kur_Spine_01$');
  const rUpper = pick('^Bip001 R UpperArm$', '^Right arm_', '^Skn_R_Kur_Arm_01$');
  const rFore = pick('^Bip001 R Forearm$', '^Right elbow_', '^Skn_R_Kur_Arm_02$');
  const rHand = pick('^Bip001 R Hand$', '^Right wrist_', '^Skn_R_Kur_Arm_03$');
  const lUpper = pick('^Bip001 L UpperArm$', '^Left arm_', '^Skn_L_Kur_Arm_01$');
  const lFore = pick('^Bip001 L Forearm$', '^Left elbow_', '^Skn_L_Kur_Arm_02$');
  const lHand = pick('^Bip001 L Hand$', '^Left wrist_', '^Skn_L_Kur_Arm_03$');
  const rLeg = pick('^Bip001 R Thigh$', '^Right leg_', '^Skn_R_Kur_Leg_01$');
  const lLeg = pick('^Bip001 L Thigh$', '^Left leg_', '^Skn_L_Kur_Leg_01$');

  if (preset === 'idle') {
    // Frames 1..73 (2.4s) breathing loop
    return `# built-in preset: idle breathing
spine = find_bone(${q(spine)})
chest = find_bone(${q(chest)})
neck  = find_bone(${q(neck)})
head  = find_bone(${q(head)})
pelvis = find_bone(${q(pelvis)})
l_arm = find_bone(${q(lUpper)})
r_arm = find_bone(${q(rUpper)})
N = 73
for f in range(1, N + 1):
    t = (f - 1) / (N - 1)
    w = math.sin(t * math.pi * 2.0)
    w2 = math.sin(t * math.pi * 4.0)
    key_rot(spine, f, (0.9 * w, 0, 1.2 * w))
    key_rot(chest, f, (0.6 * w2, 0, -0.8 * w))
    key_rot(neck, f, (0.5 * w, 0, -0.6 * w))
    key_rot(head, f, (0.8 * w, 1.5 * w2, 1.0 * w))
    key_rot(pelvis, f, (0, 0, 0.5 * w))
    key_rot(l_arm, f, (0, 1.2 * w, 0))
    key_rot(r_arm, f, (0, -1.2 * w, 0))
`;
  }

  if (preset === 'wave') {
    // Raise right arm, wave forearm + hand. Bone axes differ per rig, tuned roughly.
    const armLift = isKay ? 55 : 95;
    return `# built-in preset: wave
upper = find_bone(${q(rUpper)})
fore  = find_bone(${q(rFore)})
hand  = find_bone(${q(rHand)})
spine = find_bone(${q(spine)})
head  = find_bone(${q(head)})
N = 61
LIFT = ${armLift}
for f in range(1, N + 1):
    t = (f - 1) / (N - 1)
    w = math.sin(t * math.pi * 2.0 * 3.0)
    e = math.sin(t * math.pi)  # ease in/out of the whole gesture
    key_rot(upper, f, (0, LIFT * e, ${isKay ? 0 : 0}))
    key_rot(fore, f, (0, ${isKay ? 15 : 12} * w * e, ${isKay ? 18 : 0} * w * e))
    key_rot(hand, f, (${isKay ? 0 : 14} * w * e, 0, ${isKay ? 16 : 0} * w * e))
    key_rot(spine, f, (0, 0, 1.5 * w * e))
    key_rot(head, f, (0, 0, 2.0 * w * e))
`;
  }

  throw new Error(`Unknown preset: ${preset}`);
}

/* -------------------------------------------------------------------------- */
/*  Run a bpy script → animated GLB                                           */
/* -------------------------------------------------------------------------- */

async function runAnimation({ modelId, code, preset, prompt }) {
  if (!MODELS[modelId]) throw httpError(400, `Unknown model: ${modelId}`);
  const id = randomUUID().slice(0, 8);
  const tmpDir = path.join(GENERATED_DIR, 'tmp');
  await fsp.mkdir(tmpDir, { recursive: true });

  let scriptCode = code;
  if (preset) {
    const skeleton = await ensureSkeleton(modelId);
    scriptCode = makePresetScript(modelId, preset, skeleton);
  }
  if (!scriptCode || !scriptCode.trim()) throw httpError(400, 'No animation script (code) provided.');

  const codeFile = path.join(tmpDir, `${id}.py`);
  const resultFile = path.join(tmpDir, `${id}.result.json`);
  const jobFile = path.join(tmpDir, `${id}.job.json`);
  const outputRel = `generated/${id}.glb`;
  const outputAbs = path.join(ROOT, outputRel);

  await fsp.writeFile(codeFile, scriptCode, 'utf8');
  await fsp.writeFile(
    jobFile,
    JSON.stringify({ source: path.join(ROOT, MODELS[modelId].source), codeFile, output: outputAbs, resultFile }),
    'utf8',
  );

  const res = await runBlender(WORKER, [jobFile], 300000);
  let result = null;
  if (fs.existsSync(resultFile)) {
    try {
      result = JSON.parse(await fsp.readFile(resultFile, 'utf8'));
    } catch {}
  }
  // Best-effort temp cleanup
  for (const f of [codeFile, jobFile, resultFile]) fsp.rm(f, { force: true }).catch(() => {});

  if (!result || !result.ok) {
    const detail = (result && result.error) || res.stderr || res.stdout || `Blender exited with code ${res.code}`;
    throw httpError(422, `Animation script failed:\n${detail.slice(-2500)}`);
  }
  return {
    ok: true,
    url: `/${outputRel}`,
    clip: result.action || 'Animation',
    duration: result.duration,
    frameStart: result.frameStart,
    frameEnd: result.frameEnd,
    code: scriptCode,
    prompt: prompt || undefined,
    ms: res.ms,
  };
}

/* -------------------------------------------------------------------------- */
/*  AI providers                                                              */
/* -------------------------------------------------------------------------- */

const SYSTEM_INSTRUCTIONS =
  'You are an expert Blender Python animator. Reply with exactly one ```python ... ``` code block containing a complete, safe bpy animation script and nothing else.';

function extractCode(text) {
  const fences = [...text.matchAll(/```(?:python|py)?\s*\r?\n([\s\S]*?)```/gi)];
  if (fences.length) {
    // pick the longest fenced block (models often emit one script)
    return fences.map((m) => m[1].trim()).sort((a, b) => b.length - a.length)[0];
  }
  return text.trim();
}

async function callOpenAICompatible({ baseUrl, apiKey, model, prompt }) {
  const url = `${(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature: 0.25,
      messages: [
        { role: 'system', content: SYSTEM_INSTRUCTIONS },
        { role: 'user', content: prompt },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw httpError(502, `AI API error (${res.status}): ${data?.error?.message || JSON.stringify(data).slice(0, 500)}`);
  }
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw httpError(502, 'AI response contained no text.');
  return Array.isArray(content) ? content.map((c) => c.text || '').join('') : content;
}

async function callGemini({ apiKey, model, prompt }) {
  const m = model || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey || '')}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25 },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw httpError(502, `Gemini API error (${res.status}): ${data?.error?.message || JSON.stringify(data).slice(0, 500)}`);
  }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || '').join('');
  if (!text) throw httpError(502, 'Gemini returned no text (check the API key / model name).');
  return text;
}

/* -------------------------------------------------------------------------- */
/*  HTTP server                                                               */
/* -------------------------------------------------------------------------- */

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 4 * 1024 * 1024) throw httpError(413, 'Request body too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'Invalid JSON body');
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const p = u.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      });
      return res.end();
    }

    if (req.method === 'GET' && p === '/api/health') {
      return sendJson(res, 200, { ok: true, blender: BLENDER, blenderFound: fs.existsSync(BLENDER) || BLENDER === 'blender' });
    }

    if (req.method === 'POST' && p === '/api/prompt') {
      const body = await readJson(req);
      const modelId = body.model;
      if (!MODELS[modelId]) throw httpError(400, `Unknown model: ${modelId}`);
      const prompt = await buildPrompt(modelId, String(body.prompt || 'idle breathing animation'));
      return sendJson(res, 200, { ok: true, prompt });
    }

    if (req.method === 'POST' && p === '/api/run') {
      const body = await readJson(req);
      const out = await runAnimation({
        modelId: body.model,
        code: body.code,
        preset: body.preset,
        prompt: body.prompt,
      });
      return sendJson(res, 200, out);
    }

    if (req.method === 'POST' && p === '/api/animate') {
      const body = await readJson(req);
      const modelId = body.model;
      if (!MODELS[modelId]) throw httpError(400, `Unknown model: ${modelId}`);
      const prompt = await buildPrompt(modelId, String(body.prompt || 'idle breathing animation'));
      let text;
      if (body.provider === 'gemini') {
        text = await callGemini({ apiKey: body.apiKey, model: body.modelName, prompt });
      } else {
        text = await callOpenAICompatible({ baseUrl: body.baseUrl, apiKey: body.apiKey, model: body.modelName, prompt });
      }
      const code = extractCode(text);
      const out = await runAnimation({ modelId, code, prompt: body.prompt });
      return sendJson(res, 200, { ...out, promptText: prompt });
    }

    if (req.method === 'GET' && p.startsWith('/generated/')) {
      const rel = decodeURIComponent(p.slice('/generated/'.length));
      const file = path.resolve(GENERATED_DIR, rel);
      if (!file.startsWith(GENERATED_DIR + path.sep)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, {
        'Content-Type': 'model/gltf-binary',
        'Content-Length': String(fs.statSync(file).size),
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      return fs.createReadStream(file).pipe(res);
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    const status = err.status || 500;
    console.error(`[api] ${status} ${err.message}`);
    sendJson(res, status, { ok: false, error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[mmkd-server] listening on http://${HOST}:${PORT}  (blender: ${BLENDER})`);
});
