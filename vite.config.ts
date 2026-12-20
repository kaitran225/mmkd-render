import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIME: Record<string, string> = {
  '.fbx': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.dae': 'model/vnd.collada+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.dds': 'image/vnd-ms.dds',
  '.bin': 'application/octet-stream',
  '.json': 'application/json',
};

const UPSTREAM_MODEL_BASE =
  process.env.MODEL_FALLBACK_BASE_URL?.replace(/\/+$/, '') ||
  'https://raw.githubusercontent.com/kaitran225/mmkd-render/main/model';

/**
 * Serves the repository's `model/` folder at /model/* in both dev and preview,
 * so the original asset layout stays untouched (no copying into public/).
 * Files omitted during import (e.g. >10 MB binaries) are streamed from GitHub raw.
 */
function modelAssets(): Plugin {
  const modelRoot = path.resolve(process.cwd(), 'model');
  const handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/model/')) return next();
    try {
      const urlPath = decodeURIComponent(rawUrl.split('?')[0]);
      const rel = urlPath.replace(/^\/model\//, '');
      const filePath = path.resolve(modelRoot, rel);
      if (!filePath.startsWith(modelRoot + path.sep) && filePath !== modelRoot) {
        res.statusCode = 403;
        res.end('Forbidden');
        return;
      }
      fs.stat(filePath, (err, stat) => {
        if (!err && stat.isFile()) {
          res.statusCode = 200;
          res.setHeader('Content-Type', MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream');
          res.setHeader('Content-Length', String(stat.size));
          res.setHeader('Cache-Control', 'no-cache');
          fs.createReadStream(filePath).pipe(res);
          return;
        }
        const encodedRel = rel
          .split('/')
          .filter(Boolean)
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const upstreamUrl = `${UPSTREAM_MODEL_BASE}/${encodedRel}`;
        fetch(upstreamUrl)
          .then((upstream) => {
            if (!upstream.ok || !upstream.body) {
              res.statusCode = upstream.status === 404 ? 404 : 502;
              res.end(upstream.status === 404 ? 'Not found' : 'Upstream error');
              return;
            }
            res.statusCode = 200;
            res.setHeader('Content-Type', MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream');
            const len = upstream.headers.get('content-length');
            if (len) res.setHeader('Content-Length', len);
            res.setHeader('Cache-Control', 'public, max-age=3600');
            Readable.fromWeb(upstream.body as unknown as WebReadableStream).pipe(res);
          })
          .catch(() => {
            res.statusCode = 502;
            res.end('Upstream fetch failed');
          });
      });
    } catch {
      res.statusCode = 400;
      res.end('Bad request');
    }
  };
  return {
    name: 'mmkd-model-assets',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

const API_PROXY = {
  '/api': 'http://127.0.0.1:8787',
  '/generated': 'http://127.0.0.1:8787',
};

export default defineConfig({
  plugins: [modelAssets()],
  server: { port: 3000, host: '0.0.0.0', allowedHosts: true, proxy: API_PROXY },
  preview: { port: 3000, host: '0.0.0.0', allowedHosts: true, proxy: API_PROXY },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
