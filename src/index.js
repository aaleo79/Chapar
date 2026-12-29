/**
 * نقطه‌ی ورود اصلی Cloudflare Worker «چاپار»
 * - fetch: وب‌اپ روزنامه‌ی قدیمی (دارایی‌های استاتیک) + API + RSS + بات تلگرام
 * - scheduled: خواندن خودکار هر ۵ دقیقه یک کانال (cron هر ۵ دقیقه)
 */

import { CATEGORIES, SITE_META } from './config.js';
import { buildRssXml } from './rss.js';
import {
  deleteCustomChannel,
  getCrawlerState,
  getEffectiveChannels,
  getPosts,
  mergePostsWithLikes,
  saveChannelOverride,
  toggleLike,
} from './storage.js';
import {
  crawlChannel,
  fetchChannelMessages,
  getTelegramWebhookInfo,
  handleTelegramWebhook,
  setupTelegramWebhook,
} from './telegram.js';
import {
  getTehranDateKey,
  jsonResponse,
  logError,
  logInfo,
  normalizeHandle,
  verifySecret,
} from './utils.js';

function computeIssueNumber(state, dateKey) {
  const start = new Date(`${state.issueStartDate || '2026-12-20'}T00:00:00Z`);
  const current = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(current.getTime())) return 1;
  const diffDays = Math.floor((current.getTime() - start.getTime()) / 86400000);
  return Math.max(1, diffDays + 1);
}

function buildMetaPayload(posts, channels, state, env) {
  const todayKey = getTehranDateKey(new Date(), env.TIMEZONE || SITE_META.timezone);
  const categoryCounts = Object.fromEntries(CATEGORIES.map((c) => [c.id, { total: 0, today: 0 }]));
  const channelCounts = Object.fromEntries(
    channels.map((c) => [c.handle, { total: 0, today: 0, likes: 0, latestAt: null, topCategory: null }])
  );
  const dateMap = new Map();
  const channelCatTallies = {};

  for (const post of posts) {
    const dk = getTehranDateKey(post.publishedAt, env.TIMEZONE || SITE_META.timezone);
    const isToday = dk === todayKey;

    if (categoryCounts[post.category]) {
      categoryCounts[post.category].total += 1;
      if (isToday) categoryCounts[post.category].today += 1;
    }

    if (!channelCounts[post.channel]) {
      channelCounts[post.channel] = { total: 0, today: 0, likes: 0, latestAt: null, topCategory: null };
    }
    const chStat = channelCounts[post.channel];
    chStat.total += 1;
    if (isToday) chStat.today += 1;
    chStat.likes += Number(post.likes || 0);
    if (!chStat.latestAt || new Date(post.publishedAt) > new Date(chStat.latestAt)) {
      chStat.latestAt = post.publishedAt;
    }

    if (!channelCatTallies[post.channel]) channelCatTallies[post.channel] = {};
    channelCatTallies[post.channel][post.category] =
      (channelCatTallies[post.channel][post.category] || 0) + 1;

    if (dk) {
      dateMap.set(dk, (dateMap.get(dk) || 0) + 1);
    }
  }

  for (const [handle, tally] of Object.entries(channelCatTallies)) {
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
    if (top && channelCounts[handle]) channelCounts[handle].topCategory = top[0];
  }

  const archiveDates = [...dateMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, count]) => ({ date, count }));

  const todayCount = dateMap.get(todayKey) || 0;
  const totalLikes = posts.reduce((sum, p) => sum + Number(p.likes || 0), 0);

  return {
    site: {
      title: SITE_META.title,
      subtitle: SITE_META.subtitle,
      publisher: SITE_META.publisher,
      motto: SITE_META.motto,
      manifesto: SITE_META.manifesto,
      maxPosts: SITE_META.maxPosts,
      botUsername: env.BOT_USERNAME || 'chaparnews_bot',
      siteUrl: env.SITE_URL || 'https://chapar.ali-hasani1975.workers.dev',
      timezone: env.TIMEZONE || SITE_META.timezone,
    },
    issue: {
      number: computeIssueNumber(state, todayKey),
      todayKey,
      todayCount,
      totalPosts: posts.length,
      totalLikes,
      approvedChannelsCount: channels.filter((c) => c.approved).length,
      pendingChannelsCount: channels.filter((c) => !c.approved).length,
      lastCrawlAt: state.lastRunAt,
      lastChannel: state.lastChannel,
      lastStatus: state.lastStatus,
    },
    categories: CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      shortLabel: c.shortLabel,
      description: c.description,
      ink: c.ink,
      total: categoryCounts[c.id]?.total || 0,
      today: categoryCounts[c.id]?.today || 0,
    })),
    channels: channels.map((c) => ({
      handle: c.handle,
      displayName: c.displayName,
      approved: c.approved,
      permissionNote: c.permissionNote,
      accent: c.accent,
      custom: Boolean(c.custom),
      bio: c.bio || '',
      stats: channelCounts[c.handle] || { total: 0, today: 0, likes: 0, latestAt: null, topCategory: null },
    })),
    archiveDates,
    demoMode: Boolean(env.DEMO_MODE),
  };
}

