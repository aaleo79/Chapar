/**
 * آداپتور Serverless Function برای Vercel
 * - اگر BACKEND_URL تنظیم باشد (مثلاً https://chapar.ali-hasani1975.workers.dev)،
 *   تمام درخواست‌های API به Cloudflare Worker (با دیتابیس KV و Workers AI) پروکسی می‌شوند.
 * - در غیر این صورت، نوشته‌های واقعی ۸ کانال تأییدشده را زنده از تلگرام می‌خواند و در حافظه کش می‌کند.
 */

import worker from '../src/index.js';
import { CHANNELS } from '../src/config.js';
import { crawlChannel } from '../src/telegram.js';

const CACHE_TTL_MS = 5 * 60 * 1000;

const memoryStore = new Map();
let lastWarmAt = 0;
let warmPromise = null;

const memoryKv = {
  async get(key, type = 'text') {
    if (!memoryStore.has(key)) return null;
    const val = memoryStore.get(key);
    return type === 'json' ? JSON.parse(val) : val;
  },
  async put(key, value) {
    memoryStore.set(key, String(value));
  },
  async delete(key) {
    memoryStore.delete(key);
  },
};

function buildVercelEnv(reqUrl) {
  const origin = new URL(reqUrl).origin;
  return {
    POSTS: memoryKv,
    AI: null,
    ASSETS: null,
    SITE_URL: process.env.SITE_URL || origin,
    BOT_USERNAME: process.env.BOT_USERNAME || 'chaparnews_bot',
    BOT_TOKEN: process.env.BOT_TOKEN || '',
    WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || '',
    ADMIN_ID: process.env.ADMIN_ID || '',
    TIMEZONE: process.env.TIMEZONE || 'Asia/Tehran',
  };
}

async function ensureFreshPosts(env) {
  const now = Date.now();
  if (lastWarmAt > 0 && now - lastWarmAt < CACHE_TTL_MS) {
    return;
  }
  if (!warmPromise) {
    warmPromise = (async () => {
      const approved = CHANNELS.filter((c) => c.approved);
      await Promise.allSettled(approved.map((ch) => crawlChannel(env, ch.handle)));
      lastWarmAt = Date.now();
    })().finally(() => {
      warmPromise = null;
    });
  }
  await warmPromise;
}

async function readRequestBody(req) {
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  if (!hasBody) return undefined;
  if (typeof req.body === 'string' || req.body instanceof Buffer) return req.body;
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  try {
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const rawUrl = req.url || '/';
    const fullUrl = `${protocol}://${host}${rawUrl}`;
    const parsedUrl = new URL(fullUrl);
    const body = await readRequestBody(req);

    // حالت پیشنهادی: استفاده از Cloudflare Worker به‌عنوان دیتابیس KV و موتور AI
    // اگر ورکر کلودفلر هنوز آپدیت نشده باشد (404/5xx)، به‌صورت خودکار از خواندن زنده تلگرام استفاده می‌کند.
    const backendBase = (process.env.BACKEND_URL || '').trim().replace(/\/$/, '');
    if (backendBase) {
      try {
        const upstreamUrl = `${backendBase}${rawUrl}`;
        const upstreamHeaders = new Headers();
        if (req.headers['content-type']) upstreamHeaders.set('content-type', req.headers['content-type']);
        if (req.headers['accept']) upstreamHeaders.set('accept', req.headers['accept']);
        if (req.headers['x-telegram-bot-api-secret-token']) {
          upstreamHeaders.set('x-telegram-bot-api-secret-token', req.headers['x-telegram-bot-api-secret-token']);
        }

        const upstreamRes = await fetch(upstreamUrl, {
          method: req.method,
          headers: upstreamHeaders,
          body,
        });

        const isPublicFeed =
          parsedUrl.pathname === '/api/posts' ||
          parsedUrl.pathname === '/api/meta' ||
          parsedUrl.pathname === '/rss.xml';

        if (!(isPublicFeed && (upstreamRes.status === 404 || upstreamRes.status >= 500))) {
          res.statusCode = upstreamRes.status;
          const contentType = upstreamRes.headers.get('content-type');
          if (contentType) res.setHeader('Content-Type', contentType);
          const cacheControl = upstreamRes.headers.get('cache-control');
          if (cacheControl) res.setHeader('Cache-Control', cacheControl);
          const buf = Buffer.from(await upstreamRes.arrayBuffer());
          res.end(buf);
          return;
        }
        console.error(
          JSON.stringify({
            event: 'backend_proxy_fallback',
            status: upstreamRes.status,
            path: parsedUrl.pathname,
          })
        );
      } catch (proxyErr) {
        console.error(
          JSON.stringify({
            event: 'backend_proxy_error',
            error: String(proxyErr),
            path: parsedUrl.pathname,
          })
        );
      }
    }

    const env = buildVercelEnv(fullUrl);

    if (
      parsedUrl.pathname === '/api/posts' ||
      parsedUrl.pathname === '/api/meta' ||
      parsedUrl.pathname === '/rss.xml'
    ) {
      await ensureFreshPosts(env);
    }

    const webRequest = new Request(fullUrl, {
      method: req.method,
      headers: req.headers,
      body,
    });

    const webResponse = await worker.fetch(webRequest, env, {
      waitUntil(promise) {
        Promise.resolve(promise).catch(console.error);
      },
    });

    res.statusCode = webResponse.status;
    webResponse.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    if (
      parsedUrl.pathname === '/api/posts' ||
      parsedUrl.pathname === '/api/meta' ||
      parsedUrl.pathname === '/rss.xml'
    ) {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    }

    const buffer = Buffer.from(await webResponse.arrayBuffer());
    res.end(buffer);
  } catch (error) {
    console.error(JSON.stringify({ event: 'vercel_handler_error', error: String(error) }));
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: 'خطای داخلی سرور' }));
  }
}
