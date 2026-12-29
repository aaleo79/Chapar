/**
 * تحلیل هوشمند متن با Workers AI
 * در یک فراخوانی واحد (صرفه‌جویی در سقف رایگان Cloudflare):
 *  ۱. تشخیص تبلیغ بودن/نبودن
 *  ۲. دسته‌بندی موضوعی خودکار (۸ سرویس روزنامه چاپار)
 *  ۳. استخراج تیتر کوتاه و وفادار به متن نویسنده
 *  ۴. برچسب‌های کلیدی
 *
 * اصل مهم بریف: اگر هوش مصنوعی خطا بدهد، متن بدون توقف و با دسته‌بندی کلیدواژه‌ای منتشر می‌شود.
 */

import { CATEGORIES, SITE_META } from './config.js';
import {
  categorizeByKeywords,
  deriveFallbackHeadline,
  extractHashtags,
  isObviousAd,
  logError,
  sanitizeCategory,
} from './utils.js';

const CATEGORY_GUIDE = CATEGORIES.map((c) => `- "${c.id}": ${c.label} (${c.description})`).join('\n');

function extractModelText(response) {
  if (!response) return '';
  if (typeof response === 'string') return response;
  if (typeof response.response === 'string') return response.response;
  if (typeof response.text === 'string') return response.text;
  const choice = response.choices?.[0]?.message?.content;
  if (typeof choice === 'string') return choice;
  if (Array.isArray(choice)) {
    return choice.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('\n');
  }
  return '';
}

function parseJsonLoose(raw) {
  if (!raw) return null;
  // حذف بلوک‌های فکر کردن مدل در صورت وجود
  const stripped = String(raw)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  try {
    return JSON.parse(stripped);
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(stripped.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function analyzePost(env, text, channelHandle) {
  const fallbackTags = extractHashtags(text, 3);
  const fallback = {
    isAd: isObviousAd(text),
    category: categorizeByKeywords(text),
    headline: deriveFallbackHeadline(text),
    tags: fallbackTags,
    aiClassified: false,
  };

  if (!env?.AI || typeof env.AI.run !== 'function') {
    return fallback;
  }

  const trimmedText = String(text ?? '').slice(0, 2600);
  const systemPrompt = [
    'تو دستیار فنی یک گردآورنده بی‌طرف فارسی به نام «چاپار» هستی.',
    'هیچ داوری سیاسی یا ویرایش نظر نویسنده انجام نده و فقط خروجی JSON معتبر برگردان.',
    'وظایف تو:',
    '1. تشخیص تبلیغ تجاری صرف، فروش کالا/دوره/ارز دیجیتال، جذب ممبر یا اسپم (is_ad: true/false). اطلاع‌رسانی فرهنگی یا یادداشت تحلیلی و اجتماعی تبلیغ نیست.',
    '2. انتخاب دقیق‌ترین دسته‌بندی از فهرست زیر:',
    CATEGORY_GUIDE,
    '3. ساخت یک تیتر کوتاه و وفادار به متن نویسنده (حداکثر ۱۲ کلمه فارسی، بدون اغراق یا قضاوت).',
    '4. استخراج حداکثر ۳ برچسب کوتاه فارسی (بدون علامت #).',
    'فقط این JSON را بدون هیچ متن اضافه برگردان:',
    '{"is_ad":false,"category":"notes","headline":"تیتر کوتاه","tags":["برچسب۱","برچسب۲"]}',
  ].join('\n');

  try {
    const aiResponse = await env.AI.run(SITE_META.aiModel, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `کانال: @${channelHandle}\nمتن:\n${trimmedText}` },
      ],
      max_tokens: 260,
      temperature: 0.1,
    });

    const parsed = parseJsonLoose(extractModelText(aiResponse));
    if (!parsed || typeof parsed !== 'object') {
      return fallback;
    }

    const headline =
      typeof parsed.headline === 'string' && parsed.headline.trim().length >= 6
        ? parsed.headline.trim().slice(0, 96)
        : fallback.headline;

    const tags = Array.isArray(parsed.tags)
      ? parsed.tags
          .map((t) => String(t ?? '').replace(/^#/, '').trim())
          .filter((t) => t.length >= 2 && t.length <= 24)
          .slice(0, 3)
      : fallbackTags;

    return {
      isAd: Boolean(parsed.is_ad),
      category: sanitizeCategory(parsed.category),
      headline,
      tags: tags.length ? tags : fallbackTags,
      aiClassified: true,
    };
  } catch (error) {
    // مطابق اصل بریف: در صورت خطای هوش مصنوعی، متن منتشر می‌شود
    logError('ai_analyze_failed', error, { channel: channelHandle });
    return fallback;
  }
}
