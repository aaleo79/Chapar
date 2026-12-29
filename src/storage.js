/**
 * لایه‌ی ذخیره‌سازی KV (با نام متغیر POSTS)
 * طراحی کم‌مصرف متناسب با سقف پلن رایگان Cloudflare:
 *  - کل نوشته‌ها (تا ۲۰۰ متن آخر) در یک کلید فشرده `posts_v2`
 *  - شمارنده‌ی لایک‌ها در یک کلید واحد `likes_v1`
 *  - وضعیت خزنده‌ی کانال‌ها در `state_v1`
 *  - صف تأیید متن‌های ارسالی کاربران به بات در `pending_v1`
 */

import { CHANNELS, KV_KEYS, SITE_META } from './config.js';
import {
  buildExcerpt,
  categorizeByKeywords,
  deriveFallbackHeadline,
  estimateReadingMinutes,
  extractHashtags,
  normalizeHandle,
  sanitizeCategory,
} from './utils.js';

async function readJson(kv, key, fallback) {
  const raw = await kv.get(key, 'text');
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJson(kv, key, value) {
  await kv.put(key, JSON.stringify(value));
}

/**
 * تبدیل نوشته‌های قدیمی (نسخه ۱ بریف) به ساختار غنی نسخه ۲ بدون از دست دادن هیچ داده‌ای
 */
export function normalizePost(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const channel = normalizeHandle(raw.channel || raw.source || raw.channelHandle || '');
  const text = String(raw.text || raw.content || '').trim();
  if (!text) return null;

  const id = String(raw.id || `${channel || 'manual'}_${raw.msgId || crypto.randomUUID().slice(0, 8)}`);
  const publishedAt = raw.publishedAt || raw.date || raw.createdAt || new Date().toISOString();
  const category = raw.category ? sanitizeCategory(raw.category) : categorizeByKeywords(text);
  const headline = raw.headline || deriveFallbackHeadline(text);
  const excerpt = raw.excerpt || buildExcerpt(text, 220);
  const tags = Array.isArray(raw.tags) && raw.tags.length ? raw.tags.slice(0, 4) : extractHashtags(text, 3);
  const readingMinutes = Number(raw.readingMinutes) > 0 ? Number(raw.readingMinutes) : estimateReadingMinutes(text);

  return {
    id,
    msgId: raw.msgId ? Number(raw.msgId) : null,
    channel: channel || 'chapar_editorial',
    channelTitle: raw.channelTitle || getChannelDisplayName(channel),
    url: raw.url || (channel && raw.msgId ? `https://t.me/${channel}/${raw.msgId}` : null),
    headline,
    text,
    excerpt,
    category,
    tags,
    readingMinutes,
    publishedAt: new Date(publishedAt).toISOString(),
    collectedAt: raw.collectedAt || new Date().toISOString(),
    sourceType: raw.sourceType || 'channel', // 'channel' | 'manual'
    aiClassified: Boolean(raw.aiClassified),
    hasMediaCaption: Boolean(raw.hasMediaCaption),
    likesSeed: Number(raw.likes || 0),
  };
}

export function getChannelDisplayName(handle) {
  const clean = normalizeHandle(handle).toLowerCase();
  const found = CHANNELS.find((c) => c.handle.toLowerCase() === clean);
  return found ? found.displayName : handle ? `@${handle}` : 'ارسالی مخاطبان';
}

export async function getPosts(env) {
  const current = await readJson(env.POSTS, KV_KEYS.POSTS, null);
  if (Array.isArray(current)) {
    return current;
  }
  // سازگاری با داده‌های قدیمی‌تر که با کلید `posts` ذخیره شده بودند
  const legacy = await readJson(env.POSTS, KV_KEYS.LEGACY_POSTS, []);
  if (Array.isArray(legacy) && legacy.length) {
    return legacy.map(normalizePost).filter(Boolean);
  }
  return [];
}

export async function savePosts(env, posts) {
  const sorted = [...posts]
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .slice(0, SITE_META.maxPosts);
  await writeJson(env.POSTS, KV_KEYS.POSTS, sorted);
  return sorted;
}

export async function addPosts(env, newPosts) {
  if (!newPosts.length) return { added: [], total: 0 };
  const existing = await getPosts(env);
  const existingIds = new Set(existing.map((p) => p.id));
  const added = [];
  for (const item of newPosts) {
    const normalized = normalizePost(item);
    if (!normalized || existingIds.has(normalized.id)) continue;
    existingIds.add(normalized.id);
    added.push(normalized);
  }
  if (!added.length) return { added: [], total: existing.length };
  const saved = await savePosts(env, [...added, ...existing]);
  return { added, total: saved.length };
}

export async function deletePostById(env, postId) {
  const existing = await getPosts(env);
  const next = existing.filter((p) => p.id !== postId);
  if (next.length === existing.length) return false;
  await savePosts(env, next);
  return true;
}

export async function updatePostCategory(env, postId, categoryId) {
  const existing = await getPosts(env);
  let updated = null;
  const next = existing.map((p) => {
    if (p.id !== postId) return p;
    updated = { ...p, category: sanitizeCategory(categoryId) };
    return updated;
  });
  if (!updated) return null;
  await savePosts(env, next);
  return updated;
}

export async function getLikesMap(env) {
  const map = await readJson(env.POSTS, KV_KEYS.LIKES, {});
  return map && typeof map === 'object' ? map : {};
}

export async function toggleLike(env, postId, delta = 1) {
  const map = await getLikesMap(env);
  const current = Math.max(0, Number(map[postId] || 0));
  const nextVal = Math.max(0, current + (delta >= 0 ? 1 : -1));
  map[postId] = nextVal;
  await writeJson(env.POSTS, KV_KEYS.LIKES, map);
  return nextVal;
}

export async function getCrawlerState(env) {
  const state = await readJson(env.POSTS, KV_KEYS.STATE, null);
  return state && typeof state === 'object'
    ? {
        cursor: Number(state.cursor || 0),
        lastIds: state.lastIds && typeof state.lastIds === 'object' ? state.lastIds : {},
        lastRunAt: state.lastRunAt || null,
        lastChannel: state.lastChannel || null,
        lastStatus: state.lastStatus || null,
        issueStartDate: state.issueStartDate || '2026-12-20',
      }
    : {
        cursor: 0,
        lastIds: {},
        lastRunAt: null,
        lastChannel: null,
        lastStatus: null,
        issueStartDate: '2026-12-20',
      };
}

export async function saveCrawlerState(env, state) {
  await writeJson(env.POSTS, KV_KEYS.STATE, state);
}

export async function getChannelOverrides(env) {
  const data = await readJson(env.POSTS, KV_KEYS.CHANNEL_OVERRIDES, {});
  return data && typeof data === 'object' ? data : {};
}

export async function saveChannelOverride(env, handle, patch) {
  const clean = normalizeHandle(handle);
  const overrides = await getChannelOverrides(env);
  overrides[clean] = { ...(overrides[clean] || {}), ...patch };
  await writeJson(env.POSTS, KV_KEYS.CHANNEL_OVERRIDES, overrides);
  return overrides[clean];
}

export async function deleteCustomChannel(env, handle) {
  const clean = normalizeHandle(handle);
  const overrides = await getChannelOverrides(env);
  const isBuiltIn = CHANNELS.some((c) => c.handle.toLowerCase() === clean.toLowerCase());
  if (isBuiltIn) {
    overrides[clean] = { ...(overrides[clean] || {}), approved: false, permissionNote: 'غیرفعال‌شده' };
  } else {
    delete overrides[clean];
  }
  await writeJson(env.POSTS, KV_KEYS.CHANNEL_OVERRIDES, overrides);
  return { deleted: !isBuiltIn, handle: clean };
}

export async function getEffectiveChannels(env) {
  const overrides = await getChannelOverrides(env);
  const baseHandles = new Set(CHANNELS.map((c) => c.handle.toLowerCase()));
  const accentPalette = ['#7a2e2e', '#2c4c5b', '#4a5d3f', '#6b4c2a', '#4d3e5e', '#2d5a4c', '#8a4a2b', '#3e4c59'];

  const merged = CHANNELS.map((ch) => {
    const ov = overrides[ch.handle] || {};
    return {
      ...ch,
      custom: false,
      approved: typeof ov.approved === 'boolean' ? ov.approved : ch.approved,
      displayName: typeof ov.displayName === 'string' && ov.displayName.trim() ? ov.displayName.trim() : ch.displayName,
      permissionNote: typeof ov.permissionNote === 'string' ? ov.permissionNote : ch.permissionNote,
      bio: typeof ov.bio === 'string' ? ov.bio : '',
    };
  });

  // کانال‌های سفارشی اضافه‌شده توسط ادمین
  let idx = 0;
  for (const [handle, ov] of Object.entries(overrides)) {
    if (baseHandles.has(handle.toLowerCase())) continue;
    if (!ov || typeof ov !== 'object') continue;
    merged.push({
      handle,
      displayName: typeof ov.displayName === 'string' && ov.displayName.trim() ? ov.displayName.trim() : `@${handle}`,
      approved: typeof ov.approved === 'boolean' ? ov.approved : true,
      permissionNote: typeof ov.permissionNote === 'string' ? ov.permissionNote : 'افزوده‌شده توسط مدیر',
      accent: typeof ov.accent === 'string' ? ov.accent : accentPalette[idx % accentPalette.length],
      bio: typeof ov.bio === 'string' ? ov.bio : '',
      custom: true,
    });
    idx += 1;
  }

  return merged;
}

export async function getPendingSubmissions(env) {
  const list = await readJson(env.POSTS, KV_KEYS.PENDING, []);
  return Array.isArray(list) ? list : [];
}

export async function savePendingSubmissions(env, list) {
  await writeJson(env.POSTS, KV_KEYS.PENDING, list.slice(0, 50));
}

export async function mergePostsWithLikes(env) {
  const [posts, likes] = await Promise.all([getPosts(env), getLikesMap(env)]);
  return posts.map((post) => ({
    ...post,
    likes: Math.max(0, Number(likes[post.id] ?? post.likesSeed ?? 0)),
  }));
}
