/**
 * اتصال به تلگرام:
 *  ۱. خواندن صفحه‌ی وب عمومی کانال‌ها (t.me/s/<channel>) — فقط متن و توضیح عکس
 *  ۲. ارسال خبر انتشار برای مدیر با دکمه‌های «حذف از صفحه» و تغییر دسته‌بندی
 *  ۳. دریافت ارسال دستی به بات (متن مدیر مستقیم، متن دیگران پس از تأیید مدیر)
 */

import { CATEGORY_MAP, SITE_META } from './config.js';
import { analyzePost } from './ai.js';
import {
  addPosts,
  deletePostById,
  getCrawlerState,
  getEffectiveChannels,
  getPendingSubmissions,
  saveCrawlerState,
  savePendingSubmissions,
  updatePostCategory,
} from './storage.js';
import {
  buildExcerpt,
  estimateReadingMinutes,
  htmlToCleanText,
  logError,
  logInfo,
  normalizeHandle,
  toPersianDigits,
} from './utils.js';

const TELEGRAM_API_BASE = 'https://api.telegram.org';

/**
 * استخراج پیام‌های متنی (و توضیح عکس/ویدئو بدون خود مدیا) از HTML صفحه‌ی عمومی t.me/s/<channel>
 */
export function parseTelegramChannelHtml(html, channelHandle) {
  if (!html || typeof html !== 'string') return { channelTitle: `@${channelHandle}`, messages: [] };

  const titleMatch = html.match(/<div class="tgme_channel_info_header_title"[^>]*>([\s\S]*?)<\/div>/i);
  const channelTitle = titleMatch ? htmlToCleanText(titleMatch[1]) || `@${channelHandle}` : `@${channelHandle}`;

  // تقسیم بر اساس هر پیام با اتریبیوت data-post="channel/123"
  const blocks = html.split(/<div class="tgme_widget_message_wrap/i).slice(1);
  const messages = [];

  for (const block of blocks) {
    const postMatch = block.match(/data-post="([^"\/]+)\/(\d+)"/i);
    if (!postMatch) continue;

    const msgId = Number(postMatch[2]);
    if (!Number.isFinite(msgId)) continue;

    // رد کردن پیام‌های سرویسی (پین کردن و...)
    if (block.includes('service_message')) continue;

    // متن اصلی یا توضیح عکس/ویدئو
    const textMatch = block.match(
      /<div class="tgme_widget_message_text js-message_text"[^>]*>([\s\S]*?)<\/div>/i
    );
    if (!textMatch) continue;

    const text = htmlToCleanText(textMatch[1]);
    // صرف‌نظر از متن‌های خیلی کوتاه (مثلاً فقط ایموجی یا «سلام»)
    if (!text || text.length < 24) continue;

    const timeMatch = block.match(/<time[^>]*datetime="([^"]+)"/i);
    const publishedAt = timeMatch ? new Date(timeMatch[1]).toISOString() : new Date().toISOString();

    const hasMediaCaption =
      block.includes('tgme_widget_message_photo_wrap') ||
      block.includes('tgme_widget_message_video_wrap') ||
      block.includes('tgme_widget_message_document_wrap');

    messages.push({
      msgId,
      channel: normalizeHandle(postMatch[1]) || channelHandle,
      channelTitle,
      text,
      publishedAt,
      hasMediaCaption,
      url: `https://t.me/${normalizeHandle(postMatch[1]) || channelHandle}/${msgId}`,
    });
  }

  messages.sort((a, b) => a.msgId - b.msgId);
  return { channelTitle, messages };
}

