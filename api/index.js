/**
 * آداپتور Serverless Function برای Vercel
 * کل منطق src/index.js را بدون تغییر اجرا می‌کند و در صورت نبود KV کلودفلر،
 * نوشته‌های واقعی ۸ کانال تأییدشده را از تلگرام می‌خواند و در حافظه‌ی isolate کش می‌کند.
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

export default async function handler(req, res) {
  try {
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const rawUrl = req.url || '/';
    // بازسازی مسیر اصلی وقتی Vercel از طریق rewrite ارسال می‌کند
    const fullUrl = `${protocol}://${host}${rawUrl}`;
    const env = buildVercelEnv(fullUrl);
    const parsedUrl = new URL(fullUrl);

    if (
      parsedUrl.pathname === '/api/posts' ||
      parsedUrl.pathname === '/api/meta' ||
      parsedUrl.pathname === '/rss.xml'
    ) {
      await ensureFreshPosts(env);
    }

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    let body;
    if (hasBody) {
      if (typeof req.body === 'string' || req.body instanceof Buffer) {
        body = req.body;
      } else if (req.body && typeof req.body === 'object') {
        body = JSON.stringify(req.body);
      } else {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        body = Buffer.concat(chunks);
      }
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