function filterAndSortPosts(posts, url, timezone) {
  const category = (url.searchParams.get('category') || '').trim();
  const channel = normalizeHandle(url.searchParams.get('channel') || '');
  const dateParam = (url.searchParams.get('date') || '').trim();
  const tag = (url.searchParams.get('tag') || '').trim().toLowerCase();
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const sort = (url.searchParams.get('sort') || 'newest').trim();

  let list = posts;

  if (category && category !== 'all') {
    list = list.filter((p) => p.category === category);
  }
  if (channel && channel !== 'all') {
    const chLower = channel.toLowerCase();
    list = list.filter((p) => p.channel.toLowerCase() === chLower);
  }
  if (dateParam) {
    const targetDate =
      dateParam === 'today' ? getTehranDateKey(new Date(), timezone) : dateParam;
    list = list.filter((p) => getTehranDateKey(p.publishedAt, timezone) === targetDate);
  }
  if (tag) {
    list = list.filter((p) =>
      Array.isArray(p.tags) && p.tags.some((t) => t.toLowerCase().includes(tag))
    );
  }
  if (q) {
    list = list.filter(
      (p) =>
        p.headline.toLowerCase().includes(q) ||
        p.text.toLowerCase().includes(q) ||
        p.channelTitle.toLowerCase().includes(q) ||
        p.channel.toLowerCase().includes(q) ||
        (Array.isArray(p.tags) && p.tags.some((t) => t.toLowerCase().includes(q)))
    );
  }

  const sorted = [...list];
  if (sort === 'popular') {
    sorted.sort(
      (a, b) =>
        Number(b.likes || 0) - Number(a.likes || 0) ||
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    );
  } else if (sort === 'oldest') {
    sorted.sort((a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime());
  } else if (sort === 'longest') {
    sorted.sort((a, b) => b.text.length - a.text.length);
  } else if (sort === 'shortest') {
    sorted.sort((a, b) => a.text.length - b.text.length);
  } else {
    sorted.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  }

  return sorted;
}

async function authorizeAdminQuery(url, env) {
  const key = url.searchParams.get('key') || '';
  if (!env.WEBHOOK_SECRET) return false;
  return verifySecret(key, env.WEBHOOK_SECRET);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      // سلامت سرویس
      if (pathname === '/health') {
        return jsonResponse({ ok: true, service: 'chapar', version: '2.0.0' });
      }

      // خوراک RSS
      if (pathname === '/rss.xml') {
        const posts = await mergePostsWithLikes(env);
        const xml = buildRssXml(posts, env.SITE_URL || url.origin);
        return new Response(xml, {
          status: 200,
          headers: {
            'Content-Type': 'application/rss+xml; charset=utf-8',
            'Cache-Control': 'public, max-age=120',
          },
        });
      }

      // دریافت داده‌های کامل صفحه / فیلترشده
      if (pathname === '/api/posts' && request.method === 'GET') {
        const [posts, channels, state] = await Promise.all([
          mergePostsWithLikes(env),
          getEffectiveChannels(env),
          getCrawlerState(env),
        ]);

        const timezone = env.TIMEZONE || SITE_META.timezone;
        const filtered = filterAndSortPosts(posts, url, timezone);
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 200)));
        const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
        const paged = filtered.slice(offset, offset + limit).map((p) => ({
          ...p,
          dateKey: getTehranDateKey(p.publishedAt, timezone),
        }));

        const meta = buildMetaPayload(posts, channels, state, env);
        return jsonResponse(
          {
            ok: true,
            posts: paged,
            totalMatched: filtered.length,
            meta,
          },
          { cacheControl: env.DEMO_MODE ? 'no-store' : 'public, max-age=30, s-maxage=60' }
        );
      }

      if (pathname === '/api/meta' && request.method === 'GET') {
        const [posts, channels, state] = await Promise.all([
          mergePostsWithLikes(env),
          getEffectiveChannels(env),
          getCrawlerState(env),
        ]);
        return jsonResponse(
          { ok: true, meta: buildMetaPayload(posts, channels, state, env) },
          { cacheControl: env.DEMO_MODE ? 'no-store' : 'public, max-age=60, s-maxage=120' }
        );
      }

      // ثبت / لغو لایک
      if (pathname === '/api/like' && request.method === 'POST') {
        const body = await request.json().catch(() => null);
        const postId = String(body?.postId || '').trim();
        const delta = body?.delta === -1 ? -1 : 1;

        if (!postId || postId.length > 100) {
          return jsonResponse({ ok: false, error: 'شناسه نوشته نامعتبر است.' }, { status: 400 });
        }

        const existingPosts = await getPosts(env);
        if (!existingPosts.some((p) => p.id === postId)) {
          return jsonResponse({ ok: false, error: 'نوشته یافت نشد.' }, { status: 404 });
        }

        const likes = await toggleLike(env, postId, delta);
        return jsonResponse({ ok: true, postId, likes });
      }

      // وضعیت اتصال به تلگرام و سرویس‌ها (بدون افشای هیچ راز یا توکنی)
      if (pathname === '/api/admin/status' && request.method === 'GET') {
        const authorized = await authorizeAdminQuery(url, env);
        if (!authorized) {
          return jsonResponse({ ok: false, error: 'دسترسی غیرمجاز' }, { status: 401 });
        }
        const [posts, state, webhookInfo] = await Promise.all([
          getPosts(env),
          getCrawlerState(env),
          getTelegramWebhookInfo(env),
        ]);
        return jsonResponse({
          ok: true,
          config: {
            hasBotToken: Boolean(env.BOT_TOKEN),
            hasWebhookSecret: Boolean(env.WEBHOOK_SECRET),
            hasAdminId: Boolean(env.ADMIN_ID && !String(env.ADMIN_ID).includes('REPLACE')),
            hasAiBinding: Boolean(env.AI && typeof env.AI.run === 'function'),
            hasPostsKv: Boolean(env.POSTS),
          },
          crawler: {
            totalPosts: posts.length,
            lastRunAt: state.lastRunAt,
            lastChannel: state.lastChannel,
            lastStatus: state.lastStatus,
            cursor: state.cursor,
          },
          telegramWebhook: webhookInfo?.result || null,
        });
      }

      // اتصال دوباره‌ی وب‌هوک بات تلگرام
      if (pathname === '/setup') {
        const authorized = await authorizeAdminQuery(url, env);
        if (!authorized) {
          return jsonResponse({ ok: false, error: 'دسترسی غیرمجاز' }, { status: 401 });
        }
        const result = await setupTelegramWebhook(env, env.SITE_URL || url.origin);
        logInfo('webhook_setup_called', { ok: Boolean(result?.ok) });
        return jsonResponse({ ok: Boolean(result?.ok), telegram: result });
      }

      // خواندن فوری یک کانال (یا کانال بعدی در چرخش)
      if (pathname === '/run') {
        const authorized = await authorizeAdminQuery(url, env);
        if (!authorized) {
          return jsonResponse({ ok: false, error: 'دسترسی غیرمجاز' }, { status: 401 });
        }
        const channel = url.searchParams.get('c') || null;
        const result = await crawlChannel(env, channel);
        return jsonResponse(result, { status: result.ok ? 200 : 502 });
      }

      // مدیریت کانال‌ها توسط ادمین (افزودن، تأیید، ویرایش، حذف) بدون دیپلوی مجدد
      if (pathname === '/api/admin/channels' && request.method === 'POST') {
        const authorized = await authorizeAdminQuery(url, env);
        if (!authorized) {
          return jsonResponse({ ok: false, error: 'رمز مدیریت نادرست است.' }, { status: 401 });
        }
        const body = await request.json().catch(() => null);
        const action = String(body?.action || 'upsert');
        const handle = normalizeHandle(body?.handle || '');
        if (!handle || !/^[A-Za-z0-9_]{4,64}$/.test(handle)) {
          return jsonResponse({ ok: false, error: 'نام کاربری کانال معتبر نیست.' }, { status: 400 });
        }

        if (action === 'delete') {
          const result = await deleteCustomChannel(env, handle);
          logInfo('channel_deleted', result);
          return jsonResponse({ ok: true, ...result });
        }

        let resolvedName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
        let previewCount = null;
        if (action === 'add' && !resolvedName) {
          try {
            const fetched = await fetchChannelMessages(handle);
            resolvedName = fetched.channelTitle || `@${handle}`;
            previewCount = fetched.messages.length;
          } catch {
            resolvedName = `@${handle}`;
          }
        }

        const approved = typeof body.approved === 'boolean' ? body.approved : true;
        const patch = {
          approved,
          permissionNote: body.permissionNote || (approved ? 'تأیید شده' : 'تأیید شود'),
          ...(resolvedName ? { displayName: resolvedName } : {}),
          ...(typeof body.bio === 'string' ? { bio: body.bio.trim().slice(0, 220) } : {}),
        };
        const updated = await saveChannelOverride(env, handle, patch);

        let crawlResult = null;
        if (body.crawlNow) {
          crawlResult = await crawlChannel(env, handle);
        }

        logInfo('channel_override_updated', { handle, approved: updated.approved, action });
        return jsonResponse({
          ok: true,
          handle,
          override: updated,
          previewCount,
          crawl: crawlResult,
        });
      }

      // وب‌هوک بات تلگرام
      if (pathname === '/webhook' && request.method === 'POST') {
        const secretHeader = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
        if (env.WEBHOOK_SECRET) {
          const valid = await verifySecret(secretHeader, env.WEBHOOK_SECRET);
          if (!valid) {
            return jsonResponse({ ok: false, error: 'Invalid webhook secret' }, { status: 401 });
          }
        }
        const update = await request.json().catch(() => null);
        // پردازش غیرمسدودکننده برای پاسخ فوری به تلگرام
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(handleTelegramWebhook(env, update));
          return jsonResponse({ ok: true });
        }
        const res = await handleTelegramWebhook(env, update);
        return jsonResponse(res);
      }

      // دارایی‌های استاتیک وب‌اپ
      if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        return env.ASSETS.fetch(request);
      }

      return jsonResponse({ ok: false, error: 'Not found' }, { status: 404 });
    } catch (error) {
      logError('request_unhandled_error', error, { path: pathname, method: request.method });
      return jsonResponse({ ok: false, error: 'خطای داخلی سرور' }, { status: 500 });
    }
  },

  async scheduled(controller, env, ctx) {
    const run = async () => {
      logInfo('cron_tick_start', { cron: controller.cron });
      await crawlChannel(env, null);
    };
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(run());
    } else {
      await run();
    }
  },
};