export async function fetchChannelMessages(channelHandle) {
  const clean = normalizeHandle(channelHandle);
  const url = `https://t.me/s/${encodeURIComponent(clean)}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (compatible; ChaparReader/2.0; +https://chapar.ali-hasani1975.workers.dev)',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'fa,en;q=0.8',
    },
  });

  if (!response.ok) {
    throw new Error(`Telegram fetch failed for @${clean}: HTTP ${response.status}`);
  }

  const html = await response.text();
  return parseTelegramChannelHtml(html, clean);
}

/**
 * خزش یک کانال مشخص (یا کانال بعدی در چرخش ۵ دقیقه‌ای)
 */
export async function crawlChannel(env, explicitHandle = null) {
  const channels = await getEffectiveChannels(env);
  const approvedChannels = channels.filter((c) => c.approved);
  const state = await getCrawlerState(env);

  let target = null;
  if (explicitHandle) {
    const clean = normalizeHandle(explicitHandle).toLowerCase();
    target = channels.find((c) => c.handle.toLowerCase() === clean) || {
      handle: normalizeHandle(explicitHandle),
      displayName: `@${normalizeHandle(explicitHandle)}`,
      approved: true,
    };
  } else {
    if (!approvedChannels.length) {
      return { ok: false, reason: 'no_approved_channels', added: 0 };
    }
    const index = state.cursor % approvedChannels.length;
    target = approvedChannels[index];
    state.cursor = (index + 1) % approvedChannels.length;
  }

  const handle = normalizeHandle(target.handle);
  const lastSeenId = Number(state.lastIds[handle] || 0);
  const isFirstCrawl = lastSeenId === 0;

  try {
    const { channelTitle, messages } = await fetchChannelMessages(handle);
    if (!messages.length) {
      state.lastRunAt = new Date().toISOString();
      state.lastChannel = handle;
      state.lastStatus = 'empty';
      await saveCrawlerState(env, state);
      return { ok: true, channel: handle, fetched: 0, added: 0, skippedAds: 0 };
    }

    const latestId = messages[messages.length - 1].msgId;
    const candidates = isFirstCrawl
      ? messages.slice(-SITE_META.firstCrawlCount)
      : messages.filter((m) => m.msgId > lastSeenId).slice(0, SITE_META.maxNewPerTick);

    const prepared = [];
    let skippedAds = 0;

    for (const msg of candidates) {
      const analysis = await analyzePost(env, msg.text, handle);
      if (analysis.isAd) {
        skippedAds += 1;
        logInfo('post_skipped_ad', { channel: handle, msgId: msg.msgId });
        continue;
      }

      prepared.push({
        id: `${handle}_${msg.msgId}`,
        msgId: msg.msgId,
        channel: handle,
        channelTitle: target.displayName || channelTitle,
        url: msg.url,
        headline: analysis.headline,
        text: msg.text,
        excerpt: buildExcerpt(msg.text, 220),
        category: analysis.category,
        tags: analysis.tags,
        readingMinutes: estimateReadingMinutes(msg.text),
        publishedAt: msg.publishedAt,
        collectedAt: new Date().toISOString(),
        sourceType: 'channel',
        aiClassified: analysis.aiClassified,
        hasMediaCaption: msg.hasMediaCaption,
      });
    }

    const { added, total } = await addPosts(env, prepared);

    // به‌روزرسانی آخرین شناسه تا در نوبت بعد تکراری خوانده نشود
    state.lastIds[handle] = Math.max(lastSeenId, ...candidates.map((m) => m.msgId), isFirstCrawl ? latestId : 0);
    state.lastRunAt = new Date().toISOString();
    state.lastChannel = handle;
    state.lastStatus = `ok:${added.length}`;
    await saveCrawlerState(env, state);

    // ارسال اعلان انتشار برای مدیر
    for (const post of added) {
      await notifyAdminPublished(env, post);
    }

    logInfo('crawl_completed', {
      channel: handle,
      fetched: messages.length,
      candidates: candidates.length,
      added: added.length,
      skippedAds,
      total,
    });

    return {
      ok: true,
      channel: handle,
      fetched: messages.length,
      candidates: candidates.length,
      added: added.length,
      skippedAds,
      total,
    };
  } catch (error) {
    state.lastRunAt = new Date().toISOString();
    state.lastChannel = handle;
    state.lastStatus = 'error';
    await saveCrawlerState(env, state);
    logError('crawl_failed', error, { channel: handle });
    return {
      ok: false,
      channel: handle,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function callTelegramBot(env, method, payload) {
  if (!env.BOT_TOKEN) return null;
  const response = await fetch(`${TELEGRAM_API_BASE}/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({ ok: false }));
  if (!data.ok) {
    logError('telegram_api_error', new Error(data.description || `HTTP ${response.status}`), {
      method,
    });
  }
  return data;
}

export async function setupTelegramWebhook(env, siteUrl) {
  if (!env.BOT_TOKEN) {
    return { ok: false, description: 'BOT_TOKEN تنظیم نشده است.' };
  }
  if (!env.WEBHOOK_SECRET || !/^[A-Za-z0-9_-]{1,256}$/.test(env.WEBHOOK_SECRET)) {
    return {
      ok: false,
      description: 'WEBHOOK_SECRET باید فقط شامل حروف انگلیسی، عدد، خط تیره (-) یا زیرخط (_) باشد.',
    };
  }
  const webhookUrl = `${siteUrl.replace(/\/$/, '')}/webhook`;
  return callTelegramBot(env, 'setWebhook', {
    url: webhookUrl,
    secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  });
}

export async function getTelegramWebhookInfo(env) {
  if (!env.BOT_TOKEN) return null;
  return callTelegramBot(env, 'getWebhookInfo', {});
}

