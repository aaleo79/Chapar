/**
 * سرور پیش‌نمایش محلی برای «چاپار»
 * - در حالت پیش‌فرض (`npm run dev`): از نمونه‌نوشته‌های آماده استفاده می‌کند.
 * - در حالت زنده (`npm run dev:live`): نوشته‌های واقعی ۸ کانال تأییدشده را مستقیم از تلگرام می‌خواند.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/index.js';
import { CHANNELS, KV_KEYS } from '../src/config.js';
import { PREVIEW_SEED_POSTS } from '../src/seed.js';
import { crawlChannel } from '../src/telegram.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const PORT = Number(process.env.PORT || 8787);
const USE_LIVE = process.env.LIVE_TELEGRAM === '1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function createMemoryKv(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    async get(key, type = 'text') {
      if (!store.has(key)) return null;
      const val = store.get(key);
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

const initialSeed = USE_LIVE
  ? {}
  : {
      [KV_KEYS.POSTS]: JSON.stringify(PREVIEW_SEED_POSTS),
      [KV_KEYS.LIKES]: JSON.stringify(
        Object.fromEntries(PREVIEW_SEED_POSTS.map((p) => [p.id, p.likesSeed || 0]))
      ),
      [KV_KEYS.STATE]: JSON.stringify({
        cursor: 0,
        lastIds: {},
        lastRunAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
        lastChannel: 'Homa_hambastegima',
        lastStatus: 'ok:3',
        issueStartDate: '2026-12-20',
      }),
    };

const mockKv = createMemoryKv(initialSeed);

const mockAssets = {
  async fetch(request) {
    const url = new URL(request.url);
    let relPath = decodeURIComponent(url.pathname);
    if (relPath === '/') relPath = '/index.html';
    const fullPath = path.resolve(PUBLIC_DIR, `.${relPath}`);

    if (!fullPath.startsWith(PUBLIC_DIR)) {
      return new Response('Forbidden', { status: 403 });
    }

    try {
      const content = await fs.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      return new Response(content, {
        status: 200,
        headers: {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        },
      });
    } catch {
      const fallback = await fs.readFile(path.join(PUBLIC_DIR, 'index.html'));
      return new Response(fallback, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
  },
};

const env = {
  POSTS: mockKv,
  ASSETS: mockAssets,
  AI: null,
  DEMO_MODE: USE_LIVE ? '' : 'true',
  SITE_URL: `http://localhost:${PORT}`,
  BOT_USERNAME: 'chaparnews_bot',
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || 'dev-local-secret',
  BOT_TOKEN: process.env.BOT_TOKEN || '',
  ADMIN_ID: process.env.ADMIN_ID || '0',
  TIMEZONE: 'Asia/Tehran',
};

async function warmLiveChannels() {
  if (!USE_LIVE) return;
  const approved = CHANNELS.filter((c) => c.approved);
  console.log(`Crawling ${approved.length} approved Telegram channels live...`);
  for (const ch of approved) {
    const res = await crawlChannel(env, ch.handle);
    console.log(
      res.ok
        ? `  [OK] @${ch.handle}: +${res.added} (fetched ${res.fetched}, skippedAds ${res.skippedAds})`
        : `  [ERR] @${ch.handle}: ${res.error}`
    );
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = `http://localhost:${PORT}${req.url || '/'}`;
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const chunks = [];
    if (hasBody) {
      for await (const chunk of req) chunks.push(chunk);
    }

    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    });

    const response = await worker.fetch(request, env, {
      waitUntil(promise) {
        Promise.resolve(promise).catch(console.error);
      },
    });

    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    const buffer = Buffer.from(await response.arrayBuffer());
    res.end(buffer);
  } catch (err) {
    console.error(err);
    res.statusCode = 500;
    res.end('Internal server error');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Chapar server running at http://localhost:${PORT} (mode: ${USE_LIVE ? 'LIVE_TELEGRAM' : 'PREVIEW'})`);
  warmLiveChannels().catch(console.error);
});