export async function notifyAdminPublished(env, post) {
  if (!env.BOT_TOKEN || !env.ADMIN_ID) return;
  const cat = CATEGORY_MAP.get(post.category);
  const lines = [
    '🗞 *نوشته تازه در چاپار منتشر شد*',
    `• منبع: *${escapeTelegramText(post.channelTitle)}* (@${post.channel})`,
    `• دسته: ${cat ? cat.label : post.category}${post.aiClassified ? ' (خودکار)' : ' (پشتیبان)'}`,
    `• تیتر: ${escapeTelegramText(post.headline)}`,
    '',
    escapeTelegramText(post.excerpt),
    post.url ? `\n🔗 [مشاهده متن اصلی در تلگرام](${post.url})` : '',
  ].filter(Boolean);

  await callTelegramBot(env, 'sendMessage', {
    chat_id: env.ADMIN_ID,
    text: lines.join('\n'),
    parse_mode: 'Markdown',
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: [
        [{ text: '🗑 حذف از صفحه', callback_data: `del:${post.id}` }],
        [
          { text: 'خراسان', callback_data: `cat:${post.id}:khorasan` },
          { text: 'جامعه', callback_data: `cat:${post.id}:society` },
          { text: 'اقتصاد', callback_data: `cat:${post.id}:economy` },
          { text: 'سیاست', callback_data: `cat:${post.id}:politics` },
        ],
        [
          { text: 'فرهنگ', callback_data: `cat:${post.id}:culture` },
          { text: 'اندیشه', callback_data: `cat:${post.id}:thought` },
          { text: 'دانش', callback_data: `cat:${post.id}:science` },
          { text: 'یادداشت', callback_data: `cat:${post.id}:notes` },
        ],
      ],
    },
  });
}

function escapeTelegramText(str) {
  return String(str ?? '').replace(/([_*`\[\]])/g, '\\$1');
}

/**
 * پردازش پیام‌ها و دکمه‌های شیشه‌ای وب‌هوک بات تلگرام
 */
export async function handleTelegramWebhook(env, update) {
  if (!update || typeof update !== 'object') return { ok: true };

  // دکمه‌های شیشه‌ای (حذف، تغییر دسته، تأیید/رد ارسال دستی)
  if (update.callback_query) {
    const cq = update.callback_query;
    const fromId = String(cq.from?.id ?? '');
    if (String(env.ADMIN_ID) && fromId !== String(env.ADMIN_ID)) {
      await callTelegramBot(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: 'این گزینه فقط برای مدیر چاپار در دسترس است.',
        show_alert: true,
      });
      return { ok: true };
    }

    const data = String(cq.data || '');
    const messageId = cq.message?.message_id;
    const chatId = cq.message?.chat?.id;

    if (data.startsWith('del:')) {
      const postId = data.slice(4);
      const removed = await deletePostById(env, postId);
      await callTelegramBot(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: removed ? 'نوشته از صفحه‌ی چاپار حذف شد.' : 'این نوشته پیدا نشد یا قبلاً حذف شده.',
      });
      if (removed && chatId && messageId) {
        await callTelegramBot(env, 'editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: `🗑 این نوشته (${postId}) از صفحه‌ی چاپار حذف شد.`,
        });
      }
      return { ok: true };
    }

    if (data.startsWith('cat:')) {
      const [, postId, categoryId] = data.split(':');
      const updated = await updatePostCategory(env, postId, categoryId);
      const cat = CATEGORY_MAP.get(categoryId);
      await callTelegramBot(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: updated
          ? `دسته به «${cat ? cat.label : categoryId}» تغییر یافت.`
          : 'نوشته یافت نشد.',
      });
      return { ok: true };
    }

    if (data.startsWith('apr:') || data.startsWith('rej:')) {
      const isApprove = data.startsWith('apr:');
      const pendingId = data.slice(4);
      const pending = await getPendingSubmissions(env);
      const item = pending.find((p) => p.id === pendingId);
      const remaining = pending.filter((p) => p.id !== pendingId);
      await savePendingSubmissions(env, remaining);

      if (!item) {
        await callTelegramBot(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'این مورد قبلاً بررسی شده است.',
        });
        return { ok: true };
      }

      if (isApprove) {
        const analysis = await analyzePost(env, item.text, item.channel || 'manual');
        const { added } = await addPosts(env, [
          {
            id: `manual_${pendingId}`,
            channel: item.channel || 'chapar_reader',
            channelTitle: item.senderName || 'ارسالی مخاطب',
            url: null,
            headline: analysis.headline,
            text: item.text,
            excerpt: buildExcerpt(item.text, 220),
            category: analysis.category,
            tags: analysis.tags,
            readingMinutes: estimateReadingMinutes(item.text),
            publishedAt: new Date().toISOString(),
            collectedAt: new Date().toISOString(),
            sourceType: 'manual',
            aiClassified: analysis.aiClassified,
          },
        ]);
        await callTelegramBot(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'نوشته تأیید و در چاپار منتشر شد.',
        });
        if (chatId && messageId) {
          await callTelegramBot(env, 'editMessageText', {
            chat_id: chatId,
            message_id: messageId,
            text: `✅ تأیید و منتشر شد:\n${item.text.slice(0, 300)}`,
          });
        }
        if (added[0]) {
          await notifyAdminPublished(env, added[0]);
        }
      } else {
        await callTelegramBot(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: 'ارسال رد شد و منتشر نگردید.',
        });
        if (chatId && messageId) {
          await callTelegramBot(env, 'editMessageText', {
            chat_id: chatId,
            message_id: messageId,
            text: `✖️ رد شد:\n${item.text.slice(0, 200)}`,
          });
        }
      }
      return { ok: true };
    }
  }

  // پیام‌های عادی (ارسال دستی)
  if (update.message) {
    const msg = update.message;
    const chatId = msg.chat?.id;
    const fromId = String(msg.from?.id ?? '');
    const text = String(msg.text || msg.caption || '').trim();

    if (!chatId) return { ok: true };

    if (text === '/start' || text === '/help') {
      await callTelegramBot(env, 'sendMessage', {
        chat_id: chatId,
        text: [
          'درود به همراه گرامی چاپار 🗞',
          '',
          'هر متن یا توضیحی که به این بات بفرستید، برای انتشار در روزنامه‌ی «چاپار» بررسی می‌شود.',
          '• نوشته‌های مدیر مستقیم منتشر می‌شوند.',
          '• نوشته‌های دیگر مخاطبان پس از تأیید مدیر روی صفحه قرار می‌گیرند.',
          '',
          `نشانی چاپار: ${env.SITE_URL || 'https://chapar.ali-hasani1975.workers.dev'}`,
        ].join('\n'),
      });
      return { ok: true };
    }

    if (text.length < 15) {
      await callTelegramBot(env, 'sendMessage', {
        chat_id: chatId,
        text: 'لطفاً متن کامل‌تری (حداقل ۱۵ نویسه) ارسال کنید.',
      });
      return { ok: true };
    }

    const isAdmin = String(env.ADMIN_ID) && fromId === String(env.ADMIN_ID);
    const senderName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || 'مخاطب چاپار';
    const fwdChannel = msg.forward_from_chat?.username
      ? normalizeHandle(msg.forward_from_chat.username)
      : null;

    if (isAdmin) {
      const analysis = await analyzePost(env, text, fwdChannel || 'chapar_editorial');
      const postId = `manual_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
      const { added } = await addPosts(env, [
        {
          id: postId,
          channel: fwdChannel || 'chapar_editorial',
          channelTitle: msg.forward_from_chat?.title || 'تحریریه‌ی چاپار',
          url:
            fwdChannel && msg.forward_from_message_id
              ? `https://t.me/${fwdChannel}/${msg.forward_from_message_id}`
              : null,
          headline: analysis.headline,
          text,
          excerpt: buildExcerpt(text, 220),
          category: analysis.category,
          tags: analysis.tags,
          readingMinutes: estimateReadingMinutes(text),
          publishedAt: new Date().toISOString(),
          collectedAt: new Date().toISOString(),
          sourceType: 'manual',
          aiClassified: analysis.aiClassified,
        },
      ]);

      await callTelegramBot(env, 'sendMessage', {
        chat_id: chatId,
        text: `✅ مستقیم منتشر شد (${toPersianDigits(added.length)} مورد).`,
      });
      if (added[0]) await notifyAdminPublished(env, added[0]);
      return { ok: true };
    }

    // ارسال غیرمدیر → صف تأیید مدیر
    const pendingId = crypto.randomUUID().slice(0, 10);
    const pending = await getPendingSubmissions(env);
    pending.unshift({
      id: pendingId,
      fromId,
      senderName: msg.forward_from_chat?.title || senderName,
      channel: fwdChannel,
      text,
      createdAt: new Date().toISOString(),
    });
    await savePendingSubmissions(env, pending);

    await callTelegramBot(env, 'sendMessage', {
      chat_id: chatId,
      text: 'سپاس از شما! نوشته‌تان برای بررسی و تأیید مدیر چاپار ارسال شد.',
    });

    if (env.ADMIN_ID) {
      await callTelegramBot(env, 'sendMessage', {
        chat_id: env.ADMIN_ID,
        text: `📬 *پیشنهاد انتشار از ${escapeTelegramText(senderName)}*\n\n${escapeTelegramText(text.slice(0, 1500))}`,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ تأیید و انتشار', callback_data: `apr:${pendingId}` },
              { text: '✖️ رد کردن', callback_data: `rej:${pendingId}` },
            ],
          ],
        },
      });
    }
  }

  return { ok: true };
}
